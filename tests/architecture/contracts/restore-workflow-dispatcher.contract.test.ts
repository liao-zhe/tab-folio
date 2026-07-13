import { describe, expect, it } from "vitest";
import {
  createBookmarkOperationDispatcher,
  type BookmarkOperationDispatcher
} from "../../../src/background/bookmarkOperationDispatcher";
import { adaptChromiumBookmarkTree } from "../../../src/bookmarks/platformBookmarkAdapters";
import {
  createRecoveryRepository,
  type RecoveryRepository
} from "../../../src/recovery/recoveryRepository";
import {
  createChromiumBookmarkTreeFixture,
  type PlatformBookmarkNode
} from "../fixtures/bookmark-trees";
import { InMemoryNativeBookmarkAdapter } from "../support/in-memory-native-bookmark-adapter";
import { InMemoryRecoveryRecordStore } from "../support/in-memory-recovery-store";
import { createRecoveryBackedBookmarkDispatcher } from "../support/recovery-backed-bookmark-dispatcher";

describe("Restore workflow through the Bookmark Operation Dispatcher", () => {
  it("atomically settles destructive work with an active Restore Preview", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher, repository } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      adaptChromiumBookmarkTree,
      "restore-workflow"
    );

    const outcome = await dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId]
    });

    expect(outcome).toMatchObject({
      status: "completed",
      recovery: {
        recordId: "restore-workflow-1",
        restorePreview: {
          sourceRecoveryId: "restore-workflow-1",
          items: [{ itemId: "delete-bookmark:0", status: "restore" }]
        }
      }
    });
    await expect(repository.read("restore-workflow-1")).resolves.toMatchObject({
      status: "available",
      value: {
        state: "completed",
        protection: "protected",
        userPinned: false,
        review: {
          status: "active-preview",
          preview: {
            sourceRecoveryId: "restore-workflow-1",
            items: [{ itemId: "delete-bookmark:0", status: "restore" }]
          }
        }
      }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual([
      "getTree",
      "remove",
      "getTree"
    ]);
  });

  it("revises an active preview from a fresh tree without running restore effects", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      adaptChromiumBookmarkTree,
      "revise-preview"
    );
    const deletion = await dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId]
    });
    if (!deletion.recovery) throw new Error("Deletion recovery metadata is unavailable");
    if (deletion.recovery.revision === undefined) {
      throw new Error("Deletion recovery revision is unavailable");
    }

    const revised = await dispatcher.previewRestore({
      recoveryId: deletion.recovery.recordId,
      expectedRevision: deletion.recovery.revision,
      excludedItemIds: ["delete-bookmark:0"]
    });

    expect(revised).toMatchObject({
      status: "available",
      revision: deletion.recovery.revision + 1,
      preview: {
        sourceRecoveryId: deletion.recovery.recordId,
        items: [{
          itemId: "delete-bookmark:0",
          status: "excluded",
          reason: "user-excluded"
        }]
      }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual([
      "getTree",
      "remove",
      "getTree",
      "getTree"
    ]);
  });

  it("rejects a stale preview revision before reading native state", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      adaptChromiumBookmarkTree,
      "stale-preview"
    );
    const deletion = await dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId]
    });
    if (deletion.recovery?.revision === undefined) {
      throw new Error("Deletion recovery revision is unavailable");
    }
    const callsBeforeStaleRequest = adapter.calls.length;

    await expect(dispatcher.previewRestore({
      recoveryId: deletion.recovery.recordId,
      expectedRevision: deletion.recovery.revision - 1
    })).resolves.toEqual({
      status: "rejected",
      code: "revision-conflict",
      actualRevision: deletion.recovery.revision
    });
    expect(adapter.calls).toHaveLength(callsBeforeStaleRequest);
  });

  it("applies a current preview as a new protected FIFO operation", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher, repository } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      adaptChromiumBookmarkTree,
      "apply-restore"
    );
    const deletion = await dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId]
    });
    if (
      deletion.recovery?.revision === undefined
      || deletion.recovery.restorePreview === undefined
    ) {
      throw new Error("Deletion Restore Preview metadata is unavailable");
    }

    const applied = await dispatcher.dispatch({
      type: "apply-restore-preview",
      recoveryId: deletion.recovery.recordId,
      expectedRevision: deletion.recovery.revision,
      previewToken: deletion.recovery.restorePreview.token
    });

    expect(applied).toMatchObject({
      status: "completed",
      report: {
        operation: "apply-restore-preview",
        items: [{
          inputIndex: 0,
          status: "applied",
          code: "restore-applied",
          nativeId: "native-1"
        }]
      },
      recovery: {
        recordId: "apply-restore-2"
      }
    });
    await expect(repository.read(deletion.recovery.recordId)).resolves.toMatchObject({
      status: "available",
      value: {
        review: {
          status: "resolved",
          resolution: {
            appliedRecoveryId: "apply-restore-2"
          }
        }
      }
    });
    await expect(repository.read("apply-restore-2")).resolves.toMatchObject({
      status: "available",
      value: {
        operation: "restore-apply",
        state: "completed",
        effects: [{
          id: "restore-bookmark:0",
          state: "succeeded",
          output: { nativeId: "native-1" }
        }]
      }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual([
      "getTree",
      "remove",
      "getTree",
      "getTree",
      "create",
      "getTree"
    ]);
  });

  it("rejects an old preview token after fresh native state drifts without starting Restore", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher, repository } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      adaptChromiumBookmarkTree,
      "drifted-restore"
    );
    const deletion = await dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId]
    });
    if (
      deletion.recovery?.revision === undefined
      || deletion.recovery.restorePreview === undefined
    ) {
      throw new Error("Deletion Restore Preview metadata is unavailable");
    }

    adapter.replaceTree(fixture.tree);
    const callsBeforeApply = adapter.calls.length;

    await expect(dispatcher.dispatch({
      type: "apply-restore-preview",
      recoveryId: deletion.recovery.recordId,
      expectedRevision: deletion.recovery.revision,
      previewToken: deletion.recovery.restorePreview.token
    })).resolves.toMatchObject({
      status: "rejected",
      code: "restore-preview-stale"
    });
    expect(adapter.calls.slice(callsBeforeApply).map((call) => call.operation)).toEqual([
      "getTree"
    ]);
    await expect(repository.list()).resolves.toMatchObject({
      status: "available",
      value: [{ id: deletion.recovery.recordId }]
    });
  });

  it("does not create a node when the Restore attempting checkpoint is unavailable", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const recovery = createFaultableRecoveryDispatcher(adapter, "restore-before-checkpoint");
    const deletion = await recovery.dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId]
    });
    if (
      deletion.recovery?.revision === undefined
      || deletion.recovery.restorePreview === undefined
    ) {
      throw new Error("Deletion Restore Preview metadata is unavailable");
    }
    recovery.failNextTransition("effect-attempting");
    const callsBeforeApply = adapter.calls.length;

    await expect(recovery.dispatcher.dispatch({
      type: "apply-restore-preview",
      recoveryId: deletion.recovery.recordId,
      expectedRevision: deletion.recovery.revision,
      previewToken: deletion.recovery.restorePreview.token
    })).resolves.toMatchObject({
      status: "rejected",
      code: "backup-unavailable"
    });
    expect(adapter.calls.slice(callsBeforeApply).map((call) => call.operation)).toEqual([
      "getTree"
    ]);
    await expect(recovery.repository.read("restore-before-checkpoint-2")).resolves.toMatchObject({
      status: "available",
      value: {
        operation: "restore-apply",
        state: "active",
        effects: [{ state: "pending" }]
      }
    });
  });

  it("stops indeterminate after a Restore success checkpoint fails without starting a later effect", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const otherBookmarks = fixture.tree[0].children?.find((node) => node.id === "2");
    if (!otherBookmarks?.children) throw new Error("Other bookmarks fixture is unavailable");
    otherBookmarks.children.push({
      id: "second-deleted-bookmark",
      parentId: otherBookmarks.id,
      index: 0,
      title: "Second deleted bookmark",
      url: "https://second-deleted.example/"
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const recovery = createFaultableRecoveryDispatcher(adapter, "restore-after-checkpoint");
    const deletion = await recovery.dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId, "second-deleted-bookmark"]
    });
    if (
      deletion.recovery?.revision === undefined
      || deletion.recovery.restorePreview === undefined
    ) {
      throw new Error("Deletion Restore Preview metadata is unavailable");
    }
    recovery.failNextTransition("effect-succeeded");
    const callsBeforeApply = adapter.calls.length;

    await expect(recovery.dispatcher.dispatch({
      type: "apply-restore-preview",
      recoveryId: deletion.recovery.recordId,
      expectedRevision: deletion.recovery.revision,
      previewToken: deletion.recovery.restorePreview.token
    })).resolves.toMatchObject({
      status: "indeterminate",
      code: "recovery-checkpoint-unavailable",
      recovery: {
        recordId: "restore-after-checkpoint-2",
        restorePreview: expect.any(Object)
      }
    });
    expect(adapter.calls.slice(callsBeforeApply).map((call) => call.operation)).toEqual([
      "getTree",
      "create",
      "getTree"
    ]);
    await expect(recovery.repository.read("restore-after-checkpoint-2")).resolves.toMatchObject({
      status: "available",
      value: {
        operation: "restore-apply",
        state: "indeterminate",
        protection: "protected",
        effects: [
          { state: "attempting" },
          { state: "pending" }
        ],
        review: { status: "active-preview" }
      }
    });
  });

  it("keeps export read-only and releases evidence only through explicit removal", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      adaptChromiumBookmarkTree,
      "record-control"
    );
    const deletion = await dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId]
    });
    if (deletion.recovery?.revision === undefined) {
      throw new Error("Deletion recovery metadata is unavailable");
    }

    await expect(dispatcher.exportRecoveryRecord(deletion.recovery.recordId)).resolves.toMatchObject({
      status: "available",
      value: {
        id: deletion.recovery.recordId,
        revision: deletion.recovery.revision,
        protection: "protected",
        review: { status: "active-preview" }
      }
    });
    await expect(dispatcher.removeRecoveryRecord({
      recordId: deletion.recovery.recordId,
      expectedRevision: deletion.recovery.revision
    })).resolves.toEqual({
      status: "removed",
      recordId: deletion.recovery.recordId
    });
    await expect(dispatcher.exportRecoveryRecord(deletion.recovery.recordId)).resolves.toEqual({
      status: "missing",
      recordId: deletion.recovery.recordId
    });
  });

  it("allows a second explicit Apply after a partial Restore leaves work unresolved", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const otherBookmarks = fixture.tree[0].children?.find((node) => node.id === "2");
    if (!otherBookmarks?.children) throw new Error("Other bookmarks fixture is unavailable");
    otherBookmarks.children.push({
      id: "second-retry-bookmark",
      parentId: otherBookmarks.id,
      index: otherBookmarks.children.length,
      title: "Second retry bookmark",
      url: "https://second-retry.example/"
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher, repository } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      adaptChromiumBookmarkTree,
      "partial-restore-retry"
    );
    const deletion = await dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId, "second-retry-bookmark"]
    });
    if (
      deletion.recovery?.revision === undefined
      || deletion.recovery.restorePreview === undefined
    ) {
      throw new Error("Deletion Restore Preview metadata is unavailable");
    }
    adapter.failAt(adapter.calls.length + 3, new Error("Second restore failed"));

    await expect(dispatcher.dispatch({
      type: "apply-restore-preview",
      recoveryId: deletion.recovery.recordId,
      expectedRevision: deletion.recovery.revision,
      previewToken: deletion.recovery.restorePreview.token
    })).resolves.toMatchObject({
      status: "partial",
      recovery: { recordId: "partial-restore-retry-2" }
    });

    const sourceAfterPartial = await repository.read(deletion.recovery.recordId);
    if (sourceAfterPartial.status !== "available") {
      throw new Error("Source Recovery Record is unavailable after partial Apply");
    }
    const retryPreview = await dispatcher.previewRestore({
      recoveryId: deletion.recovery.recordId,
      expectedRevision: sourceAfterPartial.value.revision
    });
    if (retryPreview.status !== "available") throw new Error(retryPreview.code);
    expect(retryPreview.preview.items.map((item) => item.status)).toEqual([
      "already-restored",
      "restore"
    ]);

    await expect(dispatcher.dispatch({
      type: "apply-restore-preview",
      recoveryId: deletion.recovery.recordId,
      expectedRevision: retryPreview.revision,
      previewToken: retryPreview.preview.token
    })).resolves.toMatchObject({
      status: "completed",
      recovery: { recordId: "partial-restore-retry-3" }
    });
    await expect(repository.read(deletion.recovery.recordId)).resolves.toMatchObject({
      status: "available",
      value: { review: { status: "resolved" } }
    });
  });

  it("keeps a conflict-only preview unresolved when Apply has no safe effects", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher, repository } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      adaptChromiumBookmarkTree,
      "conflict-only"
    );
    const deletion = await dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId]
    });
    if (deletion.recovery?.revision === undefined) {
      throw new Error("Deletion recovery metadata is unavailable");
    }
    const driftedTree = adapter.snapshot() as PlatformBookmarkNode[];
    const replacementParent = requireTreeNode(driftedTree, "chromium-development");
    replacementParent.children?.push({
      id: fixture.readableBookmarkId,
      parentId: replacementParent.id,
      index: replacementParent.children.length,
      title: "Externally replaced",
      url: "https://external.example/"
    });
    adapter.replaceTree(driftedTree);
    const preview = await dispatcher.previewRestore({
      recoveryId: deletion.recovery.recordId,
      expectedRevision: deletion.recovery.revision
    });
    if (preview.status !== "available") throw new Error(preview.code);
    expect(preview.preview.items).toMatchObject([{
      itemId: "delete-bookmark:0",
      status: "conflict"
    }]);
    const callsBeforeApply = adapter.calls.length;

    await expect(dispatcher.dispatch({
      type: "apply-restore-preview",
      recoveryId: deletion.recovery.recordId,
      expectedRevision: preview.revision,
      previewToken: preview.preview.token
    })).resolves.toMatchObject({
      status: "rejected",
      code: "restore-preview-unavailable"
    });
    expect(adapter.calls).toHaveLength(callsBeforeApply + 1);
    await expect(repository.read(deletion.recovery.recordId)).resolves.toMatchObject({
      status: "available",
      value: {
        revision: preview.revision,
        protection: "protected",
        review: { status: "active-preview" }
      }
    });
  });
});

function requireTreeNode(nodes: readonly PlatformBookmarkNode[], id: string): PlatformBookmarkNode {
  for (const node of nodes) {
    if (node.id === id) return node;
    const child = requireTreeNodeOrUndefined(node.children ?? [], id);
    if (child) return child;
  }
  throw new Error(`Tree node is unavailable: ${id}`);
}

function requireTreeNodeOrUndefined(
  nodes: readonly PlatformBookmarkNode[],
  id: string
): PlatformBookmarkNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const child = requireTreeNodeOrUndefined(node.children ?? [], id);
    if (child) return child;
  }
  return undefined;
}

function createFaultableRecoveryDispatcher(
  adapter: InMemoryNativeBookmarkAdapter,
  idPrefix: string
): Readonly<{
  dispatcher: BookmarkOperationDispatcher;
  repository: RecoveryRepository;
  store: InMemoryRecoveryRecordStore;
  failNextTransition(type: Parameters<RecoveryRepository["transition"]>[0]["type"]): void;
}> {
  const store = new InMemoryRecoveryRecordStore();
  const durableRepository = createRecoveryRepository({ store, now: () => 1_000 });
  let transitionToFail: Parameters<RecoveryRepository["transition"]>[0]["type"] | undefined;
  const repository: RecoveryRepository = {
    ...durableRepository,
    transition: async (command) => {
      if (command.type === transitionToFail) {
        transitionToFail = undefined;
        return { status: "unavailable" };
      }
      return durableRepository.transition(command);
    }
  };
  let nextId = 0;
  return {
    dispatcher: createBookmarkOperationDispatcher({
      adapter,
      projectTree: adaptChromiumBookmarkTree,
      recovery: {
        repository,
        nextId: () => `${idPrefix}-${++nextId}`
      }
    }),
    repository,
    store,
    failNextTransition(type) {
      transitionToFail = type;
    }
  };
}
