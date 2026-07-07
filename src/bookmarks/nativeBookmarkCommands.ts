import type { BookmarkNode } from "../shared/types";

export type NativeBookmarkCreateInput = {
  parentId: string;
  title: string;
  url?: string;
  index?: number;
};

export type NativeBookmarkWriteApi = {
  getTree(): Promise<BookmarkNode[]>;
  create(input: NativeBookmarkCreateInput): Promise<BookmarkNode>;
  update(id: string, changes: { title?: string; url?: string }): Promise<BookmarkNode>;
};

export type NativeCategoryCommandResult = {
  status: "created" | "reused" | "renamed" | "unchanged";
  categoryId: string;
  folderId: string;
  tree: BookmarkNode[];
};

type NativeCategorySnapshot = {
  bookmarksBarId?: string;
  categories: Array<{ id: string; label: string; folderId: string }>;
};

const bookmarksBarTitles = new Set([
  "bookmarks bar",
  "bookmarks toolbar",
  "bookmark toolbar",
  "favorites bar",
  "\u4e66\u7b7e\u680f",
  "\u4e66\u7b7e\u5de5\u5177\u680f",
  "\u6536\u85cf\u5939\u680f"
]);

export async function createCategoryFolder(
  api: NativeBookmarkWriteApi,
  rawTitle: string
): Promise<NativeCategoryCommandResult> {
  const title = normalizeCategoryFolderTitle(rawTitle);
  const tree = await api.getTree();
  const model = buildNativeCategorySnapshot(tree);
  if (!model.bookmarksBarId) throw new Error("Bookmarks Bar was not found");

  const duplicate = model.categories.find((category) => normalizedLabel(category.label) === normalizedLabel(title));
  if (duplicate) {
    return {
      status: "reused",
      categoryId: duplicate.id,
      folderId: duplicate.folderId,
      tree
    };
  }

  const folder = await api.create({ parentId: model.bookmarksBarId, title });
  const refreshedTree = await api.getTree();

  return {
    status: "created",
    categoryId: folder.id,
    folderId: folder.id,
    tree: refreshedTree
  };
}

export async function renameCategoryFolder(
  api: NativeBookmarkWriteApi,
  folderId: string,
  rawTitle: string
): Promise<NativeCategoryCommandResult> {
  if (folderId === "all") throw new Error("All Bookmarks View cannot be renamed");

  const title = normalizeCategoryFolderTitle(rawTitle);
  const tree = await api.getTree();
  const model = buildNativeCategorySnapshot(tree);
  const category = model.categories.find((item) => item.folderId === folderId);
  if (!category) throw new Error("Category Folder was not found");

  const duplicate = model.categories.find(
    (item) => item.folderId !== folderId && normalizedLabel(item.label) === normalizedLabel(title)
  );
  if (duplicate) throw new Error(`Category Folder already exists: ${duplicate.label}`);

  if (normalizedLabel(category.label) === normalizedLabel(title)) {
    return {
      status: "unchanged",
      categoryId: category.id,
      folderId: category.folderId,
      tree
    };
  }

  const folder = await api.update(folderId, { title });
  const refreshedTree = await api.getTree();

  return {
    status: "renamed",
    categoryId: folder.id,
    folderId: folder.id,
    tree: refreshedTree
  };
}

export function normalizeCategoryFolderTitle(value: string) {
  const title = value.trim().replace(/\s+/g, " ").slice(0, 64);
  if (!title) throw new Error("Category Folder title cannot be empty");
  return title;
}

function normalizedLabel(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function buildNativeCategorySnapshot(tree: BookmarkNode[]): NativeCategorySnapshot {
  const bookmarksBar = findBookmarksBar(tree);
  if (!bookmarksBar) return { categories: [] };

  return {
    bookmarksBarId: bookmarksBar.id,
    categories: (bookmarksBar.children ?? []).filter(isFolder).map((folder) => ({
      id: folder.id,
      label: folder.title || "Untitled folder",
      folderId: folder.id
    }))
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