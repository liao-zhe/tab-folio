import { describe, expect, it } from "vitest";
import {
  toLegacyBookmarkMutationResult,
  toLegacyCategoryCommandResult,
  toLegacyReorderResult,
  toLegacySaveBookmarkResult
} from "../../../src/background/legacyBookmarkOperationResponses";
import { adaptChromiumBookmarkTree } from "../../../src/bookmarks/platformBookmarkAdapters";
import { createChromiumBookmarkTreeFixture } from "../fixtures/bookmark-trees";

describe("Legacy response translators retained for compatibility windows", () => {
  it("preserves Recovery and Direct Undo metadata on protected legacy success responses", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const snapshot = adaptChromiumBookmarkTree(fixture.tree);
    const recovery = {
      recordId: "recovery-protected-1",
      directUndo: {
        type: "direct-undo" as const,
        recoveryId: "recovery-protected-1"
      }
    };
    const translate = [
      () => toLegacyCategoryCommandResult({
        status: "completed",
        snapshot,
        recovery,
        report: {
          operation: "create-category-folder",
          items: [{
            inputIndex: 0,
            status: "applied",
            code: "category-folder-created",
            nativeId: "created-category"
          }]
        }
      }),
      () => toLegacySaveBookmarkResult({
        status: "completed",
        snapshot,
        recovery,
        report: {
          operation: "save-bookmark",
          items: [{
            inputIndex: 0,
            status: "applied",
            code: "bookmark-created",
            nativeId: fixture.readableBookmarkId
          }]
        }
      }),
      () => toLegacyBookmarkMutationResult({
        status: "completed",
        snapshot,
        recovery,
        report: {
          operation: "move-bookmark",
          items: [{
            inputIndex: 0,
            status: "applied",
            code: "bookmark-moved",
            nativeId: fixture.readableBookmarkId
          }]
        }
      }, {
        type: "move-bookmark",
        bookmarkId: fixture.readableBookmarkId,
        destination: { type: "category-folder", folderId: "chromium-development" }
      }),
      () => toLegacyReorderResult({
        status: "completed",
        snapshot,
        recovery,
        report: {
          operation: "reorder-category-folder",
          items: [{
            inputIndex: 0,
            status: "applied",
            code: "category-folder-reordered",
            nativeId: "chromium-development"
          }]
        }
      }, "chromium-development")
    ];

    for (const createResponse of translate) {
      expect(createResponse()).toMatchObject({ recovery });
    }
  });
});
