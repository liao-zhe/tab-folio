import { describe, expect, it } from "vitest";
import {
  createBookmarkMoveBatchRecoveryDraft,
  createBookmarkSaveRecoveryDraft,
  createCategoryFolderCreateRecoveryDraft,
  createCategoryFolderDeleteRecoveryDraft,
  type BookmarkMoveBatchRecoveryPlan
} from "../../../src/bookmarks/bookmarkRecoveryPlanning";
import { planBookmarkRestore } from "../../../src/bookmarks/bookmarkRestorePreview";
import { projectCanonicalTree, type CanonicalTree } from "../../../src/bookmarks/canonicalTree";
import {
  adaptChromiumBookmarkTree,
  adaptFirefoxBookmarkTree,
  type ChromiumBookmarkNode,
  type FirefoxBookmarkNode
} from "../../../src/bookmarks/platformBookmarkAdapters";
import type {
  RecoveryJsonValue,
  RecoveryRecord,
  RecoveryRecordDraft
} from "../../../src/recovery/recoveryRepository";
import {
  createChromiumBookmarkTreeFixture,
  type PlatformBookmarkNode
} from "../fixtures/bookmark-trees";

describe("Bookmark Recovery planning Restore evidence", () => {
  it("removes a created Category Folder by its checkpointed native id", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const canonical = chromiumCanonical(fixture.tree);
    const planned = canonical.planCategoryFolderMutation({
      type: "create-category-folder",
      title: "Design"
    });
    if (planned.status !== "planned") throw new Error("Category Folder create was not planned");
    const prepared = createCategoryFolderCreateRecoveryDraft({
      id: "recovery-create-folder",
      canonical,
      plan: planned.plan
    });
    requireNode(fixture.tree, "chromium-bar").children?.push({
      id: "created-design",
      parentId: "chromium-bar",
      index: 1,
      title: "Design",
      children: []
    });

    expect(planBookmarkRestore({
      record: completedRecord(prepared.draft, {
        "step-1": { nativeId: "created-design" }
      }),
      canonical: chromiumCanonical(fixture.tree)
    })).toMatchObject({
      status: "planned",
      preview: {
        items: [{ itemId: "create-category-folder:0", status: "restore" }]
      },
      application: {
        effects: [{
          itemId: "create-category-folder:0",
          type: "remove-node",
          node: { type: "native-id", id: "created-design" }
        }]
      }
    });
  });

  it("removes a saved bookmark before its newly created Uncategorized Folder", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const canonical = chromiumCanonical(fixture.tree);
    const planned = canonical.planBookmarkSave({
      type: "save-bookmark",
      title: "Vite",
      url: "https://vite.dev/guide/",
      destination: { type: "uncategorized" }
    });
    if (planned.status !== "planned") throw new Error("Uncategorized save was not planned");
    const prepared = createBookmarkSaveRecoveryDraft({
      id: "recovery-save",
      canonical,
      plan: planned.plan
    });
    requireNode(fixture.tree, "chromium-bar").children?.push({
      id: "created-uncategorized",
      parentId: "chromium-bar",
      index: 1,
      title: "\u672a\u5206\u7c7b",
      children: [{
        id: "created-bookmark",
        parentId: "created-uncategorized",
        index: 0,
        title: "Vite",
        url: "https://vite.dev/guide/"
      }]
    });

    expect(planBookmarkRestore({
      record: completedRecord(prepared.draft, {
        "step-1": { nativeId: "created-uncategorized" },
        "step-2": { nativeId: "created-bookmark" }
      }),
      canonical: chromiumCanonical(fixture.tree)
    })).toMatchObject({
      status: "planned",
      preview: {
        items: [
          { itemId: "save-bookmark:bookmark", status: "restore" },
          { itemId: "save-bookmark:uncategorized-folder", status: "restore" }
        ]
      },
      application: {
        effects: [
          {
            type: "remove-node",
            node: { type: "native-id", id: "created-bookmark" }
          },
          {
            type: "remove-node",
            node: { type: "native-id", id: "created-uncategorized" }
          }
        ]
      }
    });
  });

  it("moves a bookmark back before removing a created Uncategorized Folder", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const canonical = chromiumCanonical(fixture.tree);
    const plan: BookmarkMoveBatchRecoveryPlan = {
      operation: "move-bookmarks",
      mode: "manual",
      categoryHomeId: "chromium-bar",
      items: [{
        inputIndex: 0,
        status: "planned",
        bookmarkId: fixture.readableBookmarkId,
        stepId: "step-2"
      }],
      steps: [
        {
          id: "step-1",
          type: "create-folder",
          forInputIndex: 0,
          parent: { type: "native-id", id: "chromium-bar" },
          title: "\u672a\u5206\u7c7b",
          bindAs: "uncategorized-folder"
        },
        {
          id: "step-2",
          type: "move-bookmark",
          inputIndex: 0,
          bookmarkId: fixture.readableBookmarkId,
          parent: { type: "step-output", stepId: "step-1" }
        }
      ]
    };
    const prepared = createBookmarkMoveBatchRecoveryDraft({
      id: "recovery-move-uncategorized",
      canonical,
      plan
    });
    const bookmark = requireNode(fixture.tree, fixture.readableBookmarkId);
    requireNode(fixture.tree, "chromium-reference").children = [];
    requireNode(fixture.tree, "chromium-bar").children?.push({
      id: "created-uncategorized",
      parentId: "chromium-bar",
      index: 1,
      title: "\u672a\u5206\u7c7b",
      children: [{ ...bookmark, parentId: "created-uncategorized", index: 0 }]
    });

    expect(planBookmarkRestore({
      record: completedRecord(prepared.draft, {
        "step-1": { nativeId: "created-uncategorized" },
        "step-2": { nativeId: fixture.readableBookmarkId }
      }),
      canonical: chromiumCanonical(fixture.tree)
    })).toMatchObject({
      status: "planned",
      preview: {
        items: [
          { itemId: "move-bookmark:0", status: "restore" },
          { itemId: "move-bookmarks:uncategorized-folder", status: "restore" }
        ]
      },
      application: {
        effects: [
          {
            type: "move-node",
            node: { type: "native-id", id: fixture.readableBookmarkId },
            parent: { type: "native-id", id: "chromium-reference" }
          },
          {
            type: "remove-node",
            node: { type: "native-id", id: "created-uncategorized" }
          }
        ]
      }
    });
  });

  it("recreates a deleted Category Folder, restores its child, then removes the transfer folder", () => {
    const tree = categoryDeleteTree();
    const canonical = firefoxCanonical(tree);
    const planned = canonical.planCategoryFolderMutation({
      type: "delete-category-folder",
      folderId: "source-category"
    });
    if (planned.status !== "planned") throw new Error("Category Folder delete was not planned");
    const prepared = createCategoryFolderDeleteRecoveryDraft({
      id: "recovery-delete-folder",
      canonical,
      plan: planned.plan
    });
    const toolbar = requireNode(tree, "toolbar_____");
    toolbar.children = [{
      id: "created-uncategorized",
      parentId: toolbar.id,
      index: 0,
      title: "\u672a\u5206\u7c7b",
      type: "folder",
      children: [{
        id: "bookmark-child",
        parentId: "created-uncategorized",
        index: 0,
        title: "Bookmark",
        url: "https://example.com/",
        type: "bookmark"
      }]
    }];

    expect(planBookmarkRestore({
      record: completedRecord(prepared.draft, {
        "step-1": { nativeId: "created-uncategorized" },
        "step-2": { nativeId: "bookmark-child" },
        "step-3": { nativeId: "source-category" }
      }),
      canonical: firefoxCanonical(tree)
    })).toMatchObject({
      status: "planned",
      preview: {
        items: [
          { itemId: "delete-category-folder:folder", status: "restore" },
          { itemId: "delete-category-folder:child:0", status: "restore" },
          { itemId: "delete-category-folder:transfer-folder", status: "restore" }
        ]
      },
      application: {
        effects: [
          {
            id: "restore-category-folder",
            type: "create-node",
            parent: { type: "native-id", id: "toolbar_____" }
          },
          {
            id: "restore-category-child:0",
            type: "move-node",
            node: { type: "native-id", id: "bookmark-child" },
            parent: { type: "restore-effect-output", effectId: "restore-category-folder" }
          },
          {
            id: "remove-transfer-folder",
            type: "remove-node",
            node: { type: "native-id", id: "created-uncategorized" }
          }
        ]
      }
    });
  });

  it("does not rebind a missing original Category Home by title", () => {
    const original = categoryDeleteTree();
    const canonical = firefoxCanonical(original);
    const planned = canonical.planCategoryFolderMutation({
      type: "delete-category-folder",
      folderId: "source-category"
    });
    if (planned.status !== "planned") throw new Error("Category Folder delete was not planned");
    const prepared = createCategoryFolderDeleteRecoveryDraft({
      id: "recovery-delete-folder-missing-parent",
      canonical,
      plan: planned.plan
    });
    const current: PlatformBookmarkNode[] = [{
      id: "root________",
      title: "",
      type: "folder",
      children: [{
        id: "replacement-toolbar",
        parentId: "root________",
        index: 0,
        title: "Toolbar",
        type: "folder",
        children: [{
          id: "created-uncategorized",
          parentId: "replacement-toolbar",
          index: 0,
          title: "\u672a\u5206\u7c7b",
          type: "folder",
          children: [{
            id: "bookmark-child",
            parentId: "created-uncategorized",
            index: 0,
            title: "Bookmark",
            url: "https://example.com/",
            type: "bookmark"
          }]
        }]
      }]
    }];

    expect(planBookmarkRestore({
      record: completedRecord(prepared.draft, {
        "step-1": { nativeId: "created-uncategorized" },
        "step-2": { nativeId: "bookmark-child" },
        "step-3": { nativeId: "source-category" }
      }),
      canonical: firefoxCanonical(current)
    })).toMatchObject({
      status: "planned",
      preview: {
        items: [
          {
            itemId: "delete-category-folder:folder",
            status: "unavailable",
            reason: "target-parent-missing"
          },
          {
            itemId: "delete-category-folder:child:0",
            status: "unavailable",
            reason: "dependency-unavailable"
          },
          {
            itemId: "delete-category-folder:transfer-folder",
            status: "conflict",
            reason: "current-state-drifted"
          }
        ]
      },
      application: { effects: [] }
    });
  });
});

function completedRecord(
  draft: RecoveryRecordDraft,
  outputs: Readonly<Record<string, RecoveryJsonValue>>
): RecoveryRecord {
  return {
    schemaVersion: 1,
    id: draft.id,
    revision: 4,
    createdAt: 100,
    updatedAt: 200,
    operation: draft.operation,
    state: "completed",
    protection: "protected",
    userPinned: false,
    preOperationFacts: draft.preOperationFacts,
    plan: draft.plan,
    expectedAfterState: draft.expectedAfterState,
    ...(draft.inversePlan === undefined ? {} : { inversePlan: draft.inversePlan }),
    effects: draft.effectIds.map((id) => ({
      id,
      state: "succeeded" as const,
      ...(outputs[id] === undefined ? {} : { output: outputs[id] })
    }))
  };
}

function chromiumCanonical(tree: PlatformBookmarkNode[]): CanonicalTree {
  return projectCanonicalTree(adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]));
}

function firefoxCanonical(tree: PlatformBookmarkNode[]): CanonicalTree {
  return projectCanonicalTree(adaptFirefoxBookmarkTree(tree as FirefoxBookmarkNode[]));
}

function categoryDeleteTree(): PlatformBookmarkNode[] {
  return [{
    id: "root________",
    title: "",
    type: "folder",
    children: [{
      id: "toolbar_____",
      parentId: "root________",
      index: 0,
      title: "Toolbar",
      type: "folder",
      children: [{
        id: "source-category",
        parentId: "toolbar_____",
        index: 0,
        title: "Source",
        type: "folder",
        children: [{
          id: "bookmark-child",
          parentId: "source-category",
          index: 0,
          title: "Bookmark",
          url: "https://example.com/",
          type: "bookmark"
        }]
      }]
    }]
  }];
}

function requireNode(nodes: PlatformBookmarkNode[], id: string): PlatformBookmarkNode {
  for (const node of nodes) {
    if (node.id === id) return node;
    const nested = findNode(node.children ?? [], id);
    if (nested) return nested;
  }
  throw new Error(`Fixture node ${id} is missing`);
}

function findNode(nodes: PlatformBookmarkNode[], id: string): PlatformBookmarkNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const nested = findNode(node.children ?? [], id);
    if (nested) return nested;
  }
  return undefined;
}
