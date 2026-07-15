import { describe, expect, it, vi } from "vitest";
import {
  installAuthorizedRuntimePortServer,
  type AuthorizedRuntimeConnection,
  type AuthorizedRuntimePort,
  type AuthorizedRuntimePortServerRuntime
} from "../../../src/background/authorizedRuntimePortServer";
import {
  BACKGROUND_BOOKMARK_CHANNEL,
  BACKGROUND_BOOKMARK_PORT_NAME,
  BACKGROUND_BOOKMARK_PROTOCOL_MAJOR
} from "../../../src/extension/backgroundBookmarkProtocol";
import type { BookmarkOperationDispatcher } from "../../../src/background/bookmarkOperationDispatcher";
import { createSupportDiagnosticsRing, prepareSupportBundle, type SupportBundlePrepareResult } from "../../../src/diagnostics/supportDiagnostics";
import { createDeferred } from "../support/deferred";
import { createManualInvalidation } from "../support/manual-invalidation";
import { assembleBackgroundBookmarkSnapshotTransfer } from "../../../src/extension/backgroundBookmarkSnapshotTransfer";

describe("Authorized Runtime Port Server", () => {
  it.each([
    {
      name: "another extension",
      sender: {
        id: "other-extension",
        frameId: 0,
        url: "chrome-extension://tabfolio/floating.html"
      }
    },
    {
      name: "a child frame",
      sender: {
        id: "tabfolio",
        frameId: 1,
        url: "chrome-extension://tabfolio/floating.html"
      }
    },
    {
      name: "another extension document",
      sender: {
        id: "tabfolio",
        frameId: 0,
        url: "chrome-extension://tabfolio/options.html"
      }
    }
  ])("rejects $name before domain dispatch", ({ sender }) => {
    const fixture = createServerFixture();
    const port = fixture.connect(sender);

    expect(port.posted).toEqual([{ ok: false, code: "forbidden-caller" }]);
    expect(port.disconnectCount).toBe(1);
    expect(fixture.dispatcher.readSnapshot).not.toHaveBeenCalled();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: "a request sent before the handshake",
      message: {
        channel: BACKGROUND_BOOKMARK_CHANNEL,
        protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
        clientBuild: "internal-tracer",
        sessionId: "session-1",
        requestId: "request-1",
        operation: "read-snapshot",
        input: {}
      },
      code: "invalid-envelope"
    },
    {
      name: "an incompatible protocol major",
      message: {
        channel: BACKGROUND_BOOKMARK_CHANNEL,
        protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR + 1,
        clientBuild: "internal-tracer",
        sessionId: "session-1"
      },
      code: "protocol-incompatible"
    }
  ])("rejects $name before domain dispatch", ({ message, code }) => {
    const fixture = createServerFixture();
    const port = fixture.connect({
      id: "tabfolio",
      frameId: 0,
      url: "chrome-extension://tabfolio/floating.html"
    });

    port.onMessage.emit(message);

    expect(port.posted).toEqual([{ ok: false, code }]);
    expect(port.disconnectCount).toBe(1);
    expect(fixture.dispatcher.readSnapshot).not.toHaveBeenCalled();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
  });



  it("records only stable Runtime boundary codes when a rejected request carries raw canaries", async () => {
    const fixture = createServerFixture({
      supportDiagnostics: {
        prepare: vi.fn(async () => supportBundleFixture()),
        record: vi.fn()
      }
    });
    const port = fixture.connect(authorizedSender());
    const session = handshake("session-runtime-canary");

    port.onMessage.emit(session);
    port.onMessage.emit({
      ...session,
      requestId: "runtime-canary-1",
      operation: "unknown-operation",
      input: {
        query: "SEARCH_QUERY_CANARY",
        providerOrigin: "https://provider-origin-canary.example",
        authorization: "Bearer sk-secret-canary",
        nativeId: "NATIVE_ID_CANARY",
        rawException: "RAW_RUNTIME_CANARY"
      }
    });
    await flushAsync();

    const record = vi.mocked(fixture.supportDiagnostics!.record!);
    expect(record).toHaveBeenCalledWith({
      kind: "boundary-failure",
      code: "unknown-operation"
    });
    const recordedCalls = JSON.stringify(record.mock.calls);
    expect(recordedCalls).not.toContain("SEARCH_QUERY_CANARY");
    expect(recordedCalls).not.toContain("provider-origin-canary");
    expect(recordedCalls).not.toContain("sk-secret-canary");
    expect(fixture.dispatcher.readSnapshot).not.toHaveBeenCalled();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
  });
  it("serves an exact Support Bundle only through an authorized extension-origin command", async () => {
    const prepared = supportBundleFixture();
    const fixture = createServerFixture({
      supportDiagnostics: {
        prepare: vi.fn(async () => prepared),
        record: vi.fn()
      }
    });
    const port = fixture.connect(authorizedSender());
    const session = handshake("session-support");

    port.onMessage.emit(session);
    port.onMessage.emit({
      ...session,
      requestId: "support-1",
      operation: "prepare-support-bundle",
      input: {}
    });
    await waitForResponse(port, "support-1");

    expect(fixture.dispatcher.readSnapshot).not.toHaveBeenCalled();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
    expect(fixture.supportDiagnostics?.prepare).toHaveBeenCalledOnce();
    expect(responseFor(port, "support-1").result).toEqual({
      ok: true,
      value: prepared
    });
  });
  it("keeps support diagnostics clean after canaries cross Runtime, Storage, Provider, Snapshot, Migration, Recovery, and Search paths", async () => {
    const ring = createSupportDiagnosticsRing();
    const storage = {
      preferences: { status: "corrupt", resetRequired: true },
      categoryMetadata: { status: "corrupt", resetRequired: true, enrichment: "unavailable" },
      migrationLedger: { status: "incompatible", resetRequired: true, storedSchemaVersion: 999 }
    } as const;
    const provider = {
      status: "configured",
      origin: "https://provider-origin-canary.example",
      endpointBase: "https://provider-origin-canary.example/v1",
      model: "secret-model-canary",
      credentialPresent: true,
      review: "pending-review",
      enabled: true,
      permission: "missing"
    } as const;
    const supportDiagnostics = {
      record: vi.fn((event) => {
        void ring.record(event);
      }),
      prepare: vi.fn(() => prepareSupportBundle({
        ring,
        build: { browserFamily: "chromium", extensionVersion: "0.1.0", buildId: "tabfolio-0.1.0-runtime" },
        storage,
        provider,
        recovery: {
          status: "available",
          counts: { active: 1, failed: 1, bookmarkNodes: 42 }
        } as any
      }))
    };
    const fixture = createServerFixture({
      storage: {
        initialize: vi.fn(async () => ({ capabilities: storage })),
        readCapabilities: vi.fn(async () => storage)
      },
      providerConfiguration: {
        initialize: vi.fn(async () => provider),
        readPublicView: vi.fn(async () => provider),
        save: vi.fn(async () => ({ ok: false, code: "provider-origin-invalid", value: provider } as const)),
        markReviewed: vi.fn(async () => ({ ok: false, code: "provider-review-required", value: provider } as const)),
        requestPermission: vi.fn(async () => ({ ok: false, code: "provider-permission-denied", value: provider } as const)),
        setEnabled: vi.fn(async () => ({ ok: false, code: "provider-permission-required", value: provider } as const))
      },
      providerBookmarkSearch: {
        search: vi.fn(async () => ({ status: "snapshot-unavailable", code: "native-read-failed" } as const))
      },
      supportDiagnostics
    });
    vi.mocked(fixture.dispatcher.readSnapshot).mockResolvedValue({
      status: "unavailable",
      code: "native-read-failed",
      diagnostic: "SNAPSHOT_URL_CANARY https://secret.example/bookmark"
    });
    const port = fixture.connect(authorizedSender());
    const session = handshake("session-support-canaries");

    port.onMessage.emit(session);
    port.onMessage.emit({
      ...session,
      requestId: "runtime-canary",
      operation: "unknown-operation",
      input: {
        query: "SEARCH_QUERY_CANARY",
        providerOrigin: "https://provider-origin-canary.example",
        authorization: "Bearer sk-secret-canary",
        nativeId: "NATIVE_ID_CANARY",
        rawException: "RAW_RUNTIME_CANARY"
      }
    });
    port.onMessage.emit({ ...session, requestId: "storage-canary", operation: "read-storage-capabilities", input: {} });
    port.onMessage.emit({
      ...session,
      requestId: "provider-canary",
      operation: "save-provider-configuration",
      input: {
        endpointBase: "https://provider-origin-canary.example/v1",
        model: "secret-model-canary",
        credential: { type: "replace", credential: "sk-secret-canary" }
      }
    });
    port.onMessage.emit({
      ...session,
      requestId: "search-canary",
      operation: "search-provider-bookmarks",
      input: {
        query: "SEARCH_QUERY_CANARY",
        previousQuery: "RAW_IMPORT_SOURCE_CANARY",
        candidateBookmarkIds: ["NATIVE_ID_CANARY"]
      }
    });
    port.onMessage.emit({ ...session, requestId: "snapshot-canary", operation: "read-snapshot", input: {} });
    port.onMessage.emit({ ...session, requestId: "support-canary", operation: "prepare-support-bundle", input: {} });
    await waitForResponse(port, "support-canary");

    expect(supportDiagnostics.record).toHaveBeenCalledWith({ kind: "boundary-failure", code: "unknown-operation" });
    const ringJson = JSON.stringify(ring.snapshot());
    const supportResponse = responseFor(port, "support-canary").result as { ok: true; value: SupportBundlePrepareResult };
    const exported = supportResponse.value.downloadJson;
    expect(supportResponse.value.previewJson).toBe(exported);
    expect(JSON.parse(exported)).toMatchObject({
      capabilities: {
        provider: { status: "configured", configured: true, permission: "missing" },
        recovery: { status: "unavailable" }
      }
    });
    for (const forbidden of [
      "RAW_RUNTIME_CANARY",
      "provider-origin-canary",
      "secret-model-canary",
      "sk-secret-canary",
      "NATIVE_ID_CANARY",
      "SEARCH_QUERY_CANARY",
      "RAW_IMPORT_SOURCE_CANARY",
      "SNAPSHOT_URL_CANARY",
      "credentialPresent",
      "pending-review",
      "enabled",
      "bookmarkNodes",
      "999"
    ]) {
      expect(ringJson).not.toContain(forbidden);
      expect(exported).not.toContain(forbidden);
    }
  });
  it("acknowledges a compatible handshake and returns a Dispatcher Native Bookmark Snapshot in the request session", async () => {
    const fixture = createServerFixture();
    const snapshot = {
      roots: [],
      categoryHomeIdentity: {
        status: "unsupported-platform",
        code: "platform-signature-mismatch"
      }
    } as const;
    vi.mocked(fixture.dispatcher.readSnapshot).mockResolvedValue({
      status: "available",
      snapshot
    });
    const port = fixture.connect({
      id: "tabfolio",
      frameId: 0,
      url: "chrome-extension://tabfolio/floating.html"
    });
    const handshake = {
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "internal-tracer",
      sessionId: "session-1"
    } as const;

    port.onMessage.emit(handshake);
    port.onMessage.emit({
      ...handshake,
      requestId: "request-1",
      operation: "read-snapshot",
      input: {}
    });
    await vi.waitFor(() => {
      expect(port.posted).toHaveLength(4);
    });

    expect(fixture.dispatcher.readSnapshot).toHaveBeenCalledOnce();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
    expect(port.posted[0]).toEqual({
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "internal-tracer",
      sessionId: "session-1"
    });
    const response = responseFor(port, "request-1");
    expect(response.result).toEqual({
      ok: true,
      value: {
        status: "available",
        snapshotTransfer: { snapshotId: "snapshot-1" }
      }
    });
    await expectPostedTransferSnapshot(port, "session-1", "snapshot-1", snapshot);
  });

  it("dispatches one decoded move and preserves the typed Outcome", async () => {
    const fixture = createServerFixture();
    const snapshot = {
      roots: [],
      categoryHomeIdentity: {
        status: "unsupported-platform",
        code: "platform-signature-mismatch"
      }
    } as const;
    const outcome = {
      status: "completed",
      report: {
        operation: "move-bookmark",
        items: [{
          inputIndex: 0,
          status: "applied",
          code: "bookmark-moved",
          nativeId: "bookmark-1"
        }]
      },
      snapshot
    } as const;
    vi.mocked(fixture.dispatcher.readSnapshot).mockResolvedValue({
      status: "available",
      snapshot
    });
    vi.mocked(fixture.dispatcher.dispatch).mockResolvedValue(outcome);
    const port = fixture.connect({
      id: "tabfolio",
      frameId: 0,
      url: "chrome-extension://tabfolio/floating.html"
    });
    const handshake = {
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "internal-tracer",
      sessionId: "session-move"
    } as const;

    port.onMessage.emit(handshake);
    port.onMessage.emit({
      ...handshake,
      requestId: "move-1",
      operation: "move-bookmark",
      input: {
        bookmarkId: "bookmark-1",
        destination: {
          type: "category-folder",
          folderId: "category-2"
        }
      }
    });
    await vi.waitFor(() => {
      expect(fixture.dispatcher.dispatch).toHaveBeenCalledOnce();
    });

    expect(fixture.dispatcher.dispatch).toHaveBeenCalledWith({
      type: "move-bookmark",
      bookmarkId: "bookmark-1",
      destination: {
        type: "category-folder",
        folderId: "category-2"
      }
    });
    expect(fixture.dispatcher.readSnapshot).toHaveBeenCalledOnce();
    const response = responseFor(port, "move-1");
    const { snapshot: _snapshot, ...wireOutcome } = outcome;
    expect(response).toEqual({
      kind: "response",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      sessionId: "session-move",
      requestId: "move-1",
      result: {
        ok: true,
        value: {
          ...wireOutcome,
          snapshotTransfer: { snapshotId: "snapshot-1" }
        }
      }
    });
    await expectPostedTransferSnapshot(port, "session-move", "snapshot-1", snapshot);
  });


  it("returns snapshot-limit-exceeded before native dispatch when the preflight Snapshot exceeds aggregate limits", async () => {
    const fixture = createServerFixture({
      snapshotTransferLimits: { maxSnapshotNodes: 0 }
    });
    const snapshot = {
      roots: [{ id: "root", title: "Root", kind: "folder", rootRole: "root", children: [] }],
      categoryHomeIdentity: {
        status: "unsupported-platform",
        code: "platform-signature-mismatch"
      }
    } as const;
    vi.mocked(fixture.dispatcher.readSnapshot).mockResolvedValue({
      status: "available",
      snapshot
    });
    const port = fixture.connect({
      id: "tabfolio",
      frameId: 0,
      url: "chrome-extension://tabfolio/floating.html"
    });
    const handshake = {
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "internal-tracer",
      sessionId: "session-limit-preflight"
    } as const;

    port.onMessage.emit(handshake);
    port.onMessage.emit({
      ...handshake,
      requestId: "oversized-move",
      operation: "move-bookmark",
      input: {
        bookmarkId: "bookmark-1",
        destination: {
          type: "category-folder",
          folderId: "category-2"
        }
      }
    });
    await vi.waitFor(() => {
      expect(port.posted).toHaveLength(2);
    });

    expect(fixture.dispatcher.readSnapshot).toHaveBeenCalledOnce();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
    expect(responseFor(port, "oversized-move").result).toEqual({
      ok: false,
      code: "snapshot-limit-exceeded"
    });
  });

  it("skips a decoded write when the connection closes before Dispatcher acceptance", async () => {
    const fixture = createServerFixture();
    const port = fixture.connect({
      id: "tabfolio",
      frameId: 0,
      url: "chrome-extension://tabfolio/floating.html"
    });
    const handshake = {
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "internal-tracer",
      sessionId: "session-disconnected-before-acceptance"
    } as const;

    port.onMessage.emit(handshake);
    port.onMessage.emit({
      ...handshake,
      requestId: "move-before-disconnect",
      operation: "move-bookmark",
      input: {
        bookmarkId: "bookmark-1",
        destination: {
          type: "category-folder",
          folderId: "category-2"
        }
      }
    });
    port.disconnect();
    await Promise.resolve();
    await Promise.resolve();

    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
    expect(fixture.dispatcher.readSnapshot).not.toHaveBeenCalled();
    expect(port.posted).toEqual([{
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "internal-tracer",
      sessionId: "session-disconnected-before-acceptance"
    }]);
  });

  it("does not cancel or retry a write accepted before the connection closes", async () => {
    const fixture = createServerFixture();
    const snapshot = {
      roots: [],
      categoryHomeIdentity: {
        status: "unsupported-platform",
        code: "platform-signature-mismatch"
      }
    } as const;
    const outcome = {
      status: "completed",
      report: {
        operation: "move-bookmark",
        items: [{
          inputIndex: 0,
          status: "applied",
          code: "bookmark-moved",
          nativeId: "bookmark-1"
        }]
      },
      snapshot
    } as const;
    const accepted = createDeferred<void>();
    const releaseOutcome = createDeferred<typeof outcome>();
    vi.mocked(fixture.dispatcher.readSnapshot).mockResolvedValue({
      status: "available",
      snapshot
    });
    vi.mocked(fixture.dispatcher.dispatch).mockImplementation(async () => {
      accepted.resolve();
      return releaseOutcome.promise;
    });
    const port = fixture.connect({
      id: "tabfolio",
      frameId: 0,
      url: "chrome-extension://tabfolio/floating.html"
    });
    const handshake = {
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "internal-tracer",
      sessionId: "session-disconnected-after-acceptance"
    } as const;

    port.onMessage.emit(handshake);
    port.onMessage.emit({
      ...handshake,
      requestId: "accepted-move",
      operation: "move-bookmark",
      input: {
        bookmarkId: "bookmark-1",
        destination: {
          type: "category-folder",
          folderId: "category-2"
        }
      }
    });
    await accepted.promise;

    port.disconnect();
    releaseOutcome.resolve(outcome);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(fixture.dispatcher.dispatch).toHaveBeenCalledOnce();
    expect(fixture.dispatcher.dispatch).toHaveBeenCalledWith({
      type: "move-bookmark",
      bookmarkId: "bookmark-1",
      destination: {
        type: "category-folder",
        folderId: "category-2"
      }
    });
    expect(port.posted).toEqual([{
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "internal-tracer",
      sessionId: "session-disconnected-after-acceptance"
    }]);
  });

  it("keeps boundary failures behind earlier accepted work on the connection", async () => {
    const fixture = createServerFixture();
    const snapshot = {
      roots: [],
      categoryHomeIdentity: {
        status: "unsupported-platform",
        code: "platform-signature-mismatch"
      }
    } as const;
    const releaseRead = createDeferred<{
      status: "available";
      snapshot: typeof snapshot;
    }>();
    vi.mocked(fixture.dispatcher.readSnapshot).mockReturnValue(releaseRead.promise);
    const port = fixture.connect({
      id: "tabfolio",
      frameId: 0,
      url: "chrome-extension://tabfolio/floating.html"
    });
    const handshake = {
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "internal-tracer",
      sessionId: "session-response-order"
    } as const;

    port.onMessage.emit(handshake);
    port.onMessage.emit({
      ...handshake,
      requestId: "read-first",
      operation: "read-snapshot",
      input: {}
    });
    port.onMessage.emit({
      ...handshake,
      requestId: "invalid-second",
      operation: "read-snapshot",
      input: {},
      extra: true
    });
    await Promise.resolve();

    expect(port.posted).toEqual([{
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "internal-tracer",
      sessionId: "session-response-order"
    }]);

    releaseRead.resolve({ status: "available", snapshot });
    await vi.waitFor(() => {
      expect(port.posted).toHaveLength(5);
    });

    expect(responseFor(port, "read-first").result).toEqual({
      ok: true,
      value: {
        status: "available",
        snapshotTransfer: { snapshotId: "snapshot-1" }
      }
    });
    await expectPostedTransferSnapshot(port, "session-response-order", "snapshot-1", snapshot);
    expect(port.posted[port.posted.length - 1]).toEqual({ ok: false, code: "invalid-envelope" });
    expect(fixture.dispatcher.readSnapshot).toHaveBeenCalledOnce();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
  });

  it("publishes state-free invalidation hints only while the authorized session is connected", () => {
    const fixture = createServerFixture();
    const port = fixture.connect({
      id: "tabfolio",
      frameId: 0,
      url: "chrome-extension://tabfolio/floating.html"
    });
    const handshake = {
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "internal-tracer",
      sessionId: "session-invalidation"
    } as const;

    port.onMessage.emit(handshake);
    fixture.invalidation.emit(undefined);

    expect(port.posted).toEqual([
      {
        kind: "handshake-ready",
        channel: BACKGROUND_BOOKMARK_CHANNEL,
        protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
        clientBuild: "internal-tracer",
        sessionId: "session-invalidation"
      },
      {
        kind: "snapshot-invalidated",
        channel: BACKGROUND_BOOKMARK_CHANNEL,
        protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
        sessionId: "session-invalidation"
      }
    ]);

    port.disconnect();
    fixture.invalidation.emit(undefined);

    expect(port.posted).toHaveLength(2);
    expect(fixture.dispatcher.readSnapshot).not.toHaveBeenCalled();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
  });

  it("rejects a session request-id replay without dispatching the replayed move", async () => {
    const fixture = createServerFixture();
    const snapshot = {
      roots: [],
      categoryHomeIdentity: {
        status: "unsupported-platform",
        code: "platform-signature-mismatch"
      }
    } as const;
    vi.mocked(fixture.dispatcher.readSnapshot).mockResolvedValue({
      status: "available",
      snapshot
    });
    const port = fixture.connect({
      id: "tabfolio",
      frameId: 0,
      url: "chrome-extension://tabfolio/floating.html"
    });
    const handshake = {
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "internal-tracer",
      sessionId: "session-replay"
    } as const;

    port.onMessage.emit(handshake);
    port.onMessage.emit({
      ...handshake,
      requestId: "request-once",
      operation: "read-snapshot",
      input: {}
    });
    port.onMessage.emit({
      ...handshake,
      requestId: "request-once",
      operation: "move-bookmark",
      input: {
        bookmarkId: "bookmark-1",
        destination: {
          type: "category-folder",
          folderId: "category-2"
        }
      }
    });
    await vi.waitFor(() => {
      expect(port.posted).toHaveLength(5);
    });

    expect(responseFor(port, "request-once").result).toEqual({
      ok: true,
      value: {
        status: "available",
        snapshotTransfer: { snapshotId: "snapshot-1" }
      }
    });
    await expectPostedTransferSnapshot(port, "session-replay", "snapshot-1", snapshot);
    expect(port.posted[port.posted.length - 1]).toEqual({ ok: false, code: "request-replayed" });
    expect(fixture.dispatcher.readSnapshot).toHaveBeenCalledOnce();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
  });

  it("closes a poisoned connection without leaking an unexpected Dispatcher error", async () => {
    const fixture = createServerFixture();
    vi.mocked(fixture.dispatcher.readSnapshot).mockRejectedValue(
      new Error("private native diagnostic")
    );
    const port = fixture.connect({
      id: "tabfolio",
      frameId: 0,
      url: "chrome-extension://tabfolio/floating.html"
    });
    const handshake = {
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "internal-tracer",
      sessionId: "session-dispatcher-failure"
    } as const;

    port.onMessage.emit(handshake);
    port.onMessage.emit({
      ...handshake,
      requestId: "failed-read",
      operation: "read-snapshot",
      input: {}
    });
    await vi.waitFor(() => {
      expect(port.disconnectCount).toBe(1);
    });

    port.onMessage.emit({
      ...handshake,
      requestId: "must-not-run",
      operation: "move-bookmark",
      input: {
        bookmarkId: "bookmark-1",
        destination: {
          type: "category-folder",
          folderId: "category-2"
        }
      }
    });
    await Promise.resolve();

    expect(port.posted).toEqual([{
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "internal-tracer",
      sessionId: "session-dispatcher-failure"
    }]);
    expect(JSON.stringify(port.posted)).not.toContain("private native diagnostic");
    expect(fixture.dispatcher.readSnapshot).toHaveBeenCalledOnce();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
  });

  it("drops a pre-handshake disconnect before late messages can enter the Dispatcher", async () => {
    const fixture = createServerFixture();
    const port = fixture.connect(authorizedSender());
    const sessionId = "session-pre-handshake-disconnect";

    port.disconnect();
    port.onMessage.emit(handshake(sessionId));
    port.onMessage.emit(readRequest(sessionId, "late-read"));
    await Promise.resolve();
    await Promise.resolve();

    expect(port.posted).toEqual([]);
    expect(fixture.dispatcher.readSnapshot).not.toHaveBeenCalled();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
  });

  it("disposes pending and active sessions before later messages or invalidations can publish", async () => {
    const fixture = createServerFixture();
    const pending = fixture.connect(authorizedSender());
    const active = fixture.connect(authorizedSender());
    const pendingSession = "session-pending-dispose";
    const activeSession = "session-active-dispose";
    active.onMessage.emit(handshake(activeSession));

    fixture.server.dispose();
    pending.onMessage.emit(handshake(pendingSession));
    pending.onMessage.emit(readRequest(pendingSession, "late-pending-read"));
    active.onMessage.emit(moveRequest(activeSession, "late-active-move"));
    fixture.invalidation.emit(undefined);
    await Promise.resolve();
    await Promise.resolve();

    expect(pending.posted).toEqual([]);
    expect(active.posted).toEqual([{
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "internal-tracer",
      sessionId: activeSession
    }]);
    expect({ pending: pending.disconnectCount, active: active.disconnectCount }).toEqual({
      pending: 1,
      active: 1
    });
    expect(fixture.dispatcher.readSnapshot).not.toHaveBeenCalled();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
  });

  it("terminates a pre-handshake boundary when sending the rejection fails", async () => {
    const fixture = createServerFixture();
    const port = fixture.connect(authorizedSender());
    const sessionId = "session-handshake-boundary-post-fails";
    port.failPostAt(1, new Error("Port post failed"));

    port.onMessage.emit({
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR + 1,
      clientBuild: "internal-tracer",
      sessionId
    });
    port.onMessage.emit(handshake(sessionId));
    port.onMessage.emit(readRequest(sessionId, "late-read"));
    await Promise.resolve();
    await Promise.resolve();

    expect({
      postAttempts: port.postAttempts(),
      posts: port.posted.length,
      disconnects: port.disconnectCount
    }).toEqual({ postAttempts: 1, posts: 0, disconnects: 1 });
    expect(fixture.dispatcher.readSnapshot).not.toHaveBeenCalled();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
  });

  it("terminates an active session when the handshake-ready post fails", async () => {
    const fixture = createServerFixture();
    const port = fixture.connect(authorizedSender());
    const sessionId = "session-ready-post-fails";
    port.failPostAt(1, new Error("Port post failed"));

    port.onMessage.emit(handshake(sessionId));
    port.onMessage.emit(readRequest(sessionId, "late-read"));
    fixture.invalidation.emit(undefined);
    await Promise.resolve();
    await Promise.resolve();

    expect({
      postAttempts: port.postAttempts(),
      posts: port.posted.length,
      disconnects: port.disconnectCount
    }).toEqual({ postAttempts: 1, posts: 0, disconnects: 1 });
    expect(fixture.dispatcher.readSnapshot).not.toHaveBeenCalled();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
  });

  it("terminates an active session when a queued boundary response cannot be posted", async () => {
    const fixture = createServerFixture();
    const port = fixture.connect(authorizedSender());
    const sessionId = "session-boundary-response-post-fails";
    port.onMessage.emit(handshake(sessionId));
    port.failPostAt(2, new Error("Port post failed"));

    port.onMessage.emit({
      ...readRequest(sessionId, "invalid-read"),
      extra: true
    });
    port.onMessage.emit(moveRequest(sessionId, "late-move"));
    fixture.invalidation.emit(undefined);
    await Promise.resolve();
    await Promise.resolve();

    expect(port.posted).toEqual([{
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "internal-tracer",
      sessionId
    }]);
    expect({
      postAttempts: port.postAttempts(),
      disconnects: port.disconnectCount
    }).toEqual({ postAttempts: 2, disconnects: 1 });
    expect(fixture.dispatcher.readSnapshot).not.toHaveBeenCalled();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
  });

  it("removes runtime listeners when a session disconnects", () => {
    const fixture = createServerFixture();
    const port = fixture.connect(authorizedSender());
    const sessionId = "session-listener-cleanup";
    port.onMessage.emit(handshake(sessionId));

    port.disconnect();
    port.onMessage.emit(readRequest(sessionId, "late-read"));
    fixture.invalidation.emit(undefined);

    expect(port.messageListenerCount()).toBe(0);
    expect(port.disconnectListenerCount()).toBe(0);
    expect(port.posted).toEqual([{
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "internal-tracer",
      sessionId
    }]);
    expect(fixture.dispatcher.readSnapshot).not.toHaveBeenCalled();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
  });
});


  it("serves the Originating Page Context view without touching bookmark native state", async () => {
    const contextView = {
      status: "available",
      contextId: "context-1",
      title: "Example",
      domain: "example.com"
    } as const;
    const originatingPageContext = {
      read: vi.fn(async () => contextView),
      resolveSave: vi.fn()
    };
    const fixture = createServerFixture({ originatingPageContext });
    const port = fixture.connect(authorizedSender());

    port.onMessage.emit(handshake("session-1"));
    port.onMessage.emit({
      ...handshake("session-1"),
      requestId: "request-context",
      operation: "read-originating-page-context",
      input: {}
    });
    await flushAsync();

    expect(responseFor(port, "request-context").result).toEqual({ ok: true, value: contextView });
    expect(originatingPageContext.read).toHaveBeenCalledTimes(1);
    expect(fixture.dispatcher.readSnapshot).not.toHaveBeenCalled();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
  });

  it("rejects a stale Originating Page Context before Snapshot preflight or native dispatch", async () => {
    const originatingPageContext = {
      read: vi.fn(),
      resolveSave: vi.fn(async () => ({ ok: false, code: "source-tab-changed" } as const))
    };
    const fixture = createServerFixture({ originatingPageContext });
    const port = fixture.connect(authorizedSender());

    port.onMessage.emit(handshake("session-1"));
    port.onMessage.emit(saveOriginatingPageRequest("session-1", "request-save"));
    await flushAsync();

    expect(responseFor(port, "request-save").result).toEqual({ ok: false, code: "source-tab-changed" });
    expect(originatingPageContext.resolveSave).toHaveBeenCalledWith({
      type: "save-originating-page",
      contextId: "context-1",
      destination: { type: "category-folder", folderId: "category-2" }
    });
    expect(fixture.dispatcher.readSnapshot).not.toHaveBeenCalled();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
  });

  it("dispatches only the validated immutable save intent after Originating Page Context acceptance", async () => {
    const snapshot = {
      roots: [],
      categoryHomeIdentity: {
        status: "unsupported-platform",
        code: "platform-signature-mismatch"
      }
    } as const;
    const saveOperation = {
      type: "save-bookmark",
      title: "Current Browser Title",
      url: "https://example.com/article",
      destination: { type: "category-folder", folderId: "category-2" }
    } as const;
    let sourceChanged = false;
    const originatingPageContext = {
      read: vi.fn(),
      resolveSave: vi.fn(async () => sourceChanged
        ? { ok: false, code: "source-tab-changed" } as const
        : { ok: true, operation: saveOperation } as const)
    };
    const fixture = createServerFixture({ originatingPageContext });
    vi.mocked(fixture.dispatcher.readSnapshot).mockResolvedValue({ status: "available", snapshot });
    vi.mocked(fixture.dispatcher.dispatch).mockResolvedValue({
      status: "completed",
      report: {
        operation: "save-bookmark",
        items: [{ inputIndex: 0, status: "applied", code: "bookmark-created", nativeId: "native-1" }]
      },
      snapshot
    });
    const port = fixture.connect(authorizedSender());

    port.onMessage.emit(handshake("session-1"));
    port.onMessage.emit(saveOriginatingPageRequest("session-1", "request-save"));
    await waitForResponse(port, "request-save");

    expect(fixture.dispatcher.dispatch).toHaveBeenCalledWith(saveOperation);
    const response = responseFor(port, "request-save");
    expect(response.result).toMatchObject({
      ok: true,
      value: {
        status: "completed",
        report: { operation: "save-bookmark" },
        snapshotTransfer: { snapshotId: "snapshot-1" }
      }
    });
    expect(response.result.value).not.toHaveProperty("title");
    expect(response.result.value).not.toHaveProperty("url");
  });

  it("keeps an accepted Originating Page save immutable even if the source changes before dispatch", async () => {
    const snapshot = {
      roots: [],
      categoryHomeIdentity: {
        status: "unsupported-platform",
        code: "platform-signature-mismatch"
      }
    } as const;
    const saveOperation = {
      type: "save-bookmark",
      title: "Accepted Browser Title",
      url: "https://example.com/accepted",
      destination: { type: "category-folder", folderId: "category-2" }
    } as const;
    const preflight = createDeferred<{ status: "available"; snapshot: typeof snapshot }>();
    let sourceChanged = false;
    const originatingPageContext = {
      read: vi.fn(),
      resolveSave: vi.fn(async () => sourceChanged
        ? { ok: false, code: "source-tab-changed" } as const
        : { ok: true, operation: saveOperation } as const)
    };
    const fixture = createServerFixture({ originatingPageContext });
    vi.mocked(fixture.dispatcher.readSnapshot).mockReturnValue(preflight.promise);
    vi.mocked(fixture.dispatcher.dispatch).mockResolvedValue({
      status: "completed",
      report: {
        operation: "save-bookmark",
        items: [{ inputIndex: 0, status: "applied", code: "bookmark-created", nativeId: "native-1" }]
      },
      snapshot
    });
    const port = fixture.connect(authorizedSender());

    port.onMessage.emit(handshake("session-immutable-save"));
    port.onMessage.emit(saveOriginatingPageRequest("session-immutable-save", "request-save"));
    await vi.waitFor(() => {
      expect(originatingPageContext.resolveSave).toHaveBeenCalledOnce();
    });
    sourceChanged = true;
    preflight.resolve({ status: "available", snapshot });
    await waitForResponse(port, "request-save");

    expect(originatingPageContext.resolveSave).toHaveBeenCalledOnce();
    expect(fixture.dispatcher.dispatch).toHaveBeenCalledWith(saveOperation);
  });

  it("maps explicit Web Suggestion saves to canonical save-bookmark dispatch without Originating Page Context", async () => {
    const snapshot = {
      roots: [],
      categoryHomeIdentity: {
        status: "unsupported-platform",
        code: "platform-signature-mismatch"
      }
    } as const;
    const originatingPageContext = {
      read: vi.fn(),
      resolveSave: vi.fn()
    };
    const fixture = createServerFixture({ originatingPageContext });
    vi.mocked(fixture.dispatcher.readSnapshot).mockResolvedValue({ status: "available", snapshot });
    vi.mocked(fixture.dispatcher.dispatch).mockResolvedValue({
      status: "completed",
      report: {
        operation: "save-bookmark",
        items: [{ inputIndex: 0, status: "applied", code: "bookmark-created", nativeId: "native-1" }]
      },
      snapshot
    });
    const port = fixture.connect(authorizedSender());

    port.onMessage.emit(handshake("session-web-suggestion"));
    port.onMessage.emit({
      ...handshake("session-web-suggestion"),
      requestId: "request-web-suggestion-save",
      operation: "save-web-suggestion",
      input: {
        title: "External Guide",
        url: "https://web.example/guide",
        destination: { type: "category-folder", folderId: "category-2" }
      }
    });
    await waitForResponse(port, "request-web-suggestion-save");

    expect(originatingPageContext.resolveSave).not.toHaveBeenCalled();
    expect(fixture.dispatcher.dispatch).toHaveBeenCalledWith({
      type: "save-bookmark",
      title: "External Guide",
      url: "https://web.example/guide",
      destination: { type: "category-folder", folderId: "category-2" }
    });
    expect(responseFor(port, "request-web-suggestion-save").result).toMatchObject({
      ok: true,
      value: {
        status: "completed",
        report: { operation: "save-bookmark" },
        snapshotTransfer: { snapshotId: "snapshot-1" }
      }
    });
  });
function supportBundleFixture(): SupportBundlePrepareResult {
  const json = JSON.stringify({
    kind: "tabfolio-support-bundle",
    generatedBy: "explicit-extension-origin-command",
    diagnostics: { events: [] },
    attachments: [],
    network: { generation: false, download: false }
  }, null, 2);
  return {
    status: "available",
    label: "TabFolio Support Bundle",
    filename: "tabfolio-support-bundle.json",
    mimeType: "application/json;charset=utf-8",
    previewJson: json,
    downloadJson: json,
    exactPreview: true,
    hiddenAttachments: false,
    network: { generation: false, download: false },
    eventCount: 0,
    byteLength: new TextEncoder().encode(json).length
  };
}
function responseFor(
  port: MemoryRuntimePort,
  requestId: string
): Record<string, any> {
  const response = port.posted.find((message) => {
    return typeof message === "object"
      && message !== null
      && (message as { kind?: unknown }).kind === "response"
      && (message as { requestId?: unknown }).requestId === requestId;
  });
  expect(response).toBeDefined();
  return response as Record<string, any>;
}

async function expectPostedTransferSnapshot(
  port: MemoryRuntimePort,
  sessionId: string,
  snapshotId: string,
  snapshot: unknown
): Promise<void> {
  const header = port.posted.find((message) => {
    return typeof message === "object"
      && message !== null
      && (message as { kind?: unknown }).kind === "snapshot-transfer-header"
      && (message as { snapshotId?: unknown }).snapshotId === snapshotId;
  });
  const frames = port.posted.filter((message) => {
    return typeof message === "object"
      && message !== null
      && (message as { kind?: unknown }).kind === "snapshot-transfer-frame"
      && (message as { snapshotId?: unknown }).snapshotId === snapshotId;
  });
  expect(header).toBeDefined();
  const assembled = await assembleBackgroundBookmarkSnapshotTransfer({
    header,
    frames,
    sessionId
  });
  expect(assembled).toMatchObject({ ok: true, snapshot });
}

function authorizedSender(): AuthorizedRuntimeConnection {
  return {
    id: "tabfolio",
    frameId: 0,
    url: "chrome-extension://tabfolio/floating.html"
  };
}

function handshake(sessionId: string) {
  return {
    channel: BACKGROUND_BOOKMARK_CHANNEL,
    protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
    clientBuild: "internal-tracer",
    sessionId
  } as const;
}

function readRequest(sessionId: string, requestId: string) {
  return {
    ...handshake(sessionId),
    requestId,
    operation: "read-snapshot",
    input: {}
  } as const;
}


async function flushAsync(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

async function waitForResponse(port: MemoryRuntimePort, requestId: string): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (port.posted.some((message) => {
      return typeof message === "object"
        && message !== null
        && (message as { kind?: unknown }).kind === "response"
        && (message as { requestId?: unknown }).requestId === requestId;
    })) return;
    await flushAsync();
  }
}

function saveOriginatingPageRequest(sessionId: string, requestId: string) {
  return {
    ...handshake(sessionId),
    requestId,
    operation: "save-originating-page",
    input: {
      contextId: "context-1",
      destination: {
        type: "category-folder",
        folderId: "category-2"
      }
    }
  } as const;
}

function moveRequest(sessionId: string, requestId: string) {
  return {
    ...handshake(sessionId),
    requestId,
    operation: "move-bookmark",
    input: {
      bookmarkId: "bookmark-1",
      destination: {
        type: "category-folder",
        folderId: "category-2"
      }
    }
  } as const;
}

function createServerFixture(input: Readonly<{
  snapshotTransferLimits?: Readonly<{ maxSnapshotNodes?: number }>;
  originatingPageContext?: Parameters<typeof installAuthorizedRuntimePortServer>[0]["originatingPageContext"];
  storage?: Parameters<typeof installAuthorizedRuntimePortServer>[0]["storage"];
  providerConfiguration?: Parameters<typeof installAuthorizedRuntimePortServer>[0]["providerConfiguration"];
  providerBookmarkSearch?: Parameters<typeof installAuthorizedRuntimePortServer>[0]["providerBookmarkSearch"];
  supportDiagnostics?: Parameters<typeof installAuthorizedRuntimePortServer>[0]["supportDiagnostics"];
}> = {}) {
  const connections: Array<(port: AuthorizedRuntimePort) => void> = [];
  const runtime: AuthorizedRuntimePortServerRuntime = {
    id: "tabfolio",
    getURL(path) {
      return `chrome-extension://tabfolio/${path}`;
    },
    onConnect: {
      addListener(listener) {
        connections.push(listener);
      },
      removeListener(listener) {
        const index = connections.indexOf(listener);
        if (index >= 0) connections.splice(index, 1);
      }
    }
  };
  const dispatcher = {
    readSnapshot: vi.fn(),
    dispatch: vi.fn()
  } as unknown as BookmarkOperationDispatcher;
  const invalidation = createManualInvalidation<void>();
  let snapshotSequence = 0;
  const server = installAuthorizedRuntimePortServer({
    runtime,
    dispatcher,
    invalidation,
    nextSnapshotId: () => `snapshot-${++snapshotSequence}`,
    snapshotTransferLimits: input.snapshotTransferLimits,
    originatingPageContext: input.originatingPageContext,
    storage: input.storage,
    providerConfiguration: input.providerConfiguration,
    providerBookmarkSearch: input.providerBookmarkSearch,
    supportDiagnostics: input.supportDiagnostics
  });

  return {
    server,
    dispatcher,
    invalidation,
    supportDiagnostics: input.supportDiagnostics,
    connect(sender: AuthorizedRuntimeConnection): MemoryRuntimePort {
      const port = new MemoryRuntimePort(sender);
      for (const listener of connections) listener(port);
      return port;
    }
  };
}

class MemoryRuntimePort implements AuthorizedRuntimePort {
  readonly name = BACKGROUND_BOOKMARK_PORT_NAME;
  readonly posted: unknown[] = [];
  readonly onMessage = new MemoryRuntimeEvent<[unknown]>();
  readonly onDisconnect = new MemoryRuntimeEvent<[]>();
  disconnectCount = 0;
  private postAttemptCount = 0;
  private readonly postFailures = new Map<number, Error>();

  constructor(readonly sender: AuthorizedRuntimeConnection) {}

  postMessage(message: unknown): void {
    this.postAttemptCount += 1;
    const failure = this.postFailures.get(this.postAttemptCount);
    if (failure) throw failure;
    this.posted.push(message);
  }

  disconnect(): void {
    this.disconnectCount += 1;
    this.onDisconnect.emit();
  }

  failPostAt(attempt: number, error: Error): void {
    this.postFailures.set(attempt, error);
  }

  postAttempts(): number { return this.postAttemptCount; }
  messageListenerCount(): number { return this.onMessage.listenerCount(); }
  disconnectListenerCount(): number { return this.onDisconnect.listenerCount(); }
}

class MemoryRuntimeEvent<TArgs extends unknown[]> {
  private readonly listeners: Array<(...args: TArgs) => void> = [];

  addListener(listener: (...args: TArgs) => void): void {
    this.listeners.push(listener);
  }

  removeListener(listener: (...args: TArgs) => void): void {
    const index = this.listeners.indexOf(listener);
    if (index >= 0) this.listeners.splice(index, 1);
  }

  listenerCount(): number {
    return this.listeners.length;
  }

  emit(...args: TArgs): void {
    for (const listener of [...this.listeners]) listener(...args);
  }
}
