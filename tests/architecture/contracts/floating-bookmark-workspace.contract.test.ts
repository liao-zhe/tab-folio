import { describe, expect, it } from "vitest";
import type {
  BackgroundBookmarkOperation,
  WriteThroughOutcome
} from "../../../src/background/bookmarkOperationDispatcher";
import type { PlatformTreeProjection } from "../../../src/bookmarks/categoryHomeLocator";
import type { SaveProviderWebSuggestionOperation } from "../../../src/bookmarks/providerWebSuggestionIntent";
import {
  createFloatingBookmarkWorkspace,
  FloatingBookmarkWorkspaceWriteBlocked
} from "../../../src/floating/floatingBookmarkWorkspace";
import { createDeferred } from "../support/deferred";
import { createManualDisconnect } from "../support/manual-disconnect";
import { createManualInvalidation } from "../support/manual-invalidation";
import type { BackgroundBookmarkTransferOutcome } from "../../../src/extension/backgroundBookmarkPort";
import {
  backgroundBookmarkSnapshotTransferBundle,
  encodeBackgroundBookmarkSnapshotTransfer,
  type BackgroundBookmarkSnapshotTransferBundle
} from "../../../src/extension/backgroundBookmarkSnapshotTransfer";
import {
  RuntimeOperationFailure,
  RuntimePortFailure,
  type RuntimePortFailureCode
} from "../../../src/extension/runtimeMessaging";

describe("Floating Bookmark Workspace", () => {
  it("installs its initial Snapshot and notifies subscribers before hydrate settles", async () => {
    const initial = snapshot("initial");
    const events: string[] = [];
    const port = testPort({
      read: async () => {
        events.push("read");
        return initial;
      }
    });
    const workspace = createFloatingBookmarkWorkspace({ connect: () => port });
    workspace.subscribe((state) => {
      events.push(`subscriber:${state.status}`);
      expect(state.snapshot).toEqual(initial);
    });

    await workspace.hydrate();
    events.push("settled");

    expect(workspace.state()).toEqual({ status: "current", snapshot: initial });
    expect(events).toEqual(["read", "subscriber:current", "settled"]);
  });

  it("installs a known write Snapshot before subscribers run and execute settles", async () => {
    const initial = snapshot("initial");
    const afterWrite = snapshot("after-write");
    const outcome: WriteThroughOutcome = {
      status: "completed",
      report: { operation: "move-bookmark", items: [] },
      snapshot: afterWrite
    };
    const events: string[] = [];
    const port = testPort({
      read: async () => initial,
      execute: async () => {
        events.push("write");
        return outcome;
      }
    });
    const workspace = createFloatingBookmarkWorkspace({ connect: () => port });
    await workspace.hydrate();
    workspace.subscribe((state) => {
      if (state.status === "current" && state.snapshot.roots[0]?.id === "after-write") {
        events.push("subscriber:after-write");
      }
    });

    const result = await workspace.execute(moveOperation);
    events.push("settled");

    expect(result).toEqual(outcome);
    expect(workspace.state()).toEqual({ status: "current", snapshot: afterWrite });
    expect(events).toEqual(["write", "subscriber:after-write", "settled"]);
  });

  it("installs a Web Suggestion save Snapshot before subscribers run and save settles", async () => {
    const initial = snapshot("initial");
    const afterSave = snapshot("after-web-suggestion-save");
    const outcome: WriteThroughOutcome = {
      status: "completed",
      report: {
        operation: "save-bookmark",
        items: [{ inputIndex: 0, status: "applied", code: "bookmark-created", nativeId: "native-1" }]
      },
      snapshot: afterSave
    };
    const events: string[] = [];
    const received: Array<BackgroundBookmarkOperation | SaveProviderWebSuggestionOperation> = [];
    const port = testPort({
      read: async () => initial,
      execute: async (operation) => {
        received.push(operation);
        events.push("save");
        return outcome;
      }
    });
    const workspace = createFloatingBookmarkWorkspace({ connect: () => port });
    await workspace.hydrate();
    workspace.subscribe((state) => {
      if (state.status === "current" && state.snapshot.roots[0]?.id === "after-web-suggestion-save") {
        events.push("subscriber:after-save");
      }
    });

    const result = await workspace.saveWebSuggestion({
      title: "External Guide",
      url: "https://web.example/guide",
      destination: { type: "category-folder", folderId: "category-1" }
    });
    events.push("settled");

    expect(received).toEqual([{
      type: "save-web-suggestion",
      title: "External Guide",
      url: "https://web.example/guide",
      destination: { type: "category-folder", folderId: "category-1" }
    }]);
    expect(result).toEqual(outcome);
    expect(workspace.state()).toEqual({ status: "current", snapshot: afterSave });
    expect(events).toEqual(["save", "subscriber:after-save", "settled"]);
  });
  it("isolates subscriber failures from hydrate, execute, and dispose settlement", async () => {
    const initial = snapshot("initial");
    const afterWrite = snapshot("after-write");
    const outcome: WriteThroughOutcome = {
      status: "completed",
      report: { operation: "move-bookmark", items: [] },
      snapshot: afterWrite
    };
    const port = testPort({
      read: async () => initial,
      execute: async () => outcome
    });
    const workspace = createFloatingBookmarkWorkspace({ connect: () => port });
    const observed: string[] = [];
    workspace.subscribe(() => {
      throw new Error("subscriber failure must stay outside Workspace settlement");
    });
    workspace.subscribe((state) => {
      observed.push(`${state.status}:${state.snapshot?.roots[0]?.id ?? "none"}`);
    });

    await expect(workspace.hydrate()).resolves.toBeUndefined();
    await expect(workspace.execute(moveOperation)).resolves.toEqual(outcome);
    expect(() => workspace.dispose()).not.toThrow();
    port.invalidate();
    port.disconnect(new RuntimePortFailure("runtime-last-error", "late disconnect"));
    await Promise.resolve();

    expect(workspace.state()).toEqual({
      status: "disposed",
      snapshot: afterWrite
    });
    expect(observed).toEqual([
      "current:initial",
      "current:after-write",
      "disposed:after-write"
    ]);
  });

  it("serializes refresh and execute through one Snapshot-producing lane", async () => {
    const initial = snapshot("initial");
    const externalRefresh = snapshot("external-refresh");
    const afterWrite = snapshot("after-write");
    const slowRefresh = createDeferred<PlatformTreeProjection>();
    const events: string[] = [];
    let reads = 0;
    const port = testPort({
      read: async () => {
        reads += 1;
        if (reads === 1) return initial;
        events.push("refresh-started");
        return slowRefresh.promise;
      },
      execute: async () => {
        events.push("write-started");
        return {
          status: "completed",
          report: { operation: "move-bookmark", items: [] },
          snapshot: afterWrite
        };
      }
    });
    const workspace = createFloatingBookmarkWorkspace({ connect: () => port });
    workspace.subscribe((state) => {
      if (state.status === "current") {
        events.push(`installed:${state.snapshot.roots[0]?.id}`);
      }
    });
    await workspace.hydrate();
    events.length = 0;

    const refresh = workspace.refresh();
    const write = workspace.execute(moveOperation);
    await Promise.resolve();

    expect(events).toEqual(["refresh-started"]);
    slowRefresh.resolve(externalRefresh);
    await refresh;
    await write;
    expect(events).toEqual([
      "refresh-started",
      "installed:external-refresh",
      "write-started",
      "installed:after-write"
    ]);
  });

  it("coalesces invalidation bursts during execute into one follow-up refresh", async () => {
    const initial = snapshot("initial");
    const afterWrite = snapshot("after-write");
    const afterInvalidation = snapshot("after-invalidation");
    const writeResult = createDeferred<WriteThroughOutcome>();
    const refreshResult = createDeferred<PlatformTreeProjection>();
    const invalidationInstalled = createDeferred<void>();
    let reads = 0;
    let writes = 0;
    const port = testPort({
      read: async () => {
        reads += 1;
        return reads === 1 ? initial : refreshResult.promise;
      },
      execute: async () => {
        writes += 1;
        return writeResult.promise;
      }
    });
    const workspace = createFloatingBookmarkWorkspace({ connect: () => port });
    workspace.subscribe((state) => {
      if (state.status === "current" && state.snapshot.roots[0]?.id === "after-invalidation") {
        invalidationInstalled.resolve();
      }
    });
    await workspace.hydrate();

    const write = workspace.execute(moveOperation);
    await Promise.resolve();
    port.invalidate();
    port.invalidate();
    port.invalidate();
    expect({ reads, writes }).toEqual({ reads: 1, writes: 1 });

    const outcome: WriteThroughOutcome = {
      status: "completed",
      report: { operation: "move-bookmark", items: [] },
      snapshot: afterWrite
    };
    writeResult.resolve(outcome);
    await expect(write).resolves.toEqual(outcome);
    await Promise.resolve();
    expect(reads).toBe(2);

    refreshResult.resolve(afterInvalidation);
    await invalidationInstalled.promise;
    await Promise.resolve();
    expect(reads).toBe(2);
    expect(workspace.state()).toEqual({
      status: "current",
      snapshot: afterInvalidation
    });
  });

  it("retains an uncertain read-only Snapshot after refresh failure until refresh recovers", async () => {
    const initial = snapshot("initial");
    const recovered = snapshot("recovered");
    const refreshFailure = new Error("refresh failed");
    let reads = 0;
    let writes = 0;
    const port = testPort({
      read: async () => {
        reads += 1;
        if (reads === 1) return initial;
        if (reads === 2) throw refreshFailure;
        return recovered;
      },
      execute: async () => {
        writes += 1;
        return {
          status: "completed",
          report: { operation: "move-bookmark", items: [] },
          snapshot: recovered
        };
      }
    });
    const workspace = createFloatingBookmarkWorkspace({ connect: () => port });
    await workspace.hydrate();

    await expect(workspace.refresh()).rejects.toBe(refreshFailure);
    expect(workspace.state()).toEqual({ status: "uncertain", snapshot: initial });
    const blocked = await workspace.execute(moveOperation).catch((error: unknown) => error);
    expect(blocked).toBeInstanceOf(FloatingBookmarkWorkspaceWriteBlocked);
    expect(blocked).toMatchObject({ freshness: "uncertain" });
    expect(writes).toBe(0);

    await workspace.refresh();
    const outcome = await workspace.execute(moveOperation);
    expect(outcome).toMatchObject({ status: "completed", snapshot: recovered });
    expect(workspace.state()).toEqual({ status: "current", snapshot: recovered });
    expect({ reads, writes }).toEqual({ reads: 3, writes: 1 });
  });

  it("keeps the current Port after a native read operation failure", async () => {
    const initial = snapshot("initial");
    const recovered = snapshot("recovered");
    const readFailure = new RuntimeOperationFailure("native-read-failed");
    let connections = 0;
    let reads = 0;
    let writes = 0;
    const port = testPort({
      read: async () => {
        reads += 1;
        if (reads === 1) return initial;
        if (reads === 2) throw readFailure;
        return recovered;
      },
      execute: async () => {
        writes += 1;
        return {
          status: "completed",
          report: { operation: "move-bookmark", items: [] },
          snapshot: recovered
        };
      }
    });
    const workspace = createFloatingBookmarkWorkspace({
      connect: () => {
        connections += 1;
        return port;
      }
    });
    await workspace.hydrate();

    await expect(workspace.refresh()).rejects.toBe(readFailure);
    expect(workspace.state()).toEqual({ status: "uncertain", snapshot: initial });
    await expect(workspace.execute(moveOperation)).rejects.toMatchObject({
      freshness: "uncertain"
    });
    expect({ connections, reads, writes }).toEqual({
      connections: 1,
      reads: 2,
      writes: 0
    });

    await workspace.refresh();
    expect(workspace.state()).toEqual({ status: "current", snapshot: recovered });
    expect({ connections, reads }).toEqual({ connections: 1, reads: 3 });
  });

  it("runs a queued write before a pending follow-up invalidation refresh", async () => {
    const initial = snapshot("initial");
    const activeRefreshSnapshot = snapshot("active-refresh");
    const afterWrite = snapshot("after-write");
    const followUpSnapshot = snapshot("follow-up-refresh");
    const activeRefresh = createDeferred<PlatformTreeProjection>();
    const activeRefreshStarted = createDeferred<void>();
    const followUpInstalled = createDeferred<void>();
    const events: string[] = [];
    let reads = 0;
    const port = testPort({
      read: async () => {
        reads += 1;
        if (reads === 1) return initial;
        if (reads === 2) {
          events.push("active-refresh-started");
          activeRefreshStarted.resolve();
          return activeRefresh.promise;
        }
        events.push("follow-up-refresh-started");
        return followUpSnapshot;
      },
      execute: async () => {
        events.push("write-started");
        return {
          status: "completed",
          report: { operation: "move-bookmark", items: [] },
          snapshot: afterWrite
        };
      }
    });
    const workspace = createFloatingBookmarkWorkspace({ connect: () => port });
    workspace.subscribe((state) => {
      if (state.status !== "current") return;
      const id = state.snapshot.roots[0]?.id;
      events.push(`installed:${id}`);
      if (state.snapshot.roots[0]?.id === "follow-up-refresh") followUpInstalled.resolve();
    });
    await workspace.hydrate();
    events.length = 0;

    port.invalidate();
    await activeRefreshStarted.promise;
    port.invalidate();
    port.invalidate();
    const write = workspace.execute(moveOperation);
    activeRefresh.resolve(activeRefreshSnapshot);

    await write;
    await followUpInstalled.promise;
    expect(events).toEqual([
      "active-refresh-started",
      "installed:active-refresh",
      "write-started",
      "installed:after-write",
      "follow-up-refresh-started",
      "installed:follow-up-refresh"
    ]);
    expect(reads).toBe(3);
  });

  it("preserves a Snapshotless outcome and blocks writes until its follow-up refresh", async () => {
    const initial = snapshot("initial");
    const refreshed = snapshot("refreshed");
    const refreshResult = createDeferred<PlatformTreeProjection>();
    const refreshInstalled = createDeferred<void>();
    let reads = 0;
    let writes = 0;
    const outcome: WriteThroughOutcome = {
      status: "rejected",
      code: "plan-snapshot-unavailable",
      report: { operation: "move-bookmark", items: [] }
    };
    const port = testPort({
      read: async () => {
        reads += 1;
        return reads === 1 ? initial : refreshResult.promise;
      },
      execute: async () => {
        writes += 1;
        return outcome;
      }
    });
    const workspace = createFloatingBookmarkWorkspace({ connect: () => port });
    workspace.subscribe((state) => {
      if (state.status === "current" && state.snapshot.roots[0]?.id === "refreshed") {
        refreshInstalled.resolve();
      }
    });
    await workspace.hydrate();

    await expect(workspace.execute(moveOperation)).resolves.toEqual(outcome);
    expect(workspace.state()).toEqual({ status: "uncertain", snapshot: initial });
    await expect(workspace.execute(moveOperation)).rejects.toMatchObject({
      freshness: "uncertain"
    });
    expect(writes).toBe(1);

    await Promise.resolve();
    expect(reads).toBe(2);
    refreshResult.resolve(refreshed);
    await refreshInstalled.promise;
    expect(workspace.state()).toEqual({ status: "current", snapshot: refreshed });
    expect({ reads, writes }).toEqual({ reads: 2, writes: 1 });
  });

  it("does not replay an accepted write and refreshes a new Port before writes resume", async () => {
    const initial = snapshot("initial");
    const lateOldSnapshot = snapshot("late-old-session");
    const reconnected = snapshot("reconnected");
    const oldWrite = createDeferred<WriteThroughOutcome>();
    const reconnectRead = createDeferred<PlatformTreeProjection>();
    const reconnectReadStarted = createDeferred<void>();
    const reconnectInstalled = createDeferred<void>();
    let firstWrites = 0;
    let secondReads = 0;
    let secondWrites = 0;
    const firstPort = testPort({
      read: async () => initial,
      execute: async () => {
        firstWrites += 1;
        return oldWrite.promise;
      }
    });
    const secondPort = testPort({
      read: async () => {
        secondReads += 1;
        reconnectReadStarted.resolve();
        return reconnectRead.promise;
      },
      execute: async () => {
        secondWrites += 1;
        return {
          status: "completed",
          report: { operation: "move-bookmark", items: [] },
          snapshot: reconnected
        };
      }
    });
    const ports = [firstPort, secondPort];
    let connections = 0;
    const workspace = createFloatingBookmarkWorkspace({
      connect: () => {
        const next = ports[connections++];
        if (!next) throw new Error("Unexpected third Workspace session");
        return next;
      }
    });
    workspace.subscribe((state) => {
      if (state.status === "current" && state.snapshot.roots[0]?.id === "reconnected") {
        reconnectInstalled.resolve();
      }
    });
    await workspace.hydrate();

    const interrupted = workspace.execute(moveOperation);
    const interruptedSettled = interrupted.catch((error: unknown) => error);
    await Promise.resolve();
    const disconnectFailure = new RuntimePortFailure(
      "runtime-last-error",
      "accepted response lost"
    );
    firstPort.disconnect(disconnectFailure);
    await Promise.resolve();

    expect(workspace.state()).toEqual({ status: "uncertain", snapshot: initial });
    await expect(interruptedSettled).resolves.toBe(disconnectFailure);
    await reconnectReadStarted.promise;
    expect({ connections, firstWrites, secondReads }).toEqual({
      connections: 2,
      firstWrites: 1,
      secondReads: 1
    });
    await expect(workspace.execute(moveOperation)).rejects.toMatchObject({
      freshness: "uncertain"
    });
    expect(secondWrites).toBe(0);

    oldWrite.resolve({
      status: "completed",
      report: { operation: "move-bookmark", items: [] },
      snapshot: lateOldSnapshot
    });
    await Promise.resolve();
    expect(workspace.state()).toEqual({ status: "uncertain", snapshot: initial });

    reconnectRead.resolve(reconnected);
    await reconnectInstalled.promise;
    await expect(workspace.execute(moveOperation)).resolves.toMatchObject({
      status: "completed",
      snapshot: reconnected
    });
    expect({ firstWrites, secondWrites }).toEqual({ firstWrites: 1, secondWrites: 1 });
  });

  it("keeps an initial terminal connect failure without reconnecting or writing", async () => {
    const failure = new RuntimePortFailure(
      "extension-context-invalidated",
      "Extension context invalidated."
    );
    let connections = 0;
    let writes = 0;
    const fallbackPort = testPort({
      read: async () => snapshot("must-not-reconnect"),
      execute: async () => {
        writes += 1;
        return {
          status: "completed",
          report: { operation: "move-bookmark", items: [] },
          snapshot: snapshot("must-not-write")
        };
      }
    });
    const workspace = createFloatingBookmarkWorkspace({
      connect: () => {
        connections += 1;
        if (connections === 1) throw failure;
        return fallbackPort;
      }
    });

    await expect(workspace.hydrate()).rejects.toBe(failure);
    expect(workspace.state()).toEqual({
      status: "terminal",
      code: "extension-context-invalidated"
    });
    await expect(workspace.refresh()).rejects.toMatchObject({
      freshness: "terminal",
      code: "extension-context-invalidated"
    });
    await expect(workspace.execute(moveOperation)).rejects.toMatchObject({
      freshness: "terminal",
      code: "extension-context-invalidated"
    });
    expect({ connections, writes }).toEqual({ connections: 1, writes: 0 });
  });

  it("preserves a terminal Port's synchronous disconnect replay without reading or reconnecting", async () => {
    const failure = new RuntimePortFailure(
      "protocol-incompatible",
      "Background protocol is incompatible"
    );
    let connections = 0;
    let reads = 0;
    let writes = 0;
    let disposals = 0;
    const terminalPort = {
      async read() {
        reads += 1;
        return encodeTestSnapshotTransfer(snapshot("must-not-read"));
      },
      async execute(): Promise<WriteThroughOutcome> {
        writes += 1;
        return {
          status: "completed",
          report: { operation: "move-bookmark", items: [] },
          snapshot: snapshot("must-not-write")
        };
      },
      subscribeInvalidation() {
        return () => undefined;
      },
      subscribeDisconnect(listener: (reason: RuntimePortFailure) => void) {
        listener(failure);
        return () => undefined;
      },
      dispose() {
        disposals += 1;
      }
    };
    const workspace = createFloatingBookmarkWorkspace({
      connect: () => {
        connections += 1;
        return terminalPort;
      }
    });

    await expect(workspace.hydrate()).rejects.toBe(failure);
    expect(workspace.state()).toEqual({
      status: "terminal",
      code: "protocol-incompatible"
    });
    await expect(workspace.refresh()).rejects.toMatchObject({
      freshness: "terminal",
      code: "protocol-incompatible"
    });
    await expect(workspace.execute(moveOperation)).rejects.toMatchObject({
      freshness: "terminal",
      code: "protocol-incompatible"
    });
    expect({ connections, reads, writes, disposals }).toEqual({
      connections: 1,
      reads: 0,
      writes: 0,
      disposals: 1
    });
  });

  it.each([
    "protocol-incompatible",
    "extension-context-invalidated",
    "invalid-response"
  ] satisfies RuntimePortFailureCode[])(
    "keeps %s terminal without reconnecting the same Workspace",
    async (code) => {
      const initial = snapshot("initial");
      const lateSnapshot = snapshot("late-terminal-session");
      const acceptedWrite = createDeferred<WriteThroughOutcome>();
      let connections = 0;
      let reads = 0;
      let writes = 0;
      const port = testPort({
        read: async () => {
          reads += 1;
          return initial;
        },
        execute: async () => {
          writes += 1;
          return acceptedWrite.promise;
        }
      });
      const workspace = createFloatingBookmarkWorkspace({
        connect: () => {
          connections += 1;
          if (connections > 1) throw new Error("Terminal Workspace reconnected");
          return port;
        }
      });
      await workspace.hydrate();

      const interrupted = workspace.execute(moveOperation);
      await Promise.resolve();
      const failure = new RuntimePortFailure(code, "terminal failure");
      port.disconnect(failure);

      await expect(interrupted).rejects.toBe(failure);
      await Promise.resolve();
      expect(workspace.state()).toEqual({
        status: "terminal",
        code,
        snapshot: initial
      });
      await expect(workspace.refresh()).rejects.toMatchObject({
        freshness: "terminal",
        code
      });
      await expect(workspace.execute(moveOperation)).rejects.toMatchObject({
        freshness: "terminal",
        code
      });
      expect({ connections, reads, writes }).toEqual({
        connections: 1,
        reads: 1,
        writes: 1
      });

      acceptedWrite.resolve({
        status: "completed",
        report: { operation: "move-bookmark", items: [] },
        snapshot: lateSnapshot
      });
      await Promise.resolve();
      expect(workspace.state()).toEqual({
        status: "terminal",
        code,
        snapshot: initial
      });
    }
  );

  it("ignores late local results after dispose without cancelling an accepted write", async () => {
    const initial = snapshot("initial");
    const lateSnapshot = snapshot("late-after-dispose");
    const acceptedWrite = createDeferred<WriteThroughOutcome>();
    const writeStarted = createDeferred<void>();
    let reads = 0;
    let writes = 0;
    let disposals = 0;
    let connections = 0;
    const port = testPort({
      read: async () => {
        reads += 1;
        return initial;
      },
      execute: async () => {
        writes += 1;
        writeStarted.resolve();
        return acceptedWrite.promise;
      },
      onDispose: () => {
        disposals += 1;
      }
    });
    const workspace = createFloatingBookmarkWorkspace({
      connect: () => {
        connections += 1;
        return port;
      }
    });
    const observed: string[] = [];
    workspace.subscribe((state) => {
      observed.push(`${state.status}:${state.snapshot?.roots[0]?.id ?? "none"}`);
    });
    await workspace.hydrate();
    observed.length = 0;

    const write = workspace.execute(moveOperation);
    await writeStarted.promise;
    workspace.dispose();
    expect(workspace.state()).toEqual({ status: "disposed", snapshot: initial });
    expect({ connections, reads, writes, disposals }).toEqual({
      connections: 1,
      reads: 1,
      writes: 1,
      disposals: 1
    });

    const outcome: WriteThroughOutcome = {
      status: "completed",
      report: { operation: "move-bookmark", items: [] },
      snapshot: lateSnapshot
    };
    acceptedWrite.resolve(outcome);
    await expect(write).resolves.toEqual(outcome);
    port.invalidate();
    port.disconnect(new RuntimePortFailure("runtime-last-error", "late disconnect"));
    await Promise.resolve();

    expect(workspace.state()).toEqual({ status: "disposed", snapshot: initial });
    expect(observed).toEqual(["disposed:initial"]);
    await expect(workspace.execute(moveOperation)).rejects.toMatchObject({
      freshness: "disposed"
    });
    expect({ connections, reads, writes, disposals }).toEqual({
      connections: 1,
      reads: 1,
      writes: 1,
      disposals: 1
    });
  });
});

function testPort(input: Readonly<{
  read(): Promise<PlatformTreeProjection>;
  execute?(operation: BackgroundBookmarkOperation | SaveProviderWebSuggestionOperation): Promise<WriteThroughOutcome>;
  onDispose?(): void;
}>) {
  const invalidation = createManualInvalidation<void>();
  const disconnect = createManualDisconnect<RuntimePortFailure>();
  return {
    async read() {
      return encodeTestSnapshotTransfer(await input.read());
    },
    async execute(operation: BackgroundBookmarkOperation | SaveProviderWebSuggestionOperation) {
      const execute = input.execute ?? (async () => {
        throw new Error("Unexpected Workspace execute");
      });
      return transferOutcome(await execute(operation));
    },
    subscribeInvalidation: invalidation.subscribe,
    subscribeDisconnect: disconnect.subscribe,
    dispose: input.onDispose ?? (() => undefined),
    invalidate: () => invalidation.emit(),
    disconnect: (failure: RuntimePortFailure) => disconnect.disconnect(failure)
  };
}

let transferSequence = 0;

async function encodeTestSnapshotTransfer(
  snapshot: PlatformTreeProjection
): Promise<BackgroundBookmarkSnapshotTransferBundle> {
  transferSequence += 1;
  const encoded = await encodeBackgroundBookmarkSnapshotTransfer(snapshot, {
    sessionId: "workspace-contract-session",
    snapshotId: `workspace-snapshot-${transferSequence}`
  });
  if (!encoded.ok) throw new Error(encoded.code);
  return backgroundBookmarkSnapshotTransferBundle(encoded);
}

async function transferOutcome(
  outcome: WriteThroughOutcome
): Promise<BackgroundBookmarkTransferOutcome> {
  const { snapshot: _snapshot, ...rest } = outcome as WriteThroughOutcome & Readonly<{
    snapshot?: PlatformTreeProjection;
  }>;
  if (!("snapshot" in outcome) || outcome.status === "indeterminate") {
    return rest as BackgroundBookmarkTransferOutcome;
  }
  return {
    ...(rest as BackgroundBookmarkTransferOutcome),
    transfer: await encodeTestSnapshotTransfer(outcome.snapshot)
  };
}

const moveOperation = {
  type: "move-bookmark",
  bookmarkId: "bookmark-1",
  destination: { type: "category-folder", folderId: "folder-2" }
} as const;

function snapshot(id: string): PlatformTreeProjection {
  return {
    roots: [{ id, title: id, kind: "folder", rootRole: "root", children: [] }],
    categoryHomeIdentity: { status: "unsupported-platform", code: "platform-signature-mismatch" }
  };
}
