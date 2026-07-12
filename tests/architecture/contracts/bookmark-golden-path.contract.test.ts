import { describe, expect, it } from "vitest";
import { projectCanonicalTree } from "../../../src/bookmarks/canonicalTree";
import { executeNativeTreeMutation } from "../../../src/bookmarks/nativeBookmarkCommands";
import { buildNativeCategoryModel } from "../../../src/bookmarks/nativeCategoryModel";
import {
  adaptChromiumBookmarkTree,
  adaptFirefoxBookmarkTree,
  type ChromiumBookmarkNode,
  type FirefoxBookmarkNode
} from "../../../src/bookmarks/platformBookmarkAdapters";
import {
  createChromiumLegacyBookmarkTreeFixture,
  createFirefoxBookmarkTreeFixture,
  createMalformedRootFixture,
  type PlatformBookmarkNode
} from "../fixtures/bookmark-trees";
import { InMemoryNativeBookmarkAdapter } from "../support/in-memory-native-bookmark-adapter";

describe("Native Bookmark golden path", () => {
  it("hydrates, creates a Category Folder, and refreshes the Chromium projection", async () => {
    const fixture = createChromiumLegacyBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);

    const hydrated = buildNativeCategoryModel(
      adaptChromiumBookmarkTree((await adapter.getTree()) as ChromiumBookmarkNode[])
    );
    expect(hydrated.items.map((item) => item.id)).toContain(fixture.readableBookmarkId);

    const result = await executeNativeTreeMutation(
      adapter,
      (tree) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      { type: "create-category-folder", title: "Design" }
    );
    const refreshed = buildNativeCategoryModel(result.tree);

    expect(result).toMatchObject({
      status: "created",
      categoryId: "native-1",
      folderId: "native-1"
    });
    expect(refreshed.categories).toEqual(
      expect.arrayContaining([expect.objectContaining({ folderId: "native-1", label: "Design" })])
    );
    expect(refreshed.items.map((item) => item.id)).toContain(fixture.readableBookmarkId);
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      { operation: "getTree" },
      { operation: "create", input: { parentId: fixture.categoryHomeId, title: "Design" } },
      { operation: "getTree" }
    ]);
  });

  it("hydrates, creates a Category Folder, and refreshes the Firefox projection", async () => {
    const fixture = createFirefoxBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);

    const hydratedTree = (await adapter.getTree()) as PlatformBookmarkNode[];
    const hydrated = buildNativeCategoryModel(
      adaptFirefoxBookmarkTree(hydratedTree as unknown as FirefoxBookmarkNode[])
    );
    const separator = findPlatformNode(hydratedTree, "firefox-separator");

    expect(separator).toMatchObject({ type: "separator", parentId: fixture.categoryHomeId });
    expect(hydrated.items.map((item) => item.id)).toContain(fixture.readableBookmarkId);

    const result = await executeNativeTreeMutation(
      adapter,
      (tree) => adaptFirefoxBookmarkTree(tree as unknown as FirefoxBookmarkNode[]),
      { type: "create-category-folder", title: "Design" }
    );
    const refreshed = buildNativeCategoryModel(result.tree);

    expect(refreshed.categories).toEqual(
      expect.arrayContaining([expect.objectContaining({ folderId: "native-1", label: "Design" })])
    );
    expect(refreshed.items.map((item) => item.id)).toContain(fixture.readableBookmarkId);
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      { operation: "getTree" },
      { operation: "create", input: { parentId: fixture.categoryHomeId, title: "Design" } },
      { operation: "getTree" }
    ]);
  });

  it("hydrates, moves a deep Unassigned Chromium bookmark, and preserves its duplicate group", async () => {
    const fixture = createChromiumLegacyBookmarkTreeFixture();
    const otherBookmarks = findPlatformNode(fixture.tree, "2");
    const destination = findPlatformNode(fixture.tree, "chromium-development");
    if (!otherBookmarks || !destination) throw new Error("Chromium golden-path fixture is incomplete");

    const canonicalUrl = "https://duplicate.example/path";
    otherBookmarks.children = [
      {
        id: "chromium-outside-folder",
        parentId: otherBookmarks.id,
        index: 0,
        title: "Outside",
        children: [
          {
            id: "chromium-unassigned-bookmark",
            parentId: "chromium-outside-folder",
            index: 0,
            title: "Unassigned source",
            url: `${canonicalUrl}#source`
          }
        ]
      }
    ];
    destination.children?.push({
      id: "chromium-duplicate-copy",
      parentId: destination.id,
      index: destination.children.length,
      title: "Intentional copy",
      url: `${canonicalUrl}#copy`
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);

    const hydrated = projectCanonicalTree(
      adaptChromiumBookmarkTree((await adapter.getTree()) as ChromiumBookmarkNode[])
    );
    expect(hydrated.unassignedBookmarks.map(({ id }) => id)).toContain("chromium-unassigned-bookmark");
    expect(hydrated.potentialDuplicateGroups).toEqual([
      {
        canonicalUrl,
        bookmarkIds: ["chromium-unassigned-bookmark", "chromium-duplicate-copy"]
      }
    ]);

    const result = await executeNativeTreeMutation(
      adapter,
      (tree) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      {
        type: "move-bookmark",
        bookmarkId: "chromium-unassigned-bookmark",
        destination: { type: "category-folder", folderId: destination.id }
      }
    );
    const refreshed = projectCanonicalTree(result.tree);

    expect(result).toMatchObject({
      status: "moved",
      operation: "move-bookmark",
      bookmarkId: "chromium-unassigned-bookmark",
      parentId: destination.id
    });
    expect(refreshed.assignmentOf("chromium-unassigned-bookmark")?.id).toBe(destination.id);
    expect(refreshed.node("chromium-unassigned-bookmark")?.parentId).toBe(destination.id);
    expect(refreshed.unassignedBookmarks.map(({ id }) => id)).not.toContain("chromium-unassigned-bookmark");
    expect(refreshed.potentialDuplicateGroups).toEqual([
      {
        canonicalUrl,
        bookmarkIds: ["chromium-duplicate-copy", "chromium-unassigned-bookmark"]
      }
    ]);
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      { operation: "getTree" },
      {
        operation: "move",
        id: "chromium-unassigned-bookmark",
        destination: { parentId: destination.id }
      },
      { operation: "getTree" }
    ]);
    expect(adapter.calls.some((call) => call.operation === "remove")).toBe(false);
  });

  it("hydrates and reorders complete mixed Firefox siblings without removing any node", async () => {
    const fixture = createFirefoxBookmarkTreeFixture();
    const category = findPlatformNode(fixture.tree, "firefox-development");
    if (!category) throw new Error("Firefox golden-path Category Folder is missing");
    category.children = [
      firefoxBookmark("firefox-source", category.id, 0),
      {
        id: "firefox-inner-separator",
        parentId: category.id,
        index: 1,
        title: "",
        type: "separator"
      },
      {
        id: "firefox-nested-folder",
        parentId: category.id,
        index: 2,
        title: "Nested",
        type: "folder",
        children: []
      },
      firefoxBookmark("firefox-target", category.id, 3),
      firefoxBookmark("firefox-tail", category.id, 4)
    ];
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);

    const hydrated = projectCanonicalTree(
      adaptFirefoxBookmarkTree((await adapter.getTree()) as unknown as FirefoxBookmarkNode[])
    );
    expect(hydrated.childrenOf(category.id).map(({ id }) => id)).toEqual([
      "firefox-source",
      "firefox-inner-separator",
      "firefox-nested-folder",
      "firefox-target",
      "firefox-tail"
    ]);
    expect(hydrated.node("firefox-inner-separator")?.kind).toBe("separator");
    expect(hydrated.node("firefox-nested-folder")?.kind).toBe("folder");

    const result = await executeNativeTreeMutation(
      adapter,
      (tree) => adaptFirefoxBookmarkTree(tree as unknown as FirefoxBookmarkNode[]),
      {
        type: "reorder-bookmark",
        sourceBookmarkId: "firefox-source",
        targetBookmarkId: "firefox-target",
        placement: "after",
        scope: { type: "category-folder", folderId: category.id }
      }
    );
    const refreshed = projectCanonicalTree(result.tree);

    expect(result).toMatchObject({
      status: "moved",
      operation: "reorder-bookmark",
      bookmarkId: "firefox-source",
      parentId: category.id
    });
    expect(refreshed.childrenOf(category.id).map(({ id }) => id)).toEqual([
      "firefox-inner-separator",
      "firefox-nested-folder",
      "firefox-target",
      "firefox-source",
      "firefox-tail"
    ]);
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      { operation: "getTree" },
      {
        operation: "move",
        id: "firefox-source",
        destination: { parentId: category.id, index: 3 }
      },
      { operation: "getTree" }
    ]);
    expect(adapter.calls.some((call) => call.operation === "remove")).toBe(false);
  });

  it("preserves readable bookmarks and rejects writes for a malformed root", async () => {
    const fixture = createMalformedRootFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);

    const hydrated = buildNativeCategoryModel(
      adaptChromiumBookmarkTree((await adapter.getTree()) as ChromiumBookmarkNode[])
    );
    expect(hydrated.items.map((item) => item.id)).toContain(fixture.readableBookmarkId);

    await expect(
      executeNativeTreeMutation(
        adapter,
        (tree) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
        { type: "create-category-folder", title: "Must not be created" }
      )
    ).rejects.toThrow("Category Home is invalid");

    expect(adapter.calls).toEqual([{ operation: "getTree" }, { operation: "getTree" }]);
  });
});

function findPlatformNode(nodes: PlatformBookmarkNode[], id: string): PlatformBookmarkNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const child = findPlatformNode(node.children ?? [], id);
    if (child) return child;
  }
  return undefined;
}

function firefoxBookmark(id: string, parentId: string, index: number): PlatformBookmarkNode {
  return {
    id,
    parentId,
    index,
    title: id,
    url: `https://${id}.example/`,
    type: "bookmark"
  };
}
