import type {
  DirectUndoOperation,
  RestorePreviewCommand,
  RestorePreviewDispatchResult,
  WriteThroughOutcome
} from "../background/bookmarkOperationDispatcher";
import type {
  RecoveryExportPrepareCommand,
  RecoveryExportPrepareResult,
  RecoveryExportReleaseCommand,
  RecoveryExportReleaseResult,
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
    directUndo(command: DirectUndoOperation): Promise<WriteThroughOutcome> {
      return send({
        type: "tabfolio:direct-undo",
        recoveryId: command.recoveryId
      });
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
    prepareExport(command: RecoveryExportPrepareCommand): Promise<RecoveryExportPrepareResult> {
      return send({
        type: "tabfolio:prepare-recovery-export",
        recoveryId: command.recordId,
        expectedRevision: command.expectedRevision
      });
    },
    confirmExportRelease(
      command: RecoveryExportReleaseCommand
    ): Promise<RecoveryExportReleaseResult> {
      return send({
        type: "tabfolio:confirm-recovery-export-release",
        recoveryId: command.recordId,
        expectedRevision: command.expectedRevision
      });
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

export type FloatingRecoveryRuntimeClient = ReturnType<
  typeof createFloatingRecoveryRuntimeClient
>;

export type DirectUndoRecoveryWorkflowResult = Readonly<{
  outcome: WriteThroughOutcome;
  records: RecoveryListResult;
}>;

export async function directUndoRecoveryRecordThroughRuntime(input: Readonly<{
  client: Pick<FloatingRecoveryRuntimeClient, "directUndo" | "list">;
  command: DirectUndoOperation;
}>): Promise<DirectUndoRecoveryWorkflowResult> {
  const outcome = await input.client.directUndo(input.command);
  const records = await input.client.list();
  return { outcome, records };
}

export type RecoveryExportWorkflowResult =
  | Exclude<RecoveryExportPrepareResult, { status: "prepared" }>
  | RecoveryExportReleaseResult;

export async function exportRecoveryRecordThroughRuntime(input: Readonly<{
  client: Pick<
    FloatingRecoveryRuntimeClient,
    "prepareExport" | "confirmExportRelease"
  >;
  command: RecoveryExportPrepareCommand;
  download(bytes: string): void;
}>): Promise<RecoveryExportWorkflowResult> {
  const prepared = await input.client.prepareExport(input.command);
  if (prepared.status !== "prepared") return prepared;
  input.download(prepared.bytes);
  return input.client.confirmExportRelease({
    recordId: prepared.recordId,
    expectedRevision: prepared.sourceRevision
  });
}
