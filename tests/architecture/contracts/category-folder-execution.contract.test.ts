import { describe, expect, it } from "vitest";
import type { WriteThroughOutcome } from "../../../src/background/bookmarkOperationDispatcher";
import {
  projectCanonicalTree,
  type CategoryFolderMutationIntent
} from "../../../src/bookmarks/canonicalTree";
import type { PlatformTreeProjection } from "../../../src/bookmarks/categoryHomeLocator";
import {
  adaptChromiumBookmarkTree,
  type ChromiumBookmarkNode
} from "../../../src/bookmarks/platformBookmarkAdapters";
import type { BookmarkNode } from "../../../src/shared/types";
import {
  createChromiumBookmarkTreeFixture,
  createFirefoxBookmarkTreeFixture,
  createMalformedRootFixture,
  createMissingCategoryHomeFixture
} from "../fixtures/bookmark-trees";
import { InMemoryNativeBookmarkAdapter } from "../support/in-memory-native-bookmark-adapter";
import { createRecoveryBackedBookmarkDispatcher } from "../support/recovery-backed-bookmark-dispatcher";

describe("Category Folder execution through the Dispatcher", () => {
  it("renames the preserved native folder id", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = chromiumDispatcher(adapter);

    const outcome = await dispatcher.dispatch({
      type: "rename-category-folder",
      folderId: "chromium-development",
      title: "Engineering"
    });

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        operation: "rename-category-folder",
        items: [
          {
            inputIndex: 0,
            status: "applied",
            code: "category-folder-renamed",
            nativeId: "chromium-development"
          }
        ]
      },
      recovery: { recordId: "contract-recovery-1" }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "update",
        id: "chromium-development",
        changes: { title: "Engineering" }
      },
      { operation: "getTree" }
    ]);
    expect(projectCanonicalTree(requireSnapshot(outcome)).node("chromium-development")?.title).toBe(
      "Engineering"
    );
  });

  it("reorders against the complete Category Home sibling sequence", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHomeId = fixture.categoryHomeId;
    if (!categoryHomeId) throw new Error("Chromium fixture Category Home is missing");
    const categoryHome = fixture.tree[0]?.children?.find((node) => node.id === categoryHomeId);
    categoryHome?.children?.push(
      {
        id: "loose-toolbar-bookmark",
        parentId: categoryHomeId,
        index: 1,
        title: "Loose",
        url: "https://loose.example/"
      },
      {
        id: "chromium-design",
        parentId: categoryHomeId,
        index: 2,
        title: "Design",
        children: []
      }
    );
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = chromiumDispatcher(adapter);

    const outcome = await dispatcher.dispatch({
      type: "reorder-category-folder",
      sourceFolderId: "chromium-development",
      targetFolderId: "chromium-design",
      placement: "after"
    });

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        operation: "reorder-category-folder",
        items: [
          {
            inputIndex: 0,
            status: "applied",
            code: "category-folder-reordered",
            nativeId: "chromium-development"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "move",
        id: "chromium-development",
        destination: { parentId: categoryHomeId, index: 2 }
      },
      { operation: "getTree" }
    ]);
    expect(
      projectCanonicalTree(requireSnapshot(outcome)).childrenOf(categoryHomeId).map(({ id }) => id)
    ).toEqual(["loose-toolbar-bookmark", "chromium-design", "chromium-development"]);
  });

  it("reuses an existing folder without issuing a native write", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = chromiumDispatcher(adapter);

    const outcome = await dispatcher.dispatch({
      type: "create-category-folder",
      title: "development"
    });

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        operation: "create-category-folder",
        items: [
          {
            inputIndex: 0,
            status: "unchanged",
            code: "category-folder-reused",
            nativeId: "chromium-development"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([{ operation: "getTree" }]);
  });

  it("returns identity-bound rename and reorder no-op results from the fresh read", async () => {
    const renameFixture = createChromiumBookmarkTreeFixture();
    const renameAdapter = new InMemoryNativeBookmarkAdapter(renameFixture.tree);
    const renamed = await chromiumDispatcher(renameAdapter).dispatcher.dispatch({
      type: "rename-category-folder",
      folderId: "chromium-development",
      title: " development "
    });

    expect(renamed).toMatchObject({
      status: "completed",
      report: {
        operation: "rename-category-folder",
        items: [
          {
            status: "unchanged",
            code: "category-folder-unchanged",
            nativeId: "chromium-development"
          }
        ]
      }
    });
    expect(renameAdapter.calls).toEqual([{ operation: "getTree" }]);

    const reorderFixture = createChromiumBookmarkTreeFixture();
    const categoryHome = reorderFixture.tree[0]?.children?.find(
      (node) => node.id === reorderFixture.categoryHomeId
    );
    categoryHome?.children?.push({
      id: "chromium-design",
      parentId: reorderFixture.categoryHomeId,
      index: 1,
      title: "Design",
      children: []
    });
    const reorderAdapter = new InMemoryNativeBookmarkAdapter(reorderFixture.tree);
    const reordered = await chromiumDispatcher(reorderAdapter).dispatcher.dispatch({
      type: "reorder-category-folder",
      sourceFolderId: "chromium-development",
      targetFolderId: "chromium-design",
      placement: "before"
    });

    expect(reordered).toMatchObject({
      status: "completed",
      report: {
        operation: "reorder-category-folder",
        items: [
          {
            status: "unchanged",
            code: "category-folder-order-unchanged",
            nativeId: "chromium-development"
          }
        ]
      }
    });
    expect(reorderAdapter.calls).toEqual([{ operation: "getTree" }]);
  });

  it("performs zero writes for every lifecycle intent when Category Home cannot be resolved", async () => {
    const baseFixture = createChromiumBookmarkTreeFixture();
    const missing = createMissingCategoryHomeFixture();
    const malformed = createMalformedRootFixture();
    const firefox = createFirefoxBookmarkTreeFixture();
    const invalidProjections = [
      {
        projection: adaptChromiumBookmarkTree(missing.tree as ChromiumBookmarkNode[]),
        code: "category-home-unavailable"
      },
      {
        projection: adaptChromiumBookmarkTree([
          {
            id: "0",
            title: "",
            children: [
              { id: "bar-a", parentId: "0", title: "A", folderType: "bookmarks-bar", children: [] },
              { id: "bar-b", parentId: "0", title: "B", folderType: "bookmarks-bar", children: [] }
            ]
          }
        ]),
        code: "category-home-invalid"
      },
      {
        projection: adaptChromiumBookmarkTree(malformed.tree as ChromiumBookmarkNode[]),
        code: "category-home-invalid"
      },
      {
        projection: adaptChromiumBookmarkTree(firefox.tree as unknown as ChromiumBookmarkNode[]),
        code: "category-home-invalid"
      }
    ] as const;
    const intents = [
      { type: "create-category-folder", title: "Design" },
      { type: "rename-category-folder", folderId: "category", title: "Design" },
      {
        type: "reorder-category-folder",
        sourceFolderId: "category",
        targetFolderId: "target",
        placement: "before"
      },
      { type: "delete-category-folder", folderId: "category" }
    ] as const satisfies readonly CategoryFolderMutationIntent[];

    for (const { projection, code } of invalidProjections) {
      for (const intent of intents) {
        const adapter = new InMemoryNativeBookmarkAdapter(baseFixture.tree);
        const { dispatcher } = createRecoveryBackedBookmarkDispatcher(adapter, () => projection);

        const outcome = await dispatcher.dispatch(intent);

        expect(outcome).toMatchObject({
          status: "rejected",
          code,
          report: {
            operation: intent.type,
            items: [{ inputIndex: 0, status: "rejected", code }]
          }
        });
        expect(adapter.calls).toEqual([{ operation: "getTree" }]);
      }
    }
  });

  it("removes an empty Category Folder without creating or moving anything", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find((node) => node.id === fixture.categoryHomeId);
    categoryHome?.children?.push({
      id: "chromium-empty",
      parentId: fixture.categoryHomeId,
      title: "Empty",
      children: []
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = chromiumDispatcher(adapter);

    const outcome = await dispatcher.dispatch({
      type: "delete-category-folder",
      folderId: "chromium-empty"
    });

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        operation: "delete-category-folder",
        items: [
          {
            inputIndex: 0,
            status: "applied",
            code: "category-folder-deleted",
            nativeId: "chromium-empty"
          }
        ],
        details: {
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
        }
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      { operation: "remove", id: "chromium-empty" },
      { operation: "getTree" }
    ]);
    expect(projectCanonicalTree(requireSnapshot(outcome)).node("chromium-empty")).toBeUndefined();
  });

  it("returns no deletion fallback after removing the last empty Category Folder", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find((node) => node.id === fixture.categoryHomeId);
    const onlyCategory = categoryHome?.children?.find((node) => node.id === "chromium-development");
    if (onlyCategory) onlyCategory.children = [];
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = chromiumDispatcher(adapter);

    const outcome = await dispatcher.dispatch({
      type: "delete-category-folder",
      folderId: "chromium-development"
    });

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        items: [{ status: "applied", code: "category-folder-deleted" }],
        details: {
          kind: "category-folder-delete",
          folderId: "chromium-development",
          steps: [
            {
              stepIndex: 0,
              role: "remove-folder",
              status: "applied",
              nativeId: "chromium-development",
              title: "Development"
            }
          ]
        }
      }
    });
    expect(outcome.report.details).not.toHaveProperty("categoryId");
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      { operation: "remove", id: "chromium-development" },
      { operation: "getTree" }
    ]);
  });

  it("moves every direct child in order before removing a non-empty Category Folder", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find((node) => node.id === fixture.categoryHomeId);
    const source = categoryHome?.children?.find((node) => node.id === "chromium-development");
    source?.children?.push({
      id: "second-child",
      parentId: "chromium-development",
      title: "Second",
      url: "https://second.example/"
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = chromiumDispatcher(adapter);

    const outcome = await dispatcher.dispatch({
      type: "delete-category-folder",
      folderId: "chromium-development"
    });

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        items: [{ status: "applied", code: "category-folder-deleted" }],
        details: {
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
              role: "transfer-bookmark",
              status: "applied",
              code: "bookmark-moved",
              nativeId: "second-child",
              title: "Second"
            },
            {
              stepIndex: 3,
              role: "remove-folder",
              status: "applied",
              code: "category-folder-deleted",
              nativeId: "chromium-development",
              title: "Development"
            }
          ]
        }
      },
      recovery: { recordId: "contract-recovery-1" }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "create",
        input: { parentId: fixture.categoryHomeId, title: "\u672a\u5206\u7c7b" }
      },
      {
        operation: "move",
        id: "chromium-reference",
        destination: { parentId: "native-1" }
      },
      {
        operation: "move",
        id: "second-child",
        destination: { parentId: "native-1" }
      },
      { operation: "remove", id: "chromium-development" },
      { operation: "getTree" }
    ]);

    const refreshed = projectCanonicalTree(requireSnapshot(outcome));
    expect(refreshed.node("chromium-development")).toBeUndefined();
    expect(refreshed.childrenOf("native-1").map(({ id }) => id)).toEqual([
      "chromium-reference",
      "second-child"
    ]);
    expect(refreshed.node("chromium-deep-bookmark")?.parentId).toBe("chromium-reference");
  });

  it("continues ordered transfers but skips remove after a native move failure", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find((node) => node.id === fixture.categoryHomeId);
    const source = categoryHome?.children?.find((node) => node.id === "chromium-development");
    source?.children?.push({
      id: "second-child",
      parentId: "chromium-development",
      title: "Second",
      url: "https://second.example/"
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failNext("move", new Error("controlled transfer failure"));
    const { dispatcher } = chromiumDispatcher(adapter);

    const outcome = await dispatcher.dispatch({
      type: "delete-category-folder",
      folderId: "chromium-development"
    });

    expect(outcome).toMatchObject({
      status: "partial",
      report: {
        items: [
          {
            status: "failed",
            code: "category-folder-delete-partial",
            nativeId: "chromium-development",
            diagnostic: "controlled transfer failure"
          }
        ],
        details: {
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
              title: "Development"
            }
          ]
        }
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      { operation: "create", input: { parentId: fixture.categoryHomeId, title: "\u672a\u5206\u7c7b" } },
      { operation: "move", id: "chromium-reference", destination: { parentId: "native-1" } },
      { operation: "move", id: "second-child", destination: { parentId: "native-1" } },
      { operation: "getTree" }
    ]);

    const refreshed = projectCanonicalTree(requireSnapshot(outcome));
    expect(refreshed.node("chromium-reference")?.parentId).toBe("chromium-development");
    expect(refreshed.node("second-child")?.parentId).toBe("native-1");
  });

  it("returns a fresh partial result when the final source-folder removal fails", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failNext("remove", new Error("controlled remove failure"));
    const { dispatcher } = chromiumDispatcher(adapter);

    const outcome = await dispatcher.dispatch({
      type: "delete-category-folder",
      folderId: "chromium-development"
    });

    expect(outcome).toMatchObject({
      status: "partial",
      report: {
        items: [
          {
            status: "failed",
            code: "category-folder-delete-partial",
            diagnostic: "controlled remove failure"
          }
        ],
        details: {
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
              diagnostic: "controlled remove failure"
            }
          ]
        }
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      { operation: "create", input: { parentId: fixture.categoryHomeId, title: "\u672a\u5206\u7c7b" } },
      { operation: "move", id: "chromium-reference", destination: { parentId: "native-1" } },
      { operation: "remove", id: "chromium-development" },
      { operation: "getTree" }
    ]);

    const refreshed = projectCanonicalTree(requireSnapshot(outcome));
    expect(refreshed.node("chromium-development")?.children).toEqual([]);
    expect(refreshed.node("chromium-reference")?.parentId).toBe("native-1");
  });
});

function chromiumDispatcher(adapter: InMemoryNativeBookmarkAdapter) {
  return createRecoveryBackedBookmarkDispatcher(
    adapter,
    (tree: BookmarkNode[]) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
  );
}

function requireSnapshot(outcome: WriteThroughOutcome): PlatformTreeProjection {
  if (!("snapshot" in outcome)) throw new Error("Expected a fresh final Snapshot");
  return outcome.snapshot;
}
