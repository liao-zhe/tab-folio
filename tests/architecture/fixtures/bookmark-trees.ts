import type { ChromiumFolderType } from "../../../src/bookmarks/platformBookmarkAdapters";
import type { SemanticNodeKind } from "../../../src/bookmarks/categoryHomeLocator";

export type BrowserFamily = "chromium" | "firefox";
export type CategoryHomeStatus =
  | "resolved"
  | "missing"
  | "ambiguous"
  | "malformed"
  | "unsupported-platform";

export type PlatformBookmarkNode = {
  id: string;
  parentId?: string;
  index?: number;
  title: string;
  url?: string;
  dateAdded?: number;
  children?: PlatformBookmarkNode[];
  type?: SemanticNodeKind;
  folderType?: ChromiumFolderType;
};

export type BookmarkTreeFixture = {
  family: BrowserFamily;
  categoryHomeStatus: CategoryHomeStatus;
  categoryHomeId?: string;
  readableBookmarkId: string;
  tree: PlatformBookmarkNode[];
};

export function createChromiumBookmarkTreeFixture(): BookmarkTreeFixture {
  return {
    family: "chromium",
    categoryHomeStatus: "resolved",
    categoryHomeId: "chromium-bar",
    readableBookmarkId: "chromium-deep-bookmark",
    tree: [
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
            children: []
          },
          {
            id: "chromium-bar",
            parentId: "0",
            index: 1,
            title: "\u4efb\u610f\u672c\u5730\u5316\u6807\u9898",
            folderType: "bookmarks-bar",
            children: [
              {
                id: "chromium-development",
                parentId: "chromium-bar",
                index: 0,
                title: "Development",
                children: [
                  {
                    id: "chromium-reference",
                    parentId: "chromium-development",
                    index: 0,
                    title: "Reference",
                    children: [
                      {
                        id: "chromium-deep-bookmark",
                        parentId: "chromium-reference",
                        index: 0,
                        title: "TypeScript",
                        url: "https://www.typescriptlang.org/docs/"
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ]
  };
}

export function createChromiumLegacyBookmarkTreeFixture(): BookmarkTreeFixture {
  const fixture = createChromiumBookmarkTreeFixture();
  const root = fixture.tree[0];
  const bar = root.children?.find((node) => node.id === fixture.categoryHomeId);
  if (!bar) throw new Error("Chromium fixture bar is missing");
  bar.id = "1";
  bar.title = "Bookmarks Bar";
  bar.folderType = undefined;
  updateParentIds(bar.children ?? [], "1");
  fixture.categoryHomeId = "1";
  return fixture;
}

export function createFirefoxBookmarkTreeFixture(): BookmarkTreeFixture {
  return {
    family: "firefox",
    categoryHomeStatus: "resolved",
    categoryHomeId: "toolbar_____",
    readableBookmarkId: "firefox-deep-bookmark",
    tree: [
      {
        id: "root________",
        title: "",
        type: "folder",
        children: [
          {
            id: "toolbar_____",
            parentId: "root________",
            index: 0,
            title: "\u4efb\u610f\u672c\u5730\u5316\u6807\u9898",
            type: "folder",
            children: [
              {
                id: "firefox-development",
                parentId: "toolbar_____",
                index: 0,
                title: "Development",
                type: "folder",
                children: [
                  {
                    id: "firefox-reference",
                    parentId: "firefox-development",
                    index: 0,
                    title: "Reference",
                    type: "folder",
                    children: [
                      {
                        id: "firefox-deep-bookmark",
                        parentId: "firefox-reference",
                        index: 0,
                        title: "MDN",
                        url: "https://developer.mozilla.org/",
                        type: "bookmark"
                      }
                    ]
                  }
                ]
              },
              {
                id: "firefox-separator",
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
    ]
  };
}

export function createMissingCategoryHomeFixture(): BookmarkTreeFixture {
  return {
    family: "chromium",
    categoryHomeStatus: "missing",
    readableBookmarkId: "missing-home-bookmark",
    tree: [
      {
        id: "0",
        title: "",
        children: [
          {
            id: "2",
            parentId: "0",
            index: 0,
            title: "Bookmarks bar",
            folderType: "other",
            children: [
              {
                id: "missing-home-bookmark",
                parentId: "2",
                index: 0,
                title: "Still readable",
                url: "https://example.com/missing-home"
              }
            ]
          }
        ]
      }
    ]
  };
}

export function createMalformedRootFixture(): BookmarkTreeFixture {
  return {
    family: "chromium",
    categoryHomeStatus: "malformed",
    readableBookmarkId: "malformed-root-bookmark",
    tree: [
      {
        id: "0",
        title: "",
        children: [
          {
            id: "",
            parentId: "0",
            index: 0,
            title: "Malformed node",
            children: [
              {
                id: "malformed-root-bookmark",
                parentId: "",
                index: 0,
                title: "Readable despite malformed identity",
                url: "https://example.com/malformed-root"
              }
            ]
          }
        ]
      }
    ]
  };
}

export function createEmptyTreeFixture(): { family: BrowserFamily; tree: PlatformBookmarkNode[] } {
  return { family: "chromium", tree: [] };
}

function updateParentIds(nodes: PlatformBookmarkNode[], parentId: string): void {
  for (const node of nodes) {
    node.parentId = parentId;
    updateParentIds(node.children ?? [], node.id);
  }
}
