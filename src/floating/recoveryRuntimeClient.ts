import type { PlatformTreeProjection } from "../bookmarks/categoryHomeLocator";
import type {
  DirectUndoOperation,
  RecoveryReviewListResult,
  RestorePreviewCommand,
  RestorePreviewDispatchResult,
  WriteThroughOutcome
} from "../background/bookmarkOperationDispatcher";
import type {
  RecoveryExportPrepareCommand,
  RecoveryExportPrepareResult,
  RecoveryExportReleaseCommand,
  RecoveryExportReleaseResult,
  RecoveryRemoveCommand,
  RecoveryRemoveResult
} from "../recovery/recoveryRepository";

export type RecoveryRuntimeDataSender = <T>(message: unknown) => Promise<T>;

export type RecoveryPreviewApplyCommand = Readonly<{
  recoveryId: string;
  expectedRevision: number;
  previewToken: string;
}>;

export function createFloatingRecoveryRuntimeClient(send: RecoveryRuntimeDataSender) {
  return {
    list(): Promise<RecoveryReviewListResult> {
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
    apply(command: RecoveryPreviewApplyCommand): Promise<WriteThroughOutcome> {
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

export type RecoveryWriteWorkflowResult = Readonly<{
  outcome: WriteThroughOutcome;
  records?: RecoveryReviewListResult;
}>;

type InstallKnownRecoverySnapshot = (
  snapshot: PlatformTreeProjection
) => void | Promise<void>;

export async function directUndoRecoveryRecordThroughRuntime(input: Readonly<{
  client: Pick<FloatingRecoveryRuntimeClient, "directUndo" | "list">;
  command: DirectUndoOperation;
  installKnownSnapshot: InstallKnownRecoverySnapshot;
}>): Promise<RecoveryWriteWorkflowResult> {
  return executeRecoveryWriteWorkflow({
    dispatch: () => input.client.directUndo(input.command),
    list: () => input.client.list(),
    installKnownSnapshot: input.installKnownSnapshot
  });
}

export async function applyRecoveryPreviewThroughRuntime(input: Readonly<{
  client: Pick<FloatingRecoveryRuntimeClient, "apply" | "list">;
  command: RecoveryPreviewApplyCommand;
  installKnownSnapshot: InstallKnownRecoverySnapshot;
}>): Promise<RecoveryWriteWorkflowResult> {
  return executeRecoveryWriteWorkflow({
    dispatch: () => input.client.apply(input.command),
    list: () => input.client.list(),
    installKnownSnapshot: input.installKnownSnapshot
  });
}

async function executeRecoveryWriteWorkflow(input: Readonly<{
  dispatch(): Promise<WriteThroughOutcome>;
  list(): Promise<RecoveryReviewListResult>;
  installKnownSnapshot: InstallKnownRecoverySnapshot;
}>): Promise<RecoveryWriteWorkflowResult> {
  const outcome = await input.dispatch();
  if ("snapshot" in outcome) {
    await input.installKnownSnapshot(outcome.snapshot);
  }
  try {
    return { outcome, records: await input.list() };
  } catch {
    return { outcome };
  }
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
