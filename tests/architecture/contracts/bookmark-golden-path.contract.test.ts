import { describe, expect, it } from "vitest";
import { executeCategoryFolderMutation } from "../../../src/bookmarks/nativeBookmarkCommands";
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

    const result = await executeCategoryFolderMutation(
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

    const result = await executeCategoryFolderMutation(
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

  it("preserves readable bookmarks and rejects writes for a malformed root", async () => {
    const fixture = createMalformedRootFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);

    const hydrated = buildNativeCategoryModel(
      adaptChromiumBookmarkTree((await adapter.getTree()) as ChromiumBookmarkNode[])
    );
    expect(hydrated.items.map((item) => item.id)).toContain(fixture.readableBookmarkId);

    await expect(
      executeCategoryFolderMutation(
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
