import { describe, expect, it } from "vitest";
import { RuntimePortFailure } from "../../../src/extension/runtimeMessaging";
import { WorkspaceSnapshotWriteBlocked } from "../../../src/floating/workspaceSnapshotGate";
import {
  WorkspaceStorageFailure,
  workspaceRuntimeFailureMessage
} from "../../../src/floating/workspaceRuntimeFailures";

describe("Workspace Runtime failure messages", () => {
  it("keeps raw Runtime diagnostics out of user-visible messages", () => {
    const canary = "RAW_RUNTIME_CANARY";
    const messages = [
      workspaceRuntimeFailureMessage(
        new WorkspaceStorageFailure("workspace-storage-write-failed", canary)
      ),
      workspaceRuntimeFailureMessage(
        new RuntimePortFailure("runtime-last-error", canary)
      ),
      workspaceRuntimeFailureMessage(
        new WorkspaceSnapshotWriteBlocked("uncertain")
      )
    ];

    expect(messages).toEqual([
      "本地设置保存失败，请重试",
      "书签状态需要刷新，暂时只能查看",
      "书签状态需要刷新，暂时只能查看"
    ]);
    expect(JSON.stringify(messages)).not.toContain(canary);
  });
});
