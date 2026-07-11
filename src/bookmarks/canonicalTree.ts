import {
  locateCategoryHome,
  type CategoryHomeResolution,
  type PlatformTreeProjection,
  type SemanticBookmarkNode
} from "./categoryHomeLocator";

export type CategoryFolderFact = Readonly<{
  id: string;
  title: string;
  parentId: string;
  index?: number;
}>;

export type CanonicalBookmarkFact = Readonly<{
  id: string;
  title: string;
  url: string;
  parentId?: string;
  index?: number;
  dateAdded?: number;
  path: readonly string[];
  categoryFolderId?: string;
}>;

export type PotentialDuplicateGroup = Readonly<{
  canonicalUrl: string;
  bookmarkIds: readonly string[];
}>;

export type BookmarkSearchDocument = Readonly<{
  bookmarkId: string;
  title: string;
  url: string;
  ancestorTitles: readonly string[];
  categoryFolderId?: string;
  normalizedText: string;
}>;

export type CategoryFolderMutationIntent =
  | Readonly<{ type: "create-category-folder"; title: string }>
  | Readonly<{ type: "rename-category-folder"; folderId: string; title: string }>
  | Readonly<{
      type: "reorder-category-folder";
      sourceFolderId: string;
      targetFolderId: string;
      placement: "before" | "after";
    }>
  | Readonly<{ type: "delete-category-folder"; folderId: string }>;

export type CategoryFolderPlanReference =
  | Readonly<{ type: "native-id"; id: string }>
  | Readonly<{ type: "step-output"; stepId: string }>;

export type CategoryFolderPlanStep =
  | Readonly<{
      id: string;
      type: "create-folder";
      parent: CategoryFolderPlanReference;
      title: string;
      bindAs: "category-folder" | "uncategorized-folder";
    }>
  | Readonly<{
      id: string;
      type: "update-folder-title";
      folderId: string;
      title: string;
    }>
  | Readonly<{
      id: string;
      type: "move-node";
      nodeId: string;
      nodeTitle: string;
      parent: CategoryFolderPlanReference;
      index?: number;
      onFailure: "continue" | "stop";
    }>
  | Readonly<{
      id: string;
      type: "remove-empty-folder";
      folderId: string;
      folderTitle: string;
      requires: readonly string[];
    }>;

export type CategoryFolderPlanCompletion =
  | Readonly<{
      type: "category-folder";
      status: "created" | "renamed";
      folder: CategoryFolderPlanReference;
    }>
  | Readonly<{
      type: "category-folder-reorder";
      status: "moved";
      folderId: string;
      parentId: string;
    }>
  | Readonly<{
      type: "category-folder-delete";
      status: "deleted";
      folderId: string;
      activeCategory?: CategoryFolderPlanReference;
      transferFolder?: CategoryFolderPlanReference;
    }>;

export type CategoryFolderPlan = Readonly<{
  operation: CategoryFolderMutationIntent["type"];
  categoryHomeId: string;
  steps: readonly CategoryFolderPlanStep[];
  completion: CategoryFolderPlanCompletion;
}>;

export type CategoryFolderPlanningResult =
  | Readonly<{ status: "planned"; plan: CategoryFolderPlan }>
  | Readonly<{
      status: "no-op";
      operation: CategoryFolderMutationIntent["type"];
      code: "existing-category-reused" | "title-unchanged" | "sibling-order-unchanged";
      categoryHomeId: string;
      folderId: string;
    }>
  | Readonly<{
      status: "rejected";
      operation: CategoryFolderMutationIntent["type"];
      code:
        | "category-home-unavailable"
        | "category-home-invalid"
        | "all-bookmarks-not-category"
        | "category-folder-not-found"
        | "category-title-invalid"
        | "limit-exceeded"
        | "category-title-conflict"
        | "category-title-ambiguous"
        | "uncategorized-folder-ambiguous";
      categoryHome: CategoryHomeResolution;
      relatedIds: readonly string[];
    }>;

export type CanonicalTree = Readonly<{
  categoryHome: CategoryHomeResolution;
  categoryFolders: readonly CategoryFolderFact[];
  allBookmarks: readonly CanonicalBookmarkFact[];
  unassignedBookmarks: readonly CanonicalBookmarkFact[];
  potentialDuplicateGroups: readonly PotentialDuplicateGroup[];
  searchDocuments: readonly BookmarkSearchDocument[];
  node(id: string): SemanticBookmarkNode | undefined;
  childrenOf(parentId: string): readonly SemanticBookmarkNode[];
  ancestorsOf(id: string): readonly SemanticBookmarkNode[];
  assignmentOf(bookmarkId: string): CategoryFolderFact | undefined;
  duplicatesFor(url: string): readonly CanonicalBookmarkFact[];
  planCategoryFolderMutation(intent: CategoryFolderMutationIntent): CategoryFolderPlanningResult;
}>;

export function projectCanonicalTree(input: PlatformTreeProjection): CanonicalTree {
  const categoryHome = locateCategoryHome(input);
  const nodesById = new Map<string, SemanticBookmarkNode>();
  const childrenByParentId = new Map<string, readonly SemanticBookmarkNode[]>();

  visitNodes(input.roots, (node) => {
    if (!nodesById.has(node.id)) nodesById.set(node.id, node);
    childrenByParentId.set(node.id, node.children);
  });

  const categoryHomeNode = categoryHome.status === "resolved" ? nodesById.get(categoryHome.folderId) : undefined;
  const categoryFolders = categoryHomeNode
    ? categoryHomeNode.children
        .filter((node) => node.kind === "folder" && node.rootRole === undefined)
        .map<CategoryFolderFact>((node) => ({
          id: node.id,
          title: node.title,
          parentId: categoryHomeNode.id,
          index: node.index
        }))
    : [];
  const categoryById = new Map(categoryFolders.map((folder) => [folder.id, folder]));
  const allBookmarks: CanonicalBookmarkFact[] = [];

  const collect = (
    nodes: readonly SemanticBookmarkNode[],
    ancestorTitles: readonly string[],
    inheritedCategoryFolderId?: string
  ) => {
    for (const node of nodes) {
      const path = [...ancestorTitles, node.title].filter(Boolean);
      const categoryFolderId = categoryById.has(node.id) ? node.id : inheritedCategoryFolderId;
      if (node.kind === "bookmark" && node.url !== undefined) {
        allBookmarks.push({
          id: node.id,
          title: node.title,
          url: node.url,
          parentId: node.parentId,
          index: node.index,
          dateAdded: node.dateAdded,
          path,
          categoryFolderId
        });
      }
      collect(node.children, path, categoryFolderId);
    }
  };
  collect(input.roots, []);
  const bookmarkIdsByCanonicalUrl = new Map<string, string[]>();
  for (const bookmark of allBookmarks) {
    const canonicalUrl = canonicalBookmarkUrl(bookmark.url);
    if (!canonicalUrl) continue;
    const bookmarkIds = bookmarkIdsByCanonicalUrl.get(canonicalUrl) ?? [];
    bookmarkIds.push(bookmark.id);
    bookmarkIdsByCanonicalUrl.set(canonicalUrl, bookmarkIds);
  }
  const potentialDuplicateGroups = [...bookmarkIdsByCanonicalUrl]
    .filter(([, bookmarkIds]) => bookmarkIds.length > 1)
    .map<PotentialDuplicateGroup>(([canonicalUrl, bookmarkIds]) => ({ canonicalUrl, bookmarkIds }));
  const bookmarkById = new Map(allBookmarks.map((bookmark) => [bookmark.id, bookmark]));
  const searchDocuments = allBookmarks.map<BookmarkSearchDocument>((bookmark) => ({
    bookmarkId: bookmark.id,
    title: bookmark.title,
    url: bookmark.url,
    ancestorTitles: bookmark.path.slice(0, -1),
    categoryFolderId: bookmark.categoryFolderId,
    normalizedText: [bookmark.title, bookmark.url, ...bookmark.path.slice(0, -1)].join(" ").toLowerCase()
  }));

  return {
    categoryHome,
    categoryFolders,
    allBookmarks,
    unassignedBookmarks: allBookmarks.filter((bookmark) => bookmark.categoryFolderId === undefined),
    potentialDuplicateGroups,
    searchDocuments,
    node: (id) => nodesById.get(id),
    childrenOf: (parentId) => childrenByParentId.get(parentId) ?? [],
    ancestorsOf: (id) => {
      const ancestors: SemanticBookmarkNode[] = [];
      const visited = new Set<string>();
      let node = nodesById.get(id);
      while (node?.parentId && !visited.has(node.parentId)) {
        visited.add(node.parentId);
        const parent = nodesById.get(node.parentId);
        if (!parent) break;
        ancestors.unshift(parent);
        node = parent;
      }
      return ancestors;
    },
    assignmentOf: (bookmarkId) => {
      const categoryFolderId = bookmarkById.get(bookmarkId)?.categoryFolderId;
      return categoryFolderId ? categoryById.get(categoryFolderId) : undefined;
    },
    duplicatesFor: (url) => {
      const canonicalUrl = canonicalBookmarkUrl(url);
      if (!canonicalUrl) return [];
      return (bookmarkIdsByCanonicalUrl.get(canonicalUrl) ?? []).flatMap((bookmarkId) => {
        const bookmark = bookmarkById.get(bookmarkId);
        return bookmark ? [bookmark] : [];
      });
    },
    planCategoryFolderMutation: (intent) => buildCategoryFolderMutationPlan(
      { categoryHome, categoryFolders, node: (id) => nodesById.get(id), childrenOf: (id) => childrenByParentId.get(id) ?? [] },
      intent
    )
  };
}

type CategoryFolderPlanningFacts = Readonly<{
  categoryHome: CategoryHomeResolution;
  categoryFolders: readonly CategoryFolderFact[];
  node(id: string): SemanticBookmarkNode | undefined;
  childrenOf(parentId: string): readonly SemanticBookmarkNode[];
}>;

function buildCategoryFolderMutationPlan(
  facts: CategoryFolderPlanningFacts,
  intent: CategoryFolderMutationIntent
): CategoryFolderPlanningResult {
  const { categoryHome } = facts;
  if (categoryHome.status !== "resolved") {
    return {
      status: "rejected",
      operation: intent.type,
      code: categoryHome.status === "missing" ? "category-home-unavailable" : "category-home-invalid",
      categoryHome,
      relatedIds: categoryHomeRelatedIds(categoryHome)
    };
  }

  if (intent.type === "create-category-folder") {
    const title = normalizeCategoryFolderTitle(intent.title);
    if (!title) return rejectCategoryFolderIntent(categoryHome, intent, "category-title-invalid");
    if (title.length > categoryFolderTitleLimit) {
      return rejectCategoryFolderIntent(categoryHome, intent, "limit-exceeded");
    }
    const matchingFolders = facts.categoryFolders.filter(
      (folder) => normalizedCategoryTitle(folder.title) === normalizedCategoryTitle(title)
    );
    if (matchingFolders.length > 1) {
      return rejectCategoryFolderIntent(
        categoryHome,
        intent,
        "category-title-ambiguous",
        matchingFolders.map((folder) => folder.id)
      );
    }
    if (matchingFolders.length === 1) {
      return {
        status: "no-op",
        operation: intent.type,
        code: "existing-category-reused",
        categoryHomeId: categoryHome.folderId,
        folderId: matchingFolders[0].id
      };
    }
    return {
      status: "planned",
      plan: {
        operation: intent.type,
        categoryHomeId: categoryHome.folderId,
        steps: [
          {
            id: "step-1",
            type: "create-folder",
            parent: { type: "native-id", id: categoryHome.folderId },
            title,
            bindAs: "category-folder"
          }
        ],
        completion: {
          type: "category-folder",
          status: "created",
          folder: { type: "step-output", stepId: "step-1" }
        }
      }
    };
  }

  if (intent.type === "rename-category-folder") {
    const title = normalizeCategoryFolderTitle(intent.title);
    if (!title) return rejectCategoryFolderIntent(categoryHome, intent, "category-title-invalid");
    if (title.length > categoryFolderTitleLimit) {
      return rejectCategoryFolderIntent(categoryHome, intent, "limit-exceeded");
    }
    if (intent.folderId === "all") {
      return rejectCategoryFolderIntent(categoryHome, intent, "all-bookmarks-not-category", [intent.folderId]);
    }
    const folder = facts.categoryFolders.find((candidate) => candidate.id === intent.folderId);
    if (!folder) {
      return rejectCategoryFolderIntent(categoryHome, intent, "category-folder-not-found", [intent.folderId]);
    }
    if (normalizedCategoryTitle(folder.title) === normalizedCategoryTitle(title)) {
      return {
        status: "no-op",
        operation: intent.type,
        code: "title-unchanged",
        categoryHomeId: categoryHome.folderId,
        folderId: folder.id
      };
    }
    const conflicts = facts.categoryFolders.filter(
      (candidate) => candidate.id !== folder.id
        && normalizedCategoryTitle(candidate.title) === normalizedCategoryTitle(title)
    );
    if (conflicts.length > 0) {
      return rejectCategoryFolderIntent(
        categoryHome,
        intent,
        "category-title-conflict",
        conflicts.map((candidate) => candidate.id)
      );
    }
    return {
      status: "planned",
      plan: {
        operation: intent.type,
        categoryHomeId: categoryHome.folderId,
        steps: [
          {
            id: "step-1",
            type: "update-folder-title",
            folderId: folder.id,
            title
          }
        ],
        completion: {
          type: "category-folder",
          status: "renamed",
          folder: { type: "native-id", id: folder.id }
        }
      }
    };
  }

  if (intent.type === "reorder-category-folder") {
    const requestedIds = [intent.sourceFolderId, intent.targetFolderId];
    if (requestedIds.includes("all")) {
      return rejectCategoryFolderIntent(
        categoryHome,
        intent,
        "all-bookmarks-not-category",
        requestedIds.filter((id) => id === "all")
      );
    }
    const source = facts.categoryFolders.find((folder) => folder.id === intent.sourceFolderId);
    const target = facts.categoryFolders.find((folder) => folder.id === intent.targetFolderId);
    if (!source || !target) {
      return rejectCategoryFolderIntent(
        categoryHome,
        intent,
        "category-folder-not-found",
        requestedIds.filter((id) => !facts.categoryFolders.some((folder) => folder.id === id))
      );
    }
    const index = computeCategorySiblingMoveIndex(
      facts.childrenOf(categoryHome.folderId),
      source.id,
      target.id,
      intent.placement
    );
    if (index === undefined) {
      return {
        status: "no-op",
        operation: intent.type,
        code: "sibling-order-unchanged",
        categoryHomeId: categoryHome.folderId,
        folderId: source.id
      };
    }
    return {
      status: "planned",
      plan: {
        operation: intent.type,
        categoryHomeId: categoryHome.folderId,
        steps: [
          {
            id: "step-1",
            type: "move-node",
            nodeId: source.id,
            nodeTitle: source.title,
            parent: { type: "native-id", id: categoryHome.folderId },
            index,
            onFailure: "stop"
          }
        ],
        completion: {
          type: "category-folder-reorder",
          status: "moved",
          folderId: source.id,
          parentId: categoryHome.folderId
        }
      }
    };
  }

  if (intent.type === "delete-category-folder") {
    if (intent.folderId === "all") {
      return rejectCategoryFolderIntent(categoryHome, intent, "all-bookmarks-not-category", [intent.folderId]);
    }
    const folder = facts.categoryFolders.find((candidate) => candidate.id === intent.folderId);
    if (!folder) {
      return rejectCategoryFolderIntent(categoryHome, intent, "category-folder-not-found", [intent.folderId]);
    }
    const directChildren = facts.childrenOf(folder.id);
    if (directChildren.length === 0) {
      const fallbackFolder = facts.categoryFolders.find((candidate) => candidate.id !== folder.id);
      return {
        status: "planned",
        plan: {
          operation: intent.type,
          categoryHomeId: categoryHome.folderId,
          steps: [
            {
              id: "step-1",
              type: "remove-empty-folder",
              folderId: folder.id,
              folderTitle: folder.title,
              requires: []
            }
          ],
          completion: {
            type: "category-folder-delete",
            status: "deleted",
            folderId: folder.id,
            ...(fallbackFolder
              ? { activeCategory: { type: "native-id" as const, id: fallbackFolder.id } }
              : {})
          }
        }
      };
    }

    const uncategorizedFolders = facts.categoryFolders.filter(
      (candidate) => candidate.id !== folder.id
        && normalizedCategoryTitle(candidate.title) === normalizedCategoryTitle(uncategorizedFolderTitle)
    );
    if (uncategorizedFolders.length > 1) {
      return rejectCategoryFolderIntent(
        categoryHome,
        intent,
        "uncategorized-folder-ambiguous",
        uncategorizedFolders.map((candidate) => candidate.id)
      );
    }

    const steps: CategoryFolderPlanStep[] = [];
    let transferFolder: CategoryFolderPlanReference;
    if (uncategorizedFolders.length === 1) {
      transferFolder = { type: "native-id", id: uncategorizedFolders[0].id };
    } else {
      const createStepId = nextCategoryPlanStepId(steps);
      steps.push({
        id: createStepId,
        type: "create-folder",
        parent: { type: "native-id", id: categoryHome.folderId },
        title: uncategorizedFolderTitle,
        bindAs: "uncategorized-folder"
      });
      transferFolder = { type: "step-output", stepId: createStepId };
    }

    const transferStepIds: string[] = [];
    for (const child of directChildren) {
      const stepId = nextCategoryPlanStepId(steps);
      transferStepIds.push(stepId);
      steps.push({
        id: stepId,
        type: "move-node",
        nodeId: child.id,
        nodeTitle: child.title,
        parent: transferFolder,
        onFailure: "continue"
      });
    }
    steps.push({
      id: nextCategoryPlanStepId(steps),
      type: "remove-empty-folder",
      folderId: folder.id,
      folderTitle: folder.title,
      requires: transferStepIds
    });

    return {
      status: "planned",
      plan: {
        operation: intent.type,
        categoryHomeId: categoryHome.folderId,
        steps,
        completion: {
          type: "category-folder-delete",
          status: "deleted",
          folderId: folder.id,
          activeCategory: transferFolder,
          transferFolder
        }
      }
    };
  }

  const unhandledIntent: never = intent;
  throw new Error(`Category Folder planning is not implemented for ${String(unhandledIntent)}`);
}

const uncategorizedFolderTitle = "\u672a\u5206\u7c7b";

function nextCategoryPlanStepId(steps: readonly CategoryFolderPlanStep[]): string {
  return `step-${steps.length + 1}`;
}

function computeCategorySiblingMoveIndex(
  siblings: readonly SemanticBookmarkNode[],
  sourceId: string,
  targetId: string,
  placement: "before" | "after"
): number | undefined {
  const currentIds = siblings.map((node) => node.id);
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

function rejectCategoryFolderIntent(
  categoryHome: CategoryHomeResolution & { status: "resolved" },
  intent: CategoryFolderMutationIntent,
  code: Extract<CategoryFolderPlanningResult, { status: "rejected" }>["code"],
  relatedIds: readonly string[] = []
): CategoryFolderPlanningResult {
  return { status: "rejected", operation: intent.type, code, categoryHome, relatedIds };
}

const categoryFolderTitleLimit = 512;

function normalizeCategoryFolderTitle(value: string): string | undefined {
  const title = value.trim().replace(/\s+/g, " ");
  return title || undefined;
}

function normalizedCategoryTitle(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function categoryHomeRelatedIds(categoryHome: CategoryHomeResolution): readonly string[] {
  if (categoryHome.status === "ambiguous") return categoryHome.candidateIds;
  if (categoryHome.status === "malformed") return categoryHome.relatedIds;
  return [];
}

export function canonicalBookmarkUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    url.hash = "";
    return url.toString();
  } catch {
    return undefined;
  }
}

function visitNodes(
  nodes: readonly SemanticBookmarkNode[],
  visit: (node: SemanticBookmarkNode) => void
): void {
  for (const node of nodes) {
    visit(node);
    visitNodes(node.children, visit);
  }
}
