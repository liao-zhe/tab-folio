import type { PlatformTreeProjection } from "../bookmarks/categoryHomeLocator";
import type {
  BookmarkDeleteBatchIntent,
  BookmarkMutationIntent,
  BookmarkSaveDestination,
  BookmarkSaveIntent,
  CategoryFolderMutationIntent
} from "../bookmarks/canonicalTree";
import {
  BookmarkMutationRejectedError,
  BookmarkSaveRejectedError,
  CategoryFolderMutationRejectedError,
  executeNativeBookmarkDeleteBatch,
  executeNativeBookmarkSave,
  executeNativeTreeMutation,
  type NativeBookmarkMutationResult,
  type NativeBookmarkDeleteBatchResult,
  type NativeBookmarkSaveResult,
  type NativeBookmarkTreeProjector,
  type NativeBookmarkWriteApi,
  type NativeCategoryFolderMutationResult
} from "../bookmarks/nativeBookmarkCommands";

export type SaveBookmarkOperation = BookmarkSaveIntent;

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
  | ClassificationCompatibilityOperation
  | ImportCompatibilityOperation;

export type OperationItemResult = Readonly<{
  inputIndex: number;
  status: "applied" | "unchanged" | "rejected" | "failed" | "indeterminate" | "not-attempted";
  code: string;
  nativeId?: string;
  diagnostic?: string;
}>;

export type OperationReport = Readonly<{
  operation: BackgroundBookmarkOperation["type"];
  items: readonly OperationItemResult[];
}>;

export type WriteThroughOutcome =
  | Readonly<{
      status: "completed" | "partial";
      report: OperationReport;
      snapshot: PlatformTreeProjection;
    }>
  | Readonly<{
      status: "rejected";
      code: string;
      report: OperationReport;
      snapshot: PlatformTreeProjection;
    }>
  | Readonly<{
      status: "indeterminate";
      code: "plan-snapshot-unavailable" | "native-outcome-unknown" | "final-snapshot-unavailable";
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
    } else if (operation.type === "apply-classification-preview-compatibility") {
      return await executeClassificationCompatibility(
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
        status: "indeterminate",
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

async function executeClassificationCompatibility(
  input: {
    adapter: NativeBookmarkWriteApi;
    projectTree: NativeBookmarkTreeProjector;
  },
  operation: ClassificationCompatibilityOperation
): Promise<WriteThroughOutcome> {
  const items: OperationItemResult[] = [];
  let snapshot: PlatformTreeProjection | undefined;

  for (const [inputIndex, item] of operation.items.entries()) {
    try {
      let destination = item.destination;
      if (destination.type === "uncategorized") {
        const folder = await executeNativeTreeMutation(input.adapter, input.projectTree, {
          type: "create-category-folder",
          title: "\u672a\u5206\u7c7b"
        });
        snapshot = folder.tree;
        if (!("folderId" in folder)) throw new Error("Uncategorized Folder resolution failed");
        destination = { type: "category-folder", folderId: folder.folderId };
      }

      const result = await executeNativeTreeMutation(input.adapter, input.projectTree, {
        type: "move-bookmark",
        bookmarkId: item.bookmarkId,
        destination
      });
      snapshot = result.tree;
      items.push({
        inputIndex,
        status: result.status === "moved"
          ? "applied"
          : result.status === "unchanged"
            ? "unchanged"
            : "failed",
        code: result.status === "moved"
          ? "bookmark-moved"
          : result.status === "unchanged"
            ? "bookmark-unchanged"
            : "native-move-failed",
        nativeId: result.bookmarkId,
        ...(result.status === "failed" ? { diagnostic: result.error } : {})
      });
    } catch (error) {
      if (error instanceof BookmarkMutationRejectedError) {
        snapshot = error.tree;
        items.push({
          inputIndex,
          status: "rejected",
          code: error.result.code,
          nativeId: item.bookmarkId
        });
        continue;
      }
      if (error instanceof CategoryFolderMutationRejectedError) {
        snapshot = error.tree;
        items.push({
          inputIndex,
          status: "rejected",
          code: error.result.code,
          nativeId: item.bookmarkId
        });
        continue;
      }
      throw error;
    }
  }

  snapshot ??= input.projectTree(await input.adapter.getTree());
  return compatibilityOutcome(operation.type, items, snapshot);
}

async function executeImportCompatibility(
  input: {
    adapter: NativeBookmarkWriteApi;
    projectTree: NativeBookmarkTreeProjector;
  },
  operation: ImportCompatibilityOperation
): Promise<WriteThroughOutcome> {
  const items: OperationItemResult[] = [];
  let snapshot: PlatformTreeProjection | undefined;

  for (const [inputIndex, item] of operation.items.entries()) {
    try {
      const result = await executeNativeBookmarkSave(input.adapter, input.projectTree, {
        type: "save-bookmark",
        title: item.title,
        url: item.url,
        destination: item.destination
      });
      snapshot = result.tree;
      items.push({
        inputIndex,
        status: result.status === "created" ? "applied" : "unchanged",
        code: result.status === "created" ? "bookmark-created" : "bookmark-duplicate",
        nativeId: result.bookmarkId
      });
    } catch (error) {
      if (error instanceof BookmarkSaveRejectedError) {
        snapshot = error.tree;
        items.push({
          inputIndex,
          status: "rejected",
          code: error.result.code,
          ...(item.previewId ? { diagnostic: item.previewId } : {})
        });
        continue;
      }
      throw error;
    }
  }

  snapshot ??= input.projectTree(await input.adapter.getTree());
  return compatibilityOutcome(operation.type, items, snapshot);
}

function compatibilityOutcome(
  operation: ClassificationCompatibilityOperation["type"] | ImportCompatibilityOperation["type"],
  items: readonly OperationItemResult[],
  snapshot: PlatformTreeProjection
): WriteThroughOutcome {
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
      items: [
        {
          inputIndex: 0,
          status: result.status === "created" ? "applied" : "unchanged",
          code: result.status === "created" ? "bookmark-created" : "bookmark-duplicate",
          nativeId: result.bookmarkId
        }
      ]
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
      items: [
        {
          inputIndex: 0,
          status: result.status === "moved"
            ? "applied"
            : result.status === "unchanged"
              ? "unchanged"
              : "failed",
          code: result.status === "moved"
            ? "bookmark-moved"
            : result.status === "unchanged"
              ? "bookmark-unchanged"
              : "native-move-failed",
          nativeId: result.bookmarkId,
          ...(result.status === "failed" ? { diagnostic: result.error } : {})
        }
      ]
    },
    snapshot: result.tree
  };
}

function bookmarkDeleteBatchOutcome(result: NativeBookmarkDeleteBatchResult): WriteThroughOutcome {
  return {
    status: result.status,
    report: {
      operation: result.operation,
      items: result.items.map((item) => ({
        inputIndex: item.inputIndex,
        status: item.status === "deleted"
          ? "applied" as const
          : item.status === "rejected"
            ? "rejected" as const
            : "failed" as const,
        code: item.status === "deleted"
          ? "bookmark-deleted"
          : item.status === "rejected"
            ? item.code
            : "native-remove-failed",
        nativeId: item.bookmarkId,
        ...(item.status === "failed" ? { diagnostic: item.error } : {})
      }))
    },
    snapshot: result.tree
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
            diagnostic: result.failed.map(({ error }) => error).join("; ")
          }
        ]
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
        ]
      },
      snapshot: result.tree
    };
  }

  if ("movedId" in result) {
    return {
      status: "completed",
      report: {
        operation: operation.type,
        items: [
          {
            inputIndex: 0,
            status: result.status === "moved" ? "applied" : "unchanged",
            code: result.status === "moved"
              ? "category-folder-reordered"
              : "category-folder-order-unchanged",
            nativeId: result.movedId
          }
        ]
      },
      snapshot: result.tree
    };
  }

  const status = result.status === "created" || result.status === "renamed"
    ? "applied"
    : "unchanged";
  const code = result.status === "created"
    ? "category-folder-created"
    : result.status === "renamed"
      ? "category-folder-renamed"
      : result.status === "reused"
        ? "category-folder-reused"
        : "category-folder-unchanged";
  return {
    status: "completed",
    report: {
      operation: operation.type,
      items: [
        {
          inputIndex: 0,
          status,
          code,
          nativeId: result.folderId
        }
      ]
    },
    snapshot: result.tree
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
  if (operation.type === "apply-import-preview-compatibility") {
    return operation.items.map((_, inputIndex) => ({ inputIndex }));
  }
  return [{ inputIndex: 0, nativeId: operationNativeId(operation) }];
}

function nativeEffectFailureCode(operation: BackgroundBookmarkOperation): string {
  if (operation.type === "save-bookmark" || operation.type === "create-category-folder") {
    return "native-create-failed";
  }
  if (operation.type === "rename-category-folder") return "native-update-failed";
  if (operation.type === "delete-bookmarks") return "native-remove-failed";
  if (operation.type === "apply-classification-preview-compatibility") {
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
