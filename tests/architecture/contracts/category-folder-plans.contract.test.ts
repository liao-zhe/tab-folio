import { describe, expect, it } from "vitest";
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

describe("Category Folder mutation plans", () => {
  it("rejects Category Home-dependent planning without producing native effects", () => {
    const fixture = createMissingCategoryHomeFixture();
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree(fixture.tree as ChromiumBookmarkNode[])
    );

    expect(
      tree.planCategoryFolderMutation({
        type: "create-category-folder",
        title: "Design"
      })
    ).toEqual({
      status: "rejected",
      operation: "create-category-folder",
      code: "category-home-unavailable",
      categoryHome: {
        status: "missing",
        code: "category-home-not-found"
      },
      relatedIds: []
    });
  });

  it("fails every lifecycle Plan closed for unresolved or cross-family Category Home facts", () => {
    const missing = createMissingCategoryHomeFixture();
    const malformed = createMalformedRootFixture();
    const firefox = createFirefoxBookmarkTreeFixture();
    const cases = [
      {
        tree: projectCanonicalTree(
          adaptChromiumBookmarkTree(missing.tree as ChromiumBookmarkNode[])
        ),
        code: "category-home-unavailable"
      },
      {
        tree: projectCanonicalTree(
          adaptChromiumBookmarkTree([
            {
              id: "0",
              title: "",
              children: [
                { id: "bar-a", parentId: "0", title: "A", folderType: "bookmarks-bar", children: [] },
                { id: "bar-b", parentId: "0", title: "B", folderType: "bookmarks-bar", children: [] }
              ]
            }
          ])
        ),
        code: "category-home-invalid"
      },
      {
        tree: projectCanonicalTree(
          adaptChromiumBookmarkTree(malformed.tree as ChromiumBookmarkNode[])
        ),
        code: "category-home-invalid"
      },
      {
        tree: projectCanonicalTree(
          adaptChromiumBookmarkTree(firefox.tree as unknown as ChromiumBookmarkNode[])
        ),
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

    for (const { tree, code } of cases) {
      for (const intent of intents) {
        expect(tree.planCategoryFolderMutation(intent)).toMatchObject({
          status: "rejected",
          operation: intent.type,
          code
        });
      }
    }
  });

  it("plans Category Folder creation under the resolved Category Home", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree(fixture.tree as ChromiumBookmarkNode[])
    );

    expect(
      tree.planCategoryFolderMutation({
        type: "create-category-folder",
        title: "  Design   Resources  "
      })
    ).toEqual({
      status: "planned",
      plan: {
        operation: "create-category-folder",
        categoryHomeId: fixture.categoryHomeId,
        steps: [
          {
            id: "step-1",
            type: "create-folder",
            parent: { type: "native-id", id: fixture.categoryHomeId },
            title: "Design Resources",
            bindAs: "category-folder"
          }
        ],
        completion: {
          type: "category-folder",
          status: "created",
          folder: { type: "step-output", stepId: "step-1" }
        }
      }
    });
  });

  it("rejects Category Folder titles above the canonical input limit without truncating", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree(fixture.tree as ChromiumBookmarkNode[])
    );

    expect(
      tree.planCategoryFolderMutation({
        type: "create-category-folder",
        title: "x".repeat(513)
      })
    ).toMatchObject({
      status: "rejected",
      operation: "create-category-folder",
      code: "limit-exceeded",
      relatedIds: []
    });
    expect(
      tree.planCategoryFolderMutation({
        type: "rename-category-folder",
        folderId: "chromium-development",
        title: "x".repeat(513)
      })
    ).toMatchObject({
      status: "rejected",
      operation: "rename-category-folder",
      code: "limit-exceeded",
      relatedIds: []
    });
  });

  it("reuses one same-name Category Folder but rejects an ambiguous same-name set", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const project = () => projectCanonicalTree(
      adaptChromiumBookmarkTree(fixture.tree as ChromiumBookmarkNode[])
    );

    expect(
      project().planCategoryFolderMutation({
        type: "create-category-folder",
        title: " development "
      })
    ).toEqual({
      status: "no-op",
      operation: "create-category-folder",
      code: "existing-category-reused",
      categoryHomeId: fixture.categoryHomeId,
      folderId: "chromium-development"
    });

    const categoryHome = fixture.tree[0]?.children?.find((node) => node.id === fixture.categoryHomeId);
    categoryHome?.children?.push({
      id: "duplicate-development",
      parentId: fixture.categoryHomeId,
      title: "Development",
      children: []
    });

    expect(
      project().planCategoryFolderMutation({
        type: "create-category-folder",
        title: "Development"
      })
    ).toEqual({
      status: "rejected",
      operation: "create-category-folder",
      code: "category-title-ambiguous",
      categoryHome: {
        status: "resolved",
        rootId: "0",
        folderId: fixture.categoryHomeId
      },
      relatedIds: ["chromium-development", "duplicate-development"]
    });
  });

  it("plans a title update against the existing native Category Folder id", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree(fixture.tree as ChromiumBookmarkNode[])
    );

    expect(
      tree.planCategoryFolderMutation({
        type: "rename-category-folder",
        folderId: "chromium-development",
        title: "  Engineering  "
      })
    ).toEqual({
      status: "planned",
      plan: {
        operation: "rename-category-folder",
        categoryHomeId: fixture.categoryHomeId,
        steps: [
          {
            id: "step-1",
            type: "update-folder-title",
            folderId: "chromium-development",
            title: "Engineering"
          }
        ],
        completion: {
          type: "category-folder",
          status: "renamed",
          folder: { type: "native-id", id: "chromium-development" }
        }
      }
    });
  });

  it("keeps rename identity-bound for unchanged and conflicting titles", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find((node) => node.id === fixture.categoryHomeId);
    categoryHome?.children?.push({
      id: "chromium-design",
      parentId: fixture.categoryHomeId,
      title: "Design",
      children: []
    }, {
      id: "duplicate-development",
      parentId: fixture.categoryHomeId,
      title: "Development",
      children: []
    });
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree(fixture.tree as ChromiumBookmarkNode[])
    );

    expect(
      tree.planCategoryFolderMutation({
        type: "rename-category-folder",
        folderId: "chromium-development",
        title: " development "
      })
    ).toEqual({
      status: "no-op",
      operation: "rename-category-folder",
      code: "title-unchanged",
      categoryHomeId: fixture.categoryHomeId,
      folderId: "chromium-development"
    });

    expect(
      tree.planCategoryFolderMutation({
        type: "rename-category-folder",
        folderId: "chromium-development",
        title: "design"
      })
    ).toEqual({
      status: "rejected",
      operation: "rename-category-folder",
      code: "category-title-conflict",
      categoryHome: {
        status: "resolved",
        rootId: "0",
        folderId: fixture.categoryHomeId
      },
      relatedIds: ["chromium-design"]
    });
  });

  it("rejects stale ids without title rebinding and never treats All Bookmarks as a folder", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree(fixture.tree as ChromiumBookmarkNode[])
    );

    expect(
      tree.planCategoryFolderMutation({
        type: "rename-category-folder",
        folderId: "stale-development",
        title: "Development"
      })
    ).toMatchObject({
      status: "rejected",
      operation: "rename-category-folder",
      code: "category-folder-not-found",
      relatedIds: ["stale-development"]
    });

    expect(
      tree.planCategoryFolderMutation({
        type: "rename-category-folder",
        folderId: "all",
        title: "Everything"
      })
    ).toMatchObject({ status: "rejected", code: "all-bookmarks-not-category", relatedIds: ["all"] });
    expect(
      tree.planCategoryFolderMutation({
        type: "reorder-category-folder",
        sourceFolderId: "chromium-development",
        targetFolderId: "all",
        placement: "before"
      })
    ).toMatchObject({ status: "rejected", code: "all-bookmarks-not-category", relatedIds: ["all"] });
    expect(
      tree.planCategoryFolderMutation({ type: "delete-category-folder", folderId: "all" })
    ).toMatchObject({ status: "rejected", code: "all-bookmarks-not-category", relatedIds: ["all"] });
  });

  it("plans Category Folder order against every sibling under Category Home", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find((node) => node.id === fixture.categoryHomeId);
    categoryHome?.children?.push(
      {
        id: "loose-toolbar-bookmark",
        parentId: fixture.categoryHomeId,
        index: 1,
        title: "Loose",
        url: "https://loose.example/"
      },
      {
        id: "chromium-design",
        parentId: fixture.categoryHomeId,
        index: 2,
        title: "Design",
        children: []
      }
    );
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree(fixture.tree as ChromiumBookmarkNode[])
    );

    expect(
      tree.planCategoryFolderMutation({
        type: "reorder-category-folder",
        sourceFolderId: "chromium-development",
        targetFolderId: "chromium-design",
        placement: "after"
      })
    ).toEqual({
      status: "planned",
      plan: {
        operation: "reorder-category-folder",
        categoryHomeId: fixture.categoryHomeId,
        steps: [
          {
            id: "step-1",
            type: "move-node",
            nodeId: "chromium-development",
            nodeTitle: "Development",
            parent: { type: "native-id", id: fixture.categoryHomeId },
            index: 2,
            onFailure: "stop"
          }
        ],
        completion: {
          type: "category-folder-reorder",
          status: "moved",
          folderId: "chromium-development",
          parentId: fixture.categoryHomeId
        }
      }
    });
  });

  it("returns no-op when the requested Category Folder sibling order already holds", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find((node) => node.id === fixture.categoryHomeId);
    categoryHome?.children?.push({
      id: "chromium-design",
      parentId: fixture.categoryHomeId,
      index: 1,
      title: "Design",
      children: []
    });
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree(fixture.tree as ChromiumBookmarkNode[])
    );

    expect(
      tree.planCategoryFolderMutation({
        type: "reorder-category-folder",
        sourceFolderId: "chromium-development",
        targetFolderId: "chromium-design",
        placement: "before"
      })
    ).toEqual({
      status: "no-op",
      operation: "reorder-category-folder",
      code: "sibling-order-unchanged",
      categoryHomeId: fixture.categoryHomeId,
      folderId: "chromium-development"
    });
  });

  it("plans deletion of an empty Category Folder as one remove effect", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find((node) => node.id === fixture.categoryHomeId);
    categoryHome?.children?.push({
      id: "chromium-empty",
      parentId: fixture.categoryHomeId,
      title: "Empty",
      children: []
    });
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree(fixture.tree as ChromiumBookmarkNode[])
    );

    expect(
      tree.planCategoryFolderMutation({
        type: "delete-category-folder",
        folderId: "chromium-empty"
      })
    ).toEqual({
      status: "planned",
      plan: {
        operation: "delete-category-folder",
        categoryHomeId: fixture.categoryHomeId,
        steps: [
          {
            id: "step-1",
            type: "remove-empty-folder",
            folderId: "chromium-empty",
            folderTitle: "Empty",
            requires: []
          }
        ],
        completion: {
          type: "category-folder-delete",
          status: "deleted",
          folderId: "chromium-empty",
          activeCategory: { type: "native-id", id: "chromium-development" }
        }
      }
    });
  });

  it("does not invent All Bookmarks as a fallback when deleting the last empty Category Folder", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find((node) => node.id === fixture.categoryHomeId);
    const onlyCategory = categoryHome?.children?.find((node) => node.id === "chromium-development");
    if (onlyCategory) onlyCategory.children = [];
    const tree = projectCanonicalTree(
      adaptChromiumBookmarkTree(fixture.tree as ChromiumBookmarkNode[])
    );

    expect(
      tree.planCategoryFolderMutation({
        type: "delete-category-folder",
        folderId: "chromium-development"
      })
    ).toEqual({
      status: "planned",
      plan: {
        operation: "delete-category-folder",
        categoryHomeId: fixture.categoryHomeId,
        steps: [
          {
            id: "step-1",
            type: "remove-empty-folder",
            folderId: "chromium-development",
            folderTitle: "Development",
            requires: []
          }
        ],
        completion: {
          type: "category-folder-delete",
          status: "deleted",
          folderId: "chromium-development"
        }
      }
    });
  });

  it("plans ordered transfers before removing a non-empty Category Folder", () => {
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
                  id: "source-category",
                  parentId: "toolbar_____",
                  title: "Source",
                  type: "folder",
                  children: [
                    {
                      id: "bookmark-child",
                      parentId: "source-category",
                      title: "Bookmark",
                      url: "https://example.com/",
                      type: "bookmark"
                    },
                    {
                      id: "folder-child",
                      parentId: "source-category",
                      title: "Nested",
                      type: "folder",
                      children: [
                        {
                          id: "nested-bookmark",
                          parentId: "folder-child",
                          title: "Nested bookmark",
                          url: "https://nested.example/",
                          type: "bookmark"
                        }
                      ]
                    },
                    {
                      id: "separator-child",
                      parentId: "source-category",
                      title: "",
                      type: "separator"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ] as readonly FirefoxBookmarkNode[])
    );

    expect(
      tree.planCategoryFolderMutation({
        type: "delete-category-folder",
        folderId: "source-category"
      })
    ).toEqual({
      status: "planned",
      plan: {
        operation: "delete-category-folder",
        categoryHomeId: "toolbar_____",
        steps: [
          {
            id: "step-1",
            type: "create-folder",
            parent: { type: "native-id", id: "toolbar_____" },
            title: "\u672a\u5206\u7c7b",
            bindAs: "uncategorized-folder"
          },
          {
            id: "step-2",
            type: "move-node",
            nodeId: "bookmark-child",
            nodeTitle: "Bookmark",
            parent: { type: "step-output", stepId: "step-1" },
            onFailure: "continue"
          },
          {
            id: "step-3",
            type: "move-node",
            nodeId: "folder-child",
            nodeTitle: "Nested",
            parent: { type: "step-output", stepId: "step-1" },
            onFailure: "continue"
          },
          {
            id: "step-4",
            type: "move-node",
            nodeId: "separator-child",
            nodeTitle: "",
            parent: { type: "step-output", stepId: "step-1" },
            onFailure: "continue"
          },
          {
            id: "step-5",
            type: "remove-empty-folder",
            folderId: "source-category",
            folderTitle: "Source",
            requires: ["step-2", "step-3", "step-4"]
          }
        ],
        completion: {
          type: "category-folder-delete",
          status: "deleted",
          folderId: "source-category",
          activeCategory: { type: "step-output", stepId: "step-1" },
          transferFolder: { type: "step-output", stepId: "step-1" }
        }
      }
    });
  });

  it("derives every Category Folder lifecycle Plan from Firefox root identity", () => {
    const fixture = createFirefoxBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find((node) => node.id === fixture.categoryHomeId);
    categoryHome?.children?.push({
      id: "firefox-design",
      parentId: fixture.categoryHomeId,
      index: 2,
      title: "Design",
      type: "folder",
      children: []
    });
    const tree = projectCanonicalTree(
      adaptFirefoxBookmarkTree(fixture.tree as FirefoxBookmarkNode[])
    );
    const results = [
      tree.planCategoryFolderMutation({ type: "create-category-folder", title: "Learning" }),
      tree.planCategoryFolderMutation({
        type: "rename-category-folder",
        folderId: "firefox-development",
        title: "Engineering"
      }),
      tree.planCategoryFolderMutation({
        type: "reorder-category-folder",
        sourceFolderId: "firefox-development",
        targetFolderId: "firefox-design",
        placement: "after"
      }),
      tree.planCategoryFolderMutation({
        type: "delete-category-folder",
        folderId: "firefox-development"
      })
    ];

    for (const result of results) {
      expect(result.status).toBe("planned");
      if (result.status === "planned") expect(result.plan.categoryHomeId).toBe("toolbar_____");
    }
  });

  it("reuses one Uncategorized Folder by native id and rejects an ambiguous set", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find((node) => node.id === fixture.categoryHomeId);
    categoryHome?.children?.push({
      id: "chromium-uncategorized",
      parentId: fixture.categoryHomeId,
      title: "\u672a\u5206\u7c7b",
      children: []
    });
    const project = () => projectCanonicalTree(
      adaptChromiumBookmarkTree(fixture.tree as ChromiumBookmarkNode[])
    );

    expect(
      project().planCategoryFolderMutation({
        type: "delete-category-folder",
        folderId: "chromium-development"
      })
    ).toEqual({
      status: "planned",
      plan: {
        operation: "delete-category-folder",
        categoryHomeId: fixture.categoryHomeId,
        steps: [
          {
            id: "step-1",
            type: "move-node",
            nodeId: "chromium-reference",
            nodeTitle: "Reference",
            parent: { type: "native-id", id: "chromium-uncategorized" },
            onFailure: "continue"
          },
          {
            id: "step-2",
            type: "remove-empty-folder",
            folderId: "chromium-development",
            folderTitle: "Development",
            requires: ["step-1"]
          }
        ],
        completion: {
          type: "category-folder-delete",
          status: "deleted",
          folderId: "chromium-development",
          activeCategory: { type: "native-id", id: "chromium-uncategorized" },
          transferFolder: { type: "native-id", id: "chromium-uncategorized" }
        }
      }
    });

    categoryHome?.children?.push({
      id: "duplicate-uncategorized",
      parentId: fixture.categoryHomeId,
      title: " \u672a\u5206\u7c7b ",
      children: []
    });
    expect(
      project().planCategoryFolderMutation({
        type: "delete-category-folder",
        folderId: "chromium-development"
      })
    ).toMatchObject({
      status: "rejected",
      code: "uncategorized-folder-ambiguous",
      relatedIds: ["chromium-uncategorized", "duplicate-uncategorized"]
    });
  });
});
