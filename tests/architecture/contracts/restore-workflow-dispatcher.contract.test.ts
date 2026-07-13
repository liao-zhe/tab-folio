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

  it("explicitly restores a renamed Category Folder through the Dispatcher", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      adaptChromiumBookmarkTree,
      "restore-rename"
    );
    const renamed = await dispatcher.dispatch({
      type: "rename-category-folder",
      folderId: "chromium-development",
      title: "Engineering"
    });
    if (renamed.recovery?.revision === undefined) {
      throw new Error("Category Folder rename Recovery metadata is unavailable");
    }
    const preview = await dispatcher.previewRestore({
      recoveryId: renamed.recovery.recordId,
      expectedRevision: renamed.recovery.revision
    });
    if (preview.status !== "available") throw new Error(preview.code);

    await expect(dispatcher.dispatch({
      type: "apply-restore-preview",
      recoveryId: renamed.recovery.recordId,
      expectedRevision: preview.revision,
      previewToken: preview.preview.token
    })).resolves.toMatchObject({
      status: "completed",
      report: {
        items: [{ status: "applied", nativeId: "chromium-development" }]
      }
    });

    expect(requireTreeNode(adapter.snapshot(), "chromium-development").title).toBe("Development");
    expect(adapter.calls.filter((call) => call.operation === "update")).toEqual([
      {
        operation: "update",
        id: "chromium-development",
        changes: { title: "Engineering" }
      },
      {
        operation: "update",
        id: "chromium-development",
        changes: { title: "Development" }
      }
    ]);
  });

  it("restores same-parent bookmarks in their durable Sibling Order", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const parent = requireTreeNode(fixture.tree, "chromium-reference");
    parent.children = ["A", "X", "B", "Y"].map((title, index) => ({
      id: `restore-order-${title.toLowerCase()}`,
      parentId: parent.id,
      index,
      title,
      url: `https://${title.toLowerCase()}.restore-order.example/`
    }));
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      adaptChromiumBookmarkTree,
      "restore-order"
    );
    const deletion = await dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: ["restore-order-b", "restore-order-a"]
    });
    if (
      deletion.recovery?.revision === undefined
      || deletion.recovery.restorePreview === undefined
    ) {
      throw new Error("Ordered deletion Restore Preview metadata is unavailable");
    }

    await expect(dispatcher.dispatch({
      type: "apply-restore-preview",
      recoveryId: deletion.recovery.recordId,
      expectedRevision: deletion.recovery.revision,
      previewToken: deletion.recovery.restorePreview.token
    })).resolves.toMatchObject({ status: "completed" });

    expect(requireTreeNode(adapter.snapshot(), parent.id).children?.map((node) => node.title)).toEqual([
      "A",
      "X",
      "B",
      "Y"
    ]);
  });

  it("resolves a restored Category Folder from its persisted create output", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const recovery = createFaultableRecoveryDispatcher(adapter, "restore-folder");
    const { dispatcher, repository } = recovery;
    const deletion = await dispatcher.dispatch({
      type: "delete-category-folder",
      folderId: "chromium-development"
    });
    if (
      deletion.recovery?.revision === undefined
      || deletion.recovery.restorePreview === undefined
    ) {
      throw new Error("Category Folder Restore Preview metadata is unavailable");
    }

    const operation = {
      type: "apply-restore-preview" as const,
      recoveryId: deletion.recovery.recordId,
      expectedRevision: deletion.recovery.revision,
      previewToken: deletion.recovery.restorePreview.token
    };
    recovery.failNextRead("restore-folder-2");
    await expect(dispatcher.dispatch(operation)).resolves.toMatchObject({
      status: "completed",
      recovery: { recordId: "restore-folder-2" }
    });

    await expect(repository.read(deletion.recovery.recordId)).resolves.toMatchObject({
      status: "available",
      value: {
        review: {
          status: "resolved",
          resolution: { appliedRecoveryId: "restore-folder-2" }
        }
      }
    });
    await expect(repository.read("restore-folder-2")).resolves.toEqual({ status: "unavailable" });
    const restoreRecord = await repository.read("restore-folder-2");
    if (restoreRecord.status !== "available") throw new Error("Restore Apply record is unavailable");
    expect(restoreRecord.value.effects).toContainEqual(expect.objectContaining({
      id: "restore-category-folder",
      state: "succeeded",
      output: expect.objectContaining({ nativeId: "native-2" })
    }));
    expect(requireTreeNode(adapter.snapshot(), "native-2")).toMatchObject({
      title: "Development",
      parentId: fixture.categoryHomeId
    });
    expect(requireTreeNode(adapter.snapshot(), "chromium-reference").parentId).toBe("native-2");

    const callsAfterApply = adapter.calls.length;
    await expect(dispatcher.dispatch(operation)).resolves.toMatchObject({
      status: "rejected",
      code: "restore-preview-unavailable"
    });
    expect(adapter.calls).toHaveLength(callsAfterApply);
  });

  it("persists a created Category Folder binding across a partial Restore retry", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher, repository } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      adaptChromiumBookmarkTree,
      "retry-folder"
    );
    const deletion = await dispatcher.dispatch({
      type: "delete-category-folder",
      folderId: "chromium-development"
    });
    if (
      deletion.recovery?.revision === undefined
      || deletion.recovery.restorePreview === undefined
    ) {
      throw new Error("Category Folder Restore Preview metadata is unavailable");
    }
    adapter.failNext("move", new Error("controlled child restore failure"));

    await expect(dispatcher.dispatch({
      type: "apply-restore-preview",
      recoveryId: deletion.recovery.recordId,
      expectedRevision: deletion.recovery.revision,
      previewToken: deletion.recovery.restorePreview.token
    })).resolves.toMatchObject({
      status: "partial",
      recovery: { recordId: "retry-folder-2" }
    });

    const sourceAfterPartial = await repository.read(deletion.recovery.recordId);
    if (
      sourceAfterPartial.status !== "available"
      || sourceAfterPartial.value.review?.status !== "active-preview"
    ) {
      throw new Error("Partial Restore source Preview is unavailable");
    }
    expect(sourceAfterPartial.value.review.preview).toMatchObject({
      restoreEffectOutputs: [{
        effectId: "restore-category-folder",
        nativeId: "native-2"
      }]
    });

    const retryPreview = await dispatcher.previewRestore({
      recoveryId: deletion.recovery.recordId,
      expectedRevision: sourceAfterPartial.value.revision
    });
    if (retryPreview.status !== "available") throw new Error(retryPreview.code);
    expect(retryPreview.preview.items).toMatchObject([
      { itemId: "delete-category-folder:folder", status: "already-restored" },
      { itemId: "delete-category-folder:child:0", status: "restore" },
      { itemId: "delete-category-folder:transfer-folder", status: "restore" }
    ]);
    const callsBeforeRetry = adapter.calls.length;

    await expect(dispatcher.dispatch({
      type: "apply-restore-preview",
      recoveryId: deletion.recovery.recordId,
      expectedRevision: retryPreview.revision,
      previewToken: retryPreview.preview.token
    })).resolves.toMatchObject({
      status: "completed",
      recovery: { recordId: "retry-folder-3" }
    });
    expect(adapter.calls.slice(callsBeforeRetry)).toEqual([
      { operation: "getTree" },
      {
        operation: "move",
        id: "chromium-reference",
        destination: { parentId: "native-2", index: 0 }
      },
      { operation: "remove", id: "native-1" },
      { operation: "getTree" }
    ]);
    await expect(repository.read(deletion.recovery.recordId)).resolves.toMatchObject({
      status: "available",
      value: { review: { status: "resolved" } }
    });
    expect(requireTreeNode(adapter.snapshot(), "chromium-reference").parentId).toBe("native-2");
  });

  it("does not recreate a bound Category Folder that disappeared before retry", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher, repository } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      adaptChromiumBookmarkTree,
      "missing-bound-folder"
    );
    const deletion = await dispatcher.dispatch({
      type: "delete-category-folder",
      folderId: "chromium-development"
    });
    if (
      deletion.recovery?.revision === undefined
      || deletion.recovery.restorePreview === undefined
    ) {
      throw new Error("Category Folder Restore Preview metadata is unavailable");
    }
    adapter.failNext("move", new Error("controlled child restore failure"));
    await dispatcher.dispatch({
      type: "apply-restore-preview",
      recoveryId: deletion.recovery.recordId,
      expectedRevision: deletion.recovery.revision,
      previewToken: deletion.recovery.restorePreview.token
    });

    const sourceAfterPartial = await repository.read(deletion.recovery.recordId);
    if (sourceAfterPartial.status !== "available") {
      throw new Error("Partial Restore source Preview is unavailable");
    }
    if (!fixture.categoryHomeId) {
      throw new Error("Category Home fixture is unavailable");
    }
    const externallyChanged = adapter.snapshot() as PlatformBookmarkNode[];
    const categoryHome = requireTreeNode(externallyChanged, fixture.categoryHomeId);
    categoryHome.children = (categoryHome.children ?? [])
      .filter((node) => node.id !== "native-2")
      .map((node, index) => ({ ...node, index }));
    adapter.replaceTree(externallyChanged);

    const preview = await dispatcher.previewRestore({
      recoveryId: deletion.recovery.recordId,
      expectedRevision: sourceAfterPartial.value.revision
    });
    if (preview.status !== "available") throw new Error(preview.code);
    const createCallsBeforeApply = adapter.calls.filter((call) => call.operation === "create").length;
    const applied = await dispatcher.dispatch({
      type: "apply-restore-preview",
      recoveryId: deletion.recovery.recordId,
      expectedRevision: preview.revision,
      previewToken: preview.preview.token
    });
    const createCallsAfterApply = adapter.calls.filter((call) => call.operation === "create").length;

    expect({
      folderStatus: preview.preview.items.find(
        (item) => item.itemId === "delete-category-folder:folder"
      )?.status,
      appliedStatus: applied.status,
      appliedCode: "code" in applied ? applied.code : undefined,
      createCallDelta: createCallsAfterApply - createCallsBeforeApply
    }).toEqual({
      folderStatus: "conflict",
      appliedStatus: "rejected",
      appliedCode: "restore-preview-unavailable",
      createCallDelta: 0
    });
  });

  it("fails closed when the source Preview binding checkpoint is unavailable", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const recovery = createFaultableRecoveryDispatcher(adapter, "uncheckpointed-source");
    const deletion = await recovery.dispatcher.dispatch({
      type: "delete-category-folder",
      folderId: "chromium-development"
    });
    if (
      deletion.recovery?.revision === undefined
      || deletion.recovery.restorePreview === undefined
    ) {
      throw new Error("Category Folder Restore Preview metadata is unavailable");
    }
    const operation = {
      type: "apply-restore-preview" as const,
      recoveryId: deletion.recovery.recordId,
      expectedRevision: deletion.recovery.revision,
      previewToken: deletion.recovery.restorePreview.token
    };
    recovery.failNextTransition("revise-preview");

    await expect(recovery.dispatcher.dispatch(operation)).resolves.toMatchObject({
      status: "indeterminate",
      code: "recovery-checkpoint-unavailable",
      recovery: { recordId: "uncheckpointed-source-2" }
    });
    const callsAfterApply = adapter.calls.length;
    await expect(recovery.dispatcher.dispatch(operation)).resolves.toMatchObject({
      status: "rejected",
      code: "backup-unavailable"
    });
    expect(adapter.calls).toHaveLength(callsAfterApply);
  });

  it("persists the completed binding before resolving the source Preview", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const recovery = createFaultableRecoveryDispatcher(adapter, "unresolved-source");
    const deletion = await recovery.dispatcher.dispatch({
      type: "delete-category-folder",
      folderId: "chromium-development"
    });
    if (
      deletion.recovery?.revision === undefined
      || deletion.recovery.restorePreview === undefined
    ) {
      throw new Error("Category Folder Restore Preview metadata is unavailable");
    }
    const operation = {
      type: "apply-restore-preview" as const,
      recoveryId: deletion.recovery.recordId,
      expectedRevision: deletion.recovery.revision,
      previewToken: deletion.recovery.restorePreview.token
    };
    recovery.failNextTransition("resolve-preview");

    await expect(recovery.dispatcher.dispatch(operation)).resolves.toMatchObject({
      status: "indeterminate",
      code: "recovery-checkpoint-unavailable",
      recovery: { recordId: "unresolved-source-2" }
    });
    await expect(recovery.repository.read(deletion.recovery.recordId)).resolves.toMatchObject({
      status: "available",
      value: {
        review: {
          status: "active-preview",
          preview: {
            restoreEffectOutputs: [{
              effectId: "restore-category-folder",
              nativeId: "native-2"
            }]
          }
        }
      }
    });
    const callsAfterApply = adapter.calls.length;
    await expect(recovery.dispatcher.dispatch(operation)).resolves.toMatchObject({
      status: "rejected",
      code: "backup-unavailable"
    });
    expect(adapter.calls).toHaveLength(callsAfterApply);

    const restarted = createBookmarkOperationDispatcher({
      adapter,
      projectTree: adaptChromiumBookmarkTree,
      recovery: {
        repository: recovery.repository,
        nextId: () => "unresolved-source-restarted"
      }
    });
    await expect(restarted.dispatch(operation)).resolves.toMatchObject({
      status: "rejected",
      code: "restore-preview-unavailable"
    });
    expect(adapter.calls).toHaveLength(callsAfterApply);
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

  it("prepares protected evidence before explicitly confirming its release", async () => {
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

    const prepared = await dispatcher.prepareRecoveryExport({
      recordId: deletion.recovery.recordId,
      expectedRevision: deletion.recovery.revision
    });
    expect(prepared).toMatchObject({
      status: "prepared",
      recordId: deletion.recovery.recordId,
      sourceRevision: deletion.recovery.revision
    });
    if (prepared.status !== "prepared") throw new Error(`Recovery export failed: ${prepared.status}`);
    expect(JSON.parse(prepared.bytes)).toMatchObject({
      id: deletion.recovery.recordId,
      revision: deletion.recovery.revision,
      protection: "protected",
      review: { status: "active-preview" }
    });
    const released = await dispatcher.confirmRecoveryExportRelease({
      recordId: prepared.recordId,
      expectedRevision: prepared.sourceRevision
    });
    if (released.status !== "released") throw new Error(`Recovery release failed: ${released.status}`);
    await expect(dispatcher.removeRecoveryRecord({
      recordId: deletion.recovery.recordId,
      expectedRevision: released.releasedRevision
    })).resolves.toEqual({
      status: "removed",
      recordId: deletion.recovery.recordId
    });
    await expect(dispatcher.prepareRecoveryExport({
      recordId: deletion.recovery.recordId,
      expectedRevision: released.releasedRevision
    })).resolves.toEqual({
      status: "missing",
      recordId: deletion.recovery.recordId
    });
  });

  it("does not generate a Restore Preview after its evidence is exported", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      adaptChromiumBookmarkTree,
      "exported-preview"
    );
    const deletion = await dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId]
    });
    if (
      deletion.recovery?.revision === undefined
      || deletion.recovery.restorePreview === undefined
    ) {
      throw new Error("Deletion recovery metadata is unavailable");
    }
    const prepared = await dispatcher.prepareRecoveryExport({
      recordId: deletion.recovery.recordId,
      expectedRevision: deletion.recovery.revision
    });
    if (prepared.status !== "prepared") throw new Error(`Recovery export failed: ${prepared.status}`);
    const released = await dispatcher.confirmRecoveryExportRelease({
      recordId: prepared.recordId,
      expectedRevision: prepared.sourceRevision
    });
    if (released.status !== "released") throw new Error(`Recovery release failed: ${released.status}`);
    const createCallsBeforePreview = adapter.calls.filter((call) => call.operation === "create").length;

    await expect(dispatcher.previewRestore({
      recoveryId: deletion.recovery.recordId,
      expectedRevision: released.releasedRevision
    })).resolves.toEqual({
      status: "rejected",
      code: "restore-ineligible"
    });
    await expect(dispatcher.dispatch({
      type: "apply-restore-preview",
      recoveryId: deletion.recovery.recordId,
      expectedRevision: released.releasedRevision,
      previewToken: deletion.recovery.restorePreview.token
    })).resolves.toMatchObject({
      status: "rejected",
      code: "restore-preview-unavailable"
    });
    expect(adapter.calls.filter((call) => call.operation === "create")).toHaveLength(
      createCallsBeforePreview
    );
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
  failNextRead(recordId: string): void;
}> {
  const store = new InMemoryRecoveryRecordStore();
  const durableRepository = createRecoveryRepository({ store, now: () => 1_000 });
  let transitionToFail: Parameters<RecoveryRepository["transition"]>[0]["type"] | undefined;
  let readToFail: string | undefined;
  const repository: RecoveryRepository = {
    ...durableRepository,
    read: async (recordId) => {
      if (recordId === readToFail) {
        readToFail = undefined;
        return { status: "unavailable" };
      }
      return durableRepository.read(recordId);
    },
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
    },
    failNextRead(recordId) {
      readToFail = recordId;
    }
  };
}
