import { describe, expect, it } from "vitest";
import { createBookmarkOperationDispatcher } from "../../../src/background/bookmarkOperationDispatcher";
import { adaptChromiumBookmarkTree } from "../../../src/bookmarks/platformBookmarkAdapters";
import { createChromiumBookmarkTreeFixture } from "../fixtures/bookmark-trees";
import { InMemoryNativeBookmarkAdapter } from "../support/in-memory-native-bookmark-adapter";
import { createRecoveryBackedBookmarkDispatcher } from "../support/recovery-backed-bookmark-dispatcher";

describe("Recovery discovery through the Bookmark Operation Dispatcher", () => {
  it("lists durable records in FIFO order after the active write settles", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const heldRemove = adapter.holdNext("remove");
    const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      adaptChromiumBookmarkTree,
      "listed-recovery"
    );
    const deletion = dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId]
    });
    await heldRemove.entered;

    let listSettled = false;
    const listed = dispatcher.listRecoveryRecords().then((result) => {
      listSettled = true;
      return result;
    });
    await Promise.resolve();
    expect(listSettled).toBe(false);

    heldRemove.release();
    await expect(deletion).resolves.toMatchObject({ status: "completed" });
    await expect(listed).resolves.toMatchObject({
      status: "available",
      value: [{
        id: "listed-recovery-1",
        review: { status: "active-preview" }
      }]
    });
  });

  it("rediscovers exact Direct Undo from durable evidence after the Dispatcher reloads", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher, repository } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      adaptChromiumBookmarkTree,
      "reloaded-recovery"
    );
    await expect(dispatcher.dispatch({
      type: "rename-category-folder",
      folderId: "chromium-development",
      title: "Engineering"
    })).resolves.toMatchObject({
      status: "completed",
      recovery: { recordId: "reloaded-recovery-1" }
    });
    const reloaded = createBookmarkOperationDispatcher({
      adapter,
      projectTree: adaptChromiumBookmarkTree,
      recovery: { repository, nextId: () => "unused-reloaded-id" }
    });
    const callsBeforeList = adapter.calls.length;

    await expect(reloaded.listRecoveryRecords()).resolves.toMatchObject({
      status: "available",
      value: [{
        id: "reloaded-recovery-1",
        state: "completed",
        directUndo: {
          type: "direct-undo",
          recoveryId: "reloaded-recovery-1"
        }
      }]
    });
    expect(adapter.calls.slice(callsBeforeList).map((call) => call.operation)).toEqual([
      "getTree"
    ]);
  });

  it("activates Restore Preview during reload discovery when fresh native state drifted", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher, repository } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      adaptChromiumBookmarkTree,
      "drifted-recovery"
    );
    await dispatcher.dispatch({
      type: "rename-category-folder",
      folderId: "chromium-development",
      title: "Engineering"
    });
    await adapter.update("chromium-development", { title: "Externally renamed" });
    const reloaded = createBookmarkOperationDispatcher({
      adapter,
      projectTree: adaptChromiumBookmarkTree,
      recovery: { repository, nextId: () => "unused-drifted-id" }
    });
    const callsBeforeList = adapter.calls.length;

    const listed = await reloaded.listRecoveryRecords();

    expect(listed).toMatchObject({
      status: "available",
      value: [{
        id: "drifted-recovery-1",
        state: "completed",
        protection: "protected",
        review: {
          status: "active-preview",
          preview: {
            items: [{
              itemId: "rename-category-folder:0",
              status: "conflict",
              reason: "current-state-drifted"
            }]
          }
        }
      }]
    });
    if (listed.status !== "available") throw new Error(listed.status);
    expect(listed.value[0]).not.toHaveProperty("directUndo");
    expect(adapter.calls.slice(callsBeforeList).map((call) => call.operation)).toEqual([
      "getTree"
    ]);

    const raw = await repository.list();
    if (raw.status !== "available") throw new Error(raw.status);
    expect(raw.value[0]).toMatchObject({ review: { status: "active-preview" } });
    expect(raw.value[0]).not.toHaveProperty("directUndo");

    const callsBeforeStaleUndo = adapter.calls.length;
    await expect(reloaded.dispatch({
      type: "direct-undo",
      recoveryId: "drifted-recovery-1"
    })).resolves.toMatchObject({
      status: "rejected",
      code: "direct-undo-unavailable"
    });
    expect(adapter.calls).toHaveLength(callsBeforeStaleUndo);
  });

  it("does not rediscover completed undo records, their sources, or delete batches", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher, repository } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      adaptChromiumBookmarkTree,
      "ineligible-recovery"
    );
    const created = await dispatcher.dispatch({
      type: "create-category-folder",
      title: "Design"
    });
    if (!created.recovery?.directUndo) {
      throw new Error("Folder creation did not expose Direct Undo");
    }
    await expect(dispatcher.dispatch(created.recovery.directUndo)).resolves.toMatchObject({
      status: "completed",
      recovery: { recordId: "ineligible-recovery-2" }
    });
    await dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId]
    });
    const reloaded = createBookmarkOperationDispatcher({
      adapter,
      projectTree: adaptChromiumBookmarkTree,
      recovery: { repository, nextId: () => "unused-ineligible-id" }
    });
    const callsBeforeList = adapter.calls.length;

    const listed = await reloaded.listRecoveryRecords();

    if (listed.status !== "available") throw new Error(listed.status);
    const createdRecord = listed.value.find((record) => record.id === "ineligible-recovery-1");
    const undoRecord = listed.value.find((record) => record.id === "ineligible-recovery-2");
    const deleteRecord = listed.value.find((record) => record.id === "ineligible-recovery-3");
    expect(createdRecord).toBeDefined();
    expect(createdRecord).not.toHaveProperty("directUndo");
    expect(createdRecord).not.toHaveProperty("review");
    expect(undoRecord).toMatchObject({
      operation: "direct-undo",
      undoOf: "ineligible-recovery-1"
    });
    expect(undoRecord).not.toHaveProperty("directUndo");
    expect(deleteRecord).toMatchObject({
      operation: "delete-bookmarks",
      review: { status: "active-preview" }
    });
    expect(deleteRecord).not.toHaveProperty("directUndo");
    expect(adapter.calls.slice(callsBeforeList).filter((call) =>
      call.operation !== "getTree"
    )).toEqual([]);

    const callsBeforeStaleUndo = adapter.calls.length;
    await expect(reloaded.dispatch({
      type: "direct-undo",
      recoveryId: "ineligible-recovery-1"
    })).resolves.toMatchObject({
      status: "rejected",
      code: "direct-undo-unavailable"
    });
    expect(adapter.calls).toHaveLength(callsBeforeStaleUndo);
  });

  it("prepares and confirms export through the Dispatcher", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      adaptChromiumBookmarkTree,
      "exported-recovery"
    );
    const deletion = await dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId]
    });
    if (deletion.recovery?.revision === undefined) {
      throw new Error("Deletion Recovery revision is unavailable");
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
    if (prepared.status !== "prepared") throw new Error(prepared.status);
    expect(JSON.parse(prepared.bytes)).toMatchObject({
      id: deletion.recovery.recordId,
      revision: deletion.recovery.revision,
      protection: "protected",
      review: { status: "active-preview" }
    });
    await expect(dispatcher.listRecoveryRecords()).resolves.toMatchObject({
      status: "available",
      value: [{
        id: deletion.recovery.recordId,
        revision: deletion.recovery.revision,
        protection: "protected"
      }]
    });

    await expect(dispatcher.confirmRecoveryExportRelease({
      recordId: prepared.recordId,
      expectedRevision: prepared.sourceRevision
    })).resolves.toEqual({
      status: "released",
      recordId: deletion.recovery.recordId,
      exportedRevision: deletion.recovery.revision,
      releasedRevision: deletion.recovery.revision + 1
    });
    await expect(dispatcher.listRecoveryRecords()).resolves.toMatchObject({
      status: "available",
      value: [{
        id: deletion.recovery.recordId,
        revision: deletion.recovery.revision + 1,
        state: "completed",
        protection: "evictable",
        evidenceDisposition: {
          status: "exported",
          exportedRevision: deletion.recovery.revision
        },
        review: { status: "active-preview" }
      }]
    });
  });
});
