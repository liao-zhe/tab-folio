import type { BookmarkNode } from "../../../src/shared/types";

export type BrowserFamily = "chromium" | "firefox";
export type CategoryHomeStatus = "available" | "missing" | "malformed";

export type PlatformBookmarkNode = Omit<BookmarkNode, "children"> & {
  children?: PlatformBookmarkNode[];
  type?: "bookmark" | "folder" | "separator";
  folderType?: "bookmarks-bar" | "other" | "mobile" | "managed";
  rootRole?: "root" | "category-home" | "other" | "unknown";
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
    categoryHomeStatus: "available",
    categoryHomeId: "1",
    readableBookmarkId: "chromium-deep-bookmark",
    tree: [
      {
        id: "0",
        title: "",
        rootRole: "root",
        children: [
          {
            id: "1",
            parentId: "0",
            index: 0,
            title: "Bookmarks bar",
            folderType: "bookmarks-bar",
            rootRole: "category-home",
            children: [
              {
                id: "chromium-development",
                parentId: "1",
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
          },
          {
            id: "2",
            parentId: "0",
            index: 1,
            title: "Other bookmarks",
            folderType: "other",
            rootRole: "other",
            children: []
          }
        ]
      }
    ]
  };
}

export function createFirefoxBookmarkTreeFixture(): BookmarkTreeFixture {
  return {
    family: "firefox",
    categoryHomeStatus: "available",
    categoryHomeId: "toolbar_____",
    readableBookmarkId: "firefox-deep-bookmark",
    tree: [
      {
        id: "root________",
        title: "",
        type: "folder",
        rootRole: "root",
        children: [
          {
            id: "toolbar_____",
            parentId: "root________",
            index: 0,
            title: "Bookmarks Toolbar",
            type: "folder",
            rootRole: "category-home",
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
        rootRole: "root",
        children: [
          {
            id: "2",
            parentId: "0",
            index: 0,
            title: "Other bookmarks",
            folderType: "other",
            rootRole: "other",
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
        id: "malformed-root",
        title: "Malformed root",
        rootRole: "root",
        children: [
          {
            id: "",
            parentId: "malformed-root",
            index: 0,
            title: "Malformed Category Home",
            rootRole: "unknown",
            children: [
              {
                id: "malformed-readable-folder",
                parentId: "",
                index: 0,
                title: "Readable folder",
                children: [
                  {
                    id: "malformed-root-bookmark",
                    parentId: "malformed-readable-folder",
                    index: 0,
                    title: "Readable despite malformed root",
                    url: "https://example.com/malformed-root"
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
