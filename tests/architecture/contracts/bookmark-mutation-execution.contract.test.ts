import { describe, expect, it } from "vitest";
import type { WriteThroughOutcome } from "../../../src/background/bookmarkOperationDispatcher";
import { projectCanonicalTree } from "../../../src/bookmarks/canonicalTree";
import type { PlatformTreeProjection } from "../../../src/bookmarks/categoryHomeLocator";
import {
  adaptChromiumBookmarkTree,
  adaptFirefoxBookmarkTree,
  type ChromiumBookmarkNode,
  type FirefoxBookmarkNode
} from "../../../src/bookmarks/platformBookmarkAdapters";
import type { BookmarkNode } from "../../../src/shared/types";
import {
  createChromiumBookmarkTreeFixture,
  createFirefoxBookmarkTreeFixture,
  type BookmarkTreeFixture,
  type BrowserFamily,
  type PlatformBookmarkNode
} from "../fixtures/bookmark-trees";
import { InMemoryNativeBookmarkAdapter } from "../support/in-memory-native-bookmark-adapter";
import { createRecoveryBackedBookmarkDispatcher } from "../support/recovery-backed-bookmark-dispatcher";

describe("Bookmark mutation execution through the Dispatcher", () => {
  it.each([
    {
      family: "Chromium",
      createFixture: createChromiumBookmarkTreeFixture,
      sourceId: "chromium-deep-bookmark",
      destinationId: "chromium-design"
    },
    {
      family: "Firefox",
      createFixture: createFirefoxBookmarkTreeFixture,
      sourceId: "firefox-deep-bookmark",
      destinationId: "firefox-design"
    }
  ])(
    "moves a deep $family bookmark and returns the final projected tree",
    async ({ createFixture, sourceId, destinationId }) => {
      const fixture = createFixture();
      const sourceParentId = findFixtureNode(fixture.tree, sourceId).parentId;
      if (!sourceParentId) throw new Error("Deep bookmark parent is missing");
      addCategoryFolder(fixture, destinationId, [
        bookmarkNode(
          fixture.family,
          `${destinationId}-existing`,
          destinationId,
          0,
          "https://existing.example/"
        )
      ]);
      const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
      const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
        adapter,
        (tree: BookmarkNode[]) => projectNativeTree(fixture.family, tree)
      );

      const outcome = await dispatcher.dispatch({
        type: "move-bookmark",
        bookmarkId: sourceId,
        destination: { type: "category-folder", folderId: destinationId }
      });

      expect(outcome).toMatchObject({
        status: "completed",
        report: {
          operation: "move-bookmark",
          items: [
            {
              inputIndex: 0,
              status: "applied",
              code: "bookmark-moved",
              nativeId: sourceId
            }
          ]
        },
        recovery: { recordId: "contract-recovery-1" }
      });
      expect(adapter.calls).toEqual([
        { operation: "getTree" },
        { operation: "move", id: sourceId, destination: { parentId: destinationId } },
        { operation: "getTree" }
      ]);

      const finalTree = projectCanonicalTree(requireSnapshot(outcome));
      expect(finalTree.assignmentOf(sourceId)?.id).toBe(destinationId);
      expect(finalTree.childrenOf(sourceParentId).map(({ id }) => id)).not.toContain(sourceId);
      expect(finalTree.childrenOf(destinationId).map(({ id }) => id)).toEqual([
        `${destinationId}-existing`,
        sourceId
      ]);
    }
  );

  it("moves an Unassigned Bookmark from a deep non-toolbar folder", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const otherBookmarks = findFixtureNode(fixture.tree, "2");
    otherBookmarks.children = [
      {
        id: "outside-folder",
        parentId: otherBookmarks.id,
        index: 0,
        title: "Outside",
        children: [
          bookmarkNode(
            fixture.family,
            "unassigned-bookmark",
            "outside-folder",
            0,
            "https://unassigned.example/"
          )
        ]
      }
    ];
    addCategoryFolder(fixture, "chromium-design");
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      (tree: BookmarkNode[]) => projectNativeTree(fixture.family, tree)
    );

    const outcome = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: "unassigned-bookmark",
      destination: { type: "category-folder", folderId: "chromium-design" }
    });

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        operation: "move-bookmark",
        items: [
          {
            inputIndex: 0,
            status: "applied",
            code: "bookmark-moved",
            nativeId: "unassigned-bookmark"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "move",
        id: "unassigned-bookmark",
        destination: { parentId: "chromium-design" }
      },
      { operation: "getTree" }
    ]);

    const finalTree = projectCanonicalTree(requireSnapshot(outcome));
    expect(finalTree.assignmentOf("unassigned-bookmark")?.id).toBe("chromium-design");
    expect(finalTree.unassignedBookmarks.map(({ id }) => id)).not.toContain("unassigned-bookmark");
    expect(finalTree.childrenOf("outside-folder")).toEqual([]);
  });

  it.each([
    {
      direction: "downward",
      sourceId: "source",
      targetId: "target",
      placement: "after" as const,
      index: 3,
      finalIds: ["separator", "nested-folder", "target", "source", "tail"]
    },
    {
      direction: "upward",
      sourceId: "tail",
      targetId: "source",
      placement: "before" as const,
      index: 0,
      finalIds: ["tail", "source", "separator", "nested-folder", "target"]
    }
  ])(
    "executes a $direction reorder against complete mixed native siblings",
    async ({ sourceId, targetId, placement, index, finalIds }) => {
      const fixture = createFirefoxBookmarkTreeFixture();
      const parent = findFixtureNode(fixture.tree, "firefox-development");
      parent.children = [
        bookmarkNode(fixture.family, "source", parent.id, 0, "https://source.example/"),
        {
          id: "separator",
          parentId: parent.id,
          index: 1,
          title: "",
          type: "separator"
        },
        {
          id: "nested-folder",
          parentId: parent.id,
          index: 2,
          title: "Nested",
          type: "folder",
          children: []
        },
        bookmarkNode(fixture.family, "target", parent.id, 3, "https://target.example/"),
        bookmarkNode(fixture.family, "tail", parent.id, 4, "https://tail.example/")
      ];
      const initialIds = parent.children.map(({ id }) => id);
      const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
      const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
        adapter,
        (tree: BookmarkNode[]) => projectNativeTree(fixture.family, tree)
      );

      const outcome = await dispatcher.dispatch({
        type: "reorder-bookmark",
        sourceBookmarkId: sourceId,
        targetBookmarkId: targetId,
        placement,
        scope: { type: "category-folder", folderId: parent.id }
      });

      expect(outcome).toMatchObject({
        status: "completed",
        report: {
          operation: "reorder-bookmark",
          items: [
            {
              inputIndex: 0,
              status: "applied",
              code: "bookmark-moved",
              nativeId: sourceId
            }
          ]
        }
      });
      expect(adapter.calls).toEqual([
        { operation: "getTree" },
        {
          operation: "move",
          id: sourceId,
          destination: { parentId: parent.id, index }
        },
        { operation: "getTree" }
      ]);

      const finalIdsFromProjection = projectCanonicalTree(requireSnapshot(outcome))
        .childrenOf(parent.id)
        .map(({ id }) => id);
      expect(finalIdsFromProjection).toEqual(finalIds);
      expect(finalIdsFromProjection.filter((id) => id !== sourceId)).toEqual(
        initialIds.filter((id) => id !== sourceId)
      );
    }
  );

  it("returns a fresh no-op result without issuing a native write", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const category = findFixtureNode(fixture.tree, "chromium-development");
    category.children = [
      bookmarkNode(fixture.family, "direct-bookmark", category.id, 0, "https://direct.example/")
    ];
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      (tree: BookmarkNode[]) => projectNativeTree(fixture.family, tree)
    );

    const outcome = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: "direct-bookmark",
      destination: { type: "category-folder", folderId: category.id }
    });

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        operation: "move-bookmark",
        items: [
          {
            inputIndex: 0,
            status: "unchanged",
            code: "bookmark-unchanged",
            nativeId: "direct-bookmark"
          }
        ]
      }
    });
    expect(projectCanonicalTree(requireSnapshot(outcome)).node("direct-bookmark")?.parentId).toBe(
      category.id
    );
    expect(adapter.calls).toEqual([{ operation: "getTree" }]);
  });

  it("rejects stale planning facts after one fresh read and issues no native write", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      (tree: BookmarkNode[]) => projectNativeTree(fixture.family, tree)
    );

    const outcome = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: { type: "category-folder", folderId: "stale-category" }
    });

    expect(outcome).toMatchObject({
      status: "rejected",
      code: "category-folder-not-found",
      report: {
        operation: "move-bookmark",
        items: [
          {
            inputIndex: 0,
            status: "rejected",
            code: "category-folder-not-found"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([{ operation: "getTree" }]);
  });

  it("refreshes after a native move fault and returns a typed failed result", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    addCategoryFolder(fixture, "chromium-design");
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failNext("move", new Error("controlled move failure"));
    const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      (tree: BookmarkNode[]) => projectNativeTree(fixture.family, tree)
    );

    const outcome = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: { type: "category-folder", folderId: "chromium-design" }
    });

    expect(outcome).toMatchObject({
      status: "partial",
      report: {
        operation: "move-bookmark",
        items: [
          {
            inputIndex: 0,
            status: "failed",
            code: "native-move-failed",
            nativeId: fixture.readableBookmarkId,
            diagnostic: "controlled move failure"
          }
        ]
      },
      recovery: { recordId: "contract-recovery-1" }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "move",
        id: fixture.readableBookmarkId,
        destination: { parentId: "chromium-design" }
      },
      { operation: "getTree" }
    ]);

    const refreshed = projectCanonicalTree(requireSnapshot(outcome));
    expect(refreshed.node(fixture.readableBookmarkId)?.parentId).toBe("chromium-reference");
    expect(refreshed.assignmentOf(fixture.readableBookmarkId)?.id).toBe("chromium-development");
  });

  it("preserves duplicate native bookmarks and never removes one while moving", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const source = findFixtureNode(fixture.tree, fixture.readableBookmarkId);
    if (!source.url) throw new Error("Duplicate source URL is missing");
    addCategoryFolder(fixture, "chromium-design", [
      bookmarkNode(fixture.family, "duplicate-copy", "chromium-design", 0, source.url)
    ]);
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      (tree: BookmarkNode[]) => projectNativeTree(fixture.family, tree)
    );

    const outcome = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: source.id,
      destination: { type: "category-folder", folderId: "chromium-design" }
    });

    const finalTree = projectCanonicalTree(requireSnapshot(outcome));
    expect(finalTree.node(source.id)?.parentId).toBe("chromium-design");
    expect(finalTree.node("duplicate-copy")?.parentId).toBe("chromium-design");
    expect(finalTree.potentialDuplicateGroups).toEqual([
      {
        canonicalUrl: source.url,
        bookmarkIds: ["duplicate-copy", source.id]
      }
    ]);
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "move",
        id: source.id,
        destination: { parentId: "chromium-design" }
      },
      { operation: "getTree" }
    ]);
    expect(adapter.calls.some((call) => call.operation === "remove")).toBe(false);
  });
});

function requireSnapshot(outcome: WriteThroughOutcome): PlatformTreeProjection {
  if (!("snapshot" in outcome)) throw new Error("Expected a fresh final Snapshot");
  return outcome.snapshot;
}

function projectNativeTree(family: BrowserFamily, tree: BookmarkNode[]): PlatformTreeProjection {
  return family === "chromium"
    ? adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    : adaptFirefoxBookmarkTree(tree as unknown as FirefoxBookmarkNode[]);
}

function addCategoryFolder(
  fixture: BookmarkTreeFixture,
  id: string,
  children: PlatformBookmarkNode[] = []
): PlatformBookmarkNode {
  if (!fixture.categoryHomeId) throw new Error("Fixture Category Home is missing");
  const categoryHome = findFixtureNode(fixture.tree, fixture.categoryHomeId);
  const categoryChildren = categoryHome.children ?? (categoryHome.children = []);
  const folder: PlatformBookmarkNode = {
    id,
    parentId: categoryHome.id,
    index: categoryChildren.length,
    title: id,
    children,
    ...(fixture.family === "firefox" ? { type: "folder" as const } : {})
  };
  categoryChildren.push(folder);
  return folder;
}

function bookmarkNode(
  family: BrowserFamily,
  id: string,
  parentId: string,
  index: number,
  url: string
): PlatformBookmarkNode {
  return {
    id,
    parentId,
    index,
    title: id,
    url,
    ...(family === "firefox" ? { type: "bookmark" as const } : {})
  };
}

function findFixtureNode(nodes: PlatformBookmarkNode[], id: string): PlatformBookmarkNode {
  for (const node of nodes) {
    if (node.id === id) return node;
    const nested = findFixtureNodeOrUndefined(node.children ?? [], id);
    if (nested) return nested;
  }
  throw new Error(`Fixture node ${id} was not found`);
}

function findFixtureNodeOrUndefined(
  nodes: PlatformBookmarkNode[],
  id: string
): PlatformBookmarkNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const nested = findFixtureNodeOrUndefined(node.children ?? [], id);
    if (nested) return nested;
  }
  return undefined;
}
