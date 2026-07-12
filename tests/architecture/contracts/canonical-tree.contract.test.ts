import { describe, expect, it } from "vitest";
import { projectCanonicalTree } from "../../../src/bookmarks/canonicalTree";
import {
  adaptChromiumBookmarkTree,
  adaptFirefoxBookmarkTree,
  type ChromiumBookmarkNode,
  type FirefoxBookmarkNode
} from "../../../src/bookmarks/platformBookmarkAdapters";
import { createChromiumBookmarkTreeFixture } from "../fixtures/bookmark-trees";
import { InMemoryNativeBookmarkAdapter } from "../support/in-memory-native-bookmark-adapter";

describe("Canonical Tree projection", () => {
  it("projects a Chromium bookmarks-bar role without using its title or sibling position", () => {
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree([
        {
          id: "0",
          title: "",
          children: [
            {
              id: "2",
              parentId: "0",
              index: 0,
              title: "Other bookmarks",
              folderType: "other",
              children: [
                {
                  id: "outside",
                  parentId: "2",
                  index: 0,
                  title: "Outside",
                  url: "https://outside.example/"
                }
              ]
            },
            {
              id: "modern-bar",
              parentId: "0",
              index: 1,
              title: "\u4efb\u610f\u6807\u9898",
              folderType: "bookmarks-bar",
              children: [
                {
                  id: "development",
                  parentId: "modern-bar",
                  index: 0,
                  title: "Development",
                  children: [
                    {
                      id: "typescript",
                      parentId: "development",
                      index: 0,
                      title: "TypeScript",
                      url: "https://www.typescriptlang.org/"
                    }
                  ]
                },
                {
                  id: "loose",
                  parentId: "modern-bar",
                  index: 1,
                  title: "Loose",
                  url: "https://loose.example/"
                }
              ]
            }
          ]
        }
      ])
    );

    expect(tree.categoryHome).toEqual({ status: "resolved", rootId: "0", folderId: "modern-bar" });
    expect(tree.categoryFolders.map(({ id }) => id)).toEqual(["development"]);
    expect(tree.allBookmarks.map(({ id }) => id)).toEqual(["outside", "typescript", "loose"]);
    expect(tree.assignmentOf("typescript")?.id).toBe("development");
    expect(tree.unassignedBookmarks.map(({ id }) => id)).toEqual(["outside", "loose"]);
  });

  it("resolves the validated Chromium 0 -> 1 legacy identity without role metadata", () => {
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree([
        {
          id: "0",
          title: "",
          children: [
            { id: "2", parentId: "0", index: 0, title: "First child", children: [] },
            {
              id: "1",
              parentId: "0",
              index: 1,
              title: "Unknown localized title",
              children: []
            }
          ]
        }
      ])
    );

    expect(tree.categoryHome).toEqual({ status: "resolved", rootId: "0", folderId: "1" });
  });

  it("preserves Firefox folder, bookmark, and separator kinds under the toolbar identity", () => {
    const tree = projectCanonicalTree(
      adaptFirefoxBookmarkTree([
        {
          id: "root________",
          title: "",
          type: "folder",
          children: [
            {
              id: "toolbar_____",
              parentId: "root________",
              index: 0,
              title: "Barre personnelle",
              type: "folder",
              children: [
                {
                  id: "firefox-category",
                  parentId: "toolbar_____",
                  index: 0,
                  title: "Reference",
                  type: "folder",
                  children: [
                    {
                      id: "mdn",
                      parentId: "firefox-category",
                      index: 0,
                      title: "MDN",
                      url: "https://developer.mozilla.org/",
                      type: "bookmark"
                    }
                  ]
                },
                {
                  id: "separator",
                  parentId: "toolbar_____",
                  index: 1,
                  title: "",
                  type: "separator"
                }
              ]
            },
            {
              id: "menu________",
              parentId: "root________",
              index: 1,
              title: "Bookmarks Menu",
              type: "folder",
              children: []
            },
            {
              id: "unfiled_____",
              parentId: "root________",
              index: 2,
              title: "Other Bookmarks",
              type: "folder",
              children: []
            },
            {
              id: "mobile______",
              parentId: "root________",
              index: 3,
              title: "Mobile Bookmarks",
              type: "folder",
              children: []
            }
          ]
        }
      ])
    );

    expect(tree.categoryHome).toEqual({
      status: "resolved",
      rootId: "root________",
      folderId: "toolbar_____"
    });
    expect(tree.node("separator")?.kind).toBe("separator");
    expect(tree.node("menu________")?.rootRole).toBe("bookmarks-menu");
    expect(tree.node("unfiled_____")?.rootRole).toBe("unfiled");
    expect(tree.node("mobile______")?.rootRole).toBe("mobile");
    expect(tree.categoryFolders.map(({ id }) => id)).toEqual(["firefox-category"]);
    expect(tree.allBookmarks.map(({ id }) => id)).toEqual(["mdn"]);
  });

  it("fails closed when a Firefox system root is nested inside Category Home", () => {
    const tree = projectCanonicalTree(
      adaptFirefoxBookmarkTree([
        {
          id: "root________",
          title: "",
          type: "folder",
          children: [
            {
              id: "toolbar_____",
              parentId: "root________",
              title: "Toolbar",
              type: "folder",
              children: [
                {
                  id: "menu________",
                  parentId: "toolbar_____",
                  title: "Nested system root",
                  type: "folder",
                  children: []
                }
              ]
            }
          ]
        }
      ])
    );

    expect(tree.categoryHome).toEqual({
      status: "malformed",
      code: "platform-root-role-invalid",
      relatedIds: ["menu________"]
    });
    expect(tree.categoryFolders).toEqual([]);
  });

  it("keeps bookmarks readable and unassigned when only a same-title Category Home decoy exists", () => {
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree([
        {
          id: "0",
          title: "",
          children: [
            {
              id: "decoy",
              parentId: "0",
              index: 0,
              title: "Bookmarks bar",
              children: [
                {
                  id: "readable",
                  parentId: "decoy",
                  index: 0,
                  title: "Still readable",
                  url: "https://example.com/readable"
                }
              ]
            }
          ]
        }
      ])
    );

    expect(tree.categoryHome).toEqual({ status: "missing", code: "category-home-not-found" });
    expect(tree.categoryFolders).toEqual([]);
    expect(tree.allBookmarks.map(({ id }) => id)).toEqual(["readable"]);
    expect(tree.unassignedBookmarks.map(({ id }) => id)).toEqual(["readable"]);
  });

  it("reports multiple valid role candidates as ambiguous without assigning their bookmarks", () => {
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree([
        {
          id: "0",
          title: "",
          children: [
            {
              id: "bar-a",
              parentId: "0",
              index: 0,
              title: "A",
              folderType: "bookmarks-bar",
              children: [
                { id: "a", parentId: "bar-a", title: "A bookmark", url: "https://a.example/" }
              ]
            },
            {
              id: "bar-b",
              parentId: "0",
              index: 1,
              title: "B",
              folderType: "bookmarks-bar",
              children: [
                { id: "b", parentId: "bar-b", title: "B bookmark", url: "https://b.example/" }
              ]
            }
          ]
        }
      ])
    );

    expect(tree.categoryHome).toEqual({
      status: "ambiguous",
      code: "multiple-category-home-candidates",
      candidateIds: ["bar-a", "bar-b"]
    });
    expect(tree.categoryFolders).toEqual([]);
    expect(tree.unassignedBookmarks.map(({ id }) => id)).toEqual(["a", "b"]);
  });

  it("reports duplicate native ids as malformed while retaining readable bookmark facts", () => {
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree([
        {
          id: "0",
          title: "",
          children: [
            {
              id: "1",
              parentId: "0",
              index: 0,
              title: "First",
              children: [
                { id: "first-readable", parentId: "1", title: "First", url: "https://first.example/" }
              ]
            },
            {
              id: "1",
              parentId: "0",
              index: 1,
              title: "Second",
              children: [
                { id: "second-readable", parentId: "1", title: "Second", url: "https://second.example/" }
              ]
            }
          ]
        }
      ])
    );

    expect(tree.categoryHome).toEqual({
      status: "malformed",
      code: "duplicate-node-id",
      relatedIds: ["1"]
    });
    expect(tree.categoryFolders).toEqual([]);
    expect(tree.unassignedBookmarks.map(({ id }) => id)).toEqual(["first-readable", "second-readable"]);
  });

  it("rejects a platform role that conflicts with the validated known Category Home id", () => {
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree([
        {
          id: "0",
          title: "",
          children: [
            { id: "1", parentId: "0", index: 0, title: "Known id", children: [] },
            {
              id: "role-home",
              parentId: "0",
              index: 1,
              title: "Role home",
              folderType: "bookmarks-bar",
              children: []
            }
          ]
        }
      ])
    );

    expect(tree.categoryHome).toEqual({
      status: "malformed",
      code: "category-home-role-id-conflict",
      relatedIds: ["1", "role-home"]
    });
  });

  it("rejects a Category Home whose declared parent disagrees with its structural parent", () => {
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree([
        {
          id: "0",
          title: "",
          children: [
            {
              id: "wrapper",
              parentId: "0",
              title: "Wrapper",
              children: [
                {
                  id: "nested-role-home",
                  parentId: "0",
                  title: "Nested role",
                  folderType: "bookmarks-bar",
                  children: []
                }
              ]
            }
          ]
        }
      ])
    );

    expect(tree.categoryHome).toEqual({
      status: "malformed",
      code: "parent-child-mismatch",
      relatedIds: ["nested-role-home"]
    });
  });

  it("fails closed when either fixed adapter receives the opposite browser family's tree", () => {
    const chromiumRaw = [
      {
        id: "0",
        title: "",
        children: [
          {
            id: "1",
            parentId: "0",
            title: "Chromium bar",
            folderType: "bookmarks-bar",
            children: [
              { id: "chromium-readable", parentId: "1", title: "Readable", url: "https://chromium.example/" }
            ]
          }
        ]
      }
    ] as const;
    const firefoxRaw = [
      {
        id: "root________",
        title: "",
        type: "folder",
        children: [
          {
            id: "toolbar_____",
            parentId: "root________",
            title: "Firefox toolbar",
            type: "folder",
            children: [
              {
                id: "firefox-readable",
                parentId: "toolbar_____",
                title: "Readable",
                url: "https://firefox.example/",
                type: "bookmark"
              }
            ]
          }
        ]
      }
    ] as const;

    const chromiumTarget = projectCanonicalTree(
      adaptChromiumBookmarkTree(firefoxRaw as unknown as readonly ChromiumBookmarkNode[])
    );
    const firefoxTarget = projectCanonicalTree(
      adaptFirefoxBookmarkTree(chromiumRaw as unknown as readonly FirefoxBookmarkNode[])
    );

    expect(chromiumTarget.categoryHome).toEqual({
      status: "unsupported-platform",
      code: "platform-signature-mismatch"
    });
    expect(chromiumTarget.unassignedBookmarks.map(({ id }) => id)).toEqual(["firefox-readable"]);
    expect(firefoxTarget.categoryHome).toEqual({
      status: "unsupported-platform",
      code: "platform-signature-mismatch"
    });
    expect(firefoxTarget.unassignedBookmarks.map(({ id }) => id)).toEqual(["chromium-readable"]);
  });

  it("reports an empty native id as malformed before building identity-based indexes", () => {
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree([
        {
          id: "0",
          title: "",
          children: [
            {
              id: "2",
              parentId: "0",
              title: "Other",
              folderType: "other",
              children: [
                { id: "", parentId: "2", title: "Readable URL", url: "https://empty-id.example/" }
              ]
            }
          ]
        }
      ])
    );

    expect(tree.categoryHome).toEqual({ status: "malformed", code: "empty-node-id", relatedIds: [""] });
    expect(tree.allBookmarks.map(({ url }) => url)).toEqual(["https://empty-id.example/"]);
  });

  it("derives read-only Potential Duplicate Groups from strict canonical HTTP(S) URLs", () => {
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree([
        {
          id: "0",
          title: "",
          children: [
            {
              id: "bar",
              parentId: "0",
              index: 0,
              title: "Bar",
              folderType: "bookmarks-bar",
              children: [
                {
                  id: "category",
                  parentId: "bar",
                  title: "Category",
                  children: [
                    {
                      id: "duplicate-a",
                      parentId: "category",
                      title: "First",
                      url: "https://example.com/path?q=1#first"
                    },
                    {
                      id: "credential-a",
                      parentId: "category",
                      title: "Credential A",
                      url: "https://user:secret@example.com/private"
                    },
                    {
                      id: "credential-b",
                      parentId: "category",
                      title: "Credential B",
                      url: "https://user:secret@example.com/private#copy"
                    }
                  ]
                }
              ]
            },
            {
              id: "2",
              parentId: "0",
              index: 1,
              title: "Other",
              folderType: "other",
              children: [
                {
                  id: "duplicate-b",
                  parentId: "2",
                  title: "Second",
                  url: "https://example.com/path?q=1#second"
                }
              ]
            }
          ]
        }
      ])
    );

    expect(tree.potentialDuplicateGroups).toEqual([
      {
        canonicalUrl: "https://example.com/path?q=1",
        bookmarkIds: ["duplicate-a", "duplicate-b"]
      },
      {
        canonicalUrl: "https://user:secret@example.com/private",
        bookmarkIds: ["credential-a", "credential-b"]
      }
    ]);
    expect(tree.duplicatesFor("https://example.com/path?q=1#lookup").map(({ id }) => id)).toEqual([
      "duplicate-a",
      "duplicate-b"
    ]);
  });

  it("reuses deterministic lookup, hierarchy, category, and search indexes from one tree", () => {
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree([
        {
          id: "0",
          title: "",
          children: [
            {
              id: "bar",
              parentId: "0",
              index: 0,
              title: "Bar",
              folderType: "bookmarks-bar",
              children: [
                {
                  id: "engineering",
                  parentId: "bar",
                  title: "Engineering",
                  children: [
                    {
                      id: "guides",
                      parentId: "engineering",
                      title: "Guides",
                      children: [
                        {
                          id: "api-reference",
                          parentId: "guides",
                          title: "API Reference",
                          url: "https://docs.example/api"
                        }
                      ]
                    }
                  ]
                }
              ]
            },
            {
              id: "2",
              parentId: "0",
              index: 1,
              title: "Other",
              folderType: "other",
              children: [
                {
                  id: "outside",
                  parentId: "2",
                  title: "Outside",
                  url: "https://outside.example/"
                }
              ]
            }
          ]
        }
      ])
    );

    expect(tree.node("api-reference")?.kind).toBe("bookmark");
    expect(tree.childrenOf("guides").map(({ id }) => id)).toEqual(["api-reference"]);
    expect(tree.ancestorsOf("api-reference").map(({ id }) => id)).toEqual(["0", "bar", "engineering", "guides"]);
    expect(tree.assignmentOf("api-reference")?.id).toBe("engineering");
    expect(tree.searchDocuments.map(({ bookmarkId }) => bookmarkId)).toEqual(["api-reference", "outside"]);
  });

  it("treats an empty native tree as malformed without inventing a root", () => {
    const tree = projectCanonicalTree(adaptChromiumBookmarkTree([]));

    expect(tree.categoryHome).toEqual({
      status: "malformed",
      code: "platform-root-missing",
      relatedIds: []
    });
    expect(tree.categoryFolders).toEqual([]);
    expect(tree.allBookmarks).toEqual([]);
  });

  it("rejects a non-folder node at the expected Category Home identity", () => {
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree([
        {
          id: "0",
          title: "",
          children: [
            {
              id: "1",
              parentId: "0",
              title: "Not a folder",
              url: "https://still-readable.example/"
            }
          ]
        }
      ])
    );

    expect(tree.categoryHome).toEqual({
      status: "malformed",
      code: "category-home-invalid",
      relatedIds: ["1"]
    });
    expect(tree.unassignedBookmarks.map(({ id }) => id)).toEqual(["1"]);
  });

  it("rejects a known Category Home id carrying a conflicting native root role", () => {
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree([
        {
          id: "0",
          title: "",
          children: [
            { id: "1", parentId: "0", title: "Conflicting role", folderType: "other", children: [] }
          ]
        }
      ])
    );

    expect(tree.categoryHome).toEqual({
      status: "malformed",
      code: "category-home-role-id-conflict",
      relatedIds: ["1"]
    });
  });

  it("fails closed when the legacy Chromium id carries an unknown explicit root role", () => {
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree([
        {
          id: "0",
          title: "",
          children: [
            {
              id: "1",
              parentId: "0",
              title: "Future native root",
              folderType: "future-root-role",
              children: []
            }
          ]
        }
      ] as readonly ChromiumBookmarkNode[])
    );

    expect(tree.node("1")?.rootRole).toBe("unknown");
    expect(tree.categoryHome).toEqual({
      status: "malformed",
      code: "platform-root-role-invalid",
      relatedIds: ["1"]
    });
  });

  it("fails closed when the Chromium platform root carries conflicting folder metadata", () => {
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree([
        {
          id: "0",
          title: "",
          folderType: "other",
          children: [
            { id: "1", parentId: "0", title: "Legacy bar", children: [] }
          ]
        }
      ])
    );

    expect(tree.node("0")?.rootRole).toBe("unknown");
    expect(tree.categoryHome).toEqual({
      status: "malformed",
      code: "platform-root-role-invalid",
      relatedIds: ["0"]
    });
  });

  it("plans a manual save for a file URL that the legacy floating surface can open", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree(fixture.tree as readonly ChromiumBookmarkNode[])
    );

    expect(
      tree.planBookmarkSave({
        type: "save-bookmark",
        title: "Local notes",
        url: "file:///C:/notes/tabfolio.html",
        destination: {
          type: "category-folder",
          folderId: "chromium-development"
        }
      })
    ).toMatchObject({
      status: "planned",
      plan: {
        steps: [
          {
            type: "create-bookmark",
            parent: { type: "native-id", id: "chromium-development" },
            title: "Local notes",
            url: "file:///C:/notes/tabfolio.html"
          }
        ]
      }
    });
  });

  it("does not collapse distinct file URLs through HTTP duplicate normalization", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    const development = categoryHome?.children?.find(
      (node) => node.id === "chromium-development"
    );
    development?.children?.push({
      id: "local-other",
      parentId: "chromium-development",
      title: "Other local file",
      url: "file:///C:/notes/other.html"
    });
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree(fixture.tree as readonly ChromiumBookmarkNode[])
    );

    expect(
      tree.planBookmarkSave({
        type: "save-bookmark",
        title: "Local notes",
        url: "file:///C:/notes/tabfolio.html",
        destination: {
          type: "category-folder",
          folderId: "chromium-development"
        }
      })
    ).toMatchObject({ status: "planned" });
  });

  it("hydrates and refreshes Potential Duplicate facts with native reads only", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const other = fixture.tree[0]?.children?.find((node) => node.id === "2");
    if (!other) throw new Error("Chromium fixture Other bookmarks root is missing");
    other.children = [
      {
        id: "duplicate-copy",
        parentId: "2",
        title: "Intentional copy",
        url: "https://www.typescriptlang.org/docs/#copy"
      }
    ];
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const before = adapter.snapshot();

    const hydrated = projectCanonicalTree(
      adaptChromiumBookmarkTree((await adapter.getTree()) as ChromiumBookmarkNode[])
    );
    const refreshed = projectCanonicalTree(
      adaptChromiumBookmarkTree((await adapter.getTree()) as ChromiumBookmarkNode[])
    );

    expect(hydrated.potentialDuplicateGroups).toEqual(refreshed.potentialDuplicateGroups);
    expect(hydrated.potentialDuplicateGroups[0]?.bookmarkIds).toEqual([
      "duplicate-copy",
      fixture.readableBookmarkId
    ]);
    expect(adapter.calls).toEqual([{ operation: "getTree" }, { operation: "getTree" }]);
    expect(adapter.snapshot()).toEqual(before);
  });
});
