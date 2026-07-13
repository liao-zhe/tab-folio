import type {
  RestorePreview,
  RestorePreviewItem
} from "../bookmarks/bookmarkRestorePreview";
import type { DirectUndoOperation } from "../background/bookmarkOperationDispatcher";
import type { RecoveryRecord } from "../recovery/recoveryRepository";

export type RecoveryPanelRecord = RecoveryRecord & Readonly<{
  directUndo?: DirectUndoOperation;
}>;

export function directUndoCommandForRecoveryRecord(
  record: RecoveryPanelRecord
): DirectUndoOperation | undefined {
  const command = record.directUndo;
  return record.evidenceDisposition?.status !== "exported"
    && record.review?.status !== "active-preview"
    && record.state === "completed"
    && command?.recoveryId === record.id
    ? command
    : undefined;
}

type RecoveryPanelInput = Readonly<{
  records: readonly RecoveryPanelRecord[];
  selectedRecoveryId?: string;
  preview?: RestorePreview;
  actionClass(action: string, tone: "primary" | "secondary"): string;
  icon(name: "download" | "trash" | "undo"): string;
}>;

export function listReviewableRecoveryRecords(
  records: readonly RecoveryPanelRecord[]
): RecoveryPanelRecord[] {
  return records.filter((record) =>
    record.evidenceDisposition?.status !== "exported"
    && (
      directUndoCommandForRecoveryRecord(record) !== undefined
      || record.review?.status === "active-preview"
      || record.state === "partial"
      || record.state === "indeterminate"
      || record.state === "interrupted-before-effects"
      || record.state === "interrupted-with-effects"
    )
  );
}

export function parseRestorePreview(value: unknown): RestorePreview | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const candidate = value as Partial<RestorePreview>;
  if (typeof candidate.sourceRecoveryId !== "string"
    || typeof candidate.sourceRevision !== "number"
    || typeof candidate.token !== "string"
    || !Array.isArray(candidate.items)
    || !candidate.items.every(isRestorePreviewItem)) {
    return undefined;
  }
  return candidate as RestorePreview;
}

export function renderRecoveryPanel(input: RecoveryPanelInput): string {
  const records = listReviewableRecoveryRecords(input.records);
  if (records.length === 0) return "";
  const selected = records.find((record) => record.id === input.selectedRecoveryId) ?? records[0];
  const preview = selected.id === input.preview?.sourceRecoveryId
    ? input.preview
    : selected.review?.status === "active-preview"
      ? parseRestorePreview(selected.review.preview)
      : undefined;
  const options = records.map((record) => `
    <option value="${escapeAttribute(record.id)}" ${record.id === selected.id ? "selected" : ""}>
      ${escapeHtml(recoveryOperationLabel(record.operation))} · ${escapeHtml(recoveryStateLabel(record.state))}
    </option>
  `).join("");
  const rows = preview?.items.map(recoveryPreviewRow).join("") ?? "";
  const directUndo = directUndoCommandForRecoveryRecord(selected);
  const canApply = preview !== undefined && (
    preview.items.some((item) => item.status === "restore")
    || preview.items.every((item) => item.status === "already-restored" || item.status === "excluded")
  );

  return `
    <section class="tabfolio-migration-panel" aria-label="书签恢复">
      <div class="tabfolio-preview-head">
        <span>
          <strong>书签恢复</strong>
          <small>${records.length} 条记录待处理 · revision ${selected.revision}</small>
        </span>
        <label>
          <span class="tabfolio-preview-failed">${escapeHtml(recoveryStateLabel(selected.state))}</span>
          <select name="tabfolio-recovery-record" aria-label="选择恢复记录">${options}</select>
        </label>
      </div>
      ${rows ? `<div class="tabfolio-preview-list">${rows}</div>` : `<div class="tabfolio-preview-extra">此记录尚未生成恢复预览。</div>`}
      <div class="tabfolio-tool-actions">
        ${directUndo
          ? `<button class="${input.actionClass("recovery-direct-undo", "primary")}" type="button" data-tabfolio-action="recovery-direct-undo" data-tabfolio-recovery-id="${escapeAttribute(selected.id)}">${input.icon("undo")}直接撤销</button>`
          : ""}
        <button class="${input.actionClass("recovery-preview", "secondary")}" type="button" data-tabfolio-action="recovery-preview" data-tabfolio-recovery-id="${escapeAttribute(selected.id)}">${preview ? "刷新预览" : "生成预览"}</button>
        <button class="${input.actionClass("recovery-export", "secondary")}" type="button" data-tabfolio-action="recovery-export" data-tabfolio-recovery-id="${escapeAttribute(selected.id)}">${input.icon("download")}导出记录</button>
        <button class="${input.actionClass("recovery-remove", "secondary")}" type="button" data-tabfolio-action="recovery-remove" data-tabfolio-recovery-id="${escapeAttribute(selected.id)}">${input.icon("trash")}移除记录</button>
        <button class="${input.actionClass("recovery-apply", "primary")}" type="button" data-tabfolio-action="recovery-apply" data-tabfolio-recovery-id="${escapeAttribute(selected.id)}" ${canApply ? "" : "disabled"}>应用恢复</button>
      </div>
    </section>
  `;
}

function isRestorePreviewItem(value: unknown): value is RestorePreviewItem {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Partial<RestorePreviewItem>;
  return typeof item.itemId === "string"
    && typeof item.inputIndex === "number"
    && ["restore", "already-restored", "conflict", "unavailable", "excluded"]
      .includes(item.status ?? "")
    && typeof item.target === "object"
    && item.target !== null;
}

function recoveryPreviewRow(item: RestorePreviewItem): string {
  const target = item.target.node;
  const current = item.current?.node;
  const changedLocation = item.changedLocation;
  const title = target?.title ?? current?.title ?? item.itemId;
  const expectedLocation = restoreLocationLabel(
    changedLocation?.expectedParentId ?? target?.parentId,
    changedLocation?.expectedIndex ?? target?.index
  );
  const actualLocation = restoreLocationLabel(
    changedLocation?.actualParentId ?? current?.parentId,
    changedLocation?.actualIndex ?? current?.index
  );
  const location = changedLocation
    ? `目标 ${expectedLocation} · 当前 ${actualLocation}`
    : `位置 ${expectedLocation}`;
  const canExclude = item.status === "restore" || item.status === "excluded";
  const control = canExclude
    ? `<label><input name="tabfolio-recovery-excluded" data-tabfolio-recovery-item-id="${escapeAttribute(item.itemId)}" type="checkbox" ${item.status === "excluded" ? "checked" : ""} />排除此项</label>`
    : `<span class="tabfolio-preview-failed">${escapeHtml(restoreStatusLabel(item.status))}</span>`;

  return `
    <div class="tabfolio-preview-row">
      <span class="tabfolio-favicon">${escapeHtml(restoreStatusLabel(item.status).charAt(0))}</span>
      <span class="tabfolio-preview-main">
        <strong title="${escapeAttribute(title)}">${escapeHtml(title)}</strong>
        <small>${escapeHtml(location)}${item.reason ? ` · ${escapeHtml(restoreReasonLabel(item.reason))}` : ""}</small>
      </span>
      ${control}
    </div>
  `;
}

function restoreLocationLabel(parentId: string | undefined, index: number | undefined): string {
  if (!parentId) return "位置不可用";
  return index === undefined ? parentId : `${parentId} / ${index + 1}`;
}

function restoreStatusLabel(status: RestorePreviewItem["status"]): string {
  const labels: Record<RestorePreviewItem["status"], string> = {
    restore: "可恢复",
    "already-restored": "已恢复",
    conflict: "存在冲突",
    unavailable: "不可恢复",
    excluded: "已排除"
  };
  return labels[status];
}

function restoreReasonLabel(reason: NonNullable<RestorePreviewItem["reason"]>): string {
  const labels: Record<NonNullable<RestorePreviewItem["reason"]>, string> = {
    "user-excluded": "用户已排除",
    "uncertain-effect": "原操作结果不确定",
    "target-parent-missing": "原文件夹已缺失",
    "target-parent-invalid": "原位置不可写入",
    "current-state-drifted": "书签状态已变化",
    "dependency-unavailable": "依赖项不可恢复",
    "unsupported-node-kind": "节点类型不支持"
  };
  return labels[reason];
}

function recoveryStateLabel(state: RecoveryRecord["state"]): string {
  const labels: Record<RecoveryRecord["state"], string> = {
    active: "执行中",
    completed: "已完成",
    failed: "失败",
    partial: "部分完成",
    indeterminate: "结果不确定",
    "interrupted-before-effects": "写入前中断",
    "interrupted-with-effects": "写入后中断",
    "active-preview": "待恢复",
    resolved: "已解决"
  };
  return labels[state];
}

function recoveryOperationLabel(operation: string): string {
  const labels: Readonly<Record<string, string>> = {
    "delete-bookmarks": "删除书签",
    "delete-category-folder": "删除分类",
    "move-bookmarks": "批量移动",
    "apply-classification-preview-compatibility": "分类整理",
    "apply-import-preview-compatibility": "导入书签",
    "restore-apply": "恢复操作"
  };
  return labels[operation] ?? operation;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function escapeAttribute(value: string): string {
  return escapeHtml(value).replace(/`/g, "&#096;");
}
