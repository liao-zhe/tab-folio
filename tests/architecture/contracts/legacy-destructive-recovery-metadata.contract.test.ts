import { describe, expect, it } from "vitest";
import type {
  ClassificationCompatibilityOperation,
  ImportCompatibilityOperation,
  MoveBookmarksOperation,
  OperationReport,
  WriteThroughOutcome
} from "../../../src/background/bookmarkOperationDispatcher";
import {
  toLegacyClassificationResult,
  toLegacyDeleteCategoryResult,
  toLegacyImportResult,
  toLegacyMoveBookmarksResult,
  toLegacyRemoveBookmarksResult
} from "../../../src/background/legacyBookmarkOperationResponses";
import { adaptChromiumBookmarkTree } from "../../../src/bookmarks/platformBookmarkAdapters";
import { createChromiumBookmarkTreeFixture } from "../fixtures/bookmark-trees";

describe("Legacy destructive response Recovery metadata", () => {
  it("preserves the Recovery Record id for remove-bookmarks", () => {
    const outcome = completedOutcome({
      operation: "delete-bookmarks",
      items: [{
        inputIndex: 0,
        status: "applied",
        code: "bookmark-deleted",
        nativeId: fixture.readableBookmarkId
      }]
    });

    const result = toLegacyRemoveBookmarksResult(outcome, [fixture.readableBookmarkId]);

    expect(result.recovery?.recordId).toBe(recoveryRecordId);
  });

  it("preserves the Recovery Record id for delete-category-folder", () => {
    const outcome = completedOutcome({
      operation: "delete-category-folder",
      items: [{
        inputIndex: 0,
        status: "applied",
        code: "category-folder-deleted",
        nativeId: "chromium-development"
      }],
      details: {
        kind: "category-folder-delete",
        categoryId: "chromium-development",
        folderId: "chromium-development",
        steps: [{
          stepIndex: 0,
          role: "remove-folder",
          status: "applied",
          code: "category-folder-deleted",
          nativeId: "chromium-development",
          title: "Development"
        }]
      }
    });

    const result = toLegacyDeleteCategoryResult(outcome, "chromium-development");

    expect(result.recovery?.recordId).toBe(recoveryRecordId);
  });

  it("preserves the Recovery Record id for move and classification batches", () => {
    const move: MoveBookmarksOperation = {
      type: "move-bookmarks",
      items: [{
        bookmarkId: fixture.readableBookmarkId,
        destination: { type: "category-folder", folderId: "chromium-development" }
      }]
    };
    const classification: ClassificationCompatibilityOperation = {
      type: "apply-classification-preview-compatibility",
      items: [{
        bookmarkId: fixture.readableBookmarkId,
        destination: { type: "category-folder", folderId: "chromium-development" }
      }]
    };

    const results = [
      toLegacyMoveBookmarksResult(completedMoveOutcome(move.type), move),
      toLegacyClassificationResult(completedMoveOutcome(classification.type), classification)
    ];

    for (const result of results) {
      expect(result.recovery?.recordId).toBe(recoveryRecordId);
    }
  });

  it("preserves the Recovery Record id for import batches", () => {
    const operation: ImportCompatibilityOperation = {
      type: "apply-import-preview-compatibility",
      items: [{
        previewId: "preview-1",
        title: "Imported",
        url: "https://imported.example/",
        destination: { type: "category-folder", folderId: "chromium-development" }
      }]
    };
    const outcome = completedOutcome({
      operation: operation.type,
      items: [{
        inputIndex: 0,
        status: "applied",
        code: "bookmark-created",
        nativeId: "imported-bookmark"
      }]
    });

    const result = toLegacyImportResult(outcome, operation);

    expect(result.recovery?.recordId).toBe(recoveryRecordId);
  });
});

const fixture = createChromiumBookmarkTreeFixture();
const snapshot = adaptChromiumBookmarkTree(fixture.tree);
const recoveryRecordId = "recovery-legacy-destructive";

function completedOutcome(report: OperationReport): WriteThroughOutcome {
  return {
    status: "completed",
    snapshot,
    recovery: { recordId: recoveryRecordId },
    report
  };
}

function completedMoveOutcome(
  operation: MoveBookmarksOperation["type"] | ClassificationCompatibilityOperation["type"]
): WriteThroughOutcome {
  return completedOutcome({
    operation,
    items: [{
      inputIndex: 0,
      status: "applied",
      code: "bookmark-moved",
      nativeId: fixture.readableBookmarkId
    }]
  });
}
