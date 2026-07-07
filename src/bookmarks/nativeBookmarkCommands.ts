import type { BookmarkNode } from "../shared/types";

export type NativeBookmarkCreateInput = {
  parentId: string;
  title: string;
  url?: string;
  index?: number;
};

export type NativeBookmarkMoveDestination = {
  parentId: string;
  index?: number;
};

export type NativeBookmarkWriteApi = {
  getTree(): Promise<BookmarkNode[]>;
  create(input: NativeBookmarkCreateInput): Promise<BookmarkNode>;
  update(id: string, changes: { title?: string; url?: string }): Promise<BookmarkNode>;
  move(id: string, destination: NativeBookmarkMoveDestination): Promise<BookmarkNode>;
  remove(id: string): Promise<void>;
};

export type NativeCategoryCommandResult = {
  status: "created" | "reused" | "renamed" | "unchanged";
  categoryId: string;
  folderId: string;
  tree: BookmarkNode[];
};

export type NativeBookmarkCommandResult = {
  status: "created" | "duplicate" | "moved" | "unchanged";
  bookmarkId: string;
  categoryId: string;
  folderId: string;
  tree: BookmarkNode[];
};

export type NativeDeleteCategoryCommandResult = {
  status: "deleted" | "partial";
  categoryId: string;
  folderId: string;
  transferFolderId?: string;
  movedIds: string[];
  failed: Array<{ id: string; title: string; error: string }>;
  tree: BookmarkNode[];
};
export type NativeReorderCommandResult = {
  status: "moved" | "unchanged";
  movedId: string;
  parentId: string;
  tree: BookmarkNode[];
};
export type NativeClassificationApplyResult = {
  status: "applied" | "partial";
  movedIds: string[];
  failed: Array<{ id: string; categoryId: string; error: string }>;
  tree: BookmarkNode[];
};
export type NativeImportApplyResult = {
  status: "applied" | "partial";
  createdIds: string[];
  duplicateIds: string[];
  failed: Array<{ previewId?: string; title: string; url: string; categoryId: string; error: string }>;
  tree: BookmarkNode[];
};type NativeCategorySnapshot = {
  bookmarksBarId?: string;
  categories: Array<{ id: string; label: string; folderId: string }>;
};

const allBookmarksCategoryId = "all";
const uncategorizedFolderTitle = "\u672a\u5206\u7c7b";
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
  if (folderId === allBookmarksCategoryId) throw new Error("All Bookmarks View cannot be renamed");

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

export async function saveBookmarkToCategory(
  api: NativeBookmarkWriteApi,
  input: { categoryId: string; title: string; url: string }
): Promise<NativeBookmarkCommandResult> {
  const url = normalizeRequiredUrl(input.url);
  const title = normalizeBookmarkTitle(input.title, url);
  const tree = await api.getTree();
  const duplicate = findBookmarkByNormalizedUrl(tree, url);

  if (duplicate) {
    const category = resolveBookmarkCategory(tree, duplicate.id);
    return {
      status: "duplicate",
      bookmarkId: duplicate.id,
      categoryId: category.categoryId,
      folderId: category.folderId,
      tree
    };
  }

  const folderId = await resolveTargetCategoryFolder(api, tree, input.categoryId, { allowAllFallback: true });
  const bookmark = await api.create({ parentId: folderId, title, url });
  const refreshedTree = await api.getTree();

  return {
    status: "created",
    bookmarkId: bookmark.id,
    categoryId: folderId,
    folderId,
    tree: refreshedTree
  };
}

export async function moveBookmarkToCategoryFolder(
  api: NativeBookmarkWriteApi,
  input: { bookmarkId: string; categoryId: string }
): Promise<NativeBookmarkCommandResult> {
  if (input.categoryId === allBookmarksCategoryId) throw new Error("All Bookmarks View is not a move target");

  const tree = await api.getTree();
  const bookmark = findNodeById(tree, input.bookmarkId);
  if (!bookmark || !bookmark.url) throw new Error("Bookmark was not found");

  const folderId = await resolveTargetCategoryFolder(api, tree, input.categoryId, { allowAllFallback: false });
  if (bookmark.parentId === folderId) {
    return {
      status: "unchanged",
      bookmarkId: bookmark.id,
      categoryId: folderId,
      folderId,
      tree
    };
  }

  const moved = await api.move(input.bookmarkId, { parentId: folderId });
  const refreshedTree = await api.getTree();

  return {
    status: "moved",
    bookmarkId: moved.id,
    categoryId: folderId,
    folderId,
    tree: refreshedTree
  };
}

export async function reorderCategoryFolder(
  api: NativeBookmarkWriteApi,
  input: { sourceFolderId: string; targetFolderId: string; placement: "before" | "after" }
): Promise<NativeReorderCommandResult> {
  if (input.sourceFolderId === allBookmarksCategoryId || input.targetFolderId === allBookmarksCategoryId) {
    throw new Error("All Bookmarks View does not support native sorting");
  }

  const tree = await api.getTree();
  const bookmarksBar = findBookmarksBar(tree);
  if (!bookmarksBar) throw new Error("Bookmarks Bar was not found");

  const model = buildNativeCategorySnapshot(tree);
  const source = model.categories.find((category) => category.folderId === input.sourceFolderId);
  const target = model.categories.find((category) => category.folderId === input.targetFolderId);
  if (!source || !target) throw new Error("Category Folder was not found");

  const index = computeSiblingMoveIndex(bookmarksBar.children ?? [], input.sourceFolderId, input.targetFolderId, input.placement);
  if (index === undefined) {
    return { status: "unchanged", movedId: input.sourceFolderId, parentId: bookmarksBar.id, tree };
  }

  await api.move(input.sourceFolderId, { parentId: bookmarksBar.id, index });
  const refreshedTree = await api.getTree();
  return { status: "moved", movedId: input.sourceFolderId, parentId: bookmarksBar.id, tree: refreshedTree };
}

export async function reorderBookmarkWithinParent(
  api: NativeBookmarkWriteApi,
  input: { sourceBookmarkId: string; targetBookmarkId: string }
): Promise<NativeReorderCommandResult> {
  const tree = await api.getTree();
  const parentById = buildParentById(tree);
  const source = findNodeById(tree, input.sourceBookmarkId);
  const target = findNodeById(tree, input.targetBookmarkId);
  const sourceParent = parentById.get(input.sourceBookmarkId);
  const targetParent = parentById.get(input.targetBookmarkId);

  if (!source || !target || !source.url || !target.url) throw new Error("Bookmark was not found");
  if (!sourceParent || !targetParent || sourceParent.id !== targetParent.id) {
    throw new Error("Bookmark sorting requires the same native parent folder");
  }

  const siblings = sourceParent.children ?? [];
  const sourceIndex = siblings.findIndex((child) => child.id === input.sourceBookmarkId);
  const targetIndex = siblings.findIndex((child) => child.id === input.targetBookmarkId);
  const placement = sourceIndex < targetIndex ? "after" : "before";
  const index = computeSiblingMoveIndex(siblings, input.sourceBookmarkId, input.targetBookmarkId, placement);

  if (index === undefined) {
    return { status: "unchanged", movedId: input.sourceBookmarkId, parentId: sourceParent.id, tree };
  }

  await api.move(input.sourceBookmarkId, { parentId: sourceParent.id, index });
  const refreshedTree = await api.getTree();
  return { status: "moved", movedId: input.sourceBookmarkId, parentId: sourceParent.id, tree: refreshedTree };
}
export async function deleteCategoryFolder(
  api: NativeBookmarkWriteApi,
  folderId: string
): Promise<NativeDeleteCategoryCommandResult> {
  if (folderId === allBookmarksCategoryId) throw new Error("All Bookmarks View cannot be deleted");

  const tree = await api.getTree();
  const model = buildNativeCategorySnapshot(tree);
  const category = model.categories.find((item) => item.folderId === folderId);
  if (!category) throw new Error("Category Folder was not found");

  const folder = findNodeById(tree, folderId);
  if (!folder || folder.url) throw new Error("Category Folder was not found");
  const directChildren = [...(folder.children ?? [])];

  if (directChildren.length === 0) {
    await api.remove(folderId);
    const refreshedTree = await api.getTree();
    return {
      status: "deleted",
      categoryId: allBookmarksCategoryId,
      folderId,
      movedIds: [],
      failed: [],
      tree: refreshedTree
    };
  }

  const transferFolderId = await ensureUncategorizedTransferFolder(api, tree, folderId);
  const movedIds: string[] = [];
  const failed: Array<{ id: string; title: string; error: string }> = [];

  for (const child of directChildren) {
    try {
      await api.move(child.id, { parentId: transferFolderId });
      movedIds.push(child.id);
    } catch (error) {
      failed.push({ id: child.id, title: child.title || "Untitled", error: formatError(error) });
    }
  }

  if (failed.length > 0) {
    const refreshedTree = await api.getTree();
    return {
      status: "partial",
      categoryId: folderId,
      folderId,
      transferFolderId,
      movedIds,
      failed,
      tree: refreshedTree
    };
  }

  await api.remove(folderId);
  const refreshedTree = await api.getTree();

  return {
    status: "deleted",
    categoryId: transferFolderId,
    folderId,
    transferFolderId,
    movedIds,
    failed: [],
    tree: refreshedTree
  };
}
export async function applyClassificationPreview(
  api: NativeBookmarkWriteApi,
  input: { items: Array<{ bookmarkId: string; categoryId: string }> }
): Promise<NativeClassificationApplyResult> {
  const tree = await api.getTree();
  const folderCache = new Map<string, string>();
  const movedIds: string[] = [];
  const failed: Array<{ id: string; categoryId: string; error: string }> = [];

  for (const item of input.items) {
    try {
      const folderId = folderCache.get(item.categoryId) ?? await resolveTargetCategoryFolder(api, tree, item.categoryId, { allowAllFallback: true });
      folderCache.set(item.categoryId, folderId);
      await api.move(item.bookmarkId, { parentId: folderId });
      movedIds.push(item.bookmarkId);
    } catch (error) {
      failed.push({ id: item.bookmarkId, categoryId: item.categoryId, error: formatError(error) });
    }
  }

  const refreshedTree = await api.getTree();
  return {
    status: failed.length > 0 ? "partial" : "applied",
    movedIds,
    failed,
    tree: refreshedTree
  };
}
export async function applyImportPreview(
  api: NativeBookmarkWriteApi,
  input: { items: Array<{ previewId?: string; title: string; url: string; categoryId: string }> }
): Promise<NativeImportApplyResult> {
  const createdIds: string[] = [];
  const duplicateIds: string[] = [];
  const failed: Array<{ previewId?: string; title: string; url: string; categoryId: string; error: string }> = [];

  for (const item of input.items) {
    try {
      const result = await saveBookmarkToCategory(api, {
        categoryId: item.categoryId,
        title: item.title,
        url: item.url
      });
      if (result.status === "created") createdIds.push(result.bookmarkId);
      if (result.status === "duplicate") duplicateIds.push(result.bookmarkId);
    } catch (error) {
      failed.push({
        previewId: item.previewId,
        title: item.title,
        url: item.url,
        categoryId: item.categoryId,
        error: formatError(error)
      });
    }
  }

  const tree = await api.getTree();
  return {
    status: failed.length > 0 ? "partial" : "applied",
    createdIds,
    duplicateIds: [...new Set(duplicateIds)],
    failed,
    tree
  };
}
export function normalizeCategoryFolderTitle(value: string) {
  const title = value.trim().replace(/\s+/g, " ").slice(0, 64);
  if (!title) throw new Error("Category Folder title cannot be empty");
  return title;
}

function normalizeBookmarkTitle(value: string, url: string) {
  return value.trim().replace(/\s+/g, " ").slice(0, 256) || domainLabel(url) || url;
}

function normalizeRequiredUrl(value: string) {
  const url = value.trim();
  if (!url) throw new Error("Bookmark URL cannot be empty");
  return url;
}

function normalizedLabel(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

async function resolveTargetCategoryFolder(
  api: NativeBookmarkWriteApi,
  tree: BookmarkNode[],
  categoryId: string,
  options: { allowAllFallback: boolean }
) {
  const model = buildNativeCategorySnapshot(tree);
  if (categoryId === allBookmarksCategoryId) {
    if (!options.allowAllFallback) throw new Error("All Bookmarks View is not a move target");
    const existing = model.categories.find((category) => normalizedLabel(category.label) === normalizedLabel(uncategorizedFolderTitle));
    if (existing) return existing.folderId;
    if (!model.bookmarksBarId) throw new Error("Bookmarks Bar was not found");

    const folder = await api.create({ parentId: model.bookmarksBarId, title: uncategorizedFolderTitle });
    return folder.id;
  }

  const category = model.categories.find((item) => item.id === categoryId || item.folderId === categoryId);
  if (!category) throw new Error("Category Folder was not found");
  return category.folderId;
}

function computeSiblingMoveIndex(
  siblings: BookmarkNode[],
  sourceId: string,
  targetId: string,
  placement: "before" | "after"
): number | undefined {
  const currentIds = siblings.map((child) => child.id);
  const sourceIndex = currentIds.indexOf(sourceId);
  const targetIndex = currentIds.indexOf(targetId);
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return undefined;

  const nextIds = [...currentIds];
  const [movedId] = nextIds.splice(sourceIndex, 1);
  let nextTargetIndex = nextIds.indexOf(targetId);
  if (nextTargetIndex < 0) return undefined;
  if (placement === "after") nextTargetIndex += 1;
  nextIds.splice(nextTargetIndex, 0, movedId);

  if (nextIds.every((id, index) => id === currentIds[index])) return undefined;
  return nextIds.indexOf(sourceId);
}
async function ensureUncategorizedTransferFolder(api: NativeBookmarkWriteApi, tree: BookmarkNode[], sourceFolderId: string) {
  const model = buildNativeCategorySnapshot(tree);
  const existing = model.categories.find(
    (category) => category.folderId !== sourceFolderId && normalizedLabel(category.label) === normalizedLabel(uncategorizedFolderTitle)
  );
  if (existing) return existing.folderId;
  if (!model.bookmarksBarId) throw new Error("Bookmarks Bar was not found");

  const folder = await api.create({ parentId: model.bookmarksBarId, title: uncategorizedFolderTitle });
  return folder.id;
}

function formatError(error: unknown) {
  return error instanceof Error ? error.message : "Unknown bookmark operation error";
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

function resolveBookmarkCategory(tree: BookmarkNode[], bookmarkId: string) {
  const model = buildNativeCategorySnapshot(tree);
  const categoryFolderIds = new Set(model.categories.map((category) => category.folderId));
  const parentById = buildParentById(tree);
  let currentParentId = findNodeById(tree, bookmarkId)?.parentId;

  while (currentParentId) {
    if (categoryFolderIds.has(currentParentId)) return { categoryId: currentParentId, folderId: currentParentId };
    currentParentId = parentById.get(currentParentId)?.parentId;
  }

  return { categoryId: allBookmarksCategoryId, folderId: allBookmarksCategoryId };
}

function buildParentById(tree: BookmarkNode[]) {
  const parents = new Map<string, BookmarkNode | undefined>();
  const visit = (nodes: BookmarkNode[], parent?: BookmarkNode) => {
    nodes.forEach((node) => {
      parents.set(node.id, parent);
      visit(node.children ?? [], node);
    });
  };
  visit(tree);
  return parents;
}

function findBookmarkByNormalizedUrl(tree: BookmarkNode[], url: string): BookmarkNode | undefined {
  const normalizedUrl = normalizeUrl(url);
  return flattenNodes(tree).find((node) => Boolean(node.url) && normalizeUrl(node.url ?? "") === normalizedUrl);
}

function normalizeUrl(value: string) {
  try {
    const url = new URL(value.trim());
    url.hash = "";
    return url.toString();
  } catch {
    return value.trim();
  }
}

function flattenNodes(nodes: BookmarkNode[]): BookmarkNode[] {
  return nodes.flatMap((node) => [node, ...flattenNodes(node.children ?? [])]);
}

function findNodeById(nodes: BookmarkNode[], id: string): BookmarkNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const child = findNodeById(node.children ?? [], id);
    if (child) return child;
  }
  return undefined;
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

function domainLabel(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Untitled";
  }
}