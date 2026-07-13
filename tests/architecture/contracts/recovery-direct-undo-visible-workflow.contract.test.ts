import { describe, expect, it } from "vitest";
import type { PlatformTreeProjection } from "../../../src/bookmarks/categoryHomeLocator";
import type { RestorePreview } from "../../../src/bookmarks/bookmarkRestorePreview";
import type { WriteThroughOutcome } from "../../../src/background/bookmarkOperationDispatcher";
import {
  renderRecoveryPanel,
  type RecoveryPanelRecord
} from "../../../src/floating/recoveryPanel";
import {
  createFloatingRecoveryRuntimeClient,
  directUndoRecoveryRecordThroughRuntime
} from "../../../src/floating/recoveryRuntimeClient";
import {
  RECOVERY_RECORD_SCHEMA_VERSION,
  type RecoveryJsonValue,
  type RecoveryRecord
} from "../../../src/recovery/recoveryRepository";

describe("visible Recovery Direct Undo workflow", () => {
  it.each(["completed", "partial", "rejected"] as const)(
    "installs a known %s Direct Undo Snapshot before refreshing Recovery records and settling",
    async (status) => {
      const snapshot = knownSnapshot();
      const outcome = knownSnapshotOutcome(status, snapshot);
      const events: string[] = [];
      const client = createFloatingRecoveryRuntimeClient(async <T>(message: unknown) => {
        const type = (message as { type: string }).type;
        events.push(type);
        return (type === "tabfolio:direct-undo"
          ? outcome
          : { status: "available", value: [] }) as T;
      });

      const workflow = directUndoRecoveryRecordThroughRuntime({
        client,
        command: { type: "direct-undo", recoveryId: "known-snapshot-recovery" },
        installKnownSnapshot(installed) {
          expect(installed).toBe(snapshot);
          events.push(`installed:${status}`);
        }
      });
      void workflow.then(() => events.push("settled"));

      await expect(workflow).resolves.toMatchObject({ outcome });
      expect(events).toEqual([
        "tabfolio:direct-undo",
        `installed:${status}`,
        "tabfolio:list-recovery-records",
        "settled"
      ]);
    }
  );

  it("preserves the typed Direct Undo outcome when Recovery refresh fails", async () => {
    const snapshot = knownSnapshot();
    const outcome = knownSnapshotOutcome("completed", snapshot);
    const events: string[] = [];
    const client = createFloatingRecoveryRuntimeClient(async <T>(message: unknown) => {
      const type = (message as { type: string }).type;
      events.push(type);
      if (type === "tabfolio:direct-undo") return outcome as T;
      throw new Error("Recovery refresh failed");
    });

    const result = await directUndoRecoveryRecordThroughRuntime({
      client,
      command: { type: "direct-undo", recoveryId: "accepted-recovery" },
      installKnownSnapshot(installed) {
        expect(installed).toBe(snapshot);
        events.push("installed");
      }
    });

    expect(result).toEqual({ outcome });
    expect(events).toEqual([
      "tabfolio:direct-undo",
      "installed",
      "tabfolio:list-recovery-records"
    ]);
  });

  it("keeps exact Direct Undo visible and refreshes drift into Restore Preview", async () => {
    const source = completedDirectUndoRecord();
    const preview = restorePreview();
    const drifted = driftedRecoveryRecord(preview);
    const messages: unknown[] = [];
    const client = createFloatingRecoveryRuntimeClient(async <T>(message: unknown) => {
      messages.push(structuredClone(message));
      return ((message as { type: string }).type === "tabfolio:direct-undo"
        ? {
            status: "rejected",
            code: "direct-undo-drifted",
            report: {
              operation: "direct-undo",
              items: [{
                inputIndex: 0,
                status: "rejected",
                code: "direct-undo-drifted"
              }]
            },
            recovery: {
              recordId: source.id,
              revision: drifted.revision,
              restorePreview: preview
            }
          }
        : { status: "available", value: [drifted] }) as T;
    });

    const before = renderRecoveryPanel({
      records: [source],
      selectedRecoveryId: source.id,
      actionClass: (action, tone) => `${tone}:${action}`,
      icon: (name) => `[${name}]`
    });
    expect(before).toContain('data-tabfolio-action="recovery-direct-undo"');
    expect(before).toContain(`data-tabfolio-recovery-id="${source.id}"`);

    const unsafeCompletedRecords = ["delete-bookmarks", "move-bookmarks"].map(
      (operation, index): RecoveryPanelRecord => ({
        ...source,
        id: `unsafe-completed-${index}`,
        operation,
        directUndo: undefined
      })
    );
    expect(renderRecoveryPanel({
      records: unsafeCompletedRecords,
      actionClass: (action, tone) => `${tone}:${action}`,
      icon: (name) => `[${name}]`
    })).toBe("");

    const result = await directUndoRecoveryRecordThroughRuntime({
      client,
      command: source.directUndo,
      installKnownSnapshot() {
        throw new Error("A no-Snapshot rejection must not claim a known Snapshot");
      }
    });

    expect(messages).toEqual([
      { type: "tabfolio:direct-undo", recoveryId: source.id },
      { type: "tabfolio:list-recovery-records" }
    ]);
    expect(result.outcome).toMatchObject({
      status: "rejected",
      code: "direct-undo-drifted",
      recovery: { recordId: source.id, restorePreview: preview }
    });
    const records = result.records;
    expect(records).toEqual({ status: "available", value: [drifted] });
    if (records?.status !== "available") throw new Error("Recovery refresh unavailable");

    const after = renderRecoveryPanel({
      records: records.value,
      selectedRecoveryId: source.id,
      actionClass: (action, tone) => `${tone}:${action}`,
      icon: (name) => `[${name}]`
    });
    expect(after).toContain("存在冲突");
    expect(after).toContain("目标 original-parent / 2 · 当前 moved-parent / 4");
    expect(after).toContain('data-tabfolio-action="recovery-apply"');
  });
});

function knownSnapshot(): PlatformTreeProjection {
  return {
    roots: [],
    categoryHomeIdentity: {
      status: "unsupported-platform",
      code: "platform-signature-mismatch"
    }
  };
}

function knownSnapshotOutcome(
  status: "completed" | "partial" | "rejected",
  snapshot: PlatformTreeProjection
): WriteThroughOutcome {
  if (status === "rejected") {
    return {
      status,
      code: "direct-undo-drifted",
      snapshot,
      report: {
        operation: "direct-undo",
        items: [{
          inputIndex: 0,
          status: "rejected",
          code: "direct-undo-drifted"
        }]
      }
    };
  }
  return {
    status,
    snapshot,
    report: {
      operation: "direct-undo",
      items: status === "completed"
        ? [{
            inputIndex: 0,
            status: "applied",
            code: "restore-applied",
            nativeId: "known-snapshot-node"
          }]
        : [{
            inputIndex: 0,
            status: "failed",
            code: "restore-effect-failed",
            diagnostic: "known partial outcome"
          }]
    }
  };
}

function completedDirectUndoRecord() {
  return {
    schemaVersion: RECOVERY_RECORD_SCHEMA_VERSION,
    id: "recovery-direct-undo",
    revision: 4,
    createdAt: 1_000,
    updatedAt: 2_000,
    operation: "move-bookmark",
    state: "completed",
    protection: "evictable",
    userPinned: false,
    preOperationFacts: {},
    plan: {},
    expectedAfterState: {},
    inversePlan: {},
    effects: [{ id: "move-bookmark", state: "succeeded" }],
    directUndo: {
      type: "direct-undo",
      recoveryId: "recovery-direct-undo"
    }
  } satisfies RecoveryPanelRecord;
}

function driftedRecoveryRecord(preview: RestorePreview): RecoveryRecord {
  return {
    schemaVersion: RECOVERY_RECORD_SCHEMA_VERSION,
    id: "recovery-direct-undo",
    revision: 5,
    createdAt: 1_000,
    updatedAt: 3_000,
    operation: "move-bookmark",
    state: "completed",
    protection: "protected",
    userPinned: false,
    preOperationFacts: {},
    plan: {},
    expectedAfterState: {},
    inversePlan: {},
    effects: [{ id: "move-bookmark", state: "succeeded" }],
    review: {
      status: "active-preview",
      basedOnRevision: 4,
      preview: preview as unknown as RecoveryJsonValue
    }
  };
}

function restorePreview(): RestorePreview {
  return {
    sourceRecoveryId: "recovery-direct-undo",
    sourceRevision: 4,
    token: "preview-token",
    items: [{
      itemId: "conflict-item",
      inputIndex: 0,
      status: "conflict",
      target: {
        node: {
          id: "moved-bookmark",
          kind: "bookmark",
          title: "Moved bookmark",
          url: "https://conflict.example/",
          parentId: "original-parent",
          index: 1
        },
        parents: []
      },
      current: {
        node: {
          id: "moved-bookmark",
          kind: "bookmark",
          title: "Changed outside TabFolio",
          url: "https://conflict.example/",
          parentId: "moved-parent",
          index: 3
        },
        parents: []
      },
      changedLocation: {
        expectedParentId: "original-parent",
        expectedIndex: 1,
        actualParentId: "moved-parent",
        actualIndex: 3
      },
      reason: "current-state-drifted"
    }]
  };
}
