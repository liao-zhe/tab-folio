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
});
