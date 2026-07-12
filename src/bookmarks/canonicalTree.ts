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

export type NativeTreePlanReference =
  | Readonly<{ type: "native-id"; id: string }>
  | Readonly<{ type: "step-output"; stepId: string }>;

export type CategoryFolderPlanReference = NativeTreePlanReference;

export type NativeTreeMovePlanStep = Readonly<{
  id: string;
  type: "move-node";
  nodeId: string;
  parent: NativeTreePlanReference;
  index?: number;
}>;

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
  | NativeTreeMovePlanStep & Readonly<{
      nodeTitle: string;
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

export type BookmarkMoveDestination =
  | Readonly<{ type: "category-folder"; folderId: string }>
  | Readonly<{ type: "all-bookmarks" }>;

export type BookmarkReorderScope =
  | Readonly<{ type: "category-folder"; folderId: string }>
  | Readonly<{ type: "all-bookmarks" }>;

export type BookmarkMutationIntent =
  | Readonly<{
      type: "move-bookmark";
      bookmarkId: string;
      destination: BookmarkMoveDestination;
    }>
  | Readonly<{
      type: "reorder-bookmark";
      sourceBookmarkId: string;
      targetBookmarkId: string;
      placement: "before" | "after";
      scope: BookmarkReorderScope;
    }>;

export type BookmarkMutationPlanStep = NativeTreeMovePlanStep;

export type BookmarkMutationPlanCompletion =
  | Readonly<{
      type: "bookmark-move";
      status: "moved";
      bookmarkId: string;
      parentId: string;
    }>
  | Readonly<{
      type: "bookmark-reorder";
      status: "moved";
      bookmarkId: string;
      parentId: string;
    }>;

export type BookmarkMutationPlan = Readonly<{
  operation: BookmarkMutationIntent["type"];
  categoryHomeId: string;
  steps: readonly BookmarkMutationPlanStep[];
  completion: BookmarkMutationPlanCompletion;
}>;

export type BookmarkMutationPlanningResult =
  | Readonly<{ status: "planned"; plan: BookmarkMutationPlan }>
  | Readonly<{
      status: "no-op";
      operation: BookmarkMutationIntent["type"];
      code: "destination-unchanged" | "sibling-order-unchanged";
      categoryHomeId: string;
      bookmarkId: string;
      parentId: string;
    }>
  | Readonly<{
      status: "rejected";
      operation: BookmarkMutationIntent["type"];
      code:
        | "category-home-unavailable"
        | "category-home-invalid"
        | "all-bookmarks-not-destination"
        | "all-bookmarks-order-unsupported"
        | "bookmark-not-found"
        | "source-not-bookmark"
        | "target-not-bookmark"
        | "category-folder-not-found"
        | "destination-not-category-folder"
        | "scope-not-category-folder"
        | "bookmark-outside-scope"
        | "cross-parent-reorder";
      categoryHome: CategoryHomeResolution;
      relatedIds: readonly string[];
    }>;

export type BookmarkSaveDestination =
  | Readonly<{ type: "category-folder"; folderId: string }>
  | Readonly<{ type: "uncategorized" }>;

export type BookmarkSaveIntent = Readonly<{
  type: "save-bookmark";
  title: string;
  url: string;
  destination: BookmarkSaveDestination;
}>;

export type BookmarkSavePlanStep =
  | Readonly<{
      id: string;
      type: "create-folder";
      parent: NativeTreePlanReference;
      title: string;
      bindAs: "uncategorized-folder";
    }>
  | Readonly<{
      id: string;
      type: "create-bookmark";
      parent: NativeTreePlanReference;
      title: string;
      url: string;
      bindAs: "bookmark";
    }>;

export type BookmarkSavePlan = Readonly<{
  operation: BookmarkSaveIntent["type"];
  categoryHomeId: string;
  steps: readonly BookmarkSavePlanStep[];
  completion: Readonly<{
    type: "bookmark-save";
    status: "created";
    bookmark: NativeTreePlanReference;
    parent: NativeTreePlanReference;
  }>;
}>;

export type BookmarkSavePlanningResult =
  | Readonly<{ status: "planned"; plan: BookmarkSavePlan }>
  | Readonly<{
      status: "no-op";
      operation: BookmarkSaveIntent["type"];
      code: "bookmark-duplicate";
      bookmarkId: string;
      parentId?: string;
    }>
  | Readonly<{
      status: "rejected";
      operation: BookmarkSaveIntent["type"];
      code:
        | "category-home-unavailable"
        | "category-home-invalid"
        | "bookmark-url-invalid"
        | "category-folder-not-found"
        | "destination-not-category-folder"
        | "uncategorized-folder-ambiguous";
      categoryHome: CategoryHomeResolution;
      relatedIds: readonly string[];
    }>;

export type BookmarkDeleteBatchIntent = Readonly<{
  type: "delete-bookmarks";
  bookmarkIds: readonly string[];
}>;

export type BookmarkDeleteBatchPlanItem =
  | Readonly<{
      inputIndex: number;
      status: "planned";
      bookmarkId: string;
      step: Readonly<{
        type: "remove-bookmark";
        bookmarkId: string;
      }>;
    }>
  | Readonly<{
      inputIndex: number;
      status: "rejected";
      bookmarkId: string;
      code: "bookmark-not-found" | "source-not-bookmark";
    }>;

export type BookmarkDeleteBatchPlan = Readonly<{
  operation: BookmarkDeleteBatchIntent["type"];
  items: readonly BookmarkDeleteBatchPlanItem[];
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
  planBookmarkMutation(intent: BookmarkMutationIntent): BookmarkMutationPlanningResult;
  planBookmarkSave(intent: BookmarkSaveIntent): BookmarkSavePlanningResult;
  planBookmarkDeletion(intent: BookmarkDeleteBatchIntent): BookmarkDeleteBatchPlan;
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
    ),
    planBookmarkMutation: (intent) => buildBookmarkMutationPlan(
      {
        categoryHome,
        categoryFolders,
        node: (id) => nodesById.get(id),
        childrenOf: (id) => childrenByParentId.get(id) ?? [],
        bookmark: (id) => bookmarkById.get(id)
      },
      intent
    ),
    planBookmarkSave: (intent) => buildBookmarkSavePlan(
      {
        categoryHome,
        categoryFolders,
        allBookmarks,
        node: (id) => nodesById.get(id)
      },
      intent
    ),
    planBookmarkDeletion: (intent) => buildBookmarkDeleteBatchPlan(
      { node: (id) => nodesById.get(id) },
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
    const index = computeSiblingMoveIndex(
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

type BookmarkMutationPlanningFacts = Readonly<{
  categoryHome: CategoryHomeResolution;
  categoryFolders: readonly CategoryFolderFact[];
  node(id: string): SemanticBookmarkNode | undefined;
  childrenOf(parentId: string): readonly SemanticBookmarkNode[];
  bookmark(id: string): CanonicalBookmarkFact | undefined;
}>;

function buildBookmarkMutationPlan(
  facts: BookmarkMutationPlanningFacts,
  intent: BookmarkMutationIntent
): BookmarkMutationPlanningResult {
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

  if (intent.type === "move-bookmark") {
    if (intent.destination.type === "all-bookmarks") {
      return rejectBookmarkIntent(categoryHome, intent, "all-bookmarks-not-destination");
    }

    const source = facts.node(intent.bookmarkId);
    if (!source) {
      return rejectBookmarkIntent(categoryHome, intent, "bookmark-not-found", [intent.bookmarkId]);
    }
    if (source.kind !== "bookmark") {
      return rejectBookmarkIntent(categoryHome, intent, "source-not-bookmark", [source.id]);
    }
    if (!facts.bookmark(source.id)) {
      return rejectBookmarkIntent(categoryHome, intent, "bookmark-not-found", [source.id]);
    }

    const destinationId = intent.destination.folderId;
    const destinationNode = facts.node(destinationId);
    if (!destinationNode) {
      return rejectBookmarkIntent(categoryHome, intent, "category-folder-not-found", [destinationId]);
    }
    if (!facts.categoryFolders.some((folder) => folder.id === destinationId)) {
      return rejectBookmarkIntent(categoryHome, intent, "destination-not-category-folder", [destinationId]);
    }
    if (source.parentId === destinationId) {
      return {
        status: "no-op",
        operation: intent.type,
        code: "destination-unchanged",
        categoryHomeId: categoryHome.folderId,
        bookmarkId: source.id,
        parentId: destinationId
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
            parent: { type: "native-id", id: destinationId }
          }
        ],
        completion: {
          type: "bookmark-move",
          status: "moved",
          bookmarkId: source.id,
          parentId: destinationId
        }
      }
    };
  }

  if (intent.type === "reorder-bookmark") {
    if (intent.scope.type === "all-bookmarks") {
      return rejectBookmarkIntent(categoryHome, intent, "all-bookmarks-order-unsupported");
    }

    const source = facts.node(intent.sourceBookmarkId);
    const target = facts.node(intent.targetBookmarkId);
    if (!source || !target) {
      return rejectBookmarkIntent(categoryHome, intent, "bookmark-not-found", [
        ...(source ? [] : [intent.sourceBookmarkId]),
        ...(target ? [] : [intent.targetBookmarkId])
      ]);
    }
    if (source.kind !== "bookmark") {
      return rejectBookmarkIntent(categoryHome, intent, "source-not-bookmark", [source.id]);
    }
    if (target.kind !== "bookmark") {
      return rejectBookmarkIntent(categoryHome, intent, "target-not-bookmark", [target.id]);
    }

    const sourceBookmark = facts.bookmark(source.id);
    const targetBookmark = facts.bookmark(target.id);
    if (!sourceBookmark || !targetBookmark) {
      return rejectBookmarkIntent(categoryHome, intent, "bookmark-not-found", [
        ...(sourceBookmark ? [] : [source.id]),
        ...(targetBookmark ? [] : [target.id])
      ]);
    }

    const scopeId = intent.scope.folderId;
    const scopeNode = facts.node(scopeId);
    if (!scopeNode) {
      return rejectBookmarkIntent(categoryHome, intent, "category-folder-not-found", [scopeId]);
    }
    if (!facts.categoryFolders.some((folder) => folder.id === scopeId)) {
      return rejectBookmarkIntent(categoryHome, intent, "scope-not-category-folder", [scopeId]);
    }

    if (!source.parentId || !target.parentId || source.parentId !== target.parentId) {
      return rejectBookmarkIntent(
        categoryHome,
        intent,
        "cross-parent-reorder",
        uniqueIds([source.id, target.id, source.parentId, target.parentId])
      );
    }

    if (
      sourceBookmark?.categoryFolderId !== scopeId
      || targetBookmark?.categoryFolderId !== scopeId
    ) {
      return rejectBookmarkIntent(
        categoryHome,
        intent,
        "bookmark-outside-scope",
        [source.id, target.id, scopeId]
      );
    }

    const parentId = source.parentId;
    const index = computeSiblingMoveIndex(
      facts.childrenOf(parentId),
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
        bookmarkId: source.id,
        parentId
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
            parent: { type: "native-id", id: parentId },
            index
          }
        ],
        completion: {
          type: "bookmark-reorder",
          status: "moved",
          bookmarkId: source.id,
          parentId
        }
      }
    };
  }

  const unhandledIntent: never = intent;
  throw new Error(`Bookmark planning is not implemented for ${String(unhandledIntent)}`);
}

type BookmarkSavePlanningFacts = Readonly<{
  categoryHome: CategoryHomeResolution;
  categoryFolders: readonly CategoryFolderFact[];
  allBookmarks: readonly CanonicalBookmarkFact[];
  node(id: string): SemanticBookmarkNode | undefined;
}>;

function buildBookmarkDeleteBatchPlan(
  facts: Pick<BookmarkSavePlanningFacts, "node">,
  intent: BookmarkDeleteBatchIntent
): BookmarkDeleteBatchPlan {
  return {
    operation: intent.type,
    items: intent.bookmarkIds.map<BookmarkDeleteBatchPlanItem>((bookmarkId, inputIndex) => {
      const node = facts.node(bookmarkId);
      if (!node) {
        return { inputIndex, status: "rejected", bookmarkId, code: "bookmark-not-found" };
      }
      if (node.kind !== "bookmark") {
        return { inputIndex, status: "rejected", bookmarkId, code: "source-not-bookmark" };
      }
      return {
        inputIndex,
        status: "planned",
        bookmarkId,
        step: { type: "remove-bookmark", bookmarkId }
      };
    })
  };
}

function buildBookmarkSavePlan(
  facts: BookmarkSavePlanningFacts,
  intent: BookmarkSaveIntent
): BookmarkSavePlanningResult {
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

  const url = normalizeBookmarkSaveUrl(intent.url);
  if (!url) return rejectBookmarkSaveIntent(categoryHome, intent, "bookmark-url-invalid");

  const canonicalUrl = canonicalBookmarkUrl(url);
  const duplicate = facts.allBookmarks.find(
    (bookmark) => canonicalUrl
      ? canonicalBookmarkUrl(bookmark.url) === canonicalUrl
      : bookmark.url === url
  );
  if (duplicate) {
    return {
      status: "no-op",
      operation: intent.type,
      code: "bookmark-duplicate",
      bookmarkId: duplicate.id,
      ...(duplicate.parentId ? { parentId: duplicate.parentId } : {})
    };
  }

  const steps: BookmarkSavePlanStep[] = [];
  let parent: NativeTreePlanReference;
  if (intent.destination.type === "category-folder") {
    const destination = facts.node(intent.destination.folderId);
    if (!destination) {
      return rejectBookmarkSaveIntent(
        categoryHome,
        intent,
        "category-folder-not-found",
        [intent.destination.folderId]
      );
    }
    if (!facts.categoryFolders.some((folder) => folder.id === destination.id)) {
      return rejectBookmarkSaveIntent(
        categoryHome,
        intent,
        "destination-not-category-folder",
        [destination.id]
      );
    }
    parent = { type: "native-id", id: destination.id };
  } else {
    const uncategorizedFolders = facts.categoryFolders.filter(
      (folder) => normalizedCategoryTitle(folder.title) === normalizedCategoryTitle(uncategorizedFolderTitle)
    );
    if (uncategorizedFolders.length > 1) {
      return rejectBookmarkSaveIntent(
        categoryHome,
        intent,
        "uncategorized-folder-ambiguous",
        uncategorizedFolders.map((folder) => folder.id)
      );
    }
    if (uncategorizedFolders.length === 1) {
      parent = { type: "native-id", id: uncategorizedFolders[0].id };
    } else {
      const stepId = nextBookmarkSavePlanStepId(steps);
      steps.push({
        id: stepId,
        type: "create-folder",
        parent: { type: "native-id", id: categoryHome.folderId },
        title: uncategorizedFolderTitle,
        bindAs: "uncategorized-folder"
      });
      parent = { type: "step-output", stepId };
    }
  }

  const createBookmarkStepId = nextBookmarkSavePlanStepId(steps);
  steps.push({
    id: createBookmarkStepId,
    type: "create-bookmark",
    parent,
    title: normalizeBookmarkSaveTitle(intent.title, url),
    url,
    bindAs: "bookmark"
  });
  return {
    status: "planned",
    plan: {
      operation: intent.type,
      categoryHomeId: categoryHome.folderId,
      steps,
      completion: {
        type: "bookmark-save",
        status: "created",
        bookmark: { type: "step-output", stepId: createBookmarkStepId },
        parent
      }
    }
  };
}

const uncategorizedFolderTitle = "\u672a\u5206\u7c7b";

function nextBookmarkSavePlanStepId(steps: readonly BookmarkSavePlanStep[]): string {
  return `step-${steps.length + 1}`;
}

function rejectBookmarkSaveIntent(
  categoryHome: CategoryHomeResolution & { status: "resolved" },
  intent: BookmarkSaveIntent,
  code: Extract<BookmarkSavePlanningResult, { status: "rejected" }>["code"],
  relatedIds: readonly string[] = []
): BookmarkSavePlanningResult {
  return { status: "rejected", operation: intent.type, code, categoryHome, relatedIds };
}

function normalizeBookmarkSaveUrl(value: string): string | undefined {
  const url = value.trim();
  try {
    const protocol = new URL(url).protocol;
    return protocol === "http:" || protocol === "https:" || protocol === "file:"
      ? url
      : undefined;
  } catch {
    return undefined;
  }
}

function normalizeBookmarkSaveTitle(value: string, url: string): string {
  const title = value.trim().replace(/\s+/g, " ").slice(0, 256);
  if (title) return title;
  try {
    return new URL(url).hostname.replace(/^www\./, "") || url;
  } catch {
    return url;
  }
}

function nextCategoryPlanStepId(steps: readonly CategoryFolderPlanStep[]): string {
  return `step-${steps.length + 1}`;
}

function computeSiblingMoveIndex(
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

function rejectBookmarkIntent(
  categoryHome: CategoryHomeResolution & { status: "resolved" },
  intent: BookmarkMutationIntent,
  code: Extract<BookmarkMutationPlanningResult, { status: "rejected" }>["code"],
  relatedIds: readonly string[] = []
): BookmarkMutationPlanningResult {
  return { status: "rejected", operation: intent.type, code, categoryHome, relatedIds };
}

function uniqueIds(ids: readonly (string | undefined)[]): string[] {
  return [...new Set(ids.filter((id): id is string => id !== undefined))];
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
