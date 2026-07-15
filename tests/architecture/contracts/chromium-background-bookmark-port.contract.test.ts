import { describe, expect, it } from "vitest";
import {
  createChromiumBackgroundBookmarkPort
} from "../../../src/extension/backgroundBookmarkPort";
import {
  BACKGROUND_BOOKMARK_CHANNEL,
  BACKGROUND_BOOKMARK_PORT_NAME,
  BACKGROUND_BOOKMARK_PROTOCOL_MAJOR
} from "../../../src/extension/backgroundBookmarkProtocol";
import type { PlatformTreeProjection } from "../../../src/bookmarks/categoryHomeLocator";
import type {
  BackgroundBookmarkOperation,
  WriteThroughOutcome
} from "../../../src/background/bookmarkOperationDispatcher";
import { RuntimePortFailure } from "../../../src/extension/runtimeMessaging";
import {
  assembleBackgroundBookmarkSnapshotTransferBundle,
  backgroundBookmarkSnapshotTransferBundle,
  encodeBackgroundBookmarkSnapshotTransfer,
  type BackgroundBookmarkSnapshotTransferBundle
} from "../../../src/extension/backgroundBookmarkSnapshotTransfer";

describe("Chromium Background Bookmark Port", () => {
  it("connects by name, waits for handshake ready, and correlates one Snapshot read", async () => {
    const runtime = createMemoryChromiumRuntime();
    const snapshot = emptySnapshot();
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-1",
      nextRequestId: () => "request-1"
    });

    const read = port.read();

    expect(runtime.connectNames()).toEqual([BACKGROUND_BOOKMARK_PORT_NAME]);
    expect(runtime.posted()).toEqual([{
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-1"
    }]);

    runtime.receive({
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-1"
    });
    await Promise.resolve();

    expect(runtime.posted()).toEqual([
      expect.anything(),
      {
        channel: BACKGROUND_BOOKMARK_CHANNEL,
        protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
        clientBuild: "test-build",
        sessionId: "session-1",
        requestId: "request-1",
        operation: "read-snapshot",
        input: {}
      }
    ]);

    await receiveSnapshotTransfer(runtime, {
      sessionId: "session-1",
      requestId: "request-1",
      snapshotId: "snapshot-read",
      value: { status: "available" },
      snapshot
    });

    await expectTransferSnapshot(await read, snapshot);
  });


  it("decodes the redacted storage capability view through the strict Port", async () => {
    const runtime = createMemoryChromiumRuntime();
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-storage",
      nextRequestId: () => "request-storage"
    });
    runtime.receive({
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-storage"
    });

    const capabilities = port.readStorageCapabilities?.();
    await Promise.resolve();

    expect(runtime.posted()[1]).toEqual({
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-storage",
      requestId: "request-storage",
      operation: "read-storage-capabilities",
      input: {}
    });
    runtime.receive({
      kind: "response",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      sessionId: "session-storage",
      requestId: "request-storage",
      result: {
        ok: true,
        value: {
          preferences: { status: "available", revision: 3 },
          categoryMetadata: { status: "corrupt", resetRequired: true, enrichment: "unavailable" },
          migrationLedger: { status: "available", revision: 2 }
        }
      }
    });

    await expect(capabilities).resolves.toEqual({
      preferences: { status: "available", revision: 3 },
      categoryMetadata: { status: "corrupt", resetRequired: true, enrichment: "unavailable" },
      migrationLedger: { status: "available", revision: 2 }
    });
  });

  it("correlates out-of-order read and move responses by unique request id", async () => {
    const runtime = createMemoryChromiumRuntime();
    const snapshot = emptySnapshot();
    const requestIds = ["request-read", "request-move"];
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-1",
      nextRequestId: () => requestIds.shift() ?? "unexpected-request"
    });
    runtime.receive({
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-1"
    });
    const operation: BackgroundBookmarkOperation = {
      type: "move-bookmark",
      bookmarkId: "bookmark-1",
      destination: { type: "category-folder", folderId: "category-2" }
    };
    const outcome: WriteThroughOutcome = {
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
    };

    const read = port.read();
    const write = port.execute(operation);
    await Promise.resolve();

    expect(runtime.posted().slice(1)).toEqual([
      {
        channel: BACKGROUND_BOOKMARK_CHANNEL,
        protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
        clientBuild: "test-build",
        sessionId: "session-1",
        requestId: "request-read",
        operation: "read-snapshot",
        input: {}
      },
      {
        channel: BACKGROUND_BOOKMARK_CHANNEL,
        protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
        clientBuild: "test-build",
        sessionId: "session-1",
        requestId: "request-move",
        operation: "move-bookmark",
        input: {
          bookmarkId: "bookmark-1",
          destination: { type: "category-folder", folderId: "category-2" }
        }
      }
    ]);

    const { snapshot: _snapshot, ...wireOutcome } = outcome;
    await receiveSnapshotTransfer(runtime, {
      sessionId: "session-1",
      requestId: "request-move",
      snapshotId: "snapshot-move",
      value: wireOutcome,
      snapshot
    });
    await receiveSnapshotTransfer(runtime, {
      sessionId: "session-1",
      requestId: "request-read",
      snapshotId: "snapshot-read",
      value: { status: "available" },
      snapshot
    });

    const writeResult = await write;
    const { transfer: writeTransfer, ...writeValue } = writeResult;
    expect(writeValue).toEqual(wireOutcome);
    await expectTransferSnapshot(writeTransfer, snapshot);
    await expectTransferSnapshot(await read, snapshot);
  });

  it("posts Classification Preview apply through the strict Port and decodes its write-through report", async () => {
    const runtime = createMemoryChromiumRuntime();
    const snapshot = emptySnapshot();
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-classify",
      nextRequestId: () => "request-classify"
    });
    runtime.receive({
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-classify"
    });

    const write = port.execute({
      type: "apply-classification-preview",
      items: [{ bookmarkId: "bookmark-1", destination: { type: "category-folder", folderId: "category-2" } }]
    });
    await Promise.resolve();

    expect(runtime.posted()[1]).toEqual({
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-classify",
      requestId: "request-classify",
      operation: "apply-classification-preview",
      input: {
        items: [{ bookmarkId: "bookmark-1", destination: { type: "category-folder", folderId: "category-2" } }]
      }
    });

    await receiveSnapshotTransfer(runtime, {
      sessionId: "session-classify",
      requestId: "request-classify",
      snapshotId: "snapshot-classify",
      value: {
        status: "completed",
        report: {
          operation: "apply-classification-preview",
          items: [{ inputIndex: 0, status: "applied", code: "bookmark-moved", nativeId: "bookmark-1" }]
        }
      },
      snapshot
    });

    const result = await write;
    expect(result.report.operation).toBe("apply-classification-preview");
    expect(result.report.items[0]).toMatchObject({ status: "applied", code: "bookmark-moved" });
    await expectTransferSnapshot(result.transfer, snapshot);
  });
  it("posts Web Suggestion saves as the dedicated runtime operation", async () => {
    const runtime = createMemoryChromiumRuntime();
    const snapshot = emptySnapshot();
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-web-suggestion",
      nextRequestId: () => "request-web-suggestion-save"
    });
    runtime.receive({
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-web-suggestion"
    });
    const operation = {
      type: "save-web-suggestion",
      title: "External Guide",
      url: "https://web.example/guide",
      destination: { type: "category-folder", folderId: "category-2" }
    } as const;
    const outcome: WriteThroughOutcome = {
      status: "completed",
      report: {
        operation: "save-bookmark",
        items: [{ inputIndex: 0, status: "applied", code: "bookmark-created", nativeId: "native-1" }]
      },
      snapshot
    };

    const write = port.execute(operation);
    await Promise.resolve();

    expect(runtime.posted()[1]).toEqual({
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-web-suggestion",
      requestId: "request-web-suggestion-save",
      operation: "save-web-suggestion",
      input: {
        title: "External Guide",
        url: "https://web.example/guide",
        destination: { type: "category-folder", folderId: "category-2" }
      }
    });

    const { snapshot: _snapshot, ...wireOutcome } = outcome;
    await receiveSnapshotTransfer(runtime, {
      sessionId: "session-web-suggestion",
      requestId: "request-web-suggestion-save",
      snapshotId: "snapshot-web-suggestion-save",
      value: wireOutcome,
      snapshot
    });
    const writeResult = await write;
    const { transfer, ...value } = writeResult;
    expect(value).toEqual(wireOutcome);
    await expectTransferSnapshot(transfer, snapshot);
  });
  it("closes an incompatible handshake and rejects ready waiters with one typed failure", async () => {
    const runtime = createMemoryChromiumRuntime();
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-1",
      nextRequestId: () => "request-never-posted"
    });
    const readFailure = port.read().catch((error: unknown) => error);

    runtime.receive({ ok: false, code: "protocol-incompatible" });
    await Promise.resolve();

    expect(runtime.disconnectCalls()).toBe(1);
    await expect(readFailure).resolves.toEqual(expect.objectContaining({
      name: "RuntimePortFailure",
      kind: "runtime-port-failure",
      code: "protocol-incompatible"
    } satisfies Partial<RuntimePortFailure>));
    expect(runtime.posted()).toHaveLength(1);
  });

  it("publishes current-session invalidation as a state-free hint", () => {
    const runtime = createMemoryChromiumRuntime();
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-1"
    });
    runtime.receive({
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-1"
    });
    const argumentCounts: number[] = [];
    const unsubscribe = port.subscribeInvalidation((...hints: unknown[]) => {
      argumentCounts.push(hints.length);
    });

    runtime.receive({
      kind: "snapshot-invalidated",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      sessionId: "session-1"
    });
    unsubscribe();
    runtime.receive({
      kind: "snapshot-invalidated",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      sessionId: "session-1"
    });

    expect(argumentCounts).toEqual([0]);
  });

  it("keeps native read unavailability as an operation failure without disconnecting", async () => {
    const runtime = createMemoryChromiumRuntime();
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-1",
      nextRequestId: () => "request-read"
    });
    runtime.receive({
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-1"
    });
    const readFailure = port.read().catch((error: unknown) => error);
    await Promise.resolve();

    runtime.receive({
      kind: "response",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      sessionId: "session-1",
      requestId: "request-read",
      result: {
        ok: true,
        value: {
          status: "unavailable",
          code: "native-read-failed",
          diagnostic: "native tree unavailable"
        }
      }
    });

    await expect(readFailure).resolves.toMatchObject({
      name: "RuntimeOperationFailure",
      kind: "runtime-operation-failure",
      code: "native-read-failed"
    });
    expect(runtime.disconnectCalls()).toBe(0);
  });

  it.each([
    {
      name: "a malformed correlated payload",
      message: {
        kind: "response",
        channel: BACKGROUND_BOOKMARK_CHANNEL,
        protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
        sessionId: "session-1",
        requestId: "request-read",
        result: {
          ok: true,
          value: { status: "available" }
        }
      }
    },
    {
      name: "a structurally malformed nested Snapshot",
      message: {
        kind: "response",
        channel: BACKGROUND_BOOKMARK_CHANNEL,
        protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
        sessionId: "session-1",
        requestId: "request-read",
        result: {
          ok: true,
          value: {
            status: "available",
            snapshot: {
              roots: [],
              categoryHomeIdentity: {
                status: "unsupported-platform",
                code: "platform-signature-mismatch",
                extra: true
              }
            }
          }
        }
      }
    },
    {
      name: "an uncorrelated direct boundary failure",
      message: { ok: false, code: "invalid-envelope" }
    }
  ])("terminates once for $name instead of leaving a request pending", async ({ message }) => {
    const runtime = createMemoryChromiumRuntime();
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-1",
      nextRequestId: () => "request-read"
    });
    runtime.receive({
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-1"
    });
    const disconnectFailures: RuntimePortFailure[] = [];
    port.subscribeDisconnect((failure) => disconnectFailures.push(failure));
    const readFailure = port.read().catch((error: unknown) => error);
    await Promise.resolve();

    runtime.receive(message);
    runtime.disconnect();
    await Promise.resolve();

    expect(runtime.disconnectCalls()).toBe(1);
    await expect(readFailure).resolves.toMatchObject({
      name: "RuntimePortFailure",
      kind: "runtime-port-failure",
      code: "invalid-response"
    });
    expect(disconnectFailures).toEqual([
      expect.objectContaining({ code: "invalid-response" })
    ]);
  });

  it("terminates instead of accepting a malformed move Outcome item", async () => {
    const runtime = createMemoryChromiumRuntime();
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-1",
      nextRequestId: () => "request-move"
    });
    runtime.receive({
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-1"
    });
    const operation: BackgroundBookmarkOperation = {
      type: "move-bookmark",
      bookmarkId: "bookmark-1",
      destination: { type: "category-folder", folderId: "category-2" }
    };
    const writeFailure = port.execute(operation).catch((error: unknown) => error);
    await Promise.resolve();

    runtime.receive({
      kind: "response",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      sessionId: "session-1",
      requestId: "request-move",
      result: {
        ok: true,
        value: {
          status: "completed",
          report: {
            operation: "move-bookmark",
            items: [{
              inputIndex: 0,
              status: "applied",
              code: "bookmark-moved",
              nativeId: "bookmark-1",
              extra: true
            }]
          },
          snapshot: emptySnapshot()
        }
      }
    });
    runtime.disconnect();

    await expect(writeFailure).resolves.toMatchObject({
      kind: "runtime-port-failure",
      code: "invalid-response"
    });
    expect(runtime.disconnectCalls()).toBe(1);
  });

  it("terminates instead of accepting plan-snapshot-unavailable with a Snapshot", async () => {
    const runtime = createMemoryChromiumRuntime();
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-1",
      nextRequestId: () => "request-move"
    });
    runtime.receive({
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-1"
    });
    const operation: BackgroundBookmarkOperation = {
      type: "move-bookmark",
      bookmarkId: "bookmark-1",
      destination: { type: "category-folder", folderId: "category-2" }
    };
    const writeFailure = port.execute(operation).catch((error: unknown) => error);
    await Promise.resolve();

    runtime.receive({
      kind: "response",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      sessionId: "session-1",
      requestId: "request-move",
      result: {
        ok: true,
        value: {
          status: "rejected",
          code: "plan-snapshot-unavailable",
          report: {
            operation: "move-bookmark",
            items: []
          },
          snapshot: emptySnapshot()
        }
      }
    });
    runtime.disconnect();

    await expect(writeFailure).resolves.toMatchObject({
      kind: "runtime-port-failure",
      code: "invalid-response"
    });
    expect(runtime.disconnectCalls()).toBe(1);
  });

  it("terminates before posting when the request-id source repeats", async () => {
    const runtime = createMemoryChromiumRuntime();
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-1",
      nextRequestId: () => "duplicate-request"
    });
    runtime.receive({
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-1"
    });
    const firstFailure = port.read().catch((error: unknown) => error);
    await Promise.resolve();
    const secondFailure = port.read().catch((error: unknown) => error);
    await Promise.resolve();

    expect({ posted: runtime.posted().length, disconnects: runtime.disconnectCalls() }).toEqual({
      posted: 2,
      disconnects: 1
    });
    await expect(firstFailure).resolves.toMatchObject({
      kind: "runtime-port-failure",
      code: "invalid-response"
    });
    await expect(secondFailure).resolves.toMatchObject({
      kind: "runtime-port-failure",
      code: "invalid-response"
    });
  });

  it("rejects a ready waiter when the extension context disconnects before acceptance", async () => {
    const runtime = createMemoryChromiumRuntime();
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-1",
      nextRequestId: () => "request-never-posted"
    });
    runtime.setLastError("Extension context invalidated.");
    const disconnectFailures: RuntimePortFailure[] = [];
    port.subscribeDisconnect((failure) => disconnectFailures.push(failure));
    const readFailure = port.read().catch((error: unknown) => error);

    runtime.disconnect();

    await expect(readFailure).resolves.toMatchObject({
      kind: "runtime-port-failure",
      code: "extension-context-invalidated"
    });
    expect(disconnectFailures).toEqual([
      expect.objectContaining({ code: "extension-context-invalidated" })
    ]);
    expect({ connects: runtime.connectNames().length, posts: runtime.posted().length }).toEqual({
      connects: 1,
      posts: 1
    });
  });

  it("never replays or reconnects after disconnecting an accepted move", async () => {
    const runtime = createMemoryChromiumRuntime();
    const requestIds = ["request-move", "request-never-posted"];
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-1",
      nextRequestId: () => requestIds.shift() ?? "unexpected-request"
    });
    runtime.receive({
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-1"
    });
    const operation: BackgroundBookmarkOperation = {
      type: "move-bookmark",
      bookmarkId: "bookmark-1",
      destination: { type: "category-folder", folderId: "category-2" }
    };
    const acceptedFailure = port.execute(operation).catch((error: unknown) => error);
    await Promise.resolve();
    expect(runtime.posted()).toHaveLength(2);

    runtime.disconnect();
    runtime.receive({
      kind: "response",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      sessionId: "session-1",
      requestId: "request-move",
      result: { ok: true, value: { status: "completed" } }
    });
    const laterFailure = port.execute(operation).catch((error: unknown) => error);

    await expect(acceptedFailure).resolves.toMatchObject({
      kind: "runtime-port-failure",
      code: "port-disconnected"
    });
    await expect(laterFailure).resolves.toMatchObject({
      kind: "runtime-port-failure",
      code: "port-disconnected"
    });
    expect({ connects: runtime.connectNames().length, posts: runtime.posted().length }).toEqual({
      connects: 1,
      posts: 2
    });
  });

  it("disposes pending and future calls without observing late signals", async () => {
    const runtime = createMemoryChromiumRuntime();
    const requestIds = ["request-move", "request-never-posted"];
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-1",
      nextRequestId: () => requestIds.shift() ?? "unexpected-request"
    });
    runtime.receive({
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-1"
    });
    const observedSignals: string[] = [];
    port.subscribeInvalidation(() => observedSignals.push("invalidation"));
    port.subscribeDisconnect(() => observedSignals.push("disconnect"));
    const operation: BackgroundBookmarkOperation = {
      type: "move-bookmark",
      bookmarkId: "bookmark-1",
      destination: { type: "category-folder", folderId: "category-2" }
    };
    const pendingFailure = port.execute(operation).catch((error: unknown) => error);
    await Promise.resolve();

    port.dispose();
    port.dispose();
    runtime.receive({
      kind: "snapshot-invalidated",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      sessionId: "session-1"
    });
    runtime.disconnect();
    const laterFailure = port.execute(operation).catch((error: unknown) => error);

    await expect(pendingFailure).resolves.toMatchObject({
      kind: "runtime-port-failure",
      code: "runtime-unavailable"
    });
    await expect(laterFailure).resolves.toMatchObject({
      kind: "runtime-port-failure",
      code: "runtime-unavailable"
    });
    expect({
      disconnects: runtime.disconnectCalls(),
      posts: runtime.posted().length,
      observedSignals
    }).toEqual({ disconnects: 1, posts: 2, observedSignals: [] });
  });

  it("rejects operations outside the A08 move boundary before request post", async () => {
    const runtime = createMemoryChromiumRuntime();
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-1",
      nextRequestId: () => "request-never-posted"
    });
    const unsupported: BackgroundBookmarkOperation = {
      type: "save-bookmark",
      title: "Example",
      url: "https://example.com",
      destination: { type: "uncategorized" }
    };
    const invalidMove: BackgroundBookmarkOperation = {
      type: "move-bookmark",
      bookmarkId: "bookmark-1",
      destination: { type: "all-bookmarks" }
    };

    await expect(port.execute(unsupported)).rejects.toMatchObject({
      kind: "runtime-operation-failure",
      code: "unknown-operation"
    });
    await expect(port.execute(invalidMove)).rejects.toMatchObject({
      kind: "runtime-operation-failure",
      code: "invalid-input"
    });
    expect(runtime.posted()).toHaveLength(1);
  });

  it("turns a handshake post exception into a typed terminal failure", async () => {
    const runtime = createMemoryChromiumRuntime();
    runtime.failPostAt(1, new Error("Extension context invalidated."));

    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-1",
      nextRequestId: () => "request-never-posted"
    });

    await expect(port.read()).rejects.toMatchObject({
      kind: "runtime-port-failure",
      code: "extension-context-invalidated"
    });
    expect({
      postAttempts: runtime.postAttempts(),
      posted: runtime.posted().length,
      disconnects: runtime.disconnectCalls()
    }).toEqual({ postAttempts: 1, posted: 0, disconnects: 1 });
  });

  it("settles a request post exception without retrying or retaining pending work", async () => {
    const runtime = createMemoryChromiumRuntime();
    runtime.failPostAt(2, new Error("Could not establish connection"));
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-1",
      nextRequestId: () => "request-move"
    });
    runtime.receive({
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-1"
    });
    const operation: BackgroundBookmarkOperation = {
      type: "move-bookmark",
      bookmarkId: "bookmark-1",
      destination: { type: "category-folder", folderId: "category-2" }
    };

    await expect(port.execute(operation)).rejects.toMatchObject({
      kind: "runtime-port-failure",
      code: "port-disconnected"
    });
    await expect(port.execute(operation)).rejects.toMatchObject({
      kind: "runtime-port-failure",
      code: "port-disconnected"
    });
    expect({
      postAttempts: runtime.postAttempts(),
      posted: runtime.posted().length,
      disconnects: runtime.disconnectCalls()
    }).toEqual({ postAttempts: 2, posted: 1, disconnects: 1 });
  });

  it("turns a synchronous extension-context connect failure into a typed Port failure", () => {
    const runtime = createMemoryChromiumRuntime();
    runtime.failConnect(new Error("Extension context invalidated."));

    let failure: unknown;
    try {
      createChromiumBackgroundBookmarkPort({
        runtime: runtime.dependency,
        clientBuild: "test-build",
        nextSessionId: () => "session-1"
      });
    } catch (error) {
      failure = error;
    }

    expect(failure).toMatchObject({
      kind: "runtime-port-failure",
      code: "extension-context-invalidated"
    });
    expect(runtime.connectNames()).toEqual([BACKGROUND_BOOKMARK_PORT_NAME]);
    expect(runtime.postAttempts()).toBe(0);
  });
  it("accepts only the minimal Originating Page Context view shape and known unavailable codes", async () => {
    const runtime = createMemoryChromiumRuntime();
    const requestIds = ["request-context", "request-context-invalid"];
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.dependency,
      clientBuild: "test-build",
      nextSessionId: () => "session-1",
      nextRequestId: () => requestIds.shift() ?? "unexpected-request"
    });
    if (!port.readOriginatingPageContext) throw new Error("Context read is unavailable");
    runtime.receive({
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "test-build",
      sessionId: "session-1"
    });

    const context = port.readOriginatingPageContext();
    await Promise.resolve();
    expect(runtime.posted()[1]).toMatchObject({
      requestId: "request-context",
      operation: "read-originating-page-context",
      input: {}
    });
    runtime.receive({
      kind: "response",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      sessionId: "session-1",
      requestId: "request-context",
      result: {
        ok: true,
        value: {
          status: "available",
          contextId: "context-1",
          title: "Example",
          domain: "example.com"
        }
      }
    });
    await expect(context).resolves.toEqual({
      status: "available",
      contextId: "context-1",
      title: "Example",
      domain: "example.com"
    });

    const invalidContext = port.readOriginatingPageContext().catch((error: unknown) => error);
    await Promise.resolve();
    runtime.receive({
      kind: "response",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      sessionId: "session-1",
      requestId: "request-context-invalid",
      result: {
        ok: true,
        value: { status: "unavailable", code: "made-up-code" }
      }
    });
    runtime.disconnect();

    await expect(invalidContext).resolves.toMatchObject({
      kind: "runtime-port-failure",
      code: "invalid-response"
    });
    expect(runtime.disconnectCalls()).toBe(1);
  });
});

async function receiveSnapshotTransfer(
  runtime: ReturnType<typeof createMemoryChromiumRuntime>,
  input: Readonly<{
    sessionId: string;
    requestId: string;
    snapshotId: string;
    value: Record<string, unknown>;
    snapshot: PlatformTreeProjection;
  }>
): Promise<BackgroundBookmarkSnapshotTransferBundle> {
  const encoded = await encodeBackgroundBookmarkSnapshotTransfer(input.snapshot, {
    sessionId: input.sessionId,
    snapshotId: input.snapshotId
  });
  if (!encoded.ok) throw new Error(encoded.code);
  runtime.receive({
    kind: "response",
    channel: BACKGROUND_BOOKMARK_CHANNEL,
    protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
    sessionId: input.sessionId,
    requestId: input.requestId,
    result: {
      ok: true,
      value: {
        ...input.value,
        snapshotTransfer: { snapshotId: input.snapshotId }
      }
    }
  });
  runtime.receive(encoded.header);
  for (const frame of encoded.frames) runtime.receive(frame);
  return backgroundBookmarkSnapshotTransferBundle(encoded);
}

async function expectTransferSnapshot(
  transfer: BackgroundBookmarkSnapshotTransferBundle | undefined,
  snapshot: PlatformTreeProjection
): Promise<void> {
  expect(transfer).toBeDefined();
  if (transfer === undefined) return;
  const assembled = await assembleBackgroundBookmarkSnapshotTransferBundle(transfer);
  expect(assembled).toMatchObject({ ok: true, snapshot });
}

type MemoryListener<TArgs extends unknown[]> = (...args: TArgs) => void;

function createMemoryEvent<TArgs extends unknown[]>() {
  const listeners = new Set<MemoryListener<TArgs>>();
  return {
    api: {
      addListener(listener: MemoryListener<TArgs>) {
        listeners.add(listener);
      },
      removeListener(listener: MemoryListener<TArgs>) {
        listeners.delete(listener);
      }
    },
    emit(...args: TArgs) {
      [...listeners].forEach((listener) => listener(...args));
    }
  };
}

function createMemoryChromiumRuntime() {
  const onMessage = createMemoryEvent<[unknown]>();
  const onDisconnect = createMemoryEvent<[]>();
  const connectNames: string[] = [];
  const posted: unknown[] = [];
  let disconnectCalls = 0;
  let lastErrorMessage: string | undefined;
  let postAttempts = 0;
  let postFailure: Readonly<{ attempt: number; error: Error }> | undefined;
  let connectFailure: Error | undefined;
  const dependency = {
    get lastError() {
      return lastErrorMessage === undefined ? undefined : { message: lastErrorMessage };
    },
    connect(connectInfo: { name: string }) {
      connectNames.push(connectInfo.name);
      if (connectFailure) throw connectFailure;
      return {
        onMessage: onMessage.api,
        onDisconnect: onDisconnect.api,
        postMessage(message: unknown) {
          postAttempts += 1;
          if (postFailure?.attempt === postAttempts) throw postFailure.error;
          posted.push(message);
        },
        disconnect() {
          disconnectCalls += 1;
          onDisconnect.emit();
        }
      };
    }
  };

  return {
    dependency,
    connectNames: () => [...connectNames],
    posted: () => [...posted],
    disconnectCalls: () => disconnectCalls,
    postAttempts: () => postAttempts,
    failConnect: (error: Error) => { connectFailure = error; },
    failPostAt: (attempt: number, error: Error) => { postFailure = { attempt, error }; },
    setLastError: (message: string | undefined) => { lastErrorMessage = message; },
    receive: (message: unknown) => onMessage.emit(message),
    disconnect: () => onDisconnect.emit()
  };
}

function emptySnapshot(): PlatformTreeProjection {
  return {
    roots: [],
    categoryHomeIdentity: {
      status: "unsupported-platform",
      code: "platform-signature-mismatch"
    }
  };
}
