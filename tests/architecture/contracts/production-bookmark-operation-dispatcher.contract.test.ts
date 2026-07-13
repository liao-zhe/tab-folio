import { describe, expect, it, vi } from "vitest";
import { createProductionBookmarkOperationDispatcher } from "../../../src/background/productionBookmarkOperationDispatcher";
import {
  adaptChromiumBookmarkTree,
  type ChromiumBookmarkNode
} from "../../../src/bookmarks/platformBookmarkAdapters";
import {
  createRecoveryRepository,
  type RawRecoveryRecordStore,
  type RawRecoveryRecordTransaction
} from "../../../src/recovery/recoveryRepository";
import type { BookmarkNode } from "../../../src/shared/types";
import { createChromiumBookmarkTreeFixture } from "../fixtures/bookmark-trees";
import { createDeferred } from "../support/deferred";
import { InMemoryNativeBookmarkAdapter } from "../support/in-memory-native-bookmark-adapter";
import { InMemoryRecoveryRecordStore } from "../support/in-memory-recovery-store";

describe("production Bookmark Operation Dispatcher composition", () => {
  it("waits for startup Recovery initialization before any native work", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const stored = new InMemoryRecoveryRecordStore();
    const initializationEntered = createDeferred<void>();
    const releaseInitialization = createDeferred<void>();
    let transactionCount = 0;
    const recoveryStore: RawRecoveryRecordStore = {
      async transaction<T>(
        mode: "readonly" | "readwrite",
        work: (transaction: RawRecoveryRecordTransaction) => Promise<T>
      ): Promise<T> {
        transactionCount += 1;
        if (transactionCount === 1) {
          initializationEntered.resolve();
          await releaseInitialization.promise;
        }
        return stored.transaction(mode, work);
      }
    };
    const dispatcher = createProductionBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recoveryStore,
      nextRecoveryId: () => "startup-recovery"
    });

    const pending = dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: { type: "category-folder", folderId: "chromium-development" }
    });
    await initializationEntered.promise;

    expect(adapter.calls).toEqual([]);
    expect(transactionCount).toBe(1);

    releaseInitialization.resolve();
    const outcome = await pending;

    expect(outcome).toMatchObject({
      status: "completed",
      recovery: { recordId: "startup-recovery" }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "move", "getTree"]);
  });

  it("uses crypto.randomUUID for production Recovery ids", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const randomUUID = vi.spyOn(globalThis.crypto, "randomUUID").mockReturnValue(
      "00000000-0000-4000-8000-000000000001"
    );
    const dispatcher = createProductionBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recoveryStore: new InMemoryRecoveryRecordStore()
    });

    const outcome = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: { type: "category-folder", folderId: "chromium-development" }
    });

    expect(randomUUID).toHaveBeenCalledOnce();
    expect(outcome.recovery?.recordId).toBe("00000000-0000-4000-8000-000000000001");
  });

  it("blocks writes after unavailable startup Recovery initialization while preserving reads", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const nextRecoveryId = vi.fn(() => "must-not-be-used");
    const unavailableStore: RawRecoveryRecordStore = {
      async transaction<T>(): Promise<T> {
        throw new Error("IndexedDB unavailable");
      }
    };
    const dispatcher = createProductionBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recoveryStore: unavailableStore,
      nextRecoveryId
    });

    const outcome = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: { type: "category-folder", folderId: "chromium-development" }
    });

    expect(outcome).toEqual({
      status: "rejected",
      code: "backup-unavailable",
      report: {
        operation: "move-bookmark",
        items: [{
          inputIndex: 0,
          status: "not-attempted",
          code: "backup-unavailable",
          nativeId: fixture.readableBookmarkId,
          diagnostic: "Recovery initialization is unavailable"
        }]
      }
    });
    expect(adapter.calls).toEqual([]);
    expect(nextRecoveryId).not.toHaveBeenCalled();

    await expect(dispatcher.readSnapshot()).resolves.toMatchObject({ status: "available" });
    expect(adapter.calls).toEqual([{ operation: "getTree" }]);
    await expect(dispatcher.listRecoveryRecords()).resolves.toEqual({ status: "unavailable" });
    expect(adapter.calls).toEqual([{ operation: "getTree" }]);
  });

  it("lists interrupted durable records after startup initialization without native work", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const recoveryStore = new InMemoryRecoveryRecordStore();
    const firstRuntime = createRecoveryRepository({ store: recoveryStore, now: () => 1_000 });
    await firstRuntime.begin({
      id: "interrupted-operation",
      operation: "delete-bookmarks",
      preOperationFacts: { restoreItems: [] },
      plan: { bookmarkIds: [fixture.readableBookmarkId] },
      expectedAfterState: {},
      effectIds: ["remove-bookmark"]
    });
    const dispatcher = createProductionBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recoveryStore
    });

    await expect(dispatcher.listRecoveryRecords()).resolves.toMatchObject({
      status: "available",
      value: [{
        id: "interrupted-operation",
        state: "interrupted-before-effects",
        effects: [{ state: "pending" }]
      }]
    });
    expect(adapter.calls).toEqual([]);
  });
});
