import { describe, expect, it } from "vitest";
import type { RestorePreview } from "../../../src/bookmarks/bookmarkRestorePreview";
import {
  renderRecoveryPanel
} from "../../../src/floating/recoveryPanel";
import {
  createFloatingRecoveryRuntimeClient,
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
    await client.export("recovery-1");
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
      { type: "tabfolio:export-recovery-record", recoveryId: "recovery-1" },
      {
        type: "tabfolio:remove-recovery-record",
        recoveryId: "recovery-1",
        expectedRevision: 5
      }
    ]);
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
