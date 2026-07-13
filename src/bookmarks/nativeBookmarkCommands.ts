import type { PlatformTreeProjection } from "./categoryHomeLocator";
import {
  projectCanonicalTree,
  type BookmarkDeleteBatchIntent,
  type BookmarkMutationIntent,
  type BookmarkMutationPlan,
  type BookmarkMutationPlanningResult,
  type BookmarkSaveIntent,
  type BookmarkSavePlan,
  type BookmarkSavePlanningResult,
  type CategoryFolderMutationIntent,
  type CategoryFolderPlan,
  type CategoryFolderPlanStep,
  type CategoryFolderPlanningResult,
  type NativeTreeMovePlanStep,
  type NativeTreePlanReference
} from "./canonicalTree";
import type { BookmarkNode } from "../shared/types";
import { isRecoveryCheckpointBarrierError } from "../recovery/recoveryCheckpointErrors";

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

export type NativeCategoryFolderDeleteStepResult =
  | Readonly<{
      stepIndex: number;
      role: "transfer-bookmark";
      status: "applied";
      nativeId: string;
      title: string;
    }>
  | Readonly<{
      stepIndex: number;
      role: "remove-folder";
      status: "applied";
      nativeId: string;
      title: string;
    }>
  | Readonly<{
      stepIndex: number;
      role: "transfer-bookmark" | "remove-folder";
      status: "failed";
      nativeId: string;
      title: string;
      error: string;
    }>
  | Readonly<{
      stepIndex: number;
      role: "remove-folder";
      status: "not-attempted";
      nativeId: string;
      title: string;
      code: "batch-stopped";
    }>;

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
      steps: readonly NativeCategoryFolderDeleteStepResult[];
      tree: PlatformTreeProjection;
    };

export class CategoryFolderMutationRejectedError extends Error {
  readonly result: Extract<CategoryFolderPlanningResult, { status: "rejected" }>;
  readonly tree: PlatformTreeProjection;

  constructor(
    result: Extract<CategoryFolderPlanningResult, { status: "rejected" }>,
    tree: PlatformTreeProjection
  ) {
    super(categoryFolderRejectionMessage(result));
    this.name = "CategoryFolderMutationRejectedError";
    this.result = result;
    this.tree = tree;
  }
}

export class BookmarkMutationRejectedError extends Error {
  readonly result: Extract<BookmarkMutationPlanningResult, { status: "rejected" }>;
  readonly tree: PlatformTreeProjection;

  constructor(
    result: Extract<BookmarkMutationPlanningResult, { status: "rejected" }>,
    tree: PlatformTreeProjection
  ) {
    super(bookmarkMutationRejectionMessage(result));
    this.name = "BookmarkMutationRejectedError";
    this.result = result;
    this.tree = tree;
  }
}

export class BookmarkSaveRejectedError extends Error {
  readonly result: Extract<BookmarkSavePlanningResult, { status: "rejected" }>;
  readonly tree: PlatformTreeProjection;

  constructor(
    result: Extract<BookmarkSavePlanningResult, { status: "rejected" }>,
    tree: PlatformTreeProjection
  ) {
    super(bookmarkSaveRejectionMessage(result));
    this.name = "BookmarkSaveRejectedError";
    this.result = result;
    this.tree = tree;
  }
}

export type NativeBookmarkMutationResult =
  | {
      status: "moved" | "unchanged";
      operation: BookmarkMutationIntent["type"];
      bookmarkId: string;
      parentId: string;
      tree: PlatformTreeProjection;
    }
  | {
      status: "failed";
      operation: BookmarkMutationIntent["type"];
      bookmarkId: string;
      parentId: string;
      error: string;
      tree: PlatformTreeProjection;
    };

export type NativeBookmarkSaveResult = {
  status: "created" | "duplicate";
  operation: BookmarkSaveIntent["type"];
  bookmarkId: string;
  parentId?: string;
  tree: PlatformTreeProjection;
};

export type NativeBookmarkDeleteBatchItemResult =
  | Readonly<{
      inputIndex: number;
      status: "deleted";
      bookmarkId: string;
    }>
  | Readonly<{
      inputIndex: number;
      status: "rejected";
      bookmarkId: string;
      code: "bookmark-not-found" | "source-not-bookmark";
    }>
  | Readonly<{
      inputIndex: number;
      status: "failed";
      bookmarkId: string;
      error: string;
    }>
  | Readonly<{
      inputIndex: number;
      status: "not-attempted";
      bookmarkId: string;
      code: "batch-stopped";
    }>;

export type NativeBookmarkDeleteBatchResult = Readonly<{
  status: "completed" | "partial";
  operation: BookmarkDeleteBatchIntent["type"];
  items: readonly NativeBookmarkDeleteBatchItemResult[];
  tree: PlatformTreeProjection;
}>;

type CategoryFolderPlanExecution = {
  stepOutputs: Map<string, string>;
  failedStepIds: Set<string>;
  deleteSteps: NativeCategoryFolderDeleteStepResult[];
};

// Internal Plan executor behind the A05 Dispatcher; direct production callers are forbidden.
export function executeNativeTreeMutation(
  api: NativeBookmarkWriteApi,
  projectTree: NativeBookmarkTreeProjector,
  intent: CategoryFolderMutationIntent
): Promise<NativeCategoryFolderMutationResult>;
export function executeNativeTreeMutation(
  api: NativeBookmarkWriteApi,
  projectTree: NativeBookmarkTreeProjector,
  intent: BookmarkMutationIntent
): Promise<NativeBookmarkMutationResult>;
export async function executeNativeTreeMutation(
  api: NativeBookmarkWriteApi,
  projectTree: NativeBookmarkTreeProjector,
  intent: CategoryFolderMutationIntent | BookmarkMutationIntent
): Promise<NativeCategoryFolderMutationResult | NativeBookmarkMutationResult> {
  const nativeTree = await api.getTree();
  const projection = projectTree(nativeTree);
  const canonicalTree = projectCanonicalTree(projection);
  if (isBookmarkMutationIntent(intent)) {
    return executePlannedNativeTreeMutation(
      api,
      projectTree,
      projection,
      canonicalTree.planBookmarkMutation(intent)
    );
  }
  return executePlannedNativeTreeMutation(
    api,
    projectTree,
    projection,
    canonicalTree.planCategoryFolderMutation(intent)
  );
}

export function executePlannedNativeTreeMutation(
  api: NativeBookmarkWriteApi,
  projectTree: NativeBookmarkTreeProjector,
  planningTree: PlatformTreeProjection,
  planning: CategoryFolderPlanningResult
): Promise<NativeCategoryFolderMutationResult>;
export function executePlannedNativeTreeMutation(
  api: NativeBookmarkWriteApi,
  projectTree: NativeBookmarkTreeProjector,
  planningTree: PlatformTreeProjection,
  planning: BookmarkMutationPlanningResult
): Promise<NativeBookmarkMutationResult>;
export async function executePlannedNativeTreeMutation(
  api: NativeBookmarkWriteApi,
  projectTree: NativeBookmarkTreeProjector,
  planningTree: PlatformTreeProjection,
  planning: CategoryFolderPlanningResult | BookmarkMutationPlanningResult
): Promise<NativeCategoryFolderMutationResult | NativeBookmarkMutationResult> {
  if (isBookmarkMutationPlanningResult(planning)) {
    if (planning.status === "rejected") {
      throw new BookmarkMutationRejectedError(planning, planningTree);
    }
    if (planning.status === "no-op") return bookmarkMutationNoOpResult(planning, planningTree);
    return executeBookmarkMutationPlan(api, projectTree, planning.plan);
  }

  if (planning.status === "rejected") {
    throw new CategoryFolderMutationRejectedError(planning, planningTree);
  }
  if (planning.status === "no-op") return categoryFolderNoOpResult(planning, planningTree);

  const execution = await executeCategoryFolderPlan(api, planning.plan);
  const refreshedProjection = projectTree(await api.getTree());
  return categoryFolderCompletedResult(planning.plan, execution, refreshedProjection);
}

export async function executeNativeBookmarkSave(
  api: NativeBookmarkWriteApi,
  projectTree: NativeBookmarkTreeProjector,
  intent: BookmarkSaveIntent
): Promise<NativeBookmarkSaveResult> {
  const projection = projectTree(await api.getTree());
  const planning = projectCanonicalTree(projection).planBookmarkSave(intent);
  return executePlannedNativeBookmarkSave(api, projectTree, projection, planning);
}

export async function executePlannedNativeBookmarkSave(
  api: NativeBookmarkWriteApi,
  projectTree: NativeBookmarkTreeProjector,
  planningTree: PlatformTreeProjection,
  planning: BookmarkSavePlanningResult
): Promise<NativeBookmarkSaveResult> {
  if (planning.status === "rejected") {
    throw new BookmarkSaveRejectedError(planning, planningTree);
  }
  if (planning.status === "no-op") {
    return {
      status: "duplicate",
      operation: planning.operation,
      bookmarkId: planning.bookmarkId,
      ...(planning.parentId ? { parentId: planning.parentId } : {}),
      tree: planningTree
    };
  }

  return executeBookmarkSavePlan(api, projectTree, planning.plan);
}

export async function executeNativeBookmarkDeleteBatch(
  api: NativeBookmarkWriteApi,
  projectTree: NativeBookmarkTreeProjector,
  intent: BookmarkDeleteBatchIntent
): Promise<NativeBookmarkDeleteBatchResult> {
  const planningProjection = projectTree(await api.getTree());
  const plan = projectCanonicalTree(planningProjection).planBookmarkDeletion(intent);
  const items: NativeBookmarkDeleteBatchItemResult[] = [];
  let effectsStopped = false;
  let attemptedEffect = false;

  for (const item of plan.items) {
    if (item.status === "rejected") {
      items.push(item);
      effectsStopped = true;
      continue;
    }
    if (effectsStopped) {
      items.push({
        inputIndex: item.inputIndex,
        status: "not-attempted",
        bookmarkId: item.bookmarkId,
        code: "batch-stopped"
      });
      continue;
    }
    try {
      attemptedEffect = true;
      await api.remove(item.step.bookmarkId);
      items.push({
        inputIndex: item.inputIndex,
        status: "deleted",
        bookmarkId: item.bookmarkId
      });
    } catch (error) {
      items.push({
        inputIndex: item.inputIndex,
        status: "failed",
        bookmarkId: item.bookmarkId,
        error: formatError(error)
      });
      effectsStopped = true;
    }
  }

  return {
    status: items.every((item) => item.status === "deleted") ? "completed" : "partial",
    operation: plan.operation,
    items,
    tree: attemptedEffect ? projectTree(await api.getTree()) : planningProjection
  };
}

async function executeBookmarkSavePlan(
  api: NativeBookmarkWriteApi,
  projectTree: NativeBookmarkTreeProjector,
  plan: BookmarkSavePlan
): Promise<NativeBookmarkSaveResult> {
  const stepOutputs = new Map<string, string>();
  for (const step of plan.steps) {
    const parentId = resolveNativeTreePlanReference(step.parent, stepOutputs);
    const created = step.type === "create-folder"
      ? await api.create({ parentId, title: step.title })
      : await api.create({ parentId, title: step.title, url: step.url });
    stepOutputs.set(step.id, created.id);
  }

  return {
    status: plan.completion.status,
    operation: plan.operation,
    bookmarkId: resolveNativeTreePlanReference(plan.completion.bookmark, stepOutputs),
    parentId: resolveNativeTreePlanReference(plan.completion.parent, stepOutputs),
    tree: projectTree(await api.getTree())
  };
}

async function executeBookmarkMutationPlan(
  api: NativeBookmarkWriteApi,
  projectTree: NativeBookmarkTreeProjector,
  plan: BookmarkMutationPlan
): Promise<NativeBookmarkMutationResult> {
  let failure: string | undefined;
  for (const step of plan.steps) {
    try {
      await executeNativeTreeMovePlanStep(api, step, new Map());
    } catch (error) {
      if (isRecoveryCheckpointBarrierError(error)) throw error;
      failure = formatError(error);
      break;
    }
  }

  const refreshedProjection = projectTree(await api.getTree());
  const completion = plan.completion;
  if (failure) {
    return {
      status: "failed",
      operation: plan.operation,
      bookmarkId: completion.bookmarkId,
      parentId: completion.parentId,
      error: failure,
      tree: refreshedProjection
    };
  }
  return {
    status: completion.status,
    operation: plan.operation,
    bookmarkId: completion.bookmarkId,
    parentId: completion.parentId,
    tree: refreshedProjection
  };
}

async function executeCategoryFolderPlan(
  api: NativeBookmarkWriteApi,
  plan: CategoryFolderPlan
): Promise<CategoryFolderPlanExecution> {
  const execution: CategoryFolderPlanExecution = {
    stepOutputs: new Map(),
    failedStepIds: new Set(),
    deleteSteps: []
  };

  for (const [stepIndex, step] of plan.steps.entries()) {
    if (step.type === "create-folder") {
      const folder = await api.create({
        parentId: resolveNativeTreePlanReference(step.parent, execution.stepOutputs),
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
        await executeNativeTreeMovePlanStep(api, step, execution.stepOutputs);
        if (plan.completion.type === "category-folder-delete") {
          execution.deleteSteps.push({
            stepIndex,
            role: "transfer-bookmark",
            status: "applied",
            nativeId: step.nodeId,
            title: step.nodeTitle || "Untitled"
          });
        }
      } catch (error) {
        if (step.onFailure === "stop") throw error;
        execution.failedStepIds.add(step.id);
        execution.deleteSteps.push({
          stepIndex,
          role: "transfer-bookmark",
          status: "failed",
          nativeId: step.nodeId,
          title: step.nodeTitle || "Untitled",
          error: formatError(error)
        });
      }
      continue;
    }
    if (step.requires.some((stepId) => execution.failedStepIds.has(stepId))) {
      execution.deleteSteps.push({
        stepIndex,
        role: "remove-folder",
        status: "not-attempted",
        nativeId: step.folderId,
        title: step.folderTitle || "Untitled folder",
        code: "batch-stopped"
      });
      continue;
    }
    try {
      await api.remove(step.folderId);
      execution.deleteSteps.push({
        stepIndex,
        role: "remove-folder",
        status: "applied",
        nativeId: step.folderId,
        title: step.folderTitle || "Untitled folder"
      });
    } catch (error) {
      execution.failedStepIds.add(step.id);
      execution.deleteSteps.push({
        stepIndex,
        role: "remove-folder",
        status: "failed",
        nativeId: step.folderId,
        title: step.folderTitle || "Untitled folder",
        error: formatError(error)
      });
    }
  }

  return execution;
}

async function executeNativeTreeMovePlanStep(
  api: NativeBookmarkWriteApi,
  step: NativeTreeMovePlanStep,
  stepOutputs: ReadonlyMap<string, string>
): Promise<void> {
  await api.move(step.nodeId, {
    parentId: resolveNativeTreePlanReference(step.parent, stepOutputs),
    ...(step.index === undefined ? {} : { index: step.index })
  });
}

function resolveNativeTreePlanReference(
  reference: NativeTreePlanReference,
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
    const folderId = resolveNativeTreePlanReference(completion.folder, execution.stepOutputs);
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
    ? resolveNativeTreePlanReference(completion.transferFolder, execution.stepOutputs)
    : undefined;
  if (execution.deleteSteps.some((step) => step.status !== "applied")) {
    return {
      status: "partial",
      categoryId: completion.folderId,
      folderId: completion.folderId,
      transferFolderId,
      steps: execution.deleteSteps,
      tree
    };
  }
  const categoryId = completion.activeCategory
    ? resolveNativeTreePlanReference(completion.activeCategory, execution.stepOutputs)
    : undefined;
  return {
    status: "deleted",
    ...(categoryId ? { categoryId } : {}),
    folderId: completion.folderId,
    transferFolderId,
    steps: execution.deleteSteps,
    tree
  };
}

function bookmarkMutationNoOpResult(
  result: Extract<BookmarkMutationPlanningResult, { status: "no-op" }>,
  tree: PlatformTreeProjection
): NativeBookmarkMutationResult {
  return {
    status: "unchanged",
    operation: result.operation,
    bookmarkId: result.bookmarkId,
    parentId: result.parentId,
    tree
  };
}

function isBookmarkMutationIntent(
  intent: CategoryFolderMutationIntent | BookmarkMutationIntent
): intent is BookmarkMutationIntent {
  return intent.type === "move-bookmark" || intent.type === "reorder-bookmark";
}

function isBookmarkMutationPlanningResult(
  planning: CategoryFolderPlanningResult | BookmarkMutationPlanningResult
): planning is BookmarkMutationPlanningResult {
  const operation = planning.status === "planned" ? planning.plan.operation : planning.operation;
  return operation === "move-bookmark" || operation === "reorder-bookmark";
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

function bookmarkMutationRejectionMessage(
  result: Extract<BookmarkMutationPlanningResult, { status: "rejected" }>
): string {
  switch (result.code) {
    case "category-home-unavailable":
      return "Category Home is unavailable";
    case "category-home-invalid":
      return "Category Home is invalid";
    case "all-bookmarks-not-destination":
      return "All Bookmarks View is not a bookmark destination";
    case "all-bookmarks-order-unsupported":
      return "All Bookmarks View has no native sibling order";
    case "bookmark-not-found":
      return "Bookmark was not found";
    case "source-not-bookmark":
      return "Bookmark move source is not a bookmark";
    case "target-not-bookmark":
      return "Bookmark reorder target is not a bookmark";
    case "category-folder-not-found":
      return "Category Folder was not found";
    case "destination-not-category-folder":
      return "Bookmark destination is not a Category Folder";
    case "scope-not-category-folder":
      return "Bookmark reorder scope is not a Category Folder";
    case "bookmark-outside-scope":
      return "Bookmark is outside the requested Category Folder";
    case "cross-parent-reorder":
      return "Bookmark sorting requires the same native parent folder";
  }
}

function bookmarkSaveRejectionMessage(
  result: Extract<BookmarkSavePlanningResult, { status: "rejected" }>
): string {
  switch (result.code) {
    case "category-home-unavailable":
      return "Category Home is unavailable";
    case "category-home-invalid":
      return "Category Home is invalid";
    case "bookmark-url-invalid":
      return "Bookmark URL must use HTTP or HTTPS";
    case "category-folder-not-found":
      return "Category Folder was not found";
    case "destination-not-category-folder":
      return "Bookmark destination is not a Category Folder";
    case "uncategorized-folder-ambiguous":
      return "Multiple Uncategorized Folders are ambiguous";
  }
}

function formatError(error: unknown) {
  return error instanceof Error ? error.message : "Unknown bookmark operation error";
}
