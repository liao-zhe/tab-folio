import type { PlatformTreeProjection } from "./categoryHomeLocator";
import {
  projectCanonicalTree,
  type CategoryFolderMutationIntent,
  type CategoryFolderPlan,
  type CategoryFolderPlanReference,
  type CategoryFolderPlanStep,
  type CategoryFolderPlanningResult
} from "./canonicalTree";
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

export type NativeBookmarkTreeProjector = (tree: BookmarkNode[]) => PlatformTreeProjection;

export type NativeCategoryFolderMutationResult =
  | {
      status: "created" | "reused" | "renamed" | "unchanged";
      categoryId: string;
      folderId: string;
      tree: PlatformTreeProjection;
    }
  | {
      status: "moved" | "unchanged";
      movedId: string;
      parentId: string;
      tree: PlatformTreeProjection;
    }
  | {
      status: "deleted" | "partial";
      categoryId?: string;
      folderId: string;
      transferFolderId?: string;
      movedIds: string[];
      failed: Array<{ id: string; title: string; error: string }>;
      tree: PlatformTreeProjection;
    };

export class CategoryFolderMutationRejectedError extends Error {
  readonly result: Extract<CategoryFolderPlanningResult, { status: "rejected" }>;

  constructor(result: Extract<CategoryFolderPlanningResult, { status: "rejected" }>) {
    super(categoryFolderRejectionMessage(result));
    this.name = "CategoryFolderMutationRejectedError";
    this.result = result;
  }
}

export type NativeBookmarkCommandResult = {
  status: "created" | "duplicate" | "moved" | "unchanged";
  bookmarkId: string;
  categoryId: string;
  folderId: string;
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

type CategoryFolderPlanExecution = {
  stepOutputs: Map<string, string>;
  failedStepIds: Set<string>;
  movedIds: string[];
  failed: Array<{ id: string; title: string; error: string }>;
};

// Final consumer: legacy service-worker Category Folder handlers. Delete with A05.
export async function executeCategoryFolderMutation(
  api: NativeBookmarkWriteApi,
  projectTree: NativeBookmarkTreeProjector,
  intent: CategoryFolderMutationIntent
): Promise<NativeCategoryFolderMutationResult> {
  const nativeTree = await api.getTree();
  const projection = projectTree(nativeTree);
  const planning = projectCanonicalTree(projection).planCategoryFolderMutation(intent);

  if (planning.status === "rejected") throw new CategoryFolderMutationRejectedError(planning);
  if (planning.status === "no-op") return categoryFolderNoOpResult(planning, projection);

  const execution = await executeCategoryFolderPlan(api, planning.plan);
  const refreshedProjection = projectTree(await api.getTree());
  return categoryFolderCompletedResult(planning.plan, execution, refreshedProjection);
}

async function executeCategoryFolderPlan(
  api: NativeBookmarkWriteApi,
  plan: CategoryFolderPlan
): Promise<CategoryFolderPlanExecution> {
  const execution: CategoryFolderPlanExecution = {
    stepOutputs: new Map(),
    failedStepIds: new Set(),
    movedIds: [],
    failed: []
  };

  for (const step of plan.steps) {
    if (step.type === "create-folder") {
      const folder = await api.create({
        parentId: resolveCategoryFolderPlanReference(step.parent, execution.stepOutputs),
        title: step.title
      });
      execution.stepOutputs.set(step.id, folder.id);
      continue;
    }
    if (step.type === "update-folder-title") {
      await api.update(step.folderId, { title: step.title });
      continue;
    }
    if (step.type === "move-node") {
      try {
        await api.move(step.nodeId, {
          parentId: resolveCategoryFolderPlanReference(step.parent, execution.stepOutputs),
          ...(step.index === undefined ? {} : { index: step.index })
        });
        execution.movedIds.push(step.nodeId);
      } catch (error) {
        if (step.onFailure === "stop") throw error;
        execution.failedStepIds.add(step.id);
        execution.failed.push({ id: step.nodeId, title: step.nodeTitle || "Untitled", error: formatError(error) });
      }
      continue;
    }
    if (step.requires.some((stepId) => execution.failedStepIds.has(stepId))) continue;
    try {
      await api.remove(step.folderId);
    } catch (error) {
      execution.failedStepIds.add(step.id);
      execution.failed.push({
        id: step.folderId,
        title: step.folderTitle || "Untitled folder",
        error: formatError(error)
      });
    }
  }

  return execution;
}

function resolveCategoryFolderPlanReference(
  reference: CategoryFolderPlanReference,
  stepOutputs: ReadonlyMap<string, string>
): string {
  if (reference.type === "native-id") return reference.id;
  const nativeId = stepOutputs.get(reference.stepId);
  if (!nativeId) throw new Error(`Category Folder Plan step output is unavailable: ${reference.stepId}`);
  return nativeId;
}

function categoryFolderNoOpResult(
  result: Extract<CategoryFolderPlanningResult, { status: "no-op" }>,
  tree: PlatformTreeProjection
): NativeCategoryFolderMutationResult {
  if (result.operation === "create-category-folder") {
    return { status: "reused", categoryId: result.folderId, folderId: result.folderId, tree };
  }
  if (result.operation === "rename-category-folder") {
    return { status: "unchanged", categoryId: result.folderId, folderId: result.folderId, tree };
  }
  return {
    status: "unchanged",
    movedId: result.folderId,
    parentId: result.categoryHomeId,
    tree
  };
}

function categoryFolderCompletedResult(
  plan: CategoryFolderPlan,
  execution: CategoryFolderPlanExecution,
  tree: PlatformTreeProjection
): NativeCategoryFolderMutationResult {
  const completion = plan.completion;
  if (completion.type === "category-folder") {
    const folderId = resolveCategoryFolderPlanReference(completion.folder, execution.stepOutputs);
    return { status: completion.status, categoryId: folderId, folderId, tree };
  }
  if (completion.type === "category-folder-reorder") {
    return {
      status: completion.status,
      movedId: completion.folderId,
      parentId: completion.parentId,
      tree
    };
  }

  const transferFolderId = completion.transferFolder
    ? resolveCategoryFolderPlanReference(completion.transferFolder, execution.stepOutputs)
    : undefined;
  if (execution.failed.length > 0) {
    return {
      status: "partial",
      categoryId: completion.folderId,
      folderId: completion.folderId,
      transferFolderId,
      movedIds: execution.movedIds,
      failed: execution.failed,
      tree
    };
  }
  const categoryId = completion.activeCategory
    ? resolveCategoryFolderPlanReference(completion.activeCategory, execution.stepOutputs)
    : undefined;
  return {
    status: "deleted",
    ...(categoryId ? { categoryId } : {}),
    folderId: completion.folderId,
    transferFolderId,
    movedIds: execution.movedIds,
    failed: [],
    tree
  };
}

function categoryFolderRejectionMessage(
  result: Extract<CategoryFolderPlanningResult, { status: "rejected" }>
): string {
  switch (result.code) {
    case "category-home-unavailable":
      return "Category Home is unavailable";
    case "category-home-invalid":
      return "Category Home is invalid";
    case "all-bookmarks-not-category":
      return "All Bookmarks View is not a native Category Folder";
    case "category-folder-not-found":
      return "Category Folder was not found";
    case "category-title-invalid":
      return "Category Folder title cannot be empty";
    case "limit-exceeded":
      return "Category Folder title exceeds the input limit";
    case "category-title-conflict":
      return "Category Folder already exists";
    case "category-title-ambiguous":
      return "Multiple Category Folders share the requested title";
    case "uncategorized-folder-ambiguous":
      return "Multiple Uncategorized Folders are ambiguous";
  }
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
function formatError(error: unknown) {
  return error instanceof Error ? error.message : "Unknown bookmark operation error";
}
// Final consumers: legacy A04 bookmark moves, A05 saves, A14 classification, and A18 import. Delete as each migrates.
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
