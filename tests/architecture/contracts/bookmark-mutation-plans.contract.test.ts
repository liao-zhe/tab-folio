import { describe, expect, it } from "vitest";
import {
  projectCanonicalTree,
  type BookmarkMutationIntent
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
  createMissingCategoryHomeFixture,
  type BookmarkTreeFixture,
  type PlatformBookmarkNode
} from "../fixtures/bookmark-trees";

describe("Bookmark mutation plans", () => {
  it.each([
    {
      family: "Chromium",
      fixture: createChromiumBookmarkTreeFixture(),
      sourceId: "chromium-deep-bookmark",
      destinationId: "chromium-development"
    },
    {
      family: "Firefox",
      fixture: createFirefoxBookmarkTreeFixture(),
      sourceId: "firefox-deep-bookmark",
      destinationId: "firefox-development"
    }
  ])("plans a deep $family bookmark move to a Category Folder native id", ({ fixture, sourceId, destinationId }) => {
    const tree = projectFixture(fixture);

    expect(
      tree.planBookmarkMutation({
        type: "move-bookmark",
        bookmarkId: sourceId,
        destination: { type: "category-folder", folderId: destinationId }
      })
    ).toEqual({
      status: "planned",
      plan: {
        operation: "move-bookmark",
        categoryHomeId: fixture.categoryHomeId,
        steps: [
          {
            id: "step-1",
            type: "move-node",
            nodeId: sourceId,
            parent: { type: "native-id", id: destinationId }
          }
        ],
        completion: {
          type: "bookmark-move",
          status: "moved",
          bookmarkId: sourceId,
          parentId: destinationId
        }
      }
    });
  });

  it("plans an Unassigned Bookmark move without using its deep source ancestry as authority", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const other = findFixtureNode(fixture.tree, "2");
    other.children = [
      {
        id: "outside-folder",
        parentId: "2",
        title: "Outside",
        children: [
          {
            id: "unassigned-bookmark",
            parentId: "outside-folder",
            title: "Unassigned",
            url: "https://outside.example/"
          }
        ]
      }
    ];
    const tree = projectFixture(fixture);

    expect(
      tree.planBookmarkMutation({
        type: "move-bookmark",
        bookmarkId: "unassigned-bookmark",
        destination: { type: "category-folder", folderId: "chromium-development" }
      })
    ).toMatchObject({
      status: "planned",
      plan: {
        steps: [
          {
            type: "move-node",
            nodeId: "unassigned-bookmark",
            parent: { type: "native-id", id: "chromium-development" }
          }
        ]
      }
    });
  });

  it("returns no-op when a bookmark already has the destination as its native parent", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const category = findFixtureNode(fixture.tree, "chromium-development");
    category.children = [
      {
        id: "direct-bookmark",
        parentId: category.id,
        index: 0,
        title: "Direct",
        url: "https://direct.example/"
      }
    ];
    const tree = projectFixture(fixture);

    expect(
      tree.planBookmarkMutation({
        type: "move-bookmark",
        bookmarkId: "direct-bookmark",
        destination: { type: "category-folder", folderId: category.id }
      })
    ).toEqual({
      status: "no-op",
      operation: "move-bookmark",
      code: "destination-unchanged",
      categoryHomeId: fixture.categoryHomeId,
      bookmarkId: "direct-bookmark",
      parentId: category.id
    });
  });

  it("computes upward and downward indices from complete mixed Firefox siblings", () => {
    const fixture = createFirefoxBookmarkTreeFixture();
    const category = findFixtureNode(fixture.tree, "firefox-development");
    category.children = [
      firefoxBookmark("source", category.id, 0),
      {
        id: "separator",
        parentId: category.id,
        index: 1,
        title: "",
        type: "separator"
      },
      {
        id: "nested-folder",
        parentId: category.id,
        index: 2,
        title: "Nested",
        type: "folder",
        children: []
      },
      firefoxBookmark("target", category.id, 3),
      firefoxBookmark("tail", category.id, 4)
    ];
    const tree = projectFixture(fixture);
    const scope = { type: "category-folder", folderId: category.id } as const;

    expect(
      tree.planBookmarkMutation({
        type: "reorder-bookmark",
        sourceBookmarkId: "source",
        targetBookmarkId: "target",
        placement: "after",
        scope
      })
    ).toMatchObject({
      status: "planned",
      plan: {
        steps: [
          {
            type: "move-node",
            nodeId: "source",
            parent: { type: "native-id", id: category.id },
            index: 3
          }
        ]
      }
    });
    expect(
      tree.planBookmarkMutation({
        type: "reorder-bookmark",
        sourceBookmarkId: "tail",
        targetBookmarkId: "source",
        placement: "before",
        scope
      })
    ).toMatchObject({
      status: "planned",
      plan: {
        steps: [
          {
            type: "move-node",
            nodeId: "tail",
            parent: { type: "native-id", id: category.id },
            index: 0
          }
        ]
      }
    });
    expect(tree.childrenOf(category.id).map(({ id }) => id)).toEqual([
      "source",
      "separator",
      "nested-folder",
      "target",
      "tail"
    ]);
  });

  it("returns no-op when the requested sibling order already holds", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const category = findFixtureNode(fixture.tree, "chromium-development");
    category.children = [
      chromiumBookmark("source", category.id, 0),
      chromiumBookmark("target", category.id, 1)
    ];
    const tree = projectFixture(fixture);

    expect(
      tree.planBookmarkMutation({
        type: "reorder-bookmark",
        sourceBookmarkId: "source",
        targetBookmarkId: "target",
        placement: "before",
        scope: { type: "category-folder", folderId: category.id }
      })
    ).toEqual({
      status: "no-op",
      operation: "reorder-bookmark",
      code: "sibling-order-unchanged",
      categoryHomeId: fixture.categoryHomeId,
      bookmarkId: "source",
      parentId: category.id
    });
  });

  it("rejects cross-parent reorder even when both bookmarks belong to one Category Folder", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const category = findFixtureNode(fixture.tree, "chromium-development");
    category.children = [
      {
        id: "first-folder",
        parentId: category.id,
        title: "First",
        children: [chromiumBookmark("source", "first-folder", 0)]
      },
      {
        id: "second-folder",
        parentId: category.id,
        title: "Second",
        children: [chromiumBookmark("target", "second-folder", 0)]
      }
    ];
    const tree = projectFixture(fixture);

    expect(
      tree.planBookmarkMutation({
        type: "reorder-bookmark",
        sourceBookmarkId: "source",
        targetBookmarkId: "target",
        placement: "after",
        scope: { type: "category-folder", folderId: category.id }
      })
    ).toEqual({
      status: "rejected",
      operation: "reorder-bookmark",
      code: "cross-parent-reorder",
      categoryHome: {
        status: "resolved",
        rootId: "0",
        folderId: fixture.categoryHomeId
      },
      relatedIds: ["source", "target", "first-folder", "second-folder"]
    });
  });

  it("rejects All Bookmarks as either a move destination or an ordering scope", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const tree = projectFixture(fixture);

    expect(
      tree.planBookmarkMutation({
        type: "move-bookmark",
        bookmarkId: fixture.readableBookmarkId,
        destination: { type: "all-bookmarks" }
      })
    ).toMatchObject({
      status: "rejected",
      operation: "move-bookmark",
      code: "all-bookmarks-not-destination",
      relatedIds: []
    });
    expect(
      tree.planBookmarkMutation({
        type: "reorder-bookmark",
        sourceBookmarkId: fixture.readableBookmarkId,
        targetBookmarkId: fixture.readableBookmarkId,
        placement: "before",
        scope: { type: "all-bookmarks" }
      })
    ).toMatchObject({
      status: "rejected",
      operation: "reorder-bookmark",
      code: "all-bookmarks-order-unsupported",
      relatedIds: []
    });
  });

  it("rejects stale source, target, and Category Folder ids without rebinding", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const tree = projectFixture(fixture);
    const destination = { type: "category-folder", folderId: "chromium-development" } as const;
    const scope = { type: "category-folder", folderId: "chromium-development" } as const;

    expect(
      tree.planBookmarkMutation({ type: "move-bookmark", bookmarkId: "stale-source", destination })
    ).toMatchObject({ status: "rejected", code: "bookmark-not-found", relatedIds: ["stale-source"] });
    expect(
      tree.planBookmarkMutation({
        type: "move-bookmark",
        bookmarkId: fixture.readableBookmarkId,
        destination: { type: "category-folder", folderId: "stale-destination" }
      })
    ).toMatchObject({
      status: "rejected",
      code: "category-folder-not-found",
      relatedIds: ["stale-destination"]
    });
    expect(
      tree.planBookmarkMutation({
        type: "reorder-bookmark",
        sourceBookmarkId: fixture.readableBookmarkId,
        targetBookmarkId: "stale-target",
        placement: "after",
        scope
      })
    ).toMatchObject({ status: "rejected", code: "bookmark-not-found", relatedIds: ["stale-target"] });
  });

  it("distinguishes non-bookmark sources from non-Category Folder destinations", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const category = findFixtureNode(fixture.tree, "chromium-development");
    category.children?.push(chromiumBookmark("direct-bookmark", category.id, 1));
    const tree = projectFixture(fixture);

    expect(
      tree.planBookmarkMutation({
        type: "move-bookmark",
        bookmarkId: "chromium-reference",
        destination: { type: "category-folder", folderId: category.id }
      })
    ).toMatchObject({
      status: "rejected",
      code: "source-not-bookmark",
      relatedIds: ["chromium-reference"]
    });
    expect(
      tree.planBookmarkMutation({
        type: "move-bookmark",
        bookmarkId: "direct-bookmark",
        destination: { type: "category-folder", folderId: "chromium-reference" }
      })
    ).toMatchObject({
      status: "rejected",
      code: "destination-not-category-folder",
      relatedIds: ["chromium-reference"]
    });
  });

  it("never treats a Firefox separator as a folder destination or bookmark target", () => {
    const fixture = createFirefoxBookmarkTreeFixture();
    const tree = projectFixture(fixture);

    expect(
      tree.planBookmarkMutation({
        type: "move-bookmark",
        bookmarkId: fixture.readableBookmarkId,
        destination: { type: "category-folder", folderId: "firefox-separator" }
      })
    ).toMatchObject({
      status: "rejected",
      code: "destination-not-category-folder",
      relatedIds: ["firefox-separator"]
    });
    expect(
      tree.planBookmarkMutation({
        type: "reorder-bookmark",
        sourceBookmarkId: fixture.readableBookmarkId,
        targetBookmarkId: "firefox-separator",
        placement: "before",
        scope: { type: "category-folder", folderId: "firefox-development" }
      })
    ).toMatchObject({
      status: "rejected",
      code: "target-not-bookmark",
      relatedIds: ["firefox-separator"]
    });
  });

  it("rejects malformed bookmark nodes that are absent from rendered canonical facts", () => {
    const fixture = createFirefoxBookmarkTreeFixture();
    const category = findFixtureNode(fixture.tree, "firefox-development");
    category.children?.push({
      id: "malformed-bookmark",
      parentId: category.id,
      title: "Missing URL",
      type: "bookmark"
    });
    const tree = projectFixture(fixture);

    expect(tree.allBookmarks.some(({ id }) => id === "malformed-bookmark")).toBe(false);
    expect(
      tree.planBookmarkMutation({
        type: "move-bookmark",
        bookmarkId: "malformed-bookmark",
        destination: { type: "category-folder", folderId: category.id }
      })
    ).toMatchObject({
      status: "rejected",
      code: "bookmark-not-found",
      relatedIds: ["malformed-bookmark"]
    });
  });

  it("rejects a Category Folder scope that does not contain both bookmarks", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = findFixtureNode(fixture.tree, fixture.categoryHomeId ?? "");
    categoryHome.children?.push({
      id: "second-category",
      parentId: categoryHome.id,
      title: "Second",
      children: []
    });
    const category = findFixtureNode(fixture.tree, "chromium-development");
    category.children = [chromiumBookmark("source", category.id, 0), chromiumBookmark("target", category.id, 1)];
    const tree = projectFixture(fixture);

    expect(
      tree.planBookmarkMutation({
        type: "reorder-bookmark",
        sourceBookmarkId: "source",
        targetBookmarkId: "target",
        placement: "after",
        scope: { type: "category-folder", folderId: "second-category" }
      })
    ).toMatchObject({
      status: "rejected",
      code: "bookmark-outside-scope",
      relatedIds: ["source", "target", "second-category"]
    });
  });

  it("fails every Bookmark Plan closed for missing, malformed, or cross-family Category Home facts", () => {
    const missing = createMissingCategoryHomeFixture();
    const malformed = createMalformedRootFixture();
    const firefox = createFirefoxBookmarkTreeFixture();
    const cases = [
      {
        tree: projectFixture(missing),
        code: "category-home-unavailable"
      },
      {
        tree: projectFixture(malformed),
        code: "category-home-invalid"
      },
      {
        tree: projectCanonicalTree(
          adaptChromiumBookmarkTree(firefox.tree as unknown as readonly ChromiumBookmarkNode[])
        ),
        code: "category-home-invalid"
      }
    ] as const;
    const intents = [
      {
        type: "move-bookmark",
        bookmarkId: "bookmark",
        destination: { type: "category-folder", folderId: "category" }
      },
      {
        type: "reorder-bookmark",
        sourceBookmarkId: "source",
        targetBookmarkId: "target",
        placement: "before",
        scope: { type: "category-folder", folderId: "category" }
      }
    ] as const satisfies readonly BookmarkMutationIntent[];

    for (const { tree, code } of cases) {
      for (const intent of intents) {
        expect(tree.planBookmarkMutation(intent)).toMatchObject({
          status: "rejected",
          operation: intent.type,
          code
        });
      }
    }
  });
});

function projectFixture(fixture: BookmarkTreeFixture) {
  return fixture.family === "chromium"
    ? projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree as readonly ChromiumBookmarkNode[]))
    : projectCanonicalTree(adaptFirefoxBookmarkTree(fixture.tree as readonly FirefoxBookmarkNode[]));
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

function chromiumBookmark(id: string, parentId: string, index: number): PlatformBookmarkNode {
  return { id, parentId, index, title: id, url: `https://${id}.example/` };
}

function firefoxBookmark(id: string, parentId: string, index: number): PlatformBookmarkNode {
  return { ...chromiumBookmark(id, parentId, index), type: "bookmark" };
}
