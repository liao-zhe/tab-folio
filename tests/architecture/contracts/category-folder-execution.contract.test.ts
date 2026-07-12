import { describe, expect, it } from "vitest";
import {
  CategoryFolderMutationRejectedError,
  executeNativeTreeMutation
} from "../../../src/bookmarks/nativeBookmarkCommands";
import {
  projectCanonicalTree,
  type CategoryFolderMutationIntent
} from "../../../src/bookmarks/canonicalTree";
import {
  adaptChromiumBookmarkTree,
  adaptFirefoxBookmarkTree,
  type ChromiumBookmarkNode,
  type FirefoxBookmarkNode
} from "../../../src/bookmarks/platformBookmarkAdapters";
import {
  createChromiumBookmarkTreeFixture,
  createFirefoxBookmarkTreeFixture,
  createMalformedRootFixture,
  createMissingCategoryHomeFixture
} from "../fixtures/bookmark-trees";
import { InMemoryNativeBookmarkAdapter } from "../support/in-memory-native-bookmark-adapter";

describe("Category Folder plan execution bridge", () => {
  it("executes a create Plan and returns one fresh projected result", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);

    const result = await executeNativeTreeMutation(
      adapter,
      (tree) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      { type: "create-category-folder", title: "Design" }
    );

    expect(result).toMatchObject({
      status: "created",
      categoryId: "native-1",
      folderId: "native-1"
    });
    expect(result.tree.categoryHomeIdentity).toMatchObject({
      status: "supported",
      expectedCategoryHomeId: "1"
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "create",
        input: { parentId: fixture.categoryHomeId, title: "Design" }
      },
      { operation: "getTree" }
    ]);
  });

  it("executes the same lifecycle bridge from a Firefox native tree", async () => {
    const fixture = createFirefoxBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);

    const result = await executeNativeTreeMutation(
      adapter,
      (tree) => adaptFirefoxBookmarkTree(tree as unknown as FirefoxBookmarkNode[]),
      { type: "create-category-folder", title: "Design" }
    );

    expect(result).toMatchObject({
      status: "created",
      categoryId: "native-1",
      folderId: "native-1"
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "create",
        input: { parentId: "toolbar_____", title: "Design" }
      },
      { operation: "getTree" }
    ]);
    const refreshed = projectCanonicalTree(result.tree);
    expect(refreshed.node("firefox-separator")?.kind).toBe("separator");
    expect(refreshed.categoryFolders).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "native-1", title: "Design" })])
    );
  });

  it("executes a rename Plan against the preserved native folder id", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);

    const result = await executeNativeTreeMutation(
      adapter,
      (tree) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      {
        type: "rename-category-folder",
        folderId: "chromium-development",
        title: "Engineering"
      }
    );

    expect(result).toMatchObject({
      status: "renamed",
      categoryId: "chromium-development",
      folderId: "chromium-development"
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
    expect(projectCanonicalTree(result.tree).node("chromium-development")?.title).toBe("Engineering");
  });

  it("executes Category Folder order against the complete Category Home sibling sequence", async () => {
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

    const result = await executeNativeTreeMutation(
      adapter,
      (tree) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      {
        type: "reorder-category-folder",
        sourceFolderId: "chromium-development",
        targetFolderId: "chromium-design",
        placement: "after"
      }
    );

    expect(result).toMatchObject({
      status: "moved",
      movedId: "chromium-development",
      parentId: categoryHomeId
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
    expect(projectCanonicalTree(result.tree).childrenOf(categoryHomeId).map(({ id }) => id)).toEqual([
      "loose-toolbar-bookmark",
      "chromium-design",
      "chromium-development"
    ]);
  });

  it("performs zero writes for rejected and no-op planning results", async () => {
    const crossFamilyFixture = createChromiumBookmarkTreeFixture();
    const rejectedAdapter = new InMemoryNativeBookmarkAdapter(crossFamilyFixture.tree);

    await expect(
      executeNativeTreeMutation(
        rejectedAdapter,
        () => ({
          roots: [],
          categoryHomeIdentity: { status: "unsupported-platform", code: "platform-signature-mismatch" }
        }),
        { type: "delete-category-folder", folderId: "chromium-development" }
      )
    ).rejects.toMatchObject({
      name: "CategoryFolderMutationRejectedError",
      result: { status: "rejected", code: "category-home-invalid" }
    } satisfies {
      name: string;
      result: Partial<CategoryFolderMutationRejectedError["result"]>;
    });
    expect(rejectedAdapter.calls).toEqual([{ operation: "getTree" }]);

    const reusedFixture = createChromiumBookmarkTreeFixture();
    const reusedAdapter = new InMemoryNativeBookmarkAdapter(reusedFixture.tree);
    const reused = await executeNativeTreeMutation(
      reusedAdapter,
      (tree) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      { type: "create-category-folder", title: "development" }
    );

    expect(reused).toMatchObject({
      status: "reused",
      categoryId: "chromium-development",
      folderId: "chromium-development"
    });
    expect(reusedAdapter.calls).toEqual([{ operation: "getTree" }]);
  });

  it("returns identity-bound rename and reorder no-op results from the fresh read", async () => {
    const renameFixture = createChromiumBookmarkTreeFixture();
    const renameAdapter = new InMemoryNativeBookmarkAdapter(renameFixture.tree);
    const renamed = await executeNativeTreeMutation(
      renameAdapter,
      (tree) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      {
        type: "rename-category-folder",
        folderId: "chromium-development",
        title: " development "
      }
    );
    expect(renamed).toMatchObject({
      status: "unchanged",
      categoryId: "chromium-development",
      folderId: "chromium-development"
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
    const reordered = await executeNativeTreeMutation(
      reorderAdapter,
      (tree) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      {
        type: "reorder-category-folder",
        sourceFolderId: "chromium-development",
        targetFolderId: "chromium-design",
        placement: "before"
      }
    );
    expect(reordered).toMatchObject({
      status: "unchanged",
      movedId: "chromium-development",
      parentId: reorderFixture.categoryHomeId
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
        await expect(
          executeNativeTreeMutation(adapter, () => projection, intent)
        ).rejects.toMatchObject({
          name: "CategoryFolderMutationRejectedError",
          result: { status: "rejected", operation: intent.type, code }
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

    const result = await executeNativeTreeMutation(
      adapter,
      (tree) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      { type: "delete-category-folder", folderId: "chromium-empty" }
    );

    expect(result).toMatchObject({
      status: "deleted",
      categoryId: "chromium-development",
      folderId: "chromium-empty",
      steps: [
        {
          stepIndex: 0,
          role: "remove-folder",
          status: "applied",
          nativeId: "chromium-empty",
          title: "Empty"
        }
      ]
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      { operation: "remove", id: "chromium-empty" },
      { operation: "getTree" }
    ]);
    expect(projectCanonicalTree(result.tree).node("chromium-empty")).toBeUndefined();
  });

  it("returns no deletion fallback after removing the last empty Category Folder", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find((node) => node.id === fixture.categoryHomeId);
    const onlyCategory = categoryHome?.children?.find((node) => node.id === "chromium-development");
    if (onlyCategory) onlyCategory.children = [];
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);

    const result = await executeNativeTreeMutation(
      adapter,
      (tree) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      { type: "delete-category-folder", folderId: "chromium-development" }
    );

    expect(result).toMatchObject({
      status: "deleted",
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
    });
    expect(result).not.toHaveProperty("categoryId");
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

    const result = await executeNativeTreeMutation(
      adapter,
      (tree) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      { type: "delete-category-folder", folderId: "chromium-development" }
    );

    expect(result).toMatchObject({
      status: "deleted",
      categoryId: "native-1",
      folderId: "chromium-development",
      transferFolderId: "native-1",
      steps: [
        {
          stepIndex: 1,
          role: "transfer-bookmark",
          status: "applied",
          nativeId: "chromium-reference",
          title: "Reference"
        },
        {
          stepIndex: 2,
          role: "transfer-bookmark",
          status: "applied",
          nativeId: "second-child",
          title: "Second"
        },
        {
          stepIndex: 3,
          role: "remove-folder",
          status: "applied",
          nativeId: "chromium-development",
          title: "Development"
        }
      ]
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

    const refreshed = projectCanonicalTree(result.tree);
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

    const result = await executeNativeTreeMutation(
      adapter,
      (tree) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      { type: "delete-category-folder", folderId: "chromium-development" }
    );

    expect(result).toMatchObject({
      status: "partial",
      categoryId: "chromium-development",
      folderId: "chromium-development",
      transferFolderId: "native-1",
      steps: [
        {
          stepIndex: 1,
          role: "transfer-bookmark",
          status: "failed",
          nativeId: "chromium-reference",
          title: "Reference",
          error: "controlled transfer failure"
        },
        {
          stepIndex: 2,
          role: "transfer-bookmark",
          status: "applied",
          nativeId: "second-child",
          title: "Second"
        },
        {
          stepIndex: 3,
          role: "remove-folder",
          status: "not-attempted",
          nativeId: "chromium-development",
          title: "Development",
          code: "batch-stopped"
        }
      ]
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
      { operation: "getTree" }
    ]);

    const refreshed = projectCanonicalTree(result.tree);
    expect(refreshed.node("chromium-reference")?.parentId).toBe("chromium-development");
    expect(refreshed.node("second-child")?.parentId).toBe("native-1");
  });

  it("returns a fresh partial result when the final source-folder removal fails", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failNext("remove", new Error("controlled remove failure"));

    const result = await executeNativeTreeMutation(
      adapter,
      (tree) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      { type: "delete-category-folder", folderId: "chromium-development" }
    );

    expect(result).toMatchObject({
      status: "partial",
      categoryId: "chromium-development",
      folderId: "chromium-development",
      transferFolderId: "native-1",
      steps: [
        {
          stepIndex: 1,
          role: "transfer-bookmark",
          status: "applied",
          nativeId: "chromium-reference",
          title: "Reference"
        },
        {
          stepIndex: 2,
          role: "remove-folder",
          status: "failed",
          nativeId: "chromium-development",
          title: "Development",
          error: "controlled remove failure"
        }
      ]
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
      { operation: "remove", id: "chromium-development" },
      { operation: "getTree" }
    ]);

    const refreshed = projectCanonicalTree(result.tree);
    expect(refreshed.node("chromium-development")?.children).toEqual([]);
    expect(refreshed.node("chromium-reference")?.parentId).toBe("native-1");
  });
});
