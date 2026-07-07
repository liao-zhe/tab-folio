import type { BookmarkNode } from "../shared/types";

export type NativeCategoryDefinition = {
  id: string;
  label: string;
  icon: string;
  accent: string;
  folderId: string;
};

export type NativeBookmarkItem = {
  id: string;
  title: string;
  url?: string;
  path: string[];
  parentId?: string;
  isFolder: boolean;
  categoryId: string;
};

export type NativeCategoryModel = {
  bookmarksBarId?: string;
  categories: NativeCategoryDefinition[];
  items: NativeBookmarkItem[];
};

const allBookmarksCategoryId = "all";
const categoryAccents = ["#2563eb", "#44725d", "#c99021", "#7c3aed", "#0f766e", "#be123c", "#b45309"];
const categoryIcons = ["archive", "code", "cap", "palette", "wrench", "book", "smile"];
const bookmarksBarTitles = new Set([
  "bookmarks bar",
  "bookmarks toolbar",
  "bookmark toolbar",
  "favorites bar",
  "\u4e66\u7b7e\u680f",
  "\u4e66\u7b7e\u5de5\u5177\u680f",
  "\u6536\u85cf\u5939\u680f"
]);

export function buildNativeCategoryModel(tree: BookmarkNode[]): NativeCategoryModel {
  const bookmarksBar = findBookmarksBar(tree);
  if (!bookmarksBar) {
    return {
      categories: [],
      items: flattenBookmarks(tree)
    };
  }

  const categoryFolders = (bookmarksBar.children ?? []).filter(isFolder);
  const categoryByFolderId = new Map(categoryFolders.map((folder) => [folder.id, folder.id]));
  const categories = categoryFolders.map<NativeCategoryDefinition>((folder, index) => ({
    id: folder.id,
    label: folder.title || "Untitled folder",
    icon: categoryIcons[index % categoryIcons.length],
    accent: categoryAccents[index % categoryAccents.length],
    folderId: folder.id
  }));
  const items = flattenBookmarks(tree, allBookmarksCategoryId, [], { bookmarksBarId: bookmarksBar.id, categoryByFolderId });

  return {
    bookmarksBarId: bookmarksBar.id,
    categories,
    items
  };
}

function findBookmarksBar(tree: BookmarkNode[]) {
  for (const node of tree) {
    if (isBookmarksBarNode(node)) return node;
    const directChild = (node.children ?? []).find(isBookmarksBarNode);
    if (directChild) return directChild;
  }

  const firstRoot = tree[0];
  return firstRoot?.children?.[0] ?? firstRoot;
}

function isBookmarksBarNode(node: BookmarkNode) {
  const normalizedTitle = node.title.trim().toLowerCase();
  return !node.url && bookmarksBarTitles.has(normalizedTitle);
}

function isFolder(node: BookmarkNode) {
  return !node.url;
}

function flattenBookmarks(
  nodes: BookmarkNode[],
  inheritedCategoryId = allBookmarksCategoryId,
  path: string[] = [],
  options?: { bookmarksBarId: string; categoryByFolderId: Map<string, string> }
): NativeBookmarkItem[] {
  return nodes.flatMap((node) => {
    const currentPath = [...path, node.title].filter(Boolean);
    const categoryId = resolveNativeCategoryId(node, inheritedCategoryId, options);
    const children = flattenBookmarks(node.children ?? [], categoryId, currentPath, options);

    if (isFolder(node)) return children;

    return [
      {
        id: node.id,
        title: node.title,
        url: node.url,
        path: currentPath,
        parentId: node.parentId,
        isFolder: false,
        categoryId
      },
      ...children
    ];
  });
}

function resolveNativeCategoryId(
  node: BookmarkNode,
  inheritedCategoryId: string,
  options?: { bookmarksBarId: string; categoryByFolderId: Map<string, string> }
) {
  if (!options) return inheritedCategoryId;
  const directCategory = options.categoryByFolderId.get(node.id);
  if (directCategory) return directCategory;
  if (node.id === options.bookmarksBarId) return allBookmarksCategoryId;
  return inheritedCategoryId;
}
