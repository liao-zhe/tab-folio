import { describe, expect, it } from "vitest";
import {
  createInMemoryBackgroundBookmarkPort
} from "../../../src/extension/backgroundBookmarkPort";
import type { PlatformTreeProjection } from "../../../src/bookmarks/categoryHomeLocator";
import type {
  BackgroundBookmarkOperation,
  WriteThroughOutcome
} from "../../../src/background/bookmarkOperationDispatcher";
import { createManualInvalidation } from "../support/manual-invalidation";
import { createManualDisconnect } from "../support/manual-disconnect";
import { RuntimePortFailure } from "../../../src/extension/runtimeMessaging";
import {
  assembleBackgroundBookmarkSnapshotTransferBundle,
  type BackgroundBookmarkSnapshotTransferBundle
} from "../../../src/extension/backgroundBookmarkSnapshotTransfer";

describe("Background Bookmark Port", () => {
  it("reads the current Snapshot through the canonical Dispatcher exactly once", async () => {
    const snapshot = emptySnapshot();
    const readCalls: string[] = [];
    const port = createInMemoryBackgroundBookmarkPort({
      dispatcher: {
        async readSnapshot() {
          readCalls.push("read");
          return { status: "available", snapshot };
        },
        async dispatch() {
          throw new Error("Unexpected dispatch");
        }
      }
    });

    const transfer = await port.read();
    await expectTransferSnapshot(transfer, snapshot);
    expect(readCalls).toEqual(["read"]);
  });

  it("executes through the canonical Dispatcher exactly once and preserves its typed Outcome", async () => {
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
      snapshot: emptySnapshot()
    };
    const dispatched: BackgroundBookmarkOperation[] = [];
    const port = createInMemoryBackgroundBookmarkPort({
      dispatcher: {
        async readSnapshot() {
          throw new Error("Unexpected read");
        },
        async dispatch(received) {
          dispatched.push(received);
          return outcome;
        }
      }
    });

    const result = await port.execute(operation);
    expect(result).toMatchObject({
      status: outcome.status,
      report: outcome.report
    });
    expect(result.transfer).toBeDefined();
    await expectTransferSnapshot(result.transfer, outcome.snapshot);
    expect(dispatched).toEqual([operation]);
  });

  it.each([
    {
      name: "partial",
      outcome: {
        status: "partial",
        report: {
          operation: "save-bookmark",
          items: [{ inputIndex: 0, status: "failed", code: "native-create-failed", diagnostic: "controlled failure" }]
        },
        snapshot: emptySnapshot()
      },
      transfer: true
    },
    {
      name: "rejected",
      outcome: {
        status: "rejected",
        code: "category-folder-not-found",
        report: {
          operation: "save-bookmark",
          items: [{ inputIndex: 0, status: "rejected", code: "category-folder-not-found" }]
        },
        snapshot: emptySnapshot()
      },
      transfer: true
    },
    {
      name: "indeterminate",
      outcome: {
        status: "indeterminate",
        code: "recovery-checkpoint-unavailable",
        report: {
          operation: "save-bookmark",
          items: [{ inputIndex: 0, status: "indeterminate", code: "native-outcome-unknown", diagnostic: "unknown" }]
        },
        snapshot: emptySnapshot()
      },
      transfer: false
    }
  ] as const)("maps explicit Web Suggestion saves through the Dispatcher once for $name outcomes", async ({ outcome, transfer }) => {
    const dispatched: BackgroundBookmarkOperation[] = [];
    const port = createInMemoryBackgroundBookmarkPort({
      dispatcher: {
        async readSnapshot() {
          throw new Error("Unexpected read");
        },
        async dispatch(received) {
          dispatched.push(received);
          return outcome;
        }
      }
    });
    const operation = {
      type: "save-web-suggestion",
      title: "External Guide",
      url: "https://web.example/guide",
      destination: { type: "category-folder", folderId: "category-1" }
    } as const;

    const result = await port.execute(operation);

    expect(dispatched).toEqual([{
      type: "save-bookmark",
      title: "External Guide",
      url: "https://web.example/guide",
      destination: { type: "category-folder", folderId: "category-1" }
    }]);
    expect(result).toMatchObject({ status: outcome.status, report: outcome.report });
    if (transfer) await expectTransferSnapshot(result.transfer, outcome.snapshot);
    else expect(result.transfer).toBeUndefined();
  });
  it("publishes invalidation as a state-free refresh hint and supports unsubscribe", () => {
    const invalidation = createManualInvalidation<void>();
    const observedArgumentCounts: number[] = [];
    const port = createInMemoryBackgroundBookmarkPort({
      dispatcher: {
        async readSnapshot() {
          throw new Error("Unexpected read");
        },
        async dispatch() {
          throw new Error("Unexpected dispatch");
        }
      },
      invalidation
    });
    const unsubscribe = port.subscribeInvalidation((...hints: unknown[]) => {
      observedArgumentCounts.push(hints.length);
    });

    invalidation.emit(undefined);
    unsubscribe();
    invalidation.emit(undefined);

    expect(observedArgumentCounts).toEqual([0]);
  });

  it("makes connection loss observable even when a subscriber arrives after disconnect", () => {
    const disconnect = createManualDisconnect<RuntimePortFailure>();
    const failure = new RuntimePortFailure("runtime-last-error", "worker restarted");
    const port = createInMemoryBackgroundBookmarkPort({
      dispatcher: {
        async readSnapshot() {
          throw new Error("Unexpected read");
        },
        async dispatch() {
          throw new Error("Unexpected dispatch");
        }
      },
      disconnect
    });
    disconnect.disconnect(failure);
    const observed: RuntimePortFailure[] = [];

    const unsubscribe = port.subscribeDisconnect((reason) => observed.push(reason));
    unsubscribe();

    expect(observed).toEqual([failure]);
  });

  it("rejects disconnected reads and writes with the typed failure before Dispatcher entry", async () => {
    const disconnect = createManualDisconnect<RuntimePortFailure>();
    const failure = new RuntimePortFailure("runtime-last-error", "worker restarted");
    const dispatcherAttempts: string[] = [];
    const port = createInMemoryBackgroundBookmarkPort({
      dispatcher: {
        async readSnapshot() {
          dispatcherAttempts.push("read");
          return { status: "available", snapshot: emptySnapshot() };
        },
        async dispatch() {
          dispatcherAttempts.push("dispatch");
          throw new Error("Unexpected dispatch");
        }
      },
      disconnect
    });
    const operation: BackgroundBookmarkOperation = {
      type: "move-bookmark",
      bookmarkId: "bookmark-1",
      destination: { type: "category-folder", folderId: "category-2" }
    };
    disconnect.disconnect(failure);

    const readFailure = await port.read().catch((error: unknown) => error);
    const writeFailure = await port.execute(operation).catch((error: unknown) => error);

    expect({ readFailure, writeFailure, dispatcherAttempts }).toEqual({
      readFailure: failure,
      writeFailure: failure,
      dispatcherAttempts: []
    });
  });

  it("disposes signal subscriptions and observers idempotently", () => {
    const invalidation = createManualInvalidation<void>();
    const disconnect = createManualDisconnect<RuntimePortFailure>();
    const observed: string[] = [];
    const port = createInMemoryBackgroundBookmarkPort({
      dispatcher: {
        async readSnapshot() {
          throw new Error("Unexpected read");
        },
        async dispatch() {
          throw new Error("Unexpected dispatch");
        }
      },
      invalidation,
      disconnect
    });
    port.subscribeInvalidation(() => observed.push("invalidation"));
    port.subscribeDisconnect(() => observed.push("disconnect"));

    port.dispose();
    port.dispose();
    invalidation.emit(undefined);
    disconnect.disconnect(new RuntimePortFailure("runtime-last-error", "worker restarted"));

    expect(observed).toEqual([]);
  });

  it("rejects disposed reads and writes before Dispatcher entry", async () => {
    const dispatcherAttempts: string[] = [];
    const port = createInMemoryBackgroundBookmarkPort({
      dispatcher: {
        async readSnapshot() {
          dispatcherAttempts.push("read");
          return { status: "available", snapshot: emptySnapshot() };
        },
        async dispatch() {
          dispatcherAttempts.push("dispatch");
          throw new Error("Unexpected dispatch");
        }
      }
    });
    const operation: BackgroundBookmarkOperation = {
      type: "move-bookmark",
      bookmarkId: "bookmark-1",
      destination: { type: "category-folder", folderId: "category-2" }
    };
    port.dispose();

    const readFailure = await port.read().catch((error: unknown) => error);
    const writeFailure = await port.execute(operation).catch((error: unknown) => error);

    expect({ readFailure, writeFailure, dispatcherAttempts }).toEqual({
      readFailure: expect.objectContaining({
        kind: "runtime-port-failure",
        code: "runtime-unavailable",
        diagnostic: "Background Bookmark Port is disposed"
      }),
      writeFailure: expect.objectContaining({
        kind: "runtime-port-failure",
        code: "runtime-unavailable",
        diagnostic: "Background Bookmark Port is disposed"
      }),
      dispatcherAttempts: []
    });
  });

  it("keeps native read unavailability as an operation failure", async () => {
    const port = createInMemoryBackgroundBookmarkPort({
      dispatcher: {
        async readSnapshot() {
          return {
            status: "unavailable",
            code: "native-read-failed",
            diagnostic: "native tree unavailable"
          } as const;
        },
        async dispatch() {
          throw new Error("Unexpected dispatch");
        }
      }
    });

    await expect(port.read()).rejects.toMatchObject({
      name: "RuntimeOperationFailure",
      kind: "runtime-operation-failure",
      code: "native-read-failed"
    });
  });
});

async function expectTransferSnapshot(
  transfer: BackgroundBookmarkSnapshotTransferBundle | undefined,
  snapshot: PlatformTreeProjection
): Promise<void> {
  expect(transfer).toBeDefined();
  if (transfer === undefined) return;
  const assembled = await assembleBackgroundBookmarkSnapshotTransferBundle(transfer);
  expect(assembled).toMatchObject({ ok: true, snapshot });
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
