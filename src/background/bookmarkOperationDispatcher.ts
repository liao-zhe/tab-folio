import type { PlatformTreeProjection } from "../bookmarks/categoryHomeLocator";
import {
  canonicalBookmarkUrl,
  projectCanonicalTree,
  type BookmarkDeleteBatchIntent,
  type BookmarkDeleteBatchPlanItem,
  type BookmarkMutationIntent,
  type BookmarkMutationPlanningResult,
  type BookmarkSavePlanStep,
  type BookmarkSaveDestination,
  type BookmarkSaveIntent,
  type BookmarkSavePlanningResult,
  type CanonicalTree,
  type CategoryFolderPlanStep,
  type CategoryFolderPlanningResult,
  type CategoryFolderMutationIntent,
  type NativeTreePlanReference
} from "../bookmarks/canonicalTree";
import {
  BookmarkMutationRejectedError,
  BookmarkSaveRejectedError,
  CategoryFolderMutationRejectedError,
  executeNativeBookmarkDeleteBatch,
  executeNativeBookmarkSave,
  executeNativeTreeMutation,
  type NativeBookmarkDeleteBatchItemResult,
  type NativeBookmarkMutationResult,
  type NativeBookmarkDeleteBatchResult,
  type NativeBookmarkSaveResult,
  type NativeCategoryFolderDeleteStepResult,
  type NativeBookmarkTreeProjector,
  type NativeBookmarkWriteApi,
  type NativeCategoryFolderMutationResult
} from "../bookmarks/nativeBookmarkCommands";

export type SaveBookmarkOperation = BookmarkSaveIntent;

export type MoveBookmarksOperation = Readonly<{
  type: "move-bookmarks";
  items: readonly Readonly<{
    bookmarkId: string;
    destination: Extract<BookmarkSaveDestination, { type: "category-folder" }>;
  }>[];
}>;

// Compatibility translator for the legacy preview caller. Delete with A14.
export type ClassificationCompatibilityOperation = Readonly<{
  type: "apply-classification-preview-compatibility";
  items: readonly Readonly<{
    bookmarkId: string;
    destination: BookmarkSaveDestination;
  }>[];
}>;

// Compatibility translator for the legacy import caller. Delete with A18.
export type ImportCompatibilityOperation = Readonly<{
  type: "apply-import-preview-compatibility";
  items: readonly Readonly<{
    previewId?: string;
    title: string;
    url: string;
    destination: BookmarkSaveDestination;
  }>[];
}>;

export type BackgroundBookmarkOperation =
  | BookmarkMutationIntent
  | CategoryFolderMutationIntent
  | SaveBookmarkOperation
  | BookmarkDeleteBatchIntent
  | MoveBookmarksOperation
  | ClassificationCompatibilityOperation
  | ImportCompatibilityOperation;

export type OperationAppliedCode =
  | "bookmark-created"
  | "bookmark-moved"
  | "bookmark-deleted"
  | "category-folder-created"
  | "category-folder-renamed"
  | "category-folder-reordered"
  | "category-folder-deleted";

export type OperationUnchangedCode =
  | "bookmark-duplicate"
  | "bookmark-unchanged"
  | "category-folder-reused"
  | "category-folder-unchanged"
  | "category-folder-order-unchanged";

export type OperationRejectedCode =
  | Extract<CategoryFolderPlanningResult, { status: "rejected" }>["code"]
  | Extract<BookmarkMutationPlanningResult, { status: "rejected" }>["code"]
  | Extract<BookmarkSavePlanningResult, { status: "rejected" }>["code"]
  | Extract<BookmarkDeleteBatchPlanItem, { status: "rejected" }>["code"];

export type OperationOutcomeRejectedCode =
  | OperationRejectedCode
  | "all-items-rejected"
  | "batch-stopped";

export type OperationFailedCode =
  | "native-create-failed"
  | "native-update-failed"
  | "native-remove-failed"
  | "native-move-failed"
  | "native-effect-failed"
  | "category-folder-delete-partial";

export type OperationItemResult =
  | Readonly<{
      inputIndex: number;
      status: "applied";
      code: OperationAppliedCode;
      nativeId: string;
      diagnostic?: never;
    }>
  | Readonly<{
      inputIndex: number;
      status: "unchanged";
      code: OperationUnchangedCode;
      nativeId: string;
      diagnostic?: never;
    }>
  | Readonly<{
      inputIndex: number;
      status: "rejected";
      code: OperationRejectedCode;
      nativeId?: string;
      diagnostic?: string;
    }>
  | Readonly<{
      inputIndex: number;
      status: "failed";
      code: OperationFailedCode;
      nativeId?: string;
      diagnostic: string;
    }>
  | Readonly<{
      inputIndex: number;
      status: "indeterminate";
      code: "native-outcome-unknown";
      nativeId?: string;
      diagnostic: string;
    }>
  | Readonly<{
      inputIndex: number;
      status: "not-attempted";
      code:
        | "plan-snapshot-unavailable"
        | "uncategorized-folder-unavailable"
        | "batch-stopped";
      nativeId?: string;
      diagnostic: string;
    }>;

export type CategoryFolderDeleteReportStep =
  | Readonly<{
      stepIndex: number;
      role: "transfer-bookmark";
      status: "applied";
      code: "bookmark-moved";
      nativeId: string;
      title: string;
    }>
  | Readonly<{
      stepIndex: number;
      role: "remove-folder";
      status: "applied";
      code: "category-folder-deleted";
      nativeId: string;
      title: string;
    }>
  | Readonly<{
      stepIndex: number;
      role: "create-transfer-folder";
      status: "failed";
      code: "native-create-failed";
      nativeId: string;
      title: string;
      diagnostic: string;
    }>
  | Readonly<{
      stepIndex: number;
      role: "transfer-bookmark" | "remove-folder";
      status: "failed";
      code: "native-move-failed" | "native-remove-failed";
      nativeId: string;
      title: string;
      diagnostic: string;
    }>
  | Readonly<{
      stepIndex: number;
      role: "remove-folder";
      status: "not-attempted";
      code: "batch-stopped";
      nativeId: string;
      title: string;
      diagnostic: string;
    }>;

export type CategoryFolderDeleteReportDetails = Readonly<{
  kind: "category-folder-delete";
  categoryId?: string;
  folderId: string;
  transferFolderId?: string;
  steps: readonly CategoryFolderDeleteReportStep[];
}>;

export type OperationReport = Readonly<{
  operation: BackgroundBookmarkOperation["type"];
  items: readonly OperationItemResult[];
  details?: CategoryFolderDeleteReportDetails;
}>;

export type SnapshotWriteThroughOutcome =
  | Readonly<{
      status: "completed" | "partial";
      report: OperationReport;
      snapshot: PlatformTreeProjection;
    }>
  | Readonly<{
      status: "rejected";
      code: OperationOutcomeRejectedCode;
      report: OperationReport;
      snapshot: PlatformTreeProjection;
    }>;

export type WriteThroughOutcome =
  | SnapshotWriteThroughOutcome
  // The operation is safely rejected before planning, but no current Snapshot exists to return.
  | Readonly<{
      status: "rejected";
      code: "plan-snapshot-unavailable";
      report: OperationReport;
    }>
  | Readonly<{
      status: "indeterminate";
      code: "final-snapshot-unavailable";
      report: OperationReport;
    }>;

export type SnapshotReadResult =
  | Readonly<{ status: "available"; snapshot: PlatformTreeProjection }>
  | Readonly<{ status: "unavailable"; code: "native-read-failed"; diagnostic: string }>;

export type BookmarkOperationDispatcher = Readonly<{
  dispatch(operation: BackgroundBookmarkOperation): Promise<WriteThroughOutcome>;
  readSnapshot(): Promise<SnapshotReadResult>;
}>;

export function createBookmarkOperationDispatcher(input: {
  adapter: NativeBookmarkWriteApi;
  projectTree: NativeBookmarkTreeProjector;
}): BookmarkOperationDispatcher {
  type PendingWrite = {
    operation: BackgroundBookmarkOperation;
    resolve(outcome: WriteThroughOutcome): void;
    reject(error: unknown): void;
  };
  type PendingRead = {
    resolve(result: SnapshotReadResult): void;
  };

  const writes: PendingWrite[] = [];
  const reads: PendingRead[] = [];
  let active = false;

  const drain = async () => {
    if (active) return;
    active = true;
    try {
      while (writes.length > 0 || reads.length > 0) {
        const write = writes.shift();
        if (write) {
          try {
            write.resolve(await executeOperation(input, write.operation));
          } catch (error) {
            write.reject(error);
          }
          continue;
        }

        const read = reads.shift();
        if (read) read.resolve(await readNativeSnapshot(input));
      }
    } finally {
      active = false;
      if (writes.length > 0 || reads.length > 0) void drain();
    }
  };

  return {
    dispatch(operation) {
      return new Promise<WriteThroughOutcome>((resolve, reject) => {
        writes.push({ operation: captureOperation(operation), resolve, reject });
        void drain();
      });
    },
    readSnapshot() {
      return new Promise<SnapshotReadResult>((resolve) => {
        reads.push({ resolve });
        void drain();
      });
    }
  };
}

function captureOperation(operation: BackgroundBookmarkOperation): BackgroundBookmarkOperation {
  if (operation.type === "delete-bookmarks") {
    return { ...operation, bookmarkIds: [...operation.bookmarkIds] };
  }
  if (operation.type === "apply-classification-preview-compatibility") {
    return {
      ...operation,
      items: operation.items.map((item) => ({
        ...item,
        destination: { ...item.destination }
      }))
    };
  }
  if (operation.type === "move-bookmarks") {
    return {
      ...operation,
      items: operation.items.map((item) => ({
        ...item,
        destination: { ...item.destination }
      }))
    };
  }
  if (operation.type === "apply-import-preview-compatibility") {
    return {
      ...operation,
      items: operation.items.map((item) => ({
        ...item,
        destination: { ...item.destination }
      }))
    };
  }
  if (operation.type === "save-bookmark") {
    return { ...operation, destination: { ...operation.destination } };
  }
  if (operation.type === "move-bookmark") {
    return { ...operation, destination: { ...operation.destination } };
  }
  if (operation.type === "reorder-bookmark") {
    return { ...operation, scope: { ...operation.scope } };
  }
  return { ...operation };
}

async function readNativeSnapshot(input: {
  adapter: NativeBookmarkWriteApi;
  projectTree: NativeBookmarkTreeProjector;
}): Promise<SnapshotReadResult> {
  try {
    return {
      status: "available",
      snapshot: input.projectTree(await input.adapter.getTree())
    };
  } catch (error) {
    return {
      status: "unavailable",
      code: "native-read-failed",
      diagnostic: formatError(error)
    };
  }
}

async function executeOperation(
  input: {
    adapter: NativeBookmarkWriteApi;
    projectTree: NativeBookmarkTreeProjector;
  },
  operation: BackgroundBookmarkOperation
): Promise<WriteThroughOutcome> {
  const tracked = createTrackedOperationAdapter(input.adapter);
  let result:
    | NativeBookmarkMutationResult
    | NativeCategoryFolderMutationResult
    | NativeBookmarkSaveResult
    | NativeBookmarkDeleteBatchResult;
  try {
    if (operation.type === "save-bookmark") {
      result = await executeNativeBookmarkSave(tracked.adapter, input.projectTree, operation);
    } else if (operation.type === "delete-bookmarks") {
      result = await executeNativeBookmarkDeleteBatch(tracked.adapter, input.projectTree, operation);
    } else if (
      operation.type === "move-bookmarks"
      || operation.type === "apply-classification-preview-compatibility"
    ) {
      return await executeMoveBatch(
        { adapter: tracked.adapter, projectTree: input.projectTree },
        operation
      );
    } else if (operation.type === "apply-import-preview-compatibility") {
      return await executeImportCompatibility(
        { adapter: tracked.adapter, projectTree: input.projectTree },
        operation
      );
    } else {
      result = isBookmarkMutation(operation)
        ? await executeNativeTreeMutation(tracked.adapter, input.projectTree, operation)
        : await executeNativeTreeMutation(tracked.adapter, input.projectTree, operation);
    }
  } catch (error) {
    if (error instanceof BookmarkMutationRejectedError) {
      return {
        status: "rejected",
        code: error.result.code,
        report: {
          operation: error.result.operation,
          items: [
            {
              inputIndex: 0,
              status: "rejected",
              code: error.result.code,
              nativeId: operationNativeId(operation)
            }
          ]
        },
        snapshot: error.tree
      };
    }
    if (error instanceof CategoryFolderMutationRejectedError) {
      return {
        status: "rejected",
        code: error.result.code,
        report: {
          operation: error.result.operation,
          items: [
            {
              inputIndex: 0,
              status: "rejected",
              code: error.result.code,
              nativeId: operationNativeId(operation)
            }
          ]
        },
        snapshot: error.tree
      };
    }
    if (error instanceof BookmarkSaveRejectedError) {
      return {
        status: "rejected",
        code: error.result.code,
        report: {
          operation: error.result.operation,
          items: [
            {
              inputIndex: 0,
              status: "rejected",
              code: error.result.code
            }
          ]
        },
        snapshot: error.tree
      };
    }
    if (tracked.state.effectAttempts > 0 && tracked.state.lastAttempt === "effect") {
      const refreshed = await readNativeSnapshot(input);
      if (refreshed.status === "unavailable") {
        return {
          status: "indeterminate",
          code: "final-snapshot-unavailable",
          report: {
            operation: operation.type,
            items: operationInputs(operation).map((item) => ({
              ...item,
              status: "indeterminate",
              code: "native-outcome-unknown",
              diagnostic: `${formatError(error)}; ${refreshed.diagnostic}`
            }))
          }
        };
      }
      if (operation.type === "delete-category-folder") {
        return categoryFolderDeleteEffectFailureOutcome(
          operation,
          error,
          refreshed.snapshot
        );
      }
      return {
        status: "partial",
        report: {
          operation: operation.type,
          items: operationInputs(operation).map((item) => ({
            ...item,
            status: "failed",
            code: nativeEffectFailureCode(operation),
            diagnostic: formatError(error)
          }))
        },
        snapshot: refreshed.snapshot
      };
    }
    if (tracked.state.effectAttempts > 0 && tracked.state.lastAttempt === "read") {
      return {
        status: "indeterminate",
        code: "final-snapshot-unavailable",
        report: {
          operation: operation.type,
          items: operationInputs(operation).map((item) => ({
            ...item,
            status: "indeterminate",
            code: "native-outcome-unknown",
            diagnostic: formatError(error)
          }))
        }
      };
    }
    if (tracked.state.effectAttempts === 0 && tracked.state.lastAttempt === "read") {
      return {
        status: "rejected",
        code: "plan-snapshot-unavailable",
        report: {
          operation: operation.type,
          items: operationInputs(operation).map((item) => ({
            ...item,
            status: "not-attempted",
            code: "plan-snapshot-unavailable",
            diagnostic: formatError(error)
          }))
        }
      };
    }
    throw error;
  }
  if (operation.type === "save-bookmark") {
    return saveBookmarkOutcome(operation, result as NativeBookmarkSaveResult);
  }
  if (operation.type === "delete-bookmarks") {
    return bookmarkDeleteBatchOutcome(result as NativeBookmarkDeleteBatchResult);
  }
  if (!isBookmarkMutation(operation)) {
    return categoryFolderOutcome(operation, result as NativeCategoryFolderMutationResult);
  }
  return bookmarkOutcome(result as NativeBookmarkMutationResult);
}

async function executeMoveBatch(
  input: {
    adapter: NativeBookmarkWriteApi;
    projectTree: NativeBookmarkTreeProjector;
  },
  operation: MoveBookmarksOperation | ClassificationCompatibilityOperation
): Promise<WriteThroughOutcome> {
  const execution = await beginCompatibilityExecution(input);
  const items: OperationItemResult[] = [];
  const uncategorized: SharedUncategorizedResolution = {};
  let manualBatchStopped = false;

  for (const [inputIndex, item] of operation.items.entries()) {
    if (operation.type === "move-bookmarks" && manualBatchStopped) {
      items.push({
        inputIndex,
        status: "not-attempted",
        code: "batch-stopped",
        nativeId: item.bookmarkId,
        diagnostic: "A previous manual batch item did not apply"
      });
      continue;
    }

    const rejection = compatibilityMoveRejection(execution, item);
    if (rejection) {
      items.push({
        inputIndex,
        status: "rejected",
        code: rejection,
        nativeId: item.bookmarkId
      });
      manualBatchStopped = operation.type === "move-bookmarks";
      continue;
    }

    const destination = await resolveCompatibilityDestination(
      input.adapter,
      execution,
      item.destination,
      uncategorized
    );
    if (destination.status === "unavailable") {
      items.push({
        inputIndex,
        ...destination.result,
        nativeId: item.bookmarkId
      });
      manualBatchStopped = operation.type === "move-bookmarks";
      continue;
    }

    const resultItem = await executeCompatibilityMove(
      input.adapter,
      execution,
      inputIndex,
      item.bookmarkId,
      destination.destination.folderId
    );
    items.push(resultItem);
    manualBatchStopped = operation.type === "move-bookmarks"
      && resultItem.status !== "applied"
      && resultItem.status !== "unchanged";
  }

  return finalizeCompatibilityExecution(input, execution, operation, items);
}

async function executeImportCompatibility(
  input: {
    adapter: NativeBookmarkWriteApi;
    projectTree: NativeBookmarkTreeProjector;
  },
  operation: ImportCompatibilityOperation
): Promise<WriteThroughOutcome> {
  const execution = await beginCompatibilityExecution(input);
  const items: OperationItemResult[] = [];
  const uncategorized: SharedUncategorizedResolution = {};

  for (const [inputIndex, item] of operation.items.entries()) {
    if (
      item.destination.type === "uncategorized"
      && uncategorized.value?.status === "unavailable"
    ) {
      items.push({
        inputIndex,
        status: "not-attempted",
        code: "uncategorized-folder-unavailable",
        diagnostic: uncategorized.value.diagnostic
      });
      continue;
    }

    items.push(await executeCompatibilitySave(
      input.adapter,
      execution,
      uncategorized,
      inputIndex,
      item
    ));
  }

  return finalizeCompatibilityExecution(input, execution, operation, items);
}

type CompatibilityExecution = Readonly<{
  initialSnapshot: PlatformTreeProjection;
  canonical: CanonicalTree;
  state: CompatibilityExecutionState;
}>;

type CompatibilityExecutionState = {
  effectAttempts: number;
  // These indexes contain only confirmed step outputs; the initial Snapshot remains immutable.
  appliedParentByBookmarkId: ReadonlyMap<string, string>;
  createdBookmarkByIdentity: ReadonlyMap<string, string>;
};

type SharedUncategorizedResolution = {
  value?:
    | Readonly<{ status: "available"; folderId: string }>
    | Readonly<{ status: "unavailable"; diagnostic: string }>;
};

type CompatibilityDestinationFailure =
  | Readonly<{
      status: "rejected";
      code: OperationRejectedCode;
      diagnostic?: string;
    }>
  | Readonly<{
      status: "failed";
      code: OperationFailedCode;
      diagnostic: string;
    }>
  | Readonly<{
      status: "not-attempted";
      code: "uncategorized-folder-unavailable";
      diagnostic: string;
    }>;

type CompatibilityDestinationResult =
  | Readonly<{
      status: "available";
      destination: Extract<BookmarkSaveDestination, { type: "category-folder" }>;
    }>
  | Readonly<{
      status: "unavailable";
      result: CompatibilityDestinationFailure;
    }>;

async function beginCompatibilityExecution(input: {
  adapter: NativeBookmarkWriteApi;
  projectTree: NativeBookmarkTreeProjector;
}): Promise<CompatibilityExecution> {
  const initialSnapshot = input.projectTree(await input.adapter.getTree());
  return {
    initialSnapshot,
    canonical: projectCanonicalTree(initialSnapshot),
    state: {
      effectAttempts: 0,
      appliedParentByBookmarkId: new Map(),
      createdBookmarkByIdentity: new Map()
    }
  };
}

async function resolveCompatibilityDestination(
  adapter: NativeBookmarkWriteApi,
  execution: CompatibilityExecution,
  destination: BookmarkSaveDestination,
  shared: SharedUncategorizedResolution
): Promise<CompatibilityDestinationResult> {
  if (destination.type !== "uncategorized") {
    return { status: "available", destination };
  }
  if (shared.value?.status === "available") {
    return {
      status: "available",
      destination: { type: "category-folder", folderId: shared.value.folderId }
    };
  }
  if (shared.value?.status === "unavailable") {
    return {
      status: "unavailable",
      result: {
        status: "not-attempted",
        code: "uncategorized-folder-unavailable",
        diagnostic: shared.value.diagnostic
      }
    };
  }

  const planning = execution.canonical.planCategoryFolderMutation({
    type: "create-category-folder",
    title: "\u672a\u5206\u7c7b"
  });
  if (planning.status === "rejected") {
    shared.value = { status: "unavailable", diagnostic: planning.code };
    return {
      status: "unavailable",
      result: { status: "rejected", code: planning.code }
    };
  }
  if (planning.status === "no-op") {
    shared.value = { status: "available", folderId: planning.folderId };
    return {
      status: "available",
      destination: { type: "category-folder", folderId: planning.folderId }
    };
  }

  const step = requirePlannedFolderCreateStep(planning.plan.steps);
  try {
    execution.state.effectAttempts += 1;
    const folder = await adapter.create({
      parentId: requireNativeParentId(step.parent),
      title: step.title
    });
    shared.value = { status: "available", folderId: folder.id };
    return {
      status: "available",
      destination: { type: "category-folder", folderId: folder.id }
    };
  } catch (error) {
    const diagnostic = formatError(error);
    shared.value = { status: "unavailable", diagnostic };
    return {
      status: "unavailable",
      result: { status: "failed", code: "native-create-failed", diagnostic }
    };
  }
}

async function finalizeCompatibilityExecution(
  input: {
    adapter: NativeBookmarkWriteApi;
    projectTree: NativeBookmarkTreeProjector;
  },
  execution: CompatibilityExecution,
  operation:
    | MoveBookmarksOperation
    | ClassificationCompatibilityOperation
    | ImportCompatibilityOperation,
  items: readonly OperationItemResult[]
): Promise<WriteThroughOutcome> {
  if (execution.state.effectAttempts === 0) {
    return compatibilityOutcome(operation.type, items, execution.initialSnapshot);
  }

  const refreshed = await readNativeSnapshot(input);
  if (refreshed.status === "unavailable") {
    return {
      status: "indeterminate",
      code: "final-snapshot-unavailable",
      report: {
        operation: operation.type,
        items: items.map((item) => ({
          inputIndex: item.inputIndex,
          status: "indeterminate",
          code: "native-outcome-unknown",
          ...(item.nativeId ? { nativeId: item.nativeId } : {}),
          diagnostic: item.diagnostic
            ? `${item.diagnostic}; ${refreshed.diagnostic}`
            : refreshed.diagnostic
        }))
      }
    };
  }
  return compatibilityOutcome(operation.type, items, refreshed.snapshot);
}

function compatibilityMoveRejection(
  execution: CompatibilityExecution,
  item: MoveBookmarksOperation["items"][number] | ClassificationCompatibilityOperation["items"][number]
): OperationRejectedCode | undefined {
  if (item.destination.type === "uncategorized") {
    const source = execution.canonical.node(item.bookmarkId);
    if (!source) return "bookmark-not-found";
    return source.kind === "bookmark" ? undefined : "source-not-bookmark";
  }
  const planning = execution.canonical.planBookmarkMutation({
    type: "move-bookmark",
    bookmarkId: item.bookmarkId,
    destination: item.destination
  });
  return planning.status === "rejected" ? planning.code : undefined;
}

async function executeCompatibilityMove(
  adapter: NativeBookmarkWriteApi,
  execution: CompatibilityExecution,
  inputIndex: number,
  bookmarkId: string,
  parentId: string
): Promise<OperationItemResult> {
  const source = execution.canonical.node(bookmarkId);
  const currentParentId = execution.state.appliedParentByBookmarkId.get(bookmarkId)
    ?? source?.parentId;
  if (currentParentId === parentId) {
    return {
      inputIndex,
      status: "unchanged",
      code: "bookmark-unchanged",
      nativeId: bookmarkId
    };
  }

  execution.state.effectAttempts += 1;
  try {
    await adapter.move(bookmarkId, { parentId });
    execution.state.appliedParentByBookmarkId = new Map([
      ...execution.state.appliedParentByBookmarkId,
      [bookmarkId, parentId]
    ]);
    return {
      inputIndex,
      status: "applied",
      code: "bookmark-moved",
      nativeId: bookmarkId
    };
  } catch (error) {
    return {
      inputIndex,
      status: "failed",
      code: "native-move-failed",
      nativeId: bookmarkId,
      diagnostic: formatError(error)
    };
  }
}

async function executeCompatibilitySave(
  adapter: NativeBookmarkWriteApi,
  execution: CompatibilityExecution,
  uncategorized: SharedUncategorizedResolution,
  inputIndex: number,
  item: ImportCompatibilityOperation["items"][number]
): Promise<OperationItemResult> {
  const planning = execution.canonical.planBookmarkSave({
    type: "save-bookmark",
    title: item.title,
    url: item.url,
    destination: item.destination
  });
  if (planning.status === "rejected") {
    return { inputIndex, status: "rejected", code: planning.code };
  }
  if (planning.status === "no-op") {
    return {
      inputIndex,
      status: "unchanged",
      code: "bookmark-duplicate",
      nativeId: planning.bookmarkId
    };
  }

  const step = requirePlannedBookmarkCreateStep(planning.plan.steps);
  const identity = canonicalBookmarkUrl(step.url) ?? step.url;
  const createdBookmarkId = execution.state.createdBookmarkByIdentity.get(identity);
  if (createdBookmarkId) {
    return {
      inputIndex,
      status: "unchanged",
      code: "bookmark-duplicate",
      nativeId: createdBookmarkId
    };
  }

  let parentId: string;
  if (step.parent.type === "native-id") {
    parentId = step.parent.id;
  } else {
    const destination = await resolveCompatibilityDestination(
      adapter,
      execution,
      item.destination,
      uncategorized
    );
    if (destination.status === "unavailable") {
      return { inputIndex, ...destination.result };
    }
    parentId = destination.destination.folderId;
  }

  execution.state.effectAttempts += 1;
  try {
    const created = await adapter.create({
      parentId,
      title: step.title,
      url: step.url
    });
    execution.state.createdBookmarkByIdentity = new Map([
      ...execution.state.createdBookmarkByIdentity,
      [identity, created.id]
    ]);
    return {
      inputIndex,
      status: "applied",
      code: "bookmark-created",
      nativeId: created.id
    };
  } catch (error) {
    return {
      inputIndex,
      status: "failed",
      code: "native-create-failed",
      diagnostic: formatError(error)
    };
  }
}

function requirePlannedFolderCreateStep(
  steps: readonly CategoryFolderPlanStep[]
): Extract<CategoryFolderPlanStep, { type: "create-folder" }> {
  const step = steps.find(
    (candidate): candidate is Extract<CategoryFolderPlanStep, { type: "create-folder" }> =>
      candidate.type === "create-folder"
  );
  if (!step) throw new Error("Uncategorized Folder Plan is missing its create step");
  return step;
}

function requirePlannedBookmarkCreateStep(
  steps: readonly BookmarkSavePlanStep[]
): Extract<BookmarkSavePlanStep, { type: "create-bookmark" }> {
  const step = steps.find(
    (candidate): candidate is Extract<BookmarkSavePlanStep, { type: "create-bookmark" }> =>
      candidate.type === "create-bookmark"
  );
  if (!step) throw new Error("Bookmark Save Plan is missing its create step");
  return step;
}

function requireNativeParentId(reference: NativeTreePlanReference): string {
  if (reference.type !== "native-id") {
    throw new Error("Category Folder Plan parent is not a native id");
  }
  return reference.id;
}

function compatibilityOutcome(
  operation:
    | MoveBookmarksOperation["type"]
    | ClassificationCompatibilityOperation["type"]
    | ImportCompatibilityOperation["type"],
  items: readonly OperationItemResult[],
  snapshot: PlatformTreeProjection
): WriteThroughOutcome {
  if (items.length > 0 && items.every((item) => item.status === "rejected")) {
    return {
      status: "rejected",
      code: "all-items-rejected",
      report: { operation, items },
      snapshot
    };
  }
  if (
    operation === "move-bookmarks"
    && items.some((item) => item.code === "batch-stopped")
    && items.every((item) => item.status === "rejected" || item.status === "not-attempted")
  ) {
    return {
      status: "rejected",
      code: "batch-stopped",
      report: { operation, items },
      snapshot
    };
  }
  return {
    status: items.every((item) => item.status === "applied" || item.status === "unchanged")
      ? "completed"
      : "partial",
    report: { operation, items },
    snapshot
  };
}

function saveBookmarkOutcome(
  operation: SaveBookmarkOperation,
  result: NativeBookmarkSaveResult
): WriteThroughOutcome {
  return {
    status: "completed",
    report: {
      operation: operation.type,
      items: [bookmarkSaveItem(0, result)]
    },
    snapshot: result.tree
  };
}

function bookmarkOutcome(result: NativeBookmarkMutationResult): WriteThroughOutcome {
  const status = result.status === "failed" ? "partial" : "completed";
  return {
    status,
    report: {
      operation: result.operation,
      items: [bookmarkMutationItem(0, result)]
    },
    snapshot: result.tree
  };
}

function bookmarkDeleteBatchOutcome(result: NativeBookmarkDeleteBatchResult): WriteThroughOutcome {
  const items = result.items.map(bookmarkDeleteItem);
  if (items.length > 0 && items.every((item) => item.status === "rejected")) {
    return {
      status: "rejected",
      code: "all-items-rejected",
      report: { operation: result.operation, items },
      snapshot: result.tree
    };
  }
  if (
    items.some((item) => item.code === "batch-stopped")
    && items.every((item) => item.status === "rejected" || item.status === "not-attempted")
  ) {
    return {
      status: "rejected",
      code: "batch-stopped",
      report: { operation: result.operation, items },
      snapshot: result.tree
    };
  }
  return {
    status: result.status,
    report: {
      operation: result.operation,
      items
    },
    snapshot: result.tree
  };
}

function categoryFolderDeleteEffectFailureOutcome(
  operation: Extract<CategoryFolderMutationIntent, { type: "delete-category-folder" }>,
  error: unknown,
  snapshot: PlatformTreeProjection
): WriteThroughOutcome {
  const diagnostic = formatError(error);
  const title = projectCanonicalTree(snapshot).node(operation.folderId)?.title
    || "Untitled folder";
  return {
    status: "partial",
    report: {
      operation: operation.type,
      items: [
        {
          inputIndex: 0,
          status: "failed",
          code: "category-folder-delete-partial",
          nativeId: operation.folderId,
          diagnostic
        }
      ],
      details: {
        kind: "category-folder-delete",
        categoryId: operation.folderId,
        folderId: operation.folderId,
        steps: [
          {
            stepIndex: 0,
            role: "create-transfer-folder",
            status: "failed",
            code: "native-create-failed",
            nativeId: operation.folderId,
            title,
            diagnostic
          }
        ]
      }
    },
    snapshot
  };
}

function categoryFolderOutcome(
  operation: CategoryFolderMutationIntent,
  result: NativeCategoryFolderMutationResult
): WriteThroughOutcome {
  if (result.status === "partial") {
    return {
      status: "partial",
      report: {
        operation: operation.type,
        items: [
          {
            inputIndex: 0,
            status: "failed",
            code: "category-folder-delete-partial",
            nativeId: result.folderId,
            diagnostic: result.steps
              .flatMap((step) => step.status === "failed" ? [step.error] : [])
              .join("; ")
          }
        ],
        details: categoryFolderDeleteReportDetails(result)
      },
      snapshot: result.tree
    };
  }

  if (result.status === "deleted") {
    return {
      status: "completed",
      report: {
        operation: operation.type,
        items: [
          {
            inputIndex: 0,
            status: "applied",
            code: "category-folder-deleted",
            nativeId: result.folderId
          }
        ],
        details: categoryFolderDeleteReportDetails(result)
      },
      snapshot: result.tree
    };
  }

  if ("movedId" in result) {
    return {
      status: "completed",
      report: {
        operation: operation.type,
        items: [categoryFolderReorderItem(result)]
      },
      snapshot: result.tree
    };
  }
  if ("steps" in result) {
    throw new Error(`Unexpected Category Folder delete status: ${result.status}`);
  }

  return {
    status: "completed",
    report: {
      operation: operation.type,
      items: [categoryFolderLifecycleItem(result)]
    },
    snapshot: result.tree
  };
}

function bookmarkSaveItem(
  inputIndex: number,
  result: NativeBookmarkSaveResult
): OperationItemResult {
  return result.status === "created"
    ? {
        inputIndex,
        status: "applied",
        code: "bookmark-created",
        nativeId: result.bookmarkId
      }
    : {
        inputIndex,
        status: "unchanged",
        code: "bookmark-duplicate",
        nativeId: result.bookmarkId
      };
}

function bookmarkMutationItem(
  inputIndex: number,
  result: NativeBookmarkMutationResult
): OperationItemResult {
  if ("error" in result) {
    return {
      inputIndex,
      status: "failed",
      code: "native-move-failed",
      nativeId: result.bookmarkId,
      diagnostic: result.error
    };
  }
  if (result.status === "moved") {
    return {
      inputIndex,
      status: "applied",
      code: "bookmark-moved",
      nativeId: result.bookmarkId
    };
  }
  return {
    inputIndex,
    status: "unchanged",
    code: "bookmark-unchanged",
    nativeId: result.bookmarkId
  };
}

function bookmarkDeleteItem(item: NativeBookmarkDeleteBatchItemResult): OperationItemResult {
  if (item.status === "deleted") {
    return {
      inputIndex: item.inputIndex,
      status: "applied",
      code: "bookmark-deleted",
      nativeId: item.bookmarkId
    };
  }
  if (item.status === "rejected") {
    return {
      inputIndex: item.inputIndex,
      status: "rejected",
      code: item.code,
      nativeId: item.bookmarkId
    };
  }
  if (item.status === "not-attempted") {
    return {
      inputIndex: item.inputIndex,
      status: "not-attempted",
      code: item.code,
      nativeId: item.bookmarkId,
      diagnostic: "A previous delete batch item did not apply"
    };
  }
  return {
    inputIndex: item.inputIndex,
    status: "failed",
    code: "native-remove-failed",
    nativeId: item.bookmarkId,
    diagnostic: item.error
  };
}

function categoryFolderReorderItem(
  result: Extract<NativeCategoryFolderMutationResult, { movedId: string }>
): OperationItemResult {
  return result.status === "moved"
    ? {
        inputIndex: 0,
        status: "applied",
        code: "category-folder-reordered",
        nativeId: result.movedId
      }
    : {
        inputIndex: 0,
        status: "unchanged",
        code: "category-folder-order-unchanged",
        nativeId: result.movedId
      };
}

function categoryFolderLifecycleItem(
  result: Extract<NativeCategoryFolderMutationResult, { categoryId: string }>
): OperationItemResult {
  if (result.status === "created") {
    return {
      inputIndex: 0,
      status: "applied",
      code: "category-folder-created",
      nativeId: result.folderId
    };
  }
  if (result.status === "renamed") {
    return {
      inputIndex: 0,
      status: "applied",
      code: "category-folder-renamed",
      nativeId: result.folderId
    };
  }
  return result.status === "reused"
    ? {
        inputIndex: 0,
        status: "unchanged",
        code: "category-folder-reused",
        nativeId: result.folderId
      }
    : {
        inputIndex: 0,
        status: "unchanged",
        code: "category-folder-unchanged",
        nativeId: result.folderId
      };
}

function categoryFolderDeleteReportDetails(
  result: Extract<NativeCategoryFolderMutationResult, { steps: readonly NativeCategoryFolderDeleteStepResult[] }>
): CategoryFolderDeleteReportDetails {
  return {
    kind: "category-folder-delete",
    ...(result.categoryId ? { categoryId: result.categoryId } : {}),
    folderId: result.folderId,
    ...(result.transferFolderId ? { transferFolderId: result.transferFolderId } : {}),
    steps: result.steps.map(categoryFolderDeleteReportStep)
  };
}

function categoryFolderDeleteReportStep(
  step: NativeCategoryFolderDeleteStepResult
): CategoryFolderDeleteReportStep {
  if (step.status === "applied") {
    return step.role === "transfer-bookmark"
      ? { ...step, code: "bookmark-moved" }
      : { ...step, code: "category-folder-deleted" };
  }
  if (step.status === "failed") {
    return {
      stepIndex: step.stepIndex,
      role: step.role,
      status: step.status,
      code: step.role === "transfer-bookmark"
        ? "native-move-failed"
        : "native-remove-failed",
      nativeId: step.nativeId,
      title: step.title,
      diagnostic: step.error
    };
  }
  return {
    ...step,
    diagnostic: "A required transfer step did not apply"
  };
}

function isBookmarkMutation(
  operation: BackgroundBookmarkOperation
): operation is BookmarkMutationIntent {
  return operation.type === "move-bookmark" || operation.type === "reorder-bookmark";
}

function operationNativeId(operation: BackgroundBookmarkOperation): string | undefined {
  if (operation.type === "save-bookmark") return undefined;
  if (operation.type === "delete-bookmarks") return undefined;
  if (operation.type === "move-bookmark") return operation.bookmarkId;
  if (operation.type === "reorder-bookmark") return operation.sourceBookmarkId;
  if (operation.type === "rename-category-folder" || operation.type === "delete-category-folder") {
    return operation.folderId;
  }
  if (operation.type === "reorder-category-folder") return operation.sourceFolderId;
  return undefined;
}

function operationInputs(
  operation: BackgroundBookmarkOperation
): readonly Readonly<{ inputIndex: number; nativeId?: string }>[] {
  if (operation.type === "delete-bookmarks") {
    return operation.bookmarkIds.map((nativeId, inputIndex) => ({ inputIndex, nativeId }));
  }
  if (operation.type === "apply-classification-preview-compatibility") {
    return operation.items.map((item, inputIndex) => ({
      inputIndex,
      nativeId: item.bookmarkId
    }));
  }
  if (operation.type === "move-bookmarks") {
    return operation.items.map((item, inputIndex) => ({
      inputIndex,
      nativeId: item.bookmarkId
    }));
  }
  if (operation.type === "apply-import-preview-compatibility") {
    return operation.items.map((_, inputIndex) => ({ inputIndex }));
  }
  const nativeId = operationNativeId(operation);
  return [{ inputIndex: 0, ...(nativeId ? { nativeId } : {}) }];
}

function nativeEffectFailureCode(operation: BackgroundBookmarkOperation): OperationFailedCode {
  if (operation.type === "save-bookmark" || operation.type === "create-category-folder") {
    return "native-create-failed";
  }
  if (operation.type === "rename-category-folder") return "native-update-failed";
  if (operation.type === "delete-bookmarks") return "native-remove-failed";
  if (
    operation.type === "move-bookmarks"
    || operation.type === "apply-classification-preview-compatibility"
  ) {
    return "native-move-failed";
  }
  if (operation.type === "apply-import-preview-compatibility") {
    return "native-create-failed";
  }
  if (
    operation.type === "move-bookmark"
    || operation.type === "reorder-bookmark"
    || operation.type === "reorder-category-folder"
  ) {
    return "native-move-failed";
  }
  return "native-effect-failed";
}

function createTrackedOperationAdapter(adapter: NativeBookmarkWriteApi): {
  adapter: NativeBookmarkWriteApi;
  state: { effectAttempts: number; lastAttempt?: "read" | "effect" };
} {
  const state: { effectAttempts: number; lastAttempt?: "read" | "effect" } = {
    effectAttempts: 0
  };
  return {
    state,
    adapter: {
      getTree: () => {
        state.lastAttempt = "read";
        return adapter.getTree();
      },
      create: (value) => {
        state.lastAttempt = "effect";
        state.effectAttempts += 1;
        return adapter.create(value);
      },
      update: (id, changes) => {
        state.lastAttempt = "effect";
        state.effectAttempts += 1;
        return adapter.update(id, changes);
      },
      move: (id, destination) => {
        state.lastAttempt = "effect";
        state.effectAttempts += 1;
        return adapter.move(id, destination);
      },
      remove: (id) => {
        state.lastAttempt = "effect";
        state.effectAttempts += 1;
        return adapter.remove(id);
      }
    }
  };
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown native bookmark error";
}
