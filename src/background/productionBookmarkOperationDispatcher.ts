import {
  createBookmarkOperationDispatcher,
  type BackgroundBookmarkOperation,
  type BookmarkOperationDispatcher,
  type OperationItemResult,
  type SnapshotReadResult,
  type WriteThroughOutcome
} from "./bookmarkOperationDispatcher";
import { createIndexedDbRecoveryRecordStore } from "./indexedDbRecoveryRecordStore";
import type {
  NativeBookmarkTreeProjector,
  NativeBookmarkWriteApi
} from "../bookmarks/nativeBookmarkAdapter";
import {
  createRecoveryRepository,
  type RawRecoveryRecordStore,
  type RecoveryInitializeResult
} from "../recovery/recoveryRepository";

type ProductionBookmarkOperationDispatcherInput = Readonly<{
  adapter: NativeBookmarkWriteApi;
  projectTree: NativeBookmarkTreeProjector;
  recoveryStore?: RawRecoveryRecordStore;
  nextRecoveryId?: () => string;
}>;

export function createProductionBookmarkOperationDispatcher({
  adapter,
  projectTree,
  recoveryStore = createIndexedDbRecoveryRecordStore(),
  nextRecoveryId = () => globalThis.crypto.randomUUID()
}: ProductionBookmarkOperationDispatcherInput): BookmarkOperationDispatcher {
  const repository = createRecoveryRepository({ store: recoveryStore });
  const recoveryInitialized = repository.initialize();
  const dispatcher = createBookmarkOperationDispatcher({
    adapter,
    projectTree,
    recovery: {
      repository,
      nextId: nextRecoveryId
    }
  });

  return {
    async dispatch(operation: BackgroundBookmarkOperation): Promise<WriteThroughOutcome> {
      const initialized = await recoveryInitialized;
      if (initialized.status !== "available") {
        return initializationBlockedOutcome(operation, initialized);
      }
      return dispatcher.dispatch(operation);
    },
    async readSnapshot(): Promise<SnapshotReadResult> {
      await recoveryInitialized;
      return dispatcher.readSnapshot();
    },
    async listRecoveryRecords() {
      const initialized = await recoveryInitialized;
      if (initialized.status !== "available") return { status: "unavailable" };
      return dispatcher.listRecoveryRecords();
    },
    async previewRestore(command) {
      const initialized = await recoveryInitialized;
      if (initialized.status !== "available") {
        return { status: "rejected", code: "recovery-unavailable" };
      }
      return dispatcher.previewRestore(command);
    },
    async prepareRecoveryExport(command) {
      const initialized = await recoveryInitialized;
      if (initialized.status !== "available") return { status: "unavailable" };
      return dispatcher.prepareRecoveryExport(command);
    },
    async confirmRecoveryExportRelease(command) {
      const initialized = await recoveryInitialized;
      if (initialized.status !== "available") return { status: "unavailable" };
      return dispatcher.confirmRecoveryExportRelease(command);
    },
    async removeRecoveryRecord(command) {
      const initialized = await recoveryInitialized;
      if (initialized.status !== "available") return { status: "unavailable" };
      return dispatcher.removeRecoveryRecord(command);
    }
  };
}

function initializationBlockedOutcome(
  operation: BackgroundBookmarkOperation,
  initialized: Exclude<RecoveryInitializeResult, { status: "available" }>
): WriteThroughOutcome {
  const diagnostic = `Recovery initialization is ${initialized.status}`;
  return {
    status: "rejected",
    code: "backup-unavailable",
    report: {
      operation: operation.type,
      items: operationInputs(operation).map(({ inputIndex, nativeId }): OperationItemResult => ({
        inputIndex,
        status: "not-attempted",
        code: "backup-unavailable",
        ...(nativeId === undefined ? {} : { nativeId }),
        diagnostic
      }))
    }
  };
}

function operationInputs(
  operation: BackgroundBookmarkOperation
): readonly Readonly<{ inputIndex: number; nativeId?: string }>[] {
  if (operation.type === "delete-bookmarks") {
    return operation.bookmarkIds.map((nativeId, inputIndex) => ({ inputIndex, nativeId }));
  }
  if (operation.type === "move-bookmarks"
    || operation.type === "apply-classification-preview-compatibility") {
    return operation.items.map((item, inputIndex) => ({
      inputIndex,
      nativeId: item.bookmarkId
    }));
  }
  if (operation.type === "apply-import-preview-compatibility") {
    return operation.items.map((_, inputIndex) => ({ inputIndex }));
  }
  if (operation.type === "move-bookmark") {
    return [{ inputIndex: 0, nativeId: operation.bookmarkId }];
  }
  if (operation.type === "reorder-bookmark") {
    return [{ inputIndex: 0, nativeId: operation.sourceBookmarkId }];
  }
  if (operation.type === "rename-category-folder"
    || operation.type === "delete-category-folder") {
    return [{ inputIndex: 0, nativeId: operation.folderId }];
  }
  if (operation.type === "reorder-category-folder") {
    return [{ inputIndex: 0, nativeId: operation.sourceFolderId }];
  }
  return [{ inputIndex: 0 }];
}
