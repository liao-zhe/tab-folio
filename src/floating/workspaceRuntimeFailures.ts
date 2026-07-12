import { RuntimePortFailure } from "../extension/runtimeMessaging";
import { WorkspaceSnapshotWriteBlocked } from "./workspaceSnapshotGate";

export type WorkspaceStorageFailureCode = "workspace-storage-write-failed";

export class WorkspaceStorageFailure extends Error {
  readonly kind = "workspace-storage-failure";
  readonly name = "WorkspaceStorageFailure";

  constructor(
    readonly code: WorkspaceStorageFailureCode,
    readonly diagnostic?: string
  ) {
    super(code);
  }
}

export function workspaceRuntimeFailureMessage(error: unknown): string | undefined {
  if (error instanceof WorkspaceStorageFailure) {
    return "本地设置保存失败，请重试";
  }
  if (
    error instanceof RuntimePortFailure
    || error instanceof WorkspaceSnapshotWriteBlocked
  ) {
    return "书签状态需要刷新，暂时只能查看";
  }
  return undefined;
}
