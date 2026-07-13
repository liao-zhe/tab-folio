import { describe, expect, it } from "vitest";
import {
  type SnapshotWriteThroughOutcome,
  type WriteThroughOutcome
} from "../../../src/background/bookmarkOperationDispatcher";
import {
  toLegacyDeleteCategoryResult
} from "../../../src/background/legacyBookmarkOperationResponses";
import type { PlatformTreeProjection } from "../../../src/bookmarks/categoryHomeLocator";
import {
  adaptChromiumBookmarkTree,
  type ChromiumBookmarkNode
} from "../../../src/bookmarks/platformBookmarkAdapters";
import type { BookmarkNode } from "../../../src/shared/types";
import { createChromiumBookmarkTreeFixture } from "../fixtures/bookmark-trees";
import { InMemoryNativeBookmarkAdapter } from "../support/in-memory-native-bookmark-adapter";
import { createRecoveryBackedBookmarkDispatcher } from "../support/recovery-backed-bookmark-dispatcher";

describe("Legacy delete Category Folder response", () => {
  it("preserves the active Category after deleting an empty folder", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    categoryHome?.children?.push({
      id: "chromium-empty",
      parentId: fixture.categoryHomeId,
      title: "Empty",
      children: []
    });
    const dispatcher = createDispatcher(new InMemoryNativeBookmarkAdapter(fixture.tree));

    const outcome = await dispatcher.dispatch({
      type: "delete-category-folder",
      folderId: "chromium-empty"
    });

    expect(outcome).toMatchObject({ status: "completed" });
    expect(outcome.report.details).toEqual({
      kind: "category-folder-delete",
      categoryId: "chromium-development",
      folderId: "chromium-empty",
      steps: [
        {
          stepIndex: 0,
          role: "remove-folder",
          status: "applied",
          code: "category-folder-deleted",
          nativeId: "chromium-empty",
          title: "Empty"
        }
      ]
    });
    expect(
      toLegacyDeleteCategoryResult(withDecoySnapshot(outcome), "chromium-empty")
    ).toEqual({
      status: "deleted",
      categoryId: "chromium-development",
      folderId: "chromium-empty",
      transferFolderId: undefined,
      movedIds: [],
      failed: [],
      ...(outcome.recovery === undefined ? {} : { recovery: outcome.recovery }),
      tree: decoySnapshot
    });
  });

  it("preserves the transfer folder and moved ids after a successful non-empty delete", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const dispatcher = createDispatcher(new InMemoryNativeBookmarkAdapter(fixture.tree));

    const outcome = await dispatcher.dispatch({
      type: "delete-category-folder",
      folderId: "chromium-development"
    });

    expect(outcome).toMatchObject({ status: "completed" });
    expect(outcome.report.details).toEqual({
      kind: "category-folder-delete",
      categoryId: "native-1",
      folderId: "chromium-development",
      transferFolderId: "native-1",
      steps: [
        {
          stepIndex: 1,
          role: "transfer-bookmark",
          status: "applied",
          code: "bookmark-moved",
          nativeId: "chromium-reference",
          title: "Reference"
        },
        {
          stepIndex: 2,
          role: "remove-folder",
          status: "applied",
          code: "category-folder-deleted",
          nativeId: "chromium-development",
          title: "Development"
        }
      ]
    });
    expect(
      toLegacyDeleteCategoryResult(withDecoySnapshot(outcome), "chromium-development")
    ).toEqual({
      status: "deleted",
      categoryId: "native-1",
      folderId: "chromium-development",
      transferFolderId: "native-1",
      movedIds: ["chromium-reference"],
      failed: [],
      ...(outcome.recovery === undefined ? {} : { recovery: outcome.recovery }),
      tree: decoySnapshot
    });
  });

  it("preserves successful moves and item-level failures after a partial delete", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    const source = categoryHome?.children?.find(
      (node) => node.id === "chromium-development"
    );
    source?.children?.push({
      id: "second-child",
      parentId: "chromium-development",
      title: "Second",
      url: "https://second.example/"
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failNext("move", new Error("controlled transfer failure"));
    const dispatcher = createDispatcher(adapter);
    const outcome = await dispatcher.dispatch({
      type: "delete-category-folder",
      folderId: "chromium-development"
    });

    expect(outcome).toMatchObject({ status: "partial" });
    expect(outcome.report.details).toEqual({
      kind: "category-folder-delete",
      categoryId: "chromium-development",
      folderId: "chromium-development",
      transferFolderId: "native-1",
      steps: [
        {
          stepIndex: 1,
          role: "transfer-bookmark",
          status: "failed",
          code: "native-move-failed",
          nativeId: "chromium-reference",
          title: "Reference",
          diagnostic: "controlled transfer failure"
        },
        {
          stepIndex: 2,
          role: "transfer-bookmark",
          status: "applied",
          code: "bookmark-moved",
          nativeId: "second-child",
          title: "Second"
        },
        {
          stepIndex: 3,
          role: "remove-folder",
          status: "not-attempted",
          code: "batch-stopped",
          nativeId: "chromium-development",
          title: "Development",
          diagnostic: "A required transfer step did not apply"
        }
      ]
    });
    expect(
      toLegacyDeleteCategoryResult(withDecoySnapshot(outcome), "chromium-development")
    ).toEqual({
      status: "partial",
      categoryId: "chromium-development",
      folderId: "chromium-development",
      transferFolderId: "native-1",
      movedIds: ["second-child"],
      failed: [{
        id: "chromium-reference",
        title: "Reference",
        code: "native-move-failed"
      }],
      ...(outcome.recovery === undefined ? {} : { recovery: outcome.recovery }),
      tree: decoySnapshot
    });
  });

  it("reports a failed transfer-folder create with a fresh Snapshot", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failNext("create", new Error("controlled transfer folder create failure"));
    const dispatcher = createDispatcher(adapter);

    const outcome = await dispatcher.dispatch({
      type: "delete-category-folder",
      folderId: "chromium-development"
    });

    expect(outcome).toMatchObject({ status: "partial" });
    expect(outcome.report.details).toEqual({
      kind: "category-folder-delete",
      categoryId: "chromium-development",
      folderId: "chromium-development",
      steps: [
        {
          stepIndex: 0,
          role: "create-transfer-folder",
          status: "failed",
          code: "native-create-failed",
          nativeId: "chromium-development",
          title: "Development",
          diagnostic: "controlled transfer folder create failure"
        }
      ]
    });
    expect(
      toLegacyDeleteCategoryResult(withDecoySnapshot(outcome), "chromium-development")
    ).toEqual({
      status: "partial",
      categoryId: "chromium-development",
      folderId: "chromium-development",
      transferFolderId: undefined,
      movedIds: [],
      failed: [{
        id: "chromium-development",
        title: "Development",
        code: "native-create-failed"
      }],
      ...(outcome.recovery === undefined ? {} : { recovery: outcome.recovery }),
      tree: decoySnapshot
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "create",
        input: {
          parentId: fixture.categoryHomeId,
          title: "\u672a\u5206\u7c7b"
        }
      },
      { operation: "getTree" }
    ]);
  });

  it("preserves a folder removal failure after successful transfers", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failNext("remove", new Error("controlled removal failure"));
    const dispatcher = createDispatcher(adapter);

    const outcome = await dispatcher.dispatch({
      type: "delete-category-folder",
      folderId: "chromium-development"
    });

    expect(outcome).toMatchObject({ status: "partial" });
    expect(outcome.report.details).toEqual({
      kind: "category-folder-delete",
      categoryId: "chromium-development",
      folderId: "chromium-development",
      transferFolderId: "native-1",
      steps: [
        {
          stepIndex: 1,
          role: "transfer-bookmark",
          status: "applied",
          code: "bookmark-moved",
          nativeId: "chromium-reference",
          title: "Reference"
        },
        {
          stepIndex: 2,
          role: "remove-folder",
          status: "failed",
          code: "native-remove-failed",
          nativeId: "chromium-development",
          title: "Development",
          diagnostic: "controlled removal failure"
        }
      ]
    });
    expect(
      toLegacyDeleteCategoryResult(withDecoySnapshot(outcome), "chromium-development")
    ).toEqual({
      status: "partial",
      categoryId: "chromium-development",
      folderId: "chromium-development",
      transferFolderId: "native-1",
      movedIds: ["chromium-reference"],
      failed: [{
        id: "chromium-development",
        title: "Development",
        code: "native-remove-failed"
      }],
      ...(outcome.recovery === undefined ? {} : { recovery: outcome.recovery }),
      tree: decoySnapshot
    });
  });

  it("refuses to translate a rejection without an authoritative Snapshot", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failAt(1, new Error("planning tree unavailable"));
    const dispatcher = createDispatcher(adapter);

    const outcome = await dispatcher.dispatch({
      type: "delete-category-folder",
      folderId: "chromium-development"
    });

    expect(outcome).toMatchObject({
      status: "rejected",
      code: "plan-snapshot-unavailable"
    });
    expect(() => (
      toLegacyDeleteCategoryResult(outcome, "chromium-development")
    )).toThrow("plan-snapshot-unavailable");
    expect(adapter.calls).toEqual([{ operation: "getTree" }]);
  });
});

function createDispatcher(adapter: InMemoryNativeBookmarkAdapter) {
  return createRecoveryBackedBookmarkDispatcher(
    adapter,
    (tree: BookmarkNode[]) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
  ).dispatcher;
}

function withDecoySnapshot(outcome: WriteThroughOutcome): SnapshotWriteThroughOutcome {
  if (!("snapshot" in outcome)) {
    throw new Error("Delete Category Folder unexpectedly returned without a Snapshot");
  }
  return { ...outcome, snapshot: decoySnapshot };
}

const decoySnapshot: PlatformTreeProjection = {
  roots: [
    {
      id: "root",
      title: "",
      kind: "folder",
      rootRole: "root",
      children: [
        {
          id: "bookmarks-bar",
          parentId: "root",
          title: "Bookmarks Bar",
          kind: "folder",
          rootRole: "category-home",
          children: [
            {
              id: "snapshot-first-category",
              parentId: "bookmarks-bar",
              title: "First Category",
              kind: "folder",
              children: []
            },
            {
              id: "snapshot-uncategorized-decoy",
              parentId: "bookmarks-bar",
              title: "\u672a\u5206\u7c7b",
              kind: "folder",
              children: []
            }
          ]
        }
      ]
    }
  ],
  categoryHomeIdentity: {
    status: "supported",
    rootId: "root",
    expectedCategoryHomeId: "bookmarks-bar",
    categoryHomeRole: "category-home"
  }
};
