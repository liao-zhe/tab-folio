import type { PlatformTreeProjection } from "../bookmarks/categoryHomeLocator";
import {
  projectCanonicalTree,
  type BookmarkDeleteBatchIntent,
  type BookmarkDeleteBatchPlan,
  type BookmarkDeleteBatchPlanItem,
  type BookmarkMutationIntent,
  type BookmarkMutationPlanningResult,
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
  executeBookmarkRestoreApplication,
  executePlannedNativeBookmarkSave,
  executePlannedNativeTreeMutation,
  type NativeBookmarkDeleteBatchItemResult,
  type NativeBookmarkMutationResult,
  type NativeBookmarkDeleteBatchResult,
  type NativeBookmarkSaveResult,
  type NativeCategoryFolderDeleteStepResult,
  type NativeCategoryFolderMutationResult
} from "./bookmarkOperationExecution";
import type {
  NativeBookmarkTreeProjector,
  NativeBookmarkWriteApi
} from "../bookmarks/nativeBookmarkAdapter";
import {
  createBookmarkDeleteRecoveryDraft,
  createBookmarkMoveBatchRecoveryDraft,
  createBookmarkReorderRecoveryDraft,
  createBookmarkMoveRecoveryDraft,
  createBookmarkSaveRecoveryDraft,
  createCategoryFolderCreateRecoveryDraft,
  createCategoryFolderDeleteRecoveryDraft,
  createCategoryFolderRenameRecoveryDraft,
  createCategoryFolderReorderRecoveryDraft,
  type BookmarkMoveBatchPlanItem,
  type BookmarkMoveBatchPlanStep,
  type BookmarkMoveBatchRecoveryPlan
} from "../bookmarks/bookmarkRecoveryPlanning";
import {
  createBookmarkImportRecoveryDraft,
  planBookmarkImportRecoveryBatch,
  type BookmarkImportRecoveryPlan,
  type BookmarkImportRecoveryPlanItem,
  type BookmarkImportRecoveryStep
} from "../bookmarks/bookmarkImportRecoveryPlanning";
import {
  isDirectUndoCandidate,
  planDirectUndo,
  type DirectUndoConcreteEffect
} from "../bookmarks/bookmarkDirectUndo";
import {
  planBookmarkRestore,
  type RestoreApplicationEffect,
  type RestoreEffectOutputBinding,
  type RestorePreview
} from "../bookmarks/bookmarkRestorePreview";
import { createBookmarkRestoreRecoveryDraft } from "../bookmarks/bookmarkRestoreRecoveryPlanning";
import type {
  RecoveryExportPrepareCommand,
  RecoveryExportPrepareResult,
  RecoveryExportReleaseCommand,
  RecoveryExportReleaseResult,
  RecoveryListResult,
  RecoveryRecord,
  RecoveryRecordDraft,
  RecoveryRemoveCommand,
  RecoveryRemoveResult,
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

// Recovery-protected Classification Preview apply operation.
export type ApplyClassificationPreviewOperation = Readonly<{
  type: "apply-classification-preview";
  items: readonly Readonly<{
    bookmarkId: string;
    destination: BookmarkSaveDestination;
  }>[];
}>;

// Recovery-protected Import Preview apply operation.
export type ApplyImportPreviewOperation = Readonly<{
  type: "apply-import-preview";
  items: readonly Readonly<{
    previewId: string;
    title: string;
    url: string;
    destination: BookmarkSaveDestination;
  }>[];
}>;

// Compatibility translator for the legacy import caller.
export type ImportCompatibilityOperation = Readonly<{
  type: "apply-import-preview-compatibility";
  items: readonly Readonly<{
    previewId?: string;
    title: string;
    url: string;
    destination: BookmarkSaveDestination;
  }>[];
}>;

type ImportPreviewApplyOperation = ApplyImportPreviewOperation | ImportCompatibilityOperation;

export type DirectUndoOperation = Readonly<{
  type: "direct-undo";
  recoveryId: string;
}>;

export type ApplyRestorePreviewOperation = Readonly<{
  type: "apply-restore-preview";
  recoveryId: string;
  expectedRevision: number;
  previewToken: string;
}>;

export type BackgroundBookmarkOperation =
  | BookmarkMutationIntent
  | CategoryFolderMutationIntent
  | SaveBookmarkOperation
  | BookmarkDeleteBatchIntent
  | MoveBookmarksOperation
  | ApplyClassificationPreviewOperation
  | ApplyImportPreviewOperation
  | ImportCompatibilityOperation
  | DirectUndoOperation
  | ApplyRestorePreviewOperation;

export type OperationAppliedCode =
  | "bookmark-created"
  | "bookmark-moved"
  | "bookmark-deleted"
  | "category-folder-created"
  | "category-folder-renamed"
  | "category-folder-reordered"
  | "category-folder-deleted"
  | "restore-applied";

export type OperationUnchangedCode =
  | "bookmark-duplicate"
  | "bookmark-unchanged"
  | "category-folder-reused"
  | "category-folder-unchanged"
  | "category-folder-order-unchanged"
  | "restore-unchanged";

export type OperationRejectedCode =
  | Extract<CategoryFolderPlanningResult, { status: "rejected" }>["code"]
  | Extract<BookmarkMutationPlanningResult, { status: "rejected" }>["code"]
  | Extract<BookmarkSavePlanningResult, { status: "rejected" }>["code"]
  | Extract<BookmarkDeleteBatchPlanItem, { status: "rejected" }>["code"]
  | "direct-undo-unavailable"
  | "direct-undo-drifted"
  | "restore-preview-unavailable"
  | "restore-preview-stale";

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
  | "category-folder-delete-partial"
  | "restore-effect-failed";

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
    }>
  | Readonly<{
      status: "indeterminate";
      code: "recovery-checkpoint-unavailable";
      report: OperationReport;
      snapshot: PlatformTreeProjection;
    }>;

export type RecoveryOutcomeMetadata = Readonly<{
  recordId: string;
  revision?: number;
  directUndo?: Readonly<{
    type: "direct-undo";
    recoveryId: string;
  }>;
  restorePreview?: RestorePreview;
}>;

export type RestorePreviewCommand = Readonly<{
  recoveryId: string;
  expectedRevision: number;
  excludedItemIds?: readonly string[];
}>;

export type RestorePreviewDispatchResult =
  | Readonly<{
      status: "available";
      revision: number;
      preview: RestorePreview;
    }>
  | Readonly<{
      status: "rejected";
      code:
        | "recovery-missing"
        | "revision-conflict"
        | "recovery-unavailable"
        | "native-read-failed"
        | "restore-ineligible"
        | "restore-evidence-unavailable";
      actualRevision?: number;
      diagnostic?: string;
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
      code:
        | "direct-undo-unavailable"
        | "direct-undo-drifted"
        | "restore-preview-unavailable"
        | "restore-preview-stale";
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

export type RecoveryReviewRecord = RecoveryRecord & Readonly<{
  directUndo?: DirectUndoOperation;
}>;

export type RecoveryReviewListResult =
  | Readonly<{ status: "available"; value: readonly RecoveryReviewRecord[] }>
  | Exclude<RecoveryListResult, { status: "available" }>;

export type BookmarkOperationDispatcher = Readonly<{
  dispatch(operation: BackgroundBookmarkOperation): Promise<WriteThroughOutcome>;
  readSnapshot(): Promise<SnapshotReadResult>;
  listRecoveryRecords(): Promise<RecoveryReviewListResult>;
  previewRestore(command: RestorePreviewCommand): Promise<RestorePreviewDispatchResult>;
  prepareRecoveryExport(
    command: RecoveryExportPrepareCommand
  ): Promise<RecoveryExportPrepareResult>;
  confirmRecoveryExportRelease(
    command: RecoveryExportReleaseCommand
  ): Promise<RecoveryExportReleaseResult>;
  removeRecoveryRecord(command: RecoveryRemoveCommand): Promise<RecoveryRemoveResult>;
}>;

type BookmarkOperationDispatcherInput = Readonly<{
  adapter: NativeBookmarkWriteApi;
  projectTree: NativeBookmarkTreeProjector;
  recovery: Readonly<{
    repository: RecoveryRepository;
    nextId(): string;
  }>;
}>;

type ActiveRecovery = Readonly<{
  repository: RecoveryRepository;
  recordId: string;
  planningTree: PlatformTreeProjection;
  record(): RecoveryRecord;
}>;

export function createBookmarkOperationDispatcher(
  input: BookmarkOperationDispatcherInput
): BookmarkOperationDispatcher {
  type PendingWrite = {
    type: "write";
    operation: BackgroundBookmarkOperation;
    resolve(outcome: WriteThroughOutcome): void;
    reject(error: unknown): void;
  };
  type PendingRestorePreview = {
    type: "restore-preview";
    command: RestorePreviewCommand;
    resolve(result: RestorePreviewDispatchResult): void;
  };
  type PendingRecoveryExportPrepare = {
    type: "recovery-export-prepare";
    command: RecoveryExportPrepareCommand;
    resolve(result: RecoveryExportPrepareResult): void;
  };
  type PendingRecoveryExportRelease = {
    type: "recovery-export-release";
    command: RecoveryExportReleaseCommand;
    resolve(result: RecoveryExportReleaseResult): void;
  };
  type PendingRecoveryList = {
    type: "recovery-list";
    resolve(result: RecoveryReviewListResult): void;
  };
  type PendingRecoveryRemove = {
    type: "recovery-remove";
    command: RecoveryRemoveCommand;
    resolve(result: RecoveryRemoveResult): void;
  };
  type PendingRead = {
    resolve(result: SnapshotReadResult): void;
  };

  const operations: Array<
    | PendingWrite
    | PendingRestorePreview
    | PendingRecoveryList
    | PendingRecoveryExportPrepare
    | PendingRecoveryExportRelease
    | PendingRecoveryRemove
  > = [];
  const reads: PendingRead[] = [];
  let active = false;
  let recoveryWriteBlocked = false;

  const drain = async () => {
    if (active) return;
    active = true;
    try {
      while (operations.length > 0 || reads.length > 0) {
        const pending = operations.shift();
        if (pending?.type === "write") {
          if (recoveryWriteBlocked) {
            pending.resolve(backupUnavailableWithoutSnapshotOutcome(
              pending.operation,
              "A prior native effect has an unavailable Recovery checkpoint"
            ));
            continue;
          }
          try {
            const outcome = await executeOperation(input, pending.operation);
            if (
              outcome.status === "indeterminate"
              && outcome.code === "recovery-checkpoint-unavailable"
            ) {
              recoveryWriteBlocked = true;
            }
            pending.resolve(outcome);
          } catch (error) {
            pending.reject(error);
          }
          continue;
        }
        if (pending?.type === "restore-preview") {
          const result = await executeRestorePreviewCommand(input, pending.command);
          if (result.status === "available") recoveryWriteBlocked = false;
          pending.resolve(result);
          continue;
        }
        if (pending?.type === "recovery-list") {
          pending.resolve(await listRecoveryReviewRecords(input));
          continue;
        }
        if (pending?.type === "recovery-export-prepare") {
          pending.resolve(await input.recovery.repository.prepareExport(pending.command));
          continue;
        }
        if (pending?.type === "recovery-export-release") {
          pending.resolve(await input.recovery.repository.confirmExportRelease(pending.command));
          continue;
        }
        if (pending?.type === "recovery-remove") {
          pending.resolve(await input.recovery.repository.remove(pending.command));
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
      if (operations.length > 0 || reads.length > 0) void drain();
    }
  };

  return {
    dispatch(operation) {
      return new Promise<WriteThroughOutcome>((resolve, reject) => {
        operations.push({
          type: "write",
          operation: captureOperation(operation),
          resolve,
          reject
        });
        void drain();
      });
    },
    readSnapshot() {
      return new Promise<SnapshotReadResult>((resolve) => {
        reads.push({ resolve });
        void drain();
      });
    },
    listRecoveryRecords() {
      return new Promise<RecoveryReviewListResult>((resolve) => {
        operations.push({ type: "recovery-list", resolve });
        void drain();
      });
    },
    previewRestore(command) {
      return new Promise<RestorePreviewDispatchResult>((resolve) => {
        operations.push({
          type: "restore-preview",
          command: {
            ...command,
            excludedItemIds: [...(command.excludedItemIds ?? [])]
          },
          resolve
        });
        void drain();
      });
    },
    prepareRecoveryExport(command) {
      return new Promise<RecoveryExportPrepareResult>((resolve) => {
        operations.push({
          type: "recovery-export-prepare",
          command: { ...command },
          resolve
        });
        void drain();
      });
    },
    confirmRecoveryExportRelease(command) {
      return new Promise<RecoveryExportReleaseResult>((resolve) => {
        operations.push({
          type: "recovery-export-release",
          command: { ...command },
          resolve
        });
        void drain();
      });
    },
    removeRecoveryRecord(command) {
      return new Promise<RecoveryRemoveResult>((resolve) => {
        operations.push({ type: "recovery-remove", command: { ...command }, resolve });
        void drain();
      });
    }
  };
}

async function listRecoveryReviewRecords(
  input: BookmarkOperationDispatcherInput
): Promise<RecoveryReviewListResult> {
  const listed = await input.recovery.repository.list();
  if (listed.status !== "available") return listed;

  const undoneRecoveryIds = new Set(
    listed.value.flatMap((record) => record.undoOf === undefined ? [] : [record.undoOf])
  );
  const candidates = listed.value.filter((record) =>
    !undoneRecoveryIds.has(record.id)
    && isDirectUndoCandidate(record)
  );
  if (candidates.length === 0) return listed;

  let canonical: CanonicalTree;
  try {
    canonical = projectCanonicalTree(input.projectTree(await input.adapter.getTree()));
  } catch {
    return listed;
  }

  const candidateIds = new Set(candidates.map((record) => record.id));
  const reviewed: RecoveryReviewRecord[] = [];
  for (const record of listed.value) {
    if (!candidateIds.has(record.id)) {
      reviewed.push(record);
      continue;
    }

    const planning = planDirectUndo(record, canonical);
    if (planning.status === "planned") {
      reviewed.push({
        ...record,
        directUndo: { type: "direct-undo", recoveryId: record.id }
      });
      continue;
    }
    if (planning.reason === "drifted") {
      const activated = await activateDriftedRestorePreview(
        input.recovery.repository,
        record,
        canonical
      );
      reviewed.push(activated?.record ?? record);
      continue;
    }
    reviewed.push(record);
  }
  return { status: "available", value: reviewed };
}

async function executeRestorePreviewCommand(
  input: BookmarkOperationDispatcherInput,
  command: RestorePreviewCommand
): Promise<RestorePreviewDispatchResult> {
  const stored = await input.recovery.repository.read(command.recoveryId);
  if (stored.status === "missing") {
    return { status: "rejected", code: "recovery-missing" };
  }
  if (stored.status !== "available") {
    return { status: "rejected", code: "recovery-unavailable" };
  }
  if (stored.value.revision !== command.expectedRevision) {
    return {
      status: "rejected",
      code: "revision-conflict",
      actualRevision: stored.value.revision
    };
  }
  if (stored.value.evidenceDisposition?.status === "exported") {
    return { status: "rejected", code: "restore-ineligible" };
  }

  let canonical: CanonicalTree;
  try {
    canonical = projectCanonicalTree(input.projectTree(await input.adapter.getTree()));
  } catch (error) {
    return {
      status: "rejected",
      code: "native-read-failed",
      diagnostic: formatError(error)
    };
  }
  const planning = planBookmarkRestore({
    record: stored.value,
    canonical,
    excludedItemIds: command.excludedItemIds
  });
  if (planning.status === "rejected") {
    return {
      status: "rejected",
      code: planning.reason === "ineligible"
        ? "restore-ineligible"
        : "restore-evidence-unavailable"
    };
  }
  const transitioned = await input.recovery.repository.transition({
    type: stored.value.review?.status === "active-preview"
      ? "revise-preview"
      : "activate-preview",
    recordId: stored.value.id,
    expectedRevision: stored.value.revision,
    preview: planning.preview
  });
  if (transitioned.status === "revision-conflict") {
    return {
      status: "rejected",
      code: "revision-conflict",
      actualRevision: transitioned.actualRevision
    };
  }
  if (transitioned.status !== "available") {
    return { status: "rejected", code: "recovery-unavailable" };
  }
  return {
    status: "available",
    revision: transitioned.value.revision,
    preview: planning.preview
  };
}

function captureOperation(operation: BackgroundBookmarkOperation): BackgroundBookmarkOperation {
  if (operation.type === "delete-bookmarks") {
    return { ...operation, bookmarkIds: [...operation.bookmarkIds] };
  }
  if (operation.type === "apply-classification-preview") {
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
  if (operation.type === "apply-import-preview") {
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
  if (operation.type === "apply-restore-preview") {
    return executeRestorePreviewApplication(input, operation);
  }
  if (operation.type === "direct-undo") {
    return executeDirectUndo(input, operation);
  }
  const tracked = createTrackedOperationAdapter(input.adapter);
  let activeRecovery: ActiveRecovery | undefined;
  let result:
    | NativeBookmarkMutationResult
    | NativeCategoryFolderMutationResult
    | NativeBookmarkSaveResult
    | NativeBookmarkDeleteBatchResult;
  try {
    if (operation.type === "move-bookmark" || operation.type === "reorder-bookmark") {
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
      operation.type === "create-category-folder"
      || operation.type === "rename-category-folder"
      || operation.type === "reorder-category-folder"
      || operation.type === "delete-category-folder"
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
            : operation.type === "reorder-category-folder"
              ? createCategoryFolderReorderRecoveryDraft({
                  id: recoveryId,
                  canonical,
                  plan: planning.plan
                })
              : createCategoryFolderDeleteRecoveryDraft({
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
    } else if (operation.type === "save-bookmark") {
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
    } else if (operation.type === "delete-bookmarks") {
      const planningTree = input.projectTree(await tracked.adapter.getTree());
      const canonical = projectCanonicalTree(planningTree);
      const plan = canonical.planBookmarkDeletion(operation);
      const executableEffects = plan.items.findIndex((item) => item.status === "rejected") === 0
        ? 0
        : plan.items.findIndex((item) => item.status === "rejected") < 0
          ? plan.items.length
          : plan.items.findIndex((item) => item.status === "rejected");
      if (executableEffects === 0) {
        result = await executePlannedBookmarkDeleteBatch(
          tracked.adapter,
          input.projectTree,
          planningTree,
          plan
        );
      } else {
        const prepared = createBookmarkDeleteRecoveryDraft({
          id: input.recovery.nextId(),
          canonical,
          plan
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
        result = await executePlannedBookmarkDeleteBatch(
          protectedPlan.adapter,
          input.projectTree,
          planningTree,
          plan
        );
      }
    } else if (
      operation.type === "move-bookmarks"
      || operation.type === "apply-classification-preview"
    ) {
      return await executeProtectedMoveBatch(
        {
          adapter: tracked.adapter,
          projectTree: input.projectTree,
          recovery: input.recovery
        },
        operation
      );
    } else if (operation.type === "apply-import-preview" || operation.type === "apply-import-preview-compatibility") {
      return await executeProtectedImportBatch(
        {
          adapter: tracked.adapter,
          projectTree: input.projectTree,
          recovery: input.recovery
        },
        operation
      );
    } else {
      const exhaustive: never = operation;
      return exhaustive;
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
      return settleRecoveryCheckpointIndeterminateOutcome(
        input,
        operation,
        activeRecovery,
        error.message
      );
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
      const failureOutcome: WriteThroughOutcome = operation.type === "delete-category-folder"
        ? categoryFolderDeleteEffectFailureOutcome(operation, error, refreshed.snapshot)
        : {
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
      return activeRecovery
        ? finalizeProtectedOutcome(operation, activeRecovery, failureOutcome, false)
        : failureOutcome;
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
    const outcome = bookmarkDeleteBatchOutcome(result as NativeBookmarkDeleteBatchResult);
    if (!activeRecovery) return outcome;
    return finalizeProtectedOutcome(operation, activeRecovery, outcome, false);
  }
  const outcome = operation.type === "save-bookmark"
    ? saveBookmarkOutcome(operation, result as NativeBookmarkSaveResult)
    : !isBookmarkMutation(operation)
      ? categoryFolderOutcome(operation, result as NativeCategoryFolderMutationResult)
      : bookmarkOutcome(result as NativeBookmarkMutationResult);
  if (!activeRecovery) return outcome;
  return finalizeProtectedOutcome(
    operation,
    activeRecovery,
    outcome,
    operation.type !== "delete-category-folder"
  );
}

async function executeRestorePreviewApplication(
  input: BookmarkOperationDispatcherInput,
  operation: ApplyRestorePreviewOperation
): Promise<WriteThroughOutcome> {
  const source = await input.recovery.repository.read(operation.recoveryId);
  if (
    source.status !== "available"
    || source.value.revision !== operation.expectedRevision
    || source.value.evidenceDisposition?.status === "exported"
    || source.value.review?.status !== "active-preview"
    || restorePreviewToken(source.value.review.preview) !== operation.previewToken
  ) {
    return restorePreviewRejectedOutcome(operation, "restore-preview-unavailable");
  }

  let planningTree: PlatformTreeProjection;
  try {
    planningTree = input.projectTree(await input.adapter.getTree());
  } catch (error) {
    return planSnapshotUnavailableOutcome(operation, formatError(error));
  }
  const excludedItemIds = excludedRestoreItemIds(source.value.review.preview);
  const planning = planBookmarkRestore({
    record: source.value,
    canonical: projectCanonicalTree(planningTree),
    excludedItemIds
  });
  if (planning.status !== "planned" || planning.preview.token !== operation.previewToken) {
    return restorePreviewRejectedOutcome(
      operation,
      "restore-preview-stale",
      planningTree
    );
  }
  if (planning.application.effects.length === 0) {
    const fullyResolved = planning.preview.items.every((item) =>
      item.status === "already-restored" || item.status === "excluded"
    );
    if (!fullyResolved) {
      return restorePreviewRejectedOutcome(
        operation,
        "restore-preview-unavailable",
        planningTree
      );
    }
    const resolved = await input.recovery.repository.transition({
      type: "resolve-preview",
      recordId: source.value.id,
      expectedRevision: source.value.revision,
      resolution: { status: "no-effects-required" }
    });
    if (resolved.status !== "available") {
      return restorePreviewRejectedOutcome(
        operation,
        "restore-preview-unavailable",
        planningTree
      );
    }
    return {
      status: "completed",
      report: {
        operation: operation.type,
        items: [{ inputIndex: 0, status: "unchanged", code: "restore-unchanged", nativeId: source.value.id }]
      },
      snapshot: planningTree
    };
  }

  let prepared: ReturnType<typeof createBookmarkRestoreRecoveryDraft>;
  try {
    prepared = createBookmarkRestoreRecoveryDraft({
      id: input.recovery.nextId(),
      canonical: projectCanonicalTree(planningTree),
      plan: planning.application
    });
  } catch {
    return restorePreviewRejectedOutcome(
      operation,
      "restore-preview-stale",
      planningTree
    );
  }
  const protectedPlan = await beginProtectedPlan({
    recovery: input.recovery,
    native: input.adapter,
    planningTree,
    draft: prepared.draft,
    effects: prepared.effects
  });
  if (protectedPlan.status === "unavailable") {
    return backupUnavailableOutcome(operation, planningTree, protectedPlan.diagnostic);
  }

  let execution: Awaited<ReturnType<typeof executeBookmarkRestoreApplication>>;
  try {
    execution = await executeBookmarkRestoreApplication(
      protectedPlan.adapter,
      planning.application
    );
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
      return settleRecoveryCheckpointIndeterminateOutcome(
        input,
        operation,
        protectedPlan.activeRecovery,
        error.message
      );
    }
    throw error;
  }

  const refreshed = await readNativeSnapshot(input);
  const items = restoreApplicationItems(planning.application.effects, execution);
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
            status: "indeterminate",
            code: "native-outcome-unknown",
            ...(item.nativeId === undefined ? {} : { nativeId: item.nativeId }),
            diagnostic: refreshed.diagnostic
          }))
        }
      },
      false
    );
  }
  const finalized = await finalizeProtectedOutcome(
    operation,
    protectedPlan.activeRecovery,
    {
      status: execution.status,
      report: { operation: operation.type, items },
      snapshot: refreshed.snapshot
    },
    false
  );
  const reconciliation = await reconcileAppliedSourcePreview({
    repository: input.recovery.repository,
    source: source.value,
    excludedItemIds,
    snapshot: refreshed.snapshot,
    restoreEffectOutputs: execution.outputBindings,
    appliedRecoveryId: finalized.recovery?.recordId
  });
  if (reconciliation.status === "checkpoint-unavailable") {
    return {
      status: "indeterminate",
      code: "recovery-checkpoint-unavailable",
      report: finalized.report,
      snapshot: refreshed.snapshot,
      recovery: finalized.recovery
    };
  }
  return finalized;
}

function restoreApplicationItems(
  effects: readonly RestoreApplicationEffect[],
  execution: Awaited<ReturnType<typeof executeBookmarkRestoreApplication>>
): readonly OperationItemResult[] {
  const outputs = new Map(execution.outputBindings.map((binding) => [binding.effectId, binding.nativeId]));
  return execution.effects.map((result, inputIndex) => {
    const effect = effects[inputIndex];
    const nativeId = effect?.type === "create-node"
      ? outputs.get(effect.id)
      : effect && "node" in effect && effect.node.type === "native-id"
        ? effect.node.id
        : undefined;
    if (result.status === "applied") {
      return {
        inputIndex,
        status: "applied" as const,
        code: "restore-applied" as const,
        nativeId: nativeId ?? result.effectId
      };
    }
    if (result.status === "failed") {
      return {
        inputIndex,
        status: "failed" as const,
        code: "restore-effect-failed" as const,
        ...(nativeId === undefined ? {} : { nativeId }),
        diagnostic: result.error
      };
    }
    return {
      inputIndex,
      status: "not-attempted" as const,
      code: "batch-stopped" as const,
      ...(nativeId === undefined ? {} : { nativeId }),
      diagnostic: "Restore Apply stopped after an earlier effect"
    };
  });
}

async function reconcileAppliedSourcePreview(input: {
  repository: RecoveryRepository;
  source: RecoveryRecord;
  excludedItemIds: readonly string[];
  snapshot: PlatformTreeProjection;
  restoreEffectOutputs: readonly RestoreEffectOutputBinding[];
  appliedRecoveryId?: string;
}): Promise<
  | Readonly<{ status: "reconciled" }>
  | Readonly<{ status: "checkpoint-unavailable"; diagnostic: string }>
> {
  const planning = planBookmarkRestore({
    record: input.source,
    canonical: projectCanonicalTree(input.snapshot),
    excludedItemIds: input.excludedItemIds,
    restoreEffectOutputs: input.restoreEffectOutputs
  });
  if (planning.status !== "planned") {
    return {
      status: "checkpoint-unavailable",
      diagnostic: `Source Restore Preview planning failed: ${planning.reason}`
    };
  }
  const resolved = planning.preview.items.every((item) =>
    item.status === "already-restored" || item.status === "excluded"
  );
  const revised = await input.repository.transition({
    type: "revise-preview",
    recordId: input.source.id,
    expectedRevision: input.source.revision,
    preview: planning.preview
  });
  if (revised.status !== "available") {
    return {
      status: "checkpoint-unavailable",
      diagnostic: `Source Restore Preview checkpoint failed: ${revised.status}`
    };
  }
  if (!resolved) return { status: "reconciled" };

  const resolvedSource = await input.repository.transition({
    type: "resolve-preview",
    recordId: input.source.id,
    expectedRevision: revised.value.revision,
    resolution: {
      status: "applied",
      ...(input.appliedRecoveryId === undefined
        ? {}
        : { appliedRecoveryId: input.appliedRecoveryId })
    }
  });
  return resolvedSource.status === "available"
    ? { status: "reconciled" }
    : {
        status: "checkpoint-unavailable",
        diagnostic: `Source Restore Preview resolution failed: ${resolvedSource.status}`
      };
}

function restorePreviewToken(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const token = (value as { token?: unknown }).token;
  return typeof token === "string" && token.length > 0 ? token : undefined;
}

function excludedRestoreItemIds(value: unknown): readonly string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const items = (value as { items?: unknown }).items;
  if (!Array.isArray(items)) return [];
  return items.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const candidate = item as { itemId?: unknown; status?: unknown };
    return candidate.status === "excluded" && typeof candidate.itemId === "string"
      ? [candidate.itemId]
      : [];
  });
}

function restorePreviewRejectedOutcome(
  operation: ApplyRestorePreviewOperation,
  code: "restore-preview-unavailable" | "restore-preview-stale",
  snapshot?: PlatformTreeProjection
): WriteThroughOutcome {
  return {
    status: "rejected",
    code,
    report: {
      operation: operation.type,
      items: [{ inputIndex: 0, status: "rejected", code }]
    },
    ...(snapshot === undefined ? {} : { snapshot })
  };
}

async function executePlannedBookmarkDeleteBatch(
  adapter: NativeBookmarkWriteApi,
  projectTree: NativeBookmarkTreeProjector,
  planningTree: PlatformTreeProjection,
  plan: BookmarkDeleteBatchPlan
): Promise<NativeBookmarkDeleteBatchResult> {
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
      await adapter.remove(item.bookmarkId);
      items.push({
        inputIndex: item.inputIndex,
        status: "deleted",
        bookmarkId: item.bookmarkId
      });
    } catch (error) {
      if (
        error instanceof RecoveryBeforeEffectCheckpointError
        || error instanceof RecoveryAfterEffectCheckpointError
      ) {
        throw error;
      }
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
    tree: attemptedEffect ? projectTree(await adapter.getTree()) : planningTree
  };
}

async function executeDirectUndo(
  input: BookmarkOperationDispatcherInput,
  operation: DirectUndoOperation
): Promise<WriteThroughOutcome> {
  const source = await input.recovery.repository.read(operation.recoveryId);
  if (source.status !== "available") {
    return directUndoRejectedOutcome(operation, "direct-undo-unavailable");
  }
  if (!isDirectUndoCandidate(source.value)) {
    return directUndoRejectedOutcome(operation, "direct-undo-unavailable");
  }
  const records = await input.recovery.repository.list();
  if (records.status !== "available" || records.value.some((record) =>
    record.undoOf === source.value.id
  )) {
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
    const activated = planning.reason === "drifted"
      ? await activateDriftedRestorePreview(
          input.recovery.repository,
          source.value,
          projectCanonicalTree(planningTree)
        )
      : undefined;
    const recovery: RecoveryOutcomeMetadata | undefined = activated === undefined
      ? undefined
      : {
          recordId: activated.record.id,
          revision: activated.record.revision,
          restorePreview: activated.preview
        };
    return {
      ...directUndoRejectedOutcome(
        operation,
        planning.reason === "drifted" ? "direct-undo-drifted" : "direct-undo-unavailable",
        planningTree
      ),
      ...(recovery === undefined ? {} : { recovery })
    };
  }

  const protectedPlan = await beginProtectedPlan({
    recovery: input.recovery,
    native: input.adapter,
    planningTree,
    draft: {
      id: input.recovery.nextId(),
      operation: operation.type,
      preOperationFacts: planning.preOperationFacts,
      plan: {
        operation: operation.type,
        sourceRecoveryId: source.value.id,
        effects: planning.effects
      },
      expectedAfterState: planning.expectedAfterState,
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
      return settleRecoveryCheckpointIndeterminateOutcome(
        input,
        operation,
        protectedPlan.activeRecovery,
        error.message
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

async function activateDriftedRestorePreview(
  repository: RecoveryRepository,
  source: RecoveryRecord,
  canonical: CanonicalTree
): Promise<Readonly<{ record: RecoveryRecord; preview: RestorePreview }> | undefined> {
  const planning = planBookmarkRestore({ record: source, canonical });
  if (planning.status !== "planned") return undefined;
  const transitioned = await repository.transition({
    type: source.review?.status === "active-preview"
      ? "revise-preview"
      : "activate-preview",
    recordId: source.id,
    expectedRevision: source.revision,
    preview: planning.preview
  });
  if (transitioned.status !== "available") return undefined;
  return { record: transitioned.value, preview: planning.preview };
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
  activeRecovery: ActiveRecovery,
  outcome: WriteThroughOutcome,
  allowDirectUndo: boolean
): Promise<WriteThroughOutcome> {
  const activeRecord = activeRecovery.record();
  const settlementState = recoverySettlementState(activeRecord, outcome);
  const projectedRecord: RecoveryRecord = {
    ...activeRecord,
    revision: activeRecord.revision + 1,
    state: settlementState
  };
  const directUndoAvailable = allowDirectUndo
    && settlementState === "completed"
    && outcome.status === "completed"
    && "snapshot" in outcome
    && planDirectUndo(projectedRecord, projectCanonicalTree(outcome.snapshot)).status === "planned";
  const restorePlanning = !directUndoAvailable && "snapshot" in outcome
    ? planBookmarkRestore({
        record: projectedRecord,
        canonical: projectCanonicalTree(outcome.snapshot)
      })
    : undefined;
  const restorePreview = restorePlanning?.status === "planned"
    && restorePlanning.preview.items.some((item) =>
      item.status === "restore" || item.status === "conflict" || item.status === "unavailable"
    )
    ? restorePlanning.preview
    : undefined;
  const settlement = {
    recordId: activeRecovery.recordId,
    expectedRevision: activeRecord.revision,
    state: settlementState,
    outcome: {
      status: outcome.status,
      items: outcome.report.items.map((item) => ({
        inputIndex: item.inputIndex,
        status: item.status,
        code: item.code,
        ...(item.nativeId === undefined ? {} : { nativeId: item.nativeId }),
        ...(item.diagnostic === undefined ? {} : { diagnostic: item.diagnostic })
      }))
    }
  } as const;
  const settled = await activeRecovery.repository.transition(restorePreview
    ? { type: "settle-with-preview", ...settlement, preview: restorePreview }
    : { type: "settle", ...settlement });
  if (settled.status !== "available") {
    return recoveryCheckpointIndeterminateOutcome(
      operation,
      `Recovery finalization is unavailable: ${settled.status}`,
      activeRecovery.recordId
    );
  }
  return {
    ...outcome,
    recovery: {
      recordId: settled.value.id,
      revision: settled.value.revision,
      ...(directUndoAvailable
        ? {
            directUndo: {
              type: "direct-undo" as const,
              recoveryId: settled.value.id
            }
          }
        : {}),
      ...(restorePreview === undefined ? {} : { restorePreview })
    }
  };
}

function recoverySettlementState(
  record: RecoveryRecord,
  outcome: WriteThroughOutcome
): Exclude<RecoverySettleState, "active-preview" | "resolved"> {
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
      skip: ReturnType<typeof createProtectedNativeBookmarkAdapter>["skip"];
      activeRecovery: ActiveRecovery;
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
    skip: protectedNative.skip,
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
  input: {
    adapter: NativeBookmarkWriteApi;
    projectTree: NativeBookmarkTreeProjector;
  },
  operation: BackgroundBookmarkOperation,
  activeRecovery: ActiveRecovery,
  diagnostic: string
): Promise<WriteThroughOutcome> {
  if (activeRecovery.record().effects.every((effect) => effect.state === "pending")) {
    return backupUnavailableOutcome(operation, activeRecovery.planningTree, diagnostic);
  }
  return settleRecoveryCheckpointIndeterminateOutcome(
    input,
    operation,
    activeRecovery,
    diagnostic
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

async function settleRecoveryCheckpointIndeterminateOutcome(
  input: {
    adapter: NativeBookmarkWriteApi;
    projectTree: NativeBookmarkTreeProjector;
  },
  operation: BackgroundBookmarkOperation,
  activeRecovery: ActiveRecovery,
  diagnostic: string
): Promise<WriteThroughOutcome> {
  const outcome = recoveryCheckpointIndeterminateOutcome(
    operation,
    diagnostic,
    activeRecovery.recordId
  );
  const refreshed = await readNativeSnapshot(input);
  const recoverableOutcome: WriteThroughOutcome = refreshed.status === "available"
    ? {
        status: "indeterminate",
        code: "recovery-checkpoint-unavailable",
        report: outcome.report,
        snapshot: refreshed.snapshot,
        recovery: outcome.recovery
      }
    : outcome;
  return finalizeProtectedOutcome(
    operation,
    activeRecovery,
    recoverableOutcome,
    false
  );
}

type ProtectedBatchInput = Readonly<{
  adapter: NativeBookmarkWriteApi;
  projectTree: NativeBookmarkTreeProjector;
  recovery: NonNullable<BookmarkOperationDispatcherInput["recovery"]>;
}>;

type ProtectedBatchOperation =
  | MoveBookmarksOperation
  | ApplyClassificationPreviewOperation
  | ApplyImportPreviewOperation
  | ImportCompatibilityOperation;

async function executeProtectedBatch(
  input: ProtectedBatchInput,
  operation: ProtectedBatchOperation,
  planningTree: PlatformTreeProjection,
  prepared: Readonly<{
    draft: RecoveryRecordDraft;
    effects: readonly ProtectedNativeEffect[];
  }>,
  execute: (
    adapter: NativeBookmarkWriteApi,
    skip: ReturnType<typeof createProtectedNativeBookmarkAdapter>["skip"]
  ) => Promise<WriteThroughOutcome>
): Promise<WriteThroughOutcome> {
  const protectedPlan = await beginProtectedPlan({
    recovery: input.recovery,
    native: input.adapter,
    planningTree,
    draft: prepared.draft,
    effects: prepared.effects
  });
  if (protectedPlan.status === "unavailable") {
    return backupUnavailableOutcome(operation, planningTree, protectedPlan.diagnostic);
  }

  let outcome: WriteThroughOutcome;
  try {
    outcome = await execute(protectedPlan.adapter, protectedPlan.skip);
  } catch (error) {
    if (error instanceof RecoveryBeforeEffectCheckpointError) {
      return recoveryBeforeEffectUnavailableOutcome(
        input, operation, protectedPlan.activeRecovery, error.message
      );
    }
    if (error instanceof RecoveryAfterEffectCheckpointError) {
      return settleRecoveryCheckpointIndeterminateOutcome(
        input, operation, protectedPlan.activeRecovery, error.message
      );
    }
    throw error;
  }
  return finalizeProtectedOutcome(operation, protectedPlan.activeRecovery, outcome, false);
}

async function executeProtectedMoveBatch(
  input: ProtectedBatchInput,
  operation: MoveBookmarksOperation | ApplyClassificationPreviewOperation
): Promise<WriteThroughOutcome> {
  const planningTree = input.projectTree(await input.adapter.getTree());
  const canonical = projectCanonicalTree(planningTree);
  const plan = planMoveBatch(canonical, operation);
  if (plan.steps.length === 0) {
    return compatibilityOutcome(
      operation.type,
      plan.items.map(plannedMoveBatchItemResult),
      planningTree
    );
  }

  const prepared = createBookmarkMoveBatchRecoveryDraft({
    id: input.recovery.nextId(),
    canonical,
    plan
  });
  return executeProtectedBatch(
    input,
    operation,
    planningTree,
    prepared,
    (adapter, skip) => executePlannedMoveBatch(
      {
        adapter,
        skip,
        projectTree: input.projectTree,
        planningTree
      },
      plan
    )
  );
}

function planMoveBatch(
  canonical: CanonicalTree,
  operation: MoveBookmarksOperation | ApplyClassificationPreviewOperation
): BookmarkMoveBatchRecoveryPlan {
  const items: BookmarkMoveBatchPlanItem[] = [];
  const steps: BookmarkMoveBatchPlanStep[] = [];
  const logicalParentByBookmarkId = new Map<string, NativeTreePlanReference>();
  let manualBatchStopped = false;
  let uncategorized:
    | Readonly<{ status: "available"; parent: NativeTreePlanReference }>
    | Readonly<{ status: "unavailable"; diagnostic: string }>
    | undefined;

  for (const [inputIndex, item] of operation.items.entries()) {
    if (operation.type === "move-bookmarks" && manualBatchStopped) {
      items.push({
        inputIndex,
        status: "not-attempted",
        bookmarkId: item.bookmarkId,
        code: "batch-stopped",
        diagnostic: "A previous manual batch item did not apply"
      });
      continue;
    }

    const rejection = compatibilityMovePlanningRejection(canonical, item);
    if (rejection) {
      items.push({
        inputIndex,
        status: "rejected",
        bookmarkId: item.bookmarkId,
        code: rejection
      });
      manualBatchStopped = operation.type === "move-bookmarks";
      continue;
    }

    let parent: NativeTreePlanReference;
    if (item.destination.type === "category-folder") {
      parent = { type: "native-id", id: item.destination.folderId };
    } else {
      if (!uncategorized) {
        const planning = canonical.planCategoryFolderMutation({
          type: "create-category-folder",
          title: "\u672a\u5206\u7c7b"
        });
        if (planning.status === "rejected") {
          uncategorized = { status: "unavailable", diagnostic: planning.code };
          items.push({
            inputIndex,
            status: "rejected",
            bookmarkId: item.bookmarkId,
            code: planning.code
          });
          continue;
        }
        if (planning.status === "no-op") {
          uncategorized = {
            status: "available",
            parent: { type: "native-id", id: planning.folderId }
          };
        } else {
          const folderStep = requirePlannedFolderCreateStep(planning.plan.steps);
          const stepId = nextMoveBatchStepId(steps);
          steps.push({
            id: stepId,
            type: "create-folder",
            forInputIndex: inputIndex,
            parent: { type: "native-id", id: requireNativeParentId(folderStep.parent) },
            title: folderStep.title,
            bindAs: "uncategorized-folder"
          });
          uncategorized = {
            status: "available",
            parent: { type: "step-output", stepId }
          };
        }
      }
      if (uncategorized.status === "unavailable") {
        items.push({
          inputIndex,
          status: "not-attempted",
          bookmarkId: item.bookmarkId,
          code: "uncategorized-folder-unavailable",
          diagnostic: uncategorized.diagnostic
        });
        continue;
      }
      parent = uncategorized.parent;
    }

    const source = canonical.node(item.bookmarkId);
    if (!source?.parentId) {
      throw new Error("A planned compatibility move source parent is unavailable");
    }
    const currentParent = logicalParentByBookmarkId.get(item.bookmarkId)
      ?? { type: "native-id" as const, id: source.parentId };
    if (samePlanReference(currentParent, parent)) {
      items.push({
        inputIndex,
        status: "unchanged",
        bookmarkId: item.bookmarkId,
        parent
      });
      continue;
    }

    const stepId = nextMoveBatchStepId(steps);
    steps.push({
      id: stepId,
      type: "move-bookmark",
      inputIndex,
      bookmarkId: item.bookmarkId,
      parent
    });
    items.push({ inputIndex, status: "planned", bookmarkId: item.bookmarkId, stepId });
    logicalParentByBookmarkId.set(item.bookmarkId, parent);
  }

  return {
    operation: operation.type,
    mode: operation.type === "move-bookmarks" ? "manual" : "classification",
    ...(canonical.categoryHome.status === "resolved"
      ? { categoryHomeId: canonical.categoryHome.folderId }
      : {}),
    items,
    steps
  };
}

async function executePlannedMoveBatch(
  input: {
    adapter: NativeBookmarkWriteApi;
    skip: ReturnType<typeof createProtectedNativeBookmarkAdapter>["skip"];
    projectTree: NativeBookmarkTreeProjector;
    planningTree: PlatformTreeProjection;
  },
  plan: BookmarkMoveBatchRecoveryPlan
): Promise<WriteThroughOutcome> {
  const stepsById = new Map(plan.steps.map((step) => [step.id, step]));
  const createStepsByInputIndex = new Map(
    plan.steps.flatMap((step) => step.type === "create-folder"
      ? [[step.forInputIndex, step] as const]
      : [])
  );
  const stepOutputs = new Map<string, string>();
  const unavailableStepOutputs = new Map<string, string>();
  const items: OperationItemResult[] = [];
  let manualBatchStopped = false;
  let nativeEffectAttempts = 0;

  for (const item of plan.items) {
    if (plan.mode === "manual" && manualBatchStopped) {
      if (item.status === "planned") {
        await input.skip("move", {
          code: "batch-stopped",
          diagnostic: "A previous manual batch item did not apply"
        });
      }
      items.push({
        inputIndex: item.inputIndex,
        status: "not-attempted",
        code: "batch-stopped",
        nativeId: item.bookmarkId,
        diagnostic: "A previous manual batch item did not apply"
      });
      continue;
    }
    if (item.status === "unchanged" && item.parent.type === "step-output") {
      const diagnostic = unavailableStepOutputs.get(item.parent.stepId);
      if (diagnostic) {
        items.push({
          inputIndex: item.inputIndex,
          status: "not-attempted",
          code: "uncategorized-folder-unavailable",
          nativeId: item.bookmarkId,
          diagnostic
        });
        continue;
      }
    }
    if (item.status !== "planned") {
      items.push(plannedMoveBatchItemResult(item));
      manualBatchStopped = plan.mode === "manual" && item.status === "rejected";
      continue;
    }

    const moveStep = stepsById.get(item.stepId);
    if (!moveStep || moveStep.type !== "move-bookmark") {
      throw new Error("A planned compatibility move step is unavailable");
    }
    let parentId: string;
    if (moveStep.parent.type === "native-id") {
      parentId = moveStep.parent.id;
    } else {
      const prerequisiteStepId = moveStep.parent.stepId;
      const createStep = createStepsByInputIndex.get(item.inputIndex);
      if (createStep?.id === prerequisiteStepId) {
        nativeEffectAttempts += 1;
        try {
          const created = await input.adapter.create({
            parentId: createStep.parent.id,
            title: createStep.title
          });
          stepOutputs.set(createStep.id, created.id);
        } catch (error) {
          if (isRecoveryCheckpointError(error)) throw error;
          const diagnostic = formatError(error);
          unavailableStepOutputs.set(createStep.id, diagnostic);
          await input.skip("move", { code: "prerequisite-unavailable", diagnostic });
          items.push({
            inputIndex: item.inputIndex,
            status: "failed",
            code: "native-create-failed",
            nativeId: item.bookmarkId,
            diagnostic
          });
          continue;
        }
      }
      const unavailable = unavailableStepOutputs.get(prerequisiteStepId);
      if (unavailable) {
        await input.skip("move", {
          code: "prerequisite-unavailable",
          diagnostic: unavailable
        });
        items.push({
          inputIndex: item.inputIndex,
          status: "not-attempted",
          code: "uncategorized-folder-unavailable",
          nativeId: item.bookmarkId,
          diagnostic: unavailable
        });
        continue;
      }
      const output = stepOutputs.get(prerequisiteStepId);
      if (!output) throw new Error("The Uncategorized Folder step output is unavailable");
      parentId = output;
    }

    nativeEffectAttempts += 1;
    try {
      await input.adapter.move(item.bookmarkId, { parentId });
      items.push({
        inputIndex: item.inputIndex,
        status: "applied",
        code: "bookmark-moved",
        nativeId: item.bookmarkId
      });
    } catch (error) {
      if (isRecoveryCheckpointError(error)) throw error;
      items.push({
        inputIndex: item.inputIndex,
        status: "failed",
        code: "native-move-failed",
        nativeId: item.bookmarkId,
        diagnostic: formatError(error)
      });
      manualBatchStopped = plan.mode === "manual";
    }
  }

  if (nativeEffectAttempts === 0) {
    return compatibilityOutcome(plan.operation, items, input.planningTree);
  }
  const refreshed = await readNativeSnapshot(input);
  if (refreshed.status === "unavailable") {
    return {
      status: "indeterminate",
      code: "final-snapshot-unavailable",
      report: {
        operation: plan.operation,
        items: items.map((item) => ({
          inputIndex: item.inputIndex,
          status: "indeterminate",
          code: "native-outcome-unknown",
          ...(item.nativeId === undefined ? {} : { nativeId: item.nativeId }),
          diagnostic: item.diagnostic
            ? `${item.diagnostic}; ${refreshed.diagnostic}`
            : refreshed.diagnostic
        }))
      }
    };
  }
  return compatibilityOutcome(plan.operation, items, refreshed.snapshot);
}

function plannedMoveBatchItemResult(item: BookmarkMoveBatchPlanItem): OperationItemResult {
  if (item.status === "planned") {
    throw new Error("A planned move item does not have a result before execution");
  }
  if (item.status === "unchanged") {
    return {
      inputIndex: item.inputIndex,
      status: "unchanged",
      code: "bookmark-unchanged",
      nativeId: item.bookmarkId
    };
  }
  if (item.status === "rejected") {
    return {
      inputIndex: item.inputIndex,
      status: "rejected",
      code: item.code as OperationRejectedCode,
      nativeId: item.bookmarkId
    };
  }
  return {
    inputIndex: item.inputIndex,
    status: "not-attempted",
    code: item.code,
    nativeId: item.bookmarkId,
    diagnostic: item.diagnostic
  };
}

function compatibilityMovePlanningRejection(
  canonical: CanonicalTree,
  item: MoveBookmarksOperation["items"][number] | ApplyClassificationPreviewOperation["items"][number]
): OperationRejectedCode | undefined {
  if (item.destination.type === "uncategorized") {
    const source = canonical.node(item.bookmarkId);
    if (!source) return "bookmark-not-found";
    return source.kind === "bookmark" ? undefined : "source-not-bookmark";
  }
  const planning = canonical.planBookmarkMutation({
    type: "move-bookmark",
    bookmarkId: item.bookmarkId,
    destination: item.destination
  });
  return planning.status === "rejected" ? planning.code : undefined;
}

function nextMoveBatchStepId(steps: readonly BookmarkMoveBatchPlanStep[]): string {
  return `step-${steps.length + 1}`;
}

function samePlanReference(
  left: NativeTreePlanReference,
  right: NativeTreePlanReference
): boolean {
  return left.type === right.type
    && (left.type === "native-id" ? left.id === (right as typeof left).id : left.stepId === (right as typeof left).stepId);
}

function isRecoveryCheckpointError(
  error: unknown
): error is RecoveryBeforeEffectCheckpointError | RecoveryAfterEffectCheckpointError {
  return error instanceof RecoveryBeforeEffectCheckpointError
    || error instanceof RecoveryAfterEffectCheckpointError;
}

async function executeProtectedImportBatch(
  input: ProtectedBatchInput,
  operation: ImportPreviewApplyOperation
): Promise<WriteThroughOutcome> {
  const planningTree = input.projectTree(await input.adapter.getTree());
  const plan = planBookmarkImportRecoveryBatch({
    canonical: projectCanonicalTree(planningTree),
    items: operation.items,
    operation: operation.type
  });
  if (plan.steps.length === 0) {
    return compatibilityOutcome(
      operation.type,
      plan.items.map((item) => plannedImportItemResult(item, new Map())),
      planningTree
    );
  }

  const prepared = createBookmarkImportRecoveryDraft({
    id: input.recovery.nextId(),
    plan
  });
  return executeProtectedBatch(
    input,
    operation,
    planningTree,
    prepared,
    (adapter, skip) => executePlannedImportBatch(
      {
        adapter,
        skip,
        projectTree: input.projectTree,
        planningTree
      },
      plan
    )
  );
}

type PlannedImportExecutionResult = Readonly<{
  result: OperationItemResult;
  nativeId?: string;
}>;

async function executePlannedImportBatch(
  input: {
    adapter: NativeBookmarkWriteApi;
    skip: ReturnType<typeof createProtectedNativeBookmarkAdapter>["skip"];
    projectTree: NativeBookmarkTreeProjector;
    planningTree: PlatformTreeProjection;
  },
  plan: BookmarkImportRecoveryPlan
): Promise<WriteThroughOutcome> {
  const stepOutputs = new Map<string, string>();
  const unavailableStepOutputs = new Map<string, string>();
  const firstInputByPrerequisiteStep = new Map<string, number>();
  for (const step of plan.steps) {
    if (step.type === "create-bookmark" && step.parent.type === "step-output"
      && !firstInputByPrerequisiteStep.has(step.parent.stepId)) {
      firstInputByPrerequisiteStep.set(step.parent.stepId, step.inputIndex);
    }
  }
  const resultsByInputIndex = new Map<number, PlannedImportExecutionResult>();
  let nativeEffectAttempts = 0;

  for (const step of plan.steps) {
    if (step.type === "create-folder") {
      nativeEffectAttempts += 1;
      try {
        const created = await input.adapter.create({
          parentId: requireNativeParentId(step.parent),
          title: step.title
        });
        stepOutputs.set(step.id, created.id);
      } catch (error) {
        if (isRecoveryCheckpointError(error)) throw error;
        unavailableStepOutputs.set(step.id, formatError(error));
      }
      continue;
    }

    const parent = resolveImportStepParent(step, stepOutputs, unavailableStepOutputs);
    if (parent.status === "unavailable") {
      await input.skip("create", {
        code: "prerequisite-unavailable",
        diagnostic: parent.diagnostic
      });
      const ownsFailedPrerequisite = step.parent.type === "step-output"
        && firstInputByPrerequisiteStep.get(step.parent.stepId) === step.inputIndex;
      resultsByInputIndex.set(step.inputIndex, {
        result: ownsFailedPrerequisite
          ? {
              inputIndex: step.inputIndex,
              status: "failed",
              code: "native-create-failed",
              diagnostic: parent.diagnostic
            }
          : {
              inputIndex: step.inputIndex,
              status: "not-attempted",
              code: "uncategorized-folder-unavailable",
              diagnostic: parent.diagnostic
            }
      });
      continue;
    }

    nativeEffectAttempts += 1;
    try {
      const created = await input.adapter.create({
        parentId: parent.parentId,
        title: step.title,
        url: step.url
      });
      stepOutputs.set(step.id, created.id);
      resultsByInputIndex.set(step.inputIndex, {
        nativeId: created.id,
        result: {
          inputIndex: step.inputIndex,
          status: "applied",
          code: "bookmark-created",
          nativeId: created.id
        }
      });
    } catch (error) {
      if (isRecoveryCheckpointError(error)) throw error;
      resultsByInputIndex.set(step.inputIndex, {
        result: {
          inputIndex: step.inputIndex,
          status: "failed",
          code: "native-create-failed",
          diagnostic: formatError(error)
        }
      });
    }
  }

  const items = plan.items.map((item) => plannedImportItemResult(item, resultsByInputIndex));
  if (nativeEffectAttempts === 0) {
    return compatibilityOutcome(plan.operation, items, input.planningTree);
  }
  const refreshed = await readNativeSnapshot(input);
  if (refreshed.status === "unavailable") {
    return {
      status: "indeterminate",
      code: "final-snapshot-unavailable",
      report: {
        operation: plan.operation,
        items: items.map((item) => ({
          inputIndex: item.inputIndex,
          status: "indeterminate",
          code: "native-outcome-unknown",
          ...(item.nativeId === undefined ? {} : { nativeId: item.nativeId }),
          diagnostic: item.diagnostic
            ? `${item.diagnostic}; ${refreshed.diagnostic}`
            : refreshed.diagnostic
        }))
      }
    };
  }
  return compatibilityOutcome(plan.operation, items, refreshed.snapshot);
}

function resolveImportStepParent(
  step: Extract<BookmarkImportRecoveryStep, { type: "create-bookmark" }>,
  stepOutputs: ReadonlyMap<string, string>,
  unavailableStepOutputs: ReadonlyMap<string, string>
):
  | Readonly<{ status: "available"; parentId: string }>
  | Readonly<{ status: "unavailable"; diagnostic: string }> {
  if (step.parent.type === "native-id") {
    return { status: "available", parentId: step.parent.id };
  }
  const unavailable = unavailableStepOutputs.get(step.parent.stepId);
  if (unavailable) return { status: "unavailable", diagnostic: unavailable };
  const output = stepOutputs.get(step.parent.stepId);
  if (!output) throw new Error("A planned import parent output is unavailable");
  return { status: "available", parentId: output };
}

function plannedImportItemResult(
  item: BookmarkImportRecoveryPlanItem,
  resultsByInputIndex: ReadonlyMap<number, PlannedImportExecutionResult>
): OperationItemResult {
  if (item.status === "planned") {
    const execution = resultsByInputIndex.get(item.inputIndex);
    if (!execution) throw new Error("A planned import item has no execution result");
    return execution.result;
  }
  if (item.status === "rejected") {
    return {
      inputIndex: item.inputIndex,
      status: "rejected",
      code: item.code
    };
  }
  if (item.duplicate.type === "native-id") {
    return {
      inputIndex: item.inputIndex,
      status: "unchanged",
      code: "bookmark-duplicate",
      nativeId: item.duplicate.id
    };
  }
  const source = resultsByInputIndex.get(item.duplicate.inputIndex)?.result;
  if (source?.nativeId) {
    return {
      inputIndex: item.inputIndex,
      status: "unchanged",
      code: "bookmark-duplicate",
      nativeId: source.nativeId
    };
  }
  if (source?.status === "not-attempted") {
    return {
      inputIndex: item.inputIndex,
      status: "not-attempted",
      code: source.code,
      diagnostic: source.diagnostic
    };
  }
  return {
    inputIndex: item.inputIndex,
    status: "failed",
    code: "native-create-failed",
    diagnostic: source?.diagnostic ?? "The source duplicate did not produce a native bookmark"
  };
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

function requireNativeParentId(reference: NativeTreePlanReference): string {
  if (reference.type !== "native-id") {
    throw new Error("Category Folder Plan parent is not a native id");
  }
  return reference.id;
}

function compatibilityOutcome(
  operation:
    | MoveBookmarksOperation["type"]
    | ApplyClassificationPreviewOperation["type"]
    | ApplyImportPreviewOperation["type"]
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
  if (operation.type === "apply-classification-preview") {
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
  if (operation.type === "apply-import-preview" || operation.type === "apply-import-preview-compatibility") {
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
    || operation.type === "apply-classification-preview"
  ) {
    return "native-move-failed";
  }
  if (operation.type === "apply-import-preview" || operation.type === "apply-import-preview-compatibility") {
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
