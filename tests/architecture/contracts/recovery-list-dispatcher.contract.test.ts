import { describe, expect, it } from "vitest";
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
