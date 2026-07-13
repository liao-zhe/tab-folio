import { describe, expect, it } from "vitest";
import type { RestorePreview } from "../../../src/bookmarks/bookmarkRestorePreview";
import {
  renderRecoveryPanel
} from "../../../src/floating/recoveryPanel";
import {
  createFloatingRecoveryRuntimeClient,
  exportRecoveryRecordThroughRuntime,
  type RecoveryRuntimeDataSender
} from "../../../src/floating/recoveryRuntimeClient";
import {
  RECOVERY_RECORD_SCHEMA_VERSION,
  type RecoveryJsonValue,
  type RecoveryRecord
} from "../../../src/recovery/recoveryRepository";

describe("visible Recovery workflow", () => {
  it("sends every explicit review action through the public runtime seam", async () => {
    const messages: unknown[] = [];
    const send: RecoveryRuntimeDataSender = async <T>(message: unknown) => {
      messages.push(structuredClone(message));
      return undefined as T;
    };
    const client = createFloatingRecoveryRuntimeClient(send);

    await client.list();
    await client.preview({
      recoveryId: "recovery-1",
      expectedRevision: 4,
      excludedItemIds: ["restore-item"]
    });
    await client.apply({
      recoveryId: "recovery-1",
      expectedRevision: 5,
      previewToken: "preview-token"
    });
    await client.prepareExport({ recordId: "recovery-1", expectedRevision: 5 });
    await client.confirmExportRelease({ recordId: "recovery-1", expectedRevision: 5 });
    await client.remove({ recordId: "recovery-1", expectedRevision: 5 });

    expect(messages).toEqual([
      { type: "tabfolio:list-recovery-records" },
      {
        type: "tabfolio:preview-restore",
        recoveryId: "recovery-1",
        expectedRevision: 4,
        excludedItemIds: ["restore-item"]
      },
      {
        type: "tabfolio:apply-restore-preview",
        recoveryId: "recovery-1",
        expectedRevision: 5,
        previewToken: "preview-token"
      },
      {
        type: "tabfolio:prepare-recovery-export",
        recoveryId: "recovery-1",
        expectedRevision: 5
      },
      {
        type: "tabfolio:confirm-recovery-export-release",
        recoveryId: "recovery-1",
        expectedRevision: 5
      },
      {
        type: "tabfolio:remove-recovery-record",
        recoveryId: "recovery-1",
        expectedRevision: 5
      }
    ]);
  });

  it("downloads prepared evidence before confirming its release", async () => {
    const events: string[] = [];
    const client = createFloatingRecoveryRuntimeClient(async <T>(message: unknown) => {
      const type = (message as { type: string }).type;
      events.push(type);
      return (type === "tabfolio:prepare-recovery-export"
        ? {
            status: "prepared",
            recordId: "recovery-1",
            sourceRevision: 5,
            bytes: "prepared evidence"
          }
        : {
            status: "released",
            recordId: "recovery-1",
            exportedRevision: 5,
            releasedRevision: 6
          }) as T;
    });

    await expect(exportRecoveryRecordThroughRuntime({
      client,
      command: { recordId: "recovery-1", expectedRevision: 5 },
      download(bytes) {
        events.push(`download:${bytes}`);
      }
    })).resolves.toEqual({
      status: "released",
      recordId: "recovery-1",
      exportedRevision: 5,
      releasedRevision: 6
    });
    expect(events).toEqual([
      "tabfolio:prepare-recovery-export",
      "download:prepared evidence",
      "tabfolio:confirm-recovery-export-release"
    ]);
  });

  it("does not confirm release when the download trigger throws", async () => {
    const messages: unknown[] = [];
    const client = createFloatingRecoveryRuntimeClient(async <T>(message: unknown) => {
      messages.push(structuredClone(message));
      return {
        status: "prepared",
        recordId: "recovery-1",
        sourceRevision: 5,
        bytes: "prepared evidence"
      } as T;
    });

    await expect(exportRecoveryRecordThroughRuntime({
      client,
      command: { recordId: "recovery-1", expectedRevision: 5 },
      download() {
        throw new Error("download trigger failed");
      }
    })).rejects.toThrow("download trigger failed");
    expect(messages).toEqual([{
      type: "tabfolio:prepare-recovery-export",
      recoveryId: "recovery-1",
      expectedRevision: 5
    }]);
  });

  it("reports confirmation failure only after the download was triggered", async () => {
    const events: string[] = [];
    const client = createFloatingRecoveryRuntimeClient(async <T>(message: unknown) => {
      const type = (message as { type: string }).type;
      events.push(type);
      return (type === "tabfolio:prepare-recovery-export"
        ? {
            status: "prepared",
            recordId: "recovery-1",
            sourceRevision: 5,
            bytes: "prepared evidence"
          }
        : { status: "unavailable" }) as T;
    });

    await expect(exportRecoveryRecordThroughRuntime({
      client,
      command: { recordId: "recovery-1", expectedRevision: 5 },
      download() {
        events.push("download");
      }
    })).resolves.toEqual({ status: "unavailable" });
    expect(events).toEqual([
      "tabfolio:prepare-recovery-export",
      "download",
      "tabfolio:confirm-recovery-export-release"
    ]);
  });

  it("removes released uncertain evidence from the in-app Recovery workflow", () => {
    const preview = restorePreview();
    const record: RecoveryRecord = {
      ...recoveryRecord(preview),
      revision: 5,
      state: "indeterminate",
      protection: "evictable",
      review: {
        status: "resolved",
        resolution: { disposition: "exported", exportedRevision: 4 }
      },
      evidenceDisposition: { status: "exported", exportedRevision: 4 }
    };

    expect(renderRecoveryPanel({
      records: [record],
      selectedRecoveryId: record.id,
      actionClass: (action, tone) => `${tone}:${action}`,
      icon: (name) => `[${name}]`
    })).toBe("");
  });

  it("renders target/current drift, a restore exclusion, and read-only conflict", () => {
    const preview = restorePreview();
    const html = renderRecoveryPanel({
      records: [recoveryRecord(preview)],
      selectedRecoveryId: "recovery-1",
      preview,
      actionClass: (action, tone) => `${tone}:${action}`,
      icon: (name) => `[${name}]`
    });

    expect(html).toContain("目标 original-parent / 2 · 当前 moved-parent / 4");
    expect(html).toContain("书签状态已变化");
    expect(html).toContain('name="tabfolio-recovery-excluded"');
    expect(html).toContain('data-tabfolio-recovery-item-id="restore-item"');
    expect(html.match(/name="tabfolio-recovery-excluded"/g)).toHaveLength(1);
    expect(html).toContain("存在冲突");
    expect(html).toContain('data-tabfolio-action="recovery-preview"');
    expect(html).toContain('data-tabfolio-action="recovery-apply"');
    expect(html).toContain('data-tabfolio-action="recovery-export"');
    expect(html).toContain('data-tabfolio-action="recovery-remove"');
  });
});

function restorePreview(): RestorePreview {
  return {
    sourceRecoveryId: "recovery-1",
    sourceRevision: 3,
    token: "preview-token",
    items: [
      {
        itemId: "restore-item",
        inputIndex: 0,
        status: "restore",
        target: {
          node: {
            id: "deleted-bookmark",
            kind: "bookmark",
            title: "Deleted bookmark",
            url: "https://restore.example/",
            parentId: "original-parent",
            index: 1
          },
          parents: []
        }
      },
      {
        itemId: "conflict-item",
        inputIndex: 1,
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
            title: "Moved bookmark",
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
      }
    ]
  };
}

function recoveryRecord(preview: RestorePreview): RecoveryRecord {
  return {
    schemaVersion: RECOVERY_RECORD_SCHEMA_VERSION,
    id: "recovery-1",
    revision: 4,
    createdAt: 1_000,
    updatedAt: 2_000,
    operation: "delete-bookmarks",
    state: "partial",
    protection: "protected",
    userPinned: false,
    preOperationFacts: {},
    plan: {},
    expectedAfterState: {},
    effects: [{ id: "remove-bookmark", state: "succeeded" }],
    review: {
      status: "active-preview",
      basedOnRevision: 3,
      preview: preview as unknown as RecoveryJsonValue
    }
  };
}
