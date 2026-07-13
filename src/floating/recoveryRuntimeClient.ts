import type {
  RestorePreviewCommand,
  RestorePreviewDispatchResult,
  WriteThroughOutcome
} from "../background/bookmarkOperationDispatcher";
import type {
  RecoveryExportResult,
  RecoveryListResult,
  RecoveryRemoveCommand,
  RecoveryRemoveResult
} from "../recovery/recoveryRepository";

export type RecoveryRuntimeDataSender = <T>(message: unknown) => Promise<T>;

export function createFloatingRecoveryRuntimeClient(send: RecoveryRuntimeDataSender) {
  return {
    list(): Promise<RecoveryListResult> {
      return send({ type: "tabfolio:list-recovery-records" });
    },
    preview(command: RestorePreviewCommand): Promise<RestorePreviewDispatchResult> {
      return send({
        type: "tabfolio:preview-restore",
        recoveryId: command.recoveryId,
        expectedRevision: command.expectedRevision,
        excludedItemIds: [...(command.excludedItemIds ?? [])]
      });
    },
    apply(command: {
      recoveryId: string;
      expectedRevision: number;
      previewToken: string;
    }): Promise<WriteThroughOutcome> {
      return send({ type: "tabfolio:apply-restore-preview", ...command });
    },
    export(recoveryId: string): Promise<RecoveryExportResult> {
      return send({ type: "tabfolio:export-recovery-record", recoveryId });
    },
    remove(command: RecoveryRemoveCommand): Promise<RecoveryRemoveResult> {
      return send({
        type: "tabfolio:remove-recovery-record",
        recoveryId: command.recordId,
        expectedRevision: command.expectedRevision
      });
    }
  } as const;
}
