import { describe, expect, it } from "vitest";
import {
  type MoveBookmarksOperation
} from "../../../src/background/bookmarkOperationDispatcher";
import { toLegacyMoveBookmarksResult } from "../../../src/background/legacyBookmarkOperationResponses";
import {
  adaptChromiumBookmarkTree,
  type ChromiumBookmarkNode
} from "../../../src/bookmarks/platformBookmarkAdapters";
import type { BookmarkNode } from "../../../src/shared/types";
import { createChromiumBookmarkTreeFixture } from "../fixtures/bookmark-trees";
import { InMemoryNativeBookmarkAdapter } from "../support/in-memory-native-bookmark-adapter";
import { createRecoveryBackedBookmarkDispatcher } from "../support/recovery-backed-bookmark-dispatcher";

describe("Legacy manual bookmark batch response", () => {
  it("preserves ordered successes and failures from one Dispatcher operation", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      (tree: BookmarkNode[]) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    );
    const operation: MoveBookmarksOperation = {
      type: "move-bookmarks",
      items: [fixture.readableBookmarkId, "stale-bookmark"].map((bookmarkId) => ({
        bookmarkId,
        destination: {
          type: "category-folder" as const,
          folderId: "chromium-development"
        }
      }))
    };

    const outcome = await dispatcher.dispatch(operation);
    const result = toLegacyMoveBookmarksResult(outcome, operation);

    expect(result).toMatchObject({
      status: "partial",
      movedIds: [fixture.readableBookmarkId],
      failed: [
        {
          id: "stale-bookmark",
          categoryId: "chromium-development",
          code: "bookmark-not-found"
        }
      ]
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "move",
        id: fixture.readableBookmarkId,
        destination: { parentId: "chromium-development" }
      },
      { operation: "getTree" }
    ]);
  });
});
