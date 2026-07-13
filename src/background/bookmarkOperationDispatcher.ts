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
  executePlannedNativeBookmarkSave,
  executePlannedNativeTreeMutation,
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
import {
  createBookmarkReorderRecoveryDraft,
  createBookmarkMoveRecoveryDraft,
  createBookmarkSaveRecoveryDraft,
  createCategoryFolderCreateRecoveryDraft,
  createCategoryFolderRenameRecoveryDraft,
  createCategoryFolderReorderRecoveryDraft
} from "../bookmarks/bookmarkRecoveryPlanning";
import {
  planDirectUndo,
  type DirectUndoConcreteEffect
} from "../bookmarks/bookmarkDirectUndo";
import type {
  RecoveryRecord,
  RecoveryRecordDraft,
  RecoveryRepository,
  RecoverySettleState
} from "../recovery/recoveryRepository";
import {
  createProtectedNativeBookmarkAdapter,
  type ProtectedNativeEffect
} from "./protectedNativeBookmarkAdapter";
import {
  RecoveryAfterEffectCheckpointError,
  RecoveryBeforeEffectCheckpointError
} from "../recovery/recoveryCheckpointErrors";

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

export type DirectUndoOperation = Readonly<{
  type: "direct-undo";
  recoveryId: string;
}>;

export type BackgroundBookmarkOperation =
  | BookmarkMutationIntent
  | CategoryFolderMutationIntent
  | SaveBookmarkOperation
  | BookmarkDeleteBatchIntent
  | MoveBookmarksOperation
  | ClassificationCompatibilityOperation
  | ImportCompatibilityOperation
  | DirectUndoOperation;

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
  | Extract<BookmarkDeleteBatchPlanItem, { status: "rejected" }>["code"]
  | "direct-undo-unavailable"
  | "direct-undo-drifted";

export type OperationOutcomeRejectedCode =
  | OperationRejectedCode
  | "all-items-rejected"
  | "batch-stopped"
  | "backup-unavailable";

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
        | "backup-unavailable"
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

export type RecoveryOutcomeMetadata = Readonly<{
  recordId: string;
  directUndo?: Readonly<{
    type: "direct-undo";
    recoveryId: string;
  }>;
}>;

type WriteThroughOutcomeBase =
  | SnapshotWriteThroughOutcome
  // The operation is safely rejected before planning, but no current Snapshot exists to return.
  | Readonly<{
      status: "rejected";
      code: "plan-snapshot-unavailable";
      report: OperationReport;
    }>
  | Readonly<{
      status: "rejected";
      code: "backup-unavailable";
      report: OperationReport;
    }>
  | Readonly<{
      status: "rejected";
      code: "direct-undo-unavailable" | "direct-undo-drifted";
      report: OperationReport;
    }>
  | Readonly<{
      status: "indeterminate";
      code: "final-snapshot-unavailable" | "recovery-checkpoint-unavailable";
      report: OperationReport;
    }>;

export type WriteThroughOutcome = WriteThroughOutcomeBase & Readonly<{
  recovery?: RecoveryOutcomeMetadata;
}>;

export type SnapshotReadResult =
  | Readonly<{ status: "available"; snapshot: PlatformTreeProjection }>
  | Readonly<{ status: "unavailable"; code: "native-read-failed"; diagnostic: string }>;

export type BookmarkOperationDispatcher = Readonly<{
  dispatch(operation: BackgroundBookmarkOperation): Promise<WriteThroughOutcome>;
  readSnapshot(): Promise<SnapshotReadResult>;
}>;

type BookmarkOperationDispatcherInput = Readonly<{
  adapter: NativeBookmarkWriteApi;
  projectTree: NativeBookmarkTreeProjector;
  recovery?: Readonly<{
    repository: RecoveryRepository;
    nextId(): string;
  }>;
}>;

export function createBookmarkOperationDispatcher(
  input: BookmarkOperationDispatcherInput
): BookmarkOperationDispatcher {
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
  let recoveryWriteBlocked = false;

  const drain = async () => {
    if (active) return;
    active = true;
    try {
      while (writes.length > 0 || reads.length > 0) {
        const write = writes.shift();
        if (write) {
          if (recoveryWriteBlocked) {
            write.resolve(backupUnavailableWithoutSnapshotOutcome(
              write.operation,
              "A prior native effect has an unavailable Recovery checkpoint"
            ));
            continue;
          }
          try {
            const outcome = await executeOperation(input, write.operation);
            if (
              outcome.status === "indeterminate"
              && outcome.code === "recovery-checkpoint-unavailable"
            ) {
              recoveryWriteBlocked = true;
            }
            write.resolve(outcome);
          } catch (error) {
            write.reject(error);
          }
          continue;
        }

        const read = reads.shift();
        if (read) {
          const result = await readNativeSnapshot(input);
          if (result.status === "available") recoveryWriteBlocked = false;
          read.resolve(result);
        }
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
  input: BookmarkOperationDispatcherInput,
  operation: BackgroundBookmarkOperation
): Promise<WriteThroughOutcome> {
  if (operation.type === "direct-undo") {
    return executeDirectUndo(input, operation);
  }
  const tracked = createTrackedOperationAdapter(input.adapter);
  let activeRecovery: Readonly<{
    repository: RecoveryRepository;
    recordId: string;
    planningTree: PlatformTreeProjection;
    record(): RecoveryRecord;
  }> | undefined;
  let result:
    | NativeBookmarkMutationResult
    | NativeCategoryFolderMutationResult
    | NativeBookmarkSaveResult
    | NativeBookmarkDeleteBatchResult;
  try {
    if (
      (operation.type === "move-bookmark" || operation.type === "reorder-bookmark")
      && input.recovery
    ) {
      const planningTree = input.projectTree(await tracked.adapter.getTree());
      const canonical = projectCanonicalTree(planningTree);
      const planning = canonical.planBookmarkMutation(operation);
      if (planning.status !== "planned") {
        result = await executePlannedNativeTreeMutation(
          tracked.adapter,
          input.projectTree,
          planningTree,
          planning
        );
      } else {
        const recoveryId = input.recovery.nextId();
        const prepared = operation.type === "move-bookmark"
          ? createBookmarkMoveRecoveryDraft({
              id: recoveryId,
              canonical,
              plan: planning.plan
            })
          : createBookmarkReorderRecoveryDraft({
              id: recoveryId,
              canonical,
              plan: planning.plan
            });
        const protectedPlan = await beginProtectedPlan({
          recovery: input.recovery,
          native: tracked.adapter,
          planningTree,
          draft: prepared.draft,
          effects: prepared.effects
        });
        if (protectedPlan.status === "unavailable") {
          return backupUnavailableOutcome(operation, planningTree, protectedPlan.diagnostic);
        }
        activeRecovery = protectedPlan.activeRecovery;
        result = await executePlannedNativeTreeMutation(
          protectedPlan.adapter,
          input.projectTree,
          planningTree,
          planning
        );
      }
    } else if (
      (
        operation.type === "create-category-folder"
        || operation.type === "rename-category-folder"
        || operation.type === "reorder-category-folder"
      )
      && input.recovery
    ) {
      const planningTree = input.projectTree(await tracked.adapter.getTree());
      const canonical = projectCanonicalTree(planningTree);
      const planning = canonical.planCategoryFolderMutation(operation);
      if (planning.status !== "planned") {
        result = await executePlannedNativeTreeMutation(
          tracked.adapter,
          input.projectTree,
          planningTree,
          planning
        );
      } else {
        const recoveryId = input.recovery.nextId();
        const prepared = operation.type === "create-category-folder"
          ? createCategoryFolderCreateRecoveryDraft({
              id: recoveryId,
              canonical,
              plan: planning.plan
            })
          : operation.type === "rename-category-folder"
            ? createCategoryFolderRenameRecoveryDraft({
                id: recoveryId,
                canonical,
                plan: planning.plan
              })
            : createCategoryFolderReorderRecoveryDraft({
                id: recoveryId,
                canonical,
                plan: planning.plan
              });
        const protectedPlan = await beginProtectedPlan({
          recovery: input.recovery,
          native: tracked.adapter,
          planningTree,
          draft: prepared.draft,
          effects: prepared.effects
        });
        if (protectedPlan.status === "unavailable") {
          return backupUnavailableOutcome(operation, planningTree, protectedPlan.diagnostic);
        }
        activeRecovery = protectedPlan.activeRecovery;
        result = await executePlannedNativeTreeMutation(
          protectedPlan.adapter,
          input.projectTree,
          planningTree,
          planning
        );
      }
    } else if (operation.type === "save-bookmark" && input.recovery) {
      const planningTree = input.projectTree(await tracked.adapter.getTree());
      const canonical = projectCanonicalTree(planningTree);
      const planning = canonical.planBookmarkSave(operation);
      if (planning.status !== "planned") {
        result = await executePlannedNativeBookmarkSave(
          tracked.adapter,
          input.projectTree,
          planningTree,
          planning
        );
      } else {
        const prepared = createBookmarkSaveRecoveryDraft({
          id: input.recovery.nextId(),
          canonical,
          plan: planning.plan
        });
        const protectedPlan = await beginProtectedPlan({
          recovery: input.recovery,
          native: tracked.adapter,
          planningTree,
          draft: prepared.draft,
          effects: prepared.effects
        });
        if (protectedPlan.status === "unavailable") {
          return backupUnavailableOutcome(operation, planningTree, protectedPlan.diagnostic);
        }
        activeRecovery = protectedPlan.activeRecovery;
        result = await executePlannedNativeBookmarkSave(
          protectedPlan.adapter,
          input.projectTree,
          planningTree,
          planning
        );
      }
    } else if (operation.type === "save-bookmark") {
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
    if (error instanceof RecoveryBeforeEffectCheckpointError && activeRecovery) {
      return recoveryBeforeEffectUnavailableOutcome(
        input,
        operation,
        activeRecovery,
        error.message
      );
    }
    if (error instanceof RecoveryAfterEffectCheckpointError && activeRecovery) {
      return recoveryCheckpointIndeterminateOutcome(operation, error.message, activeRecovery.recordId);
    }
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
        const unavailableOutcome: WriteThroughOutcome = {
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
        return activeRecovery
          ? finalizeProtectedOutcome(operation, activeRecovery, unavailableOutcome, false)
          : unavailableOutcome;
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
      const unavailableOutcome: WriteThroughOutcome = {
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
      return activeRecovery
        ? finalizeProtectedOutcome(operation, activeRecovery, unavailableOutcome, false)
        : unavailableOutcome;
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
  if (operation.type === "delete-bookmarks") {
    return bookmarkDeleteBatchOutcome(result as NativeBookmarkDeleteBatchResult);
  }
  const outcome = operation.type === "save-bookmark"
    ? saveBookmarkOutcome(operation, result as NativeBookmarkSaveResult)
    : !isBookmarkMutation(operation)
      ? categoryFolderOutcome(operation, result as NativeCategoryFolderMutationResult)
      : bookmarkOutcome(result as NativeBookmarkMutationResult);
  if (!activeRecovery) return outcome;
  return finalizeProtectedOutcome(operation, activeRecovery, outcome, true);
}

async function executeDirectUndo(
  input: BookmarkOperationDispatcherInput,
  operation: DirectUndoOperation
): Promise<WriteThroughOutcome> {
  if (!input.recovery) {
    return backupUnavailableWithoutSnapshotOutcome(
      operation,
      "The Recovery Repository is unavailable"
    );
  }

  const source = await input.recovery.repository.read(operation.recoveryId);
  if (source.status !== "available") {
    return directUndoRejectedOutcome(operation, "direct-undo-unavailable");
  }

  let planningTree: PlatformTreeProjection;
  try {
    planningTree = input.projectTree(await input.adapter.getTree());
  } catch (error) {
    return planSnapshotUnavailableOutcome(operation, formatError(error));
  }

  const planning = planDirectUndo(source.value, projectCanonicalTree(planningTree));
  if (planning.status === "rejected") {
    return directUndoRejectedOutcome(
      operation,
      planning.reason === "drifted" ? "direct-undo-drifted" : "direct-undo-unavailable",
      planningTree
    );
  }

  const protectedPlan = await beginProtectedPlan({
    recovery: input.recovery,
    native: input.adapter,
    planningTree,
    draft: {
      id: input.recovery.nextId(),
      operation: operation.type,
      preOperationFacts: source.value.expectedAfterState,
      plan: {
        operation: operation.type,
        sourceRecoveryId: source.value.id,
        effects: planning.effects
      },
      expectedAfterState: source.value.preOperationFacts,
      effectIds: planning.effects.map((effect) => effect.id),
      undoOf: source.value.id
    },
    effects: planning.effects.map((effect) => ({
      id: effect.id,
      kind: directUndoEffectKind(effect)
    }))
  });
  if (protectedPlan.status === "unavailable") {
    return backupUnavailableOutcome(operation, planningTree, protectedPlan.diagnostic);
  }

  const items: OperationItemResult[] = [];
  try {
    for (const [inputIndex, effect] of planning.effects.entries()) {
      items.push(await executeDirectUndoEffect(
        protectedPlan.adapter,
        projectCanonicalTree(planningTree),
        effect,
        inputIndex
      ));
    }
  } catch (error) {
    if (error instanceof RecoveryBeforeEffectCheckpointError) {
      return recoveryBeforeEffectUnavailableOutcome(
        input,
        operation,
        protectedPlan.activeRecovery,
        error.message
      );
    }
    if (error instanceof RecoveryAfterEffectCheckpointError) {
      return recoveryCheckpointIndeterminateOutcome(
        operation,
        error.message,
        protectedPlan.activeRecovery.recordId
      );
    }
    const refreshed = await readNativeSnapshot(input);
    const failedIndex = items.length;
    const failedEffect = planning.effects[failedIndex];
    if (refreshed.status === "unavailable") {
      return finalizeProtectedOutcome(
        operation,
        protectedPlan.activeRecovery,
        {
          status: "indeterminate",
          code: "final-snapshot-unavailable",
          report: {
            operation: operation.type,
            items: [
              ...items,
              ...(failedEffect
                ? [{
                    inputIndex: failedIndex,
                    status: "indeterminate" as const,
                    code: "native-outcome-unknown" as const,
                    nativeId: failedEffect.nodeId,
                    diagnostic: `${formatError(error)}; ${refreshed.diagnostic}`
                  }]
                : [])
            ]
          }
        },
        false
      );
    }
    const failedItems: OperationItemResult[] = [
      ...items,
      ...(failedEffect
        ? [{
            inputIndex: failedIndex,
            status: "failed" as const,
            code: directUndoFailureCode(failedEffect),
            nativeId: failedEffect.nodeId,
            diagnostic: formatError(error)
          }]
        : [])
    ];
    return finalizeProtectedOutcome(
      operation,
      protectedPlan.activeRecovery,
      {
        status: "partial",
        report: { operation: operation.type, items: failedItems },
        snapshot: refreshed.snapshot
      },
      false
    );
  }

  const refreshed = await readNativeSnapshot(input);
  if (refreshed.status === "unavailable") {
    return finalizeProtectedOutcome(
      operation,
      protectedPlan.activeRecovery,
      {
        status: "indeterminate",
        code: "final-snapshot-unavailable",
        report: {
          operation: operation.type,
          items: items.map((item) => ({
            inputIndex: item.inputIndex,
            status: "indeterminate" as const,
            code: "native-outcome-unknown" as const,
            ...(item.nativeId === undefined ? {} : { nativeId: item.nativeId }),
            diagnostic: refreshed.diagnostic
          }))
        }
      },
      false
    );
  }
  return finalizeProtectedOutcome(
    operation,
    protectedPlan.activeRecovery,
    {
      status: "completed",
      report: { operation: operation.type, items },
      snapshot: refreshed.snapshot
    },
    false
  );
}

async function executeDirectUndoEffect(
  adapter: NativeBookmarkWriteApi,
  canonical: CanonicalTree,
  effect: DirectUndoConcreteEffect,
  inputIndex: number
): Promise<OperationItemResult> {
  const node = canonical.node(effect.nodeId);
  if (effect.type === "move-node") {
    await adapter.move(effect.nodeId, {
      parentId: effect.parent.id,
      ...(effect.index === undefined ? {} : { index: effect.index })
    });
    return {
      inputIndex,
      status: "applied",
      code: node?.kind === "folder" ? "category-folder-reordered" : "bookmark-moved",
      nativeId: effect.nodeId
    };
  }
  if (effect.type === "update-node") {
    await adapter.update(effect.nodeId, { title: effect.title });
    return {
      inputIndex,
      status: "applied",
      code: "category-folder-renamed",
      nativeId: effect.nodeId
    };
  }
  await adapter.remove(effect.nodeId);
  return {
    inputIndex,
    status: "applied",
    code: node?.kind === "folder" ? "category-folder-deleted" : "bookmark-deleted",
    nativeId: effect.nodeId
  };
}

function directUndoEffectKind(
  effect: DirectUndoConcreteEffect
): ProtectedNativeEffect["kind"] {
  if (effect.type === "move-node") return "move";
  if (effect.type === "update-node") return "update";
  return "remove";
}

function directUndoFailureCode(effect: DirectUndoConcreteEffect): OperationFailedCode {
  if (effect.type === "move-node") return "native-move-failed";
  if (effect.type === "update-node") return "native-update-failed";
  return "native-remove-failed";
}

function directUndoRejectedOutcome(
  operation: DirectUndoOperation,
  code: "direct-undo-unavailable" | "direct-undo-drifted",
  snapshot?: PlatformTreeProjection
): WriteThroughOutcome {
  const outcome = {
    status: "rejected" as const,
    code,
    report: {
      operation: operation.type,
      items: [{ inputIndex: 0, status: "rejected" as const, code }]
    }
  };
  return snapshot === undefined ? outcome : { ...outcome, snapshot };
}

function planSnapshotUnavailableOutcome(
  operation: BackgroundBookmarkOperation,
  diagnostic: string
): WriteThroughOutcome {
  return {
    status: "rejected",
    code: "plan-snapshot-unavailable",
    report: {
      operation: operation.type,
      items: operationInputs(operation).map((item) => ({
        ...item,
        status: "not-attempted" as const,
        code: "plan-snapshot-unavailable" as const,
        diagnostic
      }))
    }
  };
}

async function finalizeProtectedOutcome(
  operation: BackgroundBookmarkOperation,
  activeRecovery: Readonly<{
    repository: RecoveryRepository;
    recordId: string;
    planningTree: PlatformTreeProjection;
    record(): RecoveryRecord;
  }>,
  outcome: WriteThroughOutcome,
  allowDirectUndo: boolean
): Promise<WriteThroughOutcome> {
  const settlementState = recoverySettlementState(activeRecovery.record(), outcome);
  const settled = await activeRecovery.repository.transition({
    type: "settle",
    recordId: activeRecovery.recordId,
    expectedRevision: activeRecovery.record().revision,
    state: settlementState,
    outcome: {
      status: outcome.status,
      items: outcome.report.items.map((item) => ({
        inputIndex: item.inputIndex,
        status: item.status,
        code: item.code,
        ...(item.nativeId === undefined ? {} : { nativeId: item.nativeId })
      }))
    }
  });
  if (settled.status !== "available") {
    return recoveryCheckpointIndeterminateOutcome(
      operation,
      `Recovery finalization is unavailable: ${settled.status}`,
      activeRecovery.recordId
    );
  }
  const directUndoAvailable = allowDirectUndo
    && settlementState === "completed"
    && outcome.status === "completed"
    && "snapshot" in outcome
    && planDirectUndo(settled.value, projectCanonicalTree(outcome.snapshot)).status === "planned";
  return {
    ...outcome,
    recovery: {
      recordId: settled.value.id,
      ...(directUndoAvailable
        ? {
            directUndo: {
              type: "direct-undo" as const,
              recoveryId: settled.value.id
            }
          }
        : {})
    }
  };
}

function recoverySettlementState(
  record: RecoveryRecord,
  outcome: WriteThroughOutcome
): RecoverySettleState {
  if (!("snapshot" in outcome)) return "indeterminate";
  const effectStates = record.effects.map((effect) => effect.state);
  if (effectStates.every((state) => state === "succeeded")) return "completed";
  if (effectStates.some((state) => state === "attempting")) return "indeterminate";
  if (effectStates.some((state) => state === "succeeded")) return "partial";
  if (effectStates.some((state) => state === "failed")) return "failed";
  return "indeterminate";
}

async function beginProtectedPlan(input: {
  recovery: NonNullable<BookmarkOperationDispatcherInput["recovery"]>;
  native: NativeBookmarkWriteApi;
  planningTree: PlatformTreeProjection;
  draft: RecoveryRecordDraft;
  effects: readonly ProtectedNativeEffect[];
}): Promise<
  | Readonly<{
      status: "protected";
      adapter: NativeBookmarkWriteApi;
      activeRecovery: Readonly<{
        repository: RecoveryRepository;
        recordId: string;
        planningTree: PlatformTreeProjection;
        record(): RecoveryRecord;
      }>;
    }>
  | Readonly<{ status: "unavailable"; diagnostic: string }>
> {
  const begun = await input.recovery.repository.begin(input.draft);
  if (begun.status !== "available") {
    return { status: "unavailable", diagnostic: begun.status };
  }
  const protectedNative = createProtectedNativeBookmarkAdapter({
    native: input.native,
    repository: input.recovery.repository,
    record: begun.value,
    effects: input.effects
  });
  return {
    status: "protected",
    adapter: protectedNative.adapter,
    activeRecovery: {
      repository: input.recovery.repository,
      recordId: begun.value.id,
      planningTree: input.planningTree,
      record: protectedNative.record
    }
  };
}

function backupUnavailableOutcome(
  operation: BackgroundBookmarkOperation,
  snapshot: PlatformTreeProjection,
  diagnostic: string
): WriteThroughOutcome {
  return {
    status: "rejected",
    code: "backup-unavailable",
    report: {
      operation: operation.type,
      items: operationInputs(operation).map((item) => ({
        ...item,
        status: "not-attempted" as const,
        code: "backup-unavailable" as const,
        diagnostic
      }))
    },
    snapshot
  };
}

function backupUnavailableWithoutSnapshotOutcome(
  operation: BackgroundBookmarkOperation,
  diagnostic: string
): WriteThroughOutcome {
  return {
    status: "rejected",
    code: "backup-unavailable",
    report: {
      operation: operation.type,
      items: operationInputs(operation).map((item) => ({
        ...item,
        status: "not-attempted" as const,
        code: "backup-unavailable" as const,
        diagnostic
      }))
    }
  };
}

async function recoveryBeforeEffectUnavailableOutcome(
  input: BookmarkOperationDispatcherInput,
  operation: BackgroundBookmarkOperation,
  activeRecovery: Readonly<{
    repository: RecoveryRepository;
    recordId: string;
    planningTree: PlatformTreeProjection;
    record(): RecoveryRecord;
  }>,
  diagnostic: string
): Promise<WriteThroughOutcome> {
  if (!activeRecovery.record().effects.some((effect) => effect.state === "succeeded")) {
    return backupUnavailableOutcome(operation, activeRecovery.planningTree, diagnostic);
  }

  const refreshed = await readNativeSnapshot(input);
  const report: OperationReport = {
    operation: operation.type,
    items: operationInputs(operation).map((item) => ({
      ...item,
      status: "not-attempted" as const,
      code: "backup-unavailable" as const,
      diagnostic
    }))
  };
  if (refreshed.status === "unavailable") {
    return finalizeProtectedOutcome(
      operation,
      activeRecovery,
      {
        status: "indeterminate",
        code: "final-snapshot-unavailable",
        report
      },
      false
    );
  }
  return finalizeProtectedOutcome(
    operation,
    activeRecovery,
    { status: "partial", report, snapshot: refreshed.snapshot },
    false
  );
}

function recoveryCheckpointIndeterminateOutcome(
  operation: BackgroundBookmarkOperation,
  diagnostic: string,
  recordId: string
): WriteThroughOutcome {
  return {
    status: "indeterminate",
    code: "recovery-checkpoint-unavailable",
    report: {
      operation: operation.type,
      items: operationInputs(operation).map((item) => ({
        ...item,
        status: "indeterminate" as const,
        code: "native-outcome-unknown" as const,
        diagnostic
      }))
    },
    recovery: { recordId }
  };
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
