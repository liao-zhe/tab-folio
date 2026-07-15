import {
  deriveInternalMoveTracerChoices,
  type InternalMoveTracer,
  type InternalMoveTracerChoices,
  type InternalMoveTracerState
} from "./internalMoveTracer";
import type { PortableBookmarkBackup } from "../bookmarks/portableBookmarkBackup";
import type { SupportBundlePrepareResult } from "../diagnostics/supportDiagnostics";
import type { SemanticBookmarkNode } from "../bookmarks/categoryHomeLocator";
import type { FloatingBookmarkWorkspaceTerminalCode } from "../floating/floatingBookmarkWorkspace";

export type MountedInternalMoveTracer = Readonly<{
  dispose(): void;
}>;

export const INTERNAL_MOVE_TRACER_VISIBLE_CHOICE_LIMIT = 50;

export type InternalMoveTracerView = Readonly<{
  choices: InternalMoveTracerChoices;
  workspaceStatusLabel: string;
  snapshotMeta: string;
  originatingPageLabel: string;
  terminalGuidance?: string;
  refreshDisabled: boolean;
  selectionDisabled: boolean;
  moveDisabled: boolean;
  saveDisabled: boolean;
  backupDisabled: boolean;
  supportBundleDisabled: boolean;
  supportBundleDownloadDisabled: boolean;
  portableBackupNotice: string;
  portableBackupLimitations: readonly string[];
  supportBundleNotice: string;
  supportBundlePreviewJson?: string;
  resultLabel: string;
}>;

export function deriveInternalMoveTracerView(
  state: InternalMoveTracerState
): InternalMoveTracerView {
  const allChoices = deriveInternalMoveTracerChoices(state.workspaceState);
  const choices: InternalMoveTracerChoices = {
    bookmarks: visibleChoiceWindow(
      allChoices.bookmarks,
      state.selection.bookmarkId,
      INTERNAL_MOVE_TRACER_VISIBLE_CHOICE_LIMIT
    ),
    categories: visibleChoiceWindow(
      allChoices.categories,
      state.selection.categoryId,
      INTERNAL_MOVE_TRACER_VISIBLE_CHOICE_LIMIT
    )
  };
  const workspaceCurrent = state.workspaceState.status === "current";
  const terminal = state.workspaceState.status === "terminal";
  const busy = state.phase === "moving" || state.phase === "saving" || state.phase === "exporting" || state.phase === "preparing-diagnostics" || state.phase === "hydrating";
  const bookmarkSelected = allChoices.bookmarks.some(
    (choice) => choice.id === state.selection.bookmarkId
  );
  const categorySelected = allChoices.categories.some(
    (choice) => choice.id === state.selection.categoryId
  );
  const terminalPresentation = terminal
    ? terminalStatePresentation(state.workspaceState.code)
    : undefined;

  return {
    choices,
    workspaceStatusLabel: terminalPresentation?.statusLabel
      ?? workspaceStateLabel(state.workspaceState.status),
    snapshotMeta: state.workspaceState.snapshot
      ? `${countNodes(state.workspaceState.snapshot.roots)} native nodes in Native Bookmark Snapshot`
      : "No Native Bookmark Snapshot",
    originatingPageLabel: originatingPageLabel(state),
    ...(terminalPresentation === undefined
      ? {}
      : { terminalGuidance: terminalPresentation.guidance }),
    refreshDisabled: busy || state.phase === "disposed" || terminal,
    selectionDisabled: !workspaceCurrent || busy,
    moveDisabled: !workspaceCurrent
      || busy
      || !bookmarkSelected
      || !categorySelected,
    saveDisabled: !workspaceCurrent
      || busy
      || !categorySelected
      || state.originatingPageContext.status !== "available",
    backupDisabled: busy || state.phase === "disposed" || terminal,
    supportBundleDisabled: busy || state.phase === "disposed" || terminal,
    supportBundleDownloadDisabled: state.supportBundle === undefined || busy || state.phase === "disposed" || terminal,
    portableBackupNotice: "Portable Bookmark Backup is for manual browser import only.",
    portableBackupLimitations: [
      "Cannot preserve native ids",
      "Cannot preserve exact timestamps",
      "Cannot preserve exact placement semantics",
      "Cannot preserve operation attribution"
    ],
    supportBundleNotice: "Support Bundle is local JSON. Preview exactly what will be downloaded; no network request is made.",
    ...(state.supportBundle === undefined ? {} : { supportBundlePreviewJson: state.supportBundle.previewJson }),
    resultLabel: resultLabel(state)
  };
}

function visibleChoiceWindow(
  choices: readonly Readonly<{ id: string; label: string }>[],
  selectedId: string | undefined,
  limit: number
): readonly Readonly<{ id: string; label: string }>[] {
  if (choices.length <= limit) return choices;
  const visible = choices.slice(0, limit);
  if (selectedId === undefined || visible.some((choice) => choice.id === selectedId)) {
    return visible;
  }
  const selected = choices.find((choice) => choice.id === selectedId);
  if (!selected) return visible;
  return [...visible.slice(0, Math.max(0, limit - 1)), selected];
}

function terminalStatePresentation(
  code: FloatingBookmarkWorkspaceTerminalCode
): Readonly<{ statusLabel: string; guidance: string }> {
  switch (code) {
    case "protocol-incompatible":
      return {
        statusLabel: "Update required",
        guidance: "Reload the TabFolio extension, then close and reopen this tracer."
      };
    case "extension-context-invalidated":
      return {
        statusLabel: "Reopen required",
        guidance: "Close and reopen this tracer to reconnect to TabFolio."
      };
    case "invalid-response":
      return {
        statusLabel: "Restart required",
        guidance: "Close and reopen this tracer. If the error returns, reload TabFolio."
      };
  }
}

export function mountInternalMoveTracer(input: Readonly<{
  root: HTMLElement;
  tracer: InternalMoveTracer;
}>): MountedInternalMoveTracer {
  const shell = element("div", "tracer-shell");
  const header = element("header", "tracer-header");
  const brand = element("div", "tracer-brand");
  brand.append(
    textElement("strong", "tracer-product", "TabFolio"),
    textElement("span", "tracer-edition", "Workspace")
  );
  const refreshButton = textElement("button", "refresh-button", "Refresh");
  refreshButton.type = "button";
  refreshButton.title = "Refresh Native Bookmark Snapshot";
  header.append(brand, refreshButton);

  const workspaceBand = element("section", "workspace-band");
  workspaceBand.setAttribute("aria-labelledby", "workspace-heading");
  const workspaceHeading = textElement("h2", "section-label", "Workspace");
  workspaceHeading.id = "workspace-heading";
  const workspaceStatus = element("output", "workspace-status");
  const workspaceDot = element("span", "status-dot");
  workspaceDot.setAttribute("aria-hidden", "true");
  const workspaceStatusText = element("span", "workspace-status-text");
  workspaceStatus.append(workspaceDot, workspaceStatusText);
  const snapshotMeta = element("p", "snapshot-meta");
  const terminalGuidance = element("p", "terminal-guidance");
  terminalGuidance.setAttribute("role", "alert");
  terminalGuidance.hidden = true;
  workspaceBand.append(
    workspaceHeading, workspaceStatus, snapshotMeta, terminalGuidance
  );

  const backupBand = element("section", "portable-backup-band");
  backupBand.setAttribute("aria-labelledby", "portable-backup-heading");
  const backupHeading = textElement("h2", "section-label", "Portable Bookmark Backup");
  backupHeading.id = "portable-backup-heading";
  const backupNotice = element("p", "portable-backup-notice");
  const backupLimits = element("ul", "portable-backup-limits");
  const backupButton = textElement("button", "backup-button", "Download Portable Bookmark Backup");
  backupButton.type = "button";
  backupBand.append(backupHeading, backupNotice, backupLimits, backupButton);
  const supportBand = element("section", "support-bundle-band");
  supportBand.setAttribute("aria-labelledby", "support-bundle-heading");
  const supportHeading = textElement("h2", "section-label", "Support Bundle");
  supportHeading.id = "support-bundle-heading";
  const supportNotice = element("p", "support-bundle-notice");
  const supportPreview = element("pre", "support-bundle-preview");
  supportPreview.setAttribute("aria-label", "Support Bundle JSON preview");
  const supportButton = textElement("button", "support-button", "Preview Support Bundle");
  supportButton.type = "button";
  const supportDownloadButton = textElement("button", "support-download-button", "Download Previewed Support Bundle");
  supportDownloadButton.type = "button";
  supportBand.append(supportHeading, supportNotice, supportPreview, supportButton, supportDownloadButton);
  const pageBand = element("section", "originating-page-band");
  pageBand.setAttribute("aria-labelledby", "originating-page-heading");
  const pageHeading = textElement("h2", "section-label", "Captured page");
  pageHeading.id = "originating-page-heading";
  const pageTarget = element("p", "originating-page-target");
  pageBand.append(pageHeading, pageTarget);

  const form = element("form", "move-form");
  const bookmarkField = selectField("bookmark-select", "Bookmark");
  const categoryField = selectField("category-select", "Destination category");
  const moveButton = textElement("button", "move-button", "Move bookmark");
  moveButton.type = "submit";
  const saveButton = textElement("button", "save-button", "Save captured page");
  saveButton.type = "button";
  const result = element("output", "move-result");
  result.setAttribute("aria-live", "polite");
  form.append(bookmarkField.field, categoryField.field, moveButton, saveButton, result);

  shell.append(header, workspaceBand, backupBand, supportBand, pageBand, form);
  input.root.replaceChildren(shell);

  const render = (state: InternalMoveTracerState) => {
    const view = deriveInternalMoveTracerView(state);
    installOptions(
      bookmarkField.select,
      "Select bookmark",
      view.choices.bookmarks,
      state.selection.bookmarkId
    );
    installOptions(
      categoryField.select,
      "Select category",
      view.choices.categories,
      state.selection.categoryId
    );

    bookmarkField.select.disabled = view.selectionDisabled;
    categoryField.select.disabled = view.selectionDisabled;
    refreshButton.disabled = view.refreshDisabled;
    moveButton.disabled = view.moveDisabled;
    saveButton.disabled = view.saveDisabled;
    backupButton.disabled = view.backupDisabled;
    supportButton.disabled = view.supportBundleDisabled;
    supportDownloadButton.disabled = view.supportBundleDownloadDisabled;

    backupNotice.textContent = view.portableBackupNotice;
    supportNotice.textContent = view.supportBundleNotice;
    supportPreview.textContent = view.supportBundlePreviewJson ?? "No Support Bundle prepared yet.";
    supportPreview.dataset.ready = String(view.supportBundlePreviewJson !== undefined);

    backupLimits.replaceChildren(...view.portableBackupLimitations.map((limitation) => {
      const item = document.createElement("li");
      item.textContent = limitation;
      return item;
    }));

    workspaceStatus.dataset.status = state.workspaceState.status;
    workspaceStatusText.textContent = view.workspaceStatusLabel;
    snapshotMeta.textContent = view.snapshotMeta;
    terminalGuidance.textContent = view.terminalGuidance ?? "";
    terminalGuidance.hidden = view.terminalGuidance === undefined;
    pageTarget.textContent = view.originatingPageLabel;
    pageTarget.dataset.status = state.originatingPageContext.status;
    result.textContent = view.resultLabel;
    result.dataset.phase = state.phase;
    result.dataset.terminal = String(state.workspaceState.status === "terminal");
  };

  bookmarkField.select.addEventListener("change", () => {
    input.tracer.selectBookmark(bookmarkField.select.value || undefined);
  });
  categoryField.select.addEventListener("change", () => {
    input.tracer.selectCategory(categoryField.select.value || undefined);
  });
  refreshButton.addEventListener("click", () => {
    void input.tracer.refresh().catch(() => undefined);
  });
  saveButton.addEventListener("click", () => {
    void input.tracer.saveOriginatingPage().catch(() => undefined);
  });
  backupButton.addEventListener("click", () => {
    void input.tracer.exportPortableBookmarkBackup(triggerPortableBookmarkBackupDownload).catch(() => undefined);
  });
  supportButton.addEventListener("click", () => {
    void input.tracer.prepareSupportBundle().catch(() => undefined);
  });
  supportDownloadButton.addEventListener("click", () => {
    try {
      input.tracer.downloadPreparedSupportBundle(triggerSupportBundleDownload);
    } catch {
      // The button is disabled unless a prepared bundle exists.
    }
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void input.tracer.move().catch(() => undefined);
  });

  const unsubscribe = input.tracer.subscribe(render);
  render(input.tracer.state());
  void input.tracer.start().catch(() => undefined);

  return {
    dispose() {
      unsubscribe();
      input.tracer.dispose();
      input.root.replaceChildren();
    }
  };
}

export function triggerPortableBookmarkBackupDownload(backup: PortableBookmarkBackup): void {
  const url = URL.createObjectURL(new Blob([backup.html], { type: backup.mimeType }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = backup.filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.append(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    URL.revokeObjectURL(url);
  }
}
export function triggerSupportBundleDownload(bundle: SupportBundlePrepareResult): void {
  const url = URL.createObjectURL(new Blob([bundle.downloadJson], { type: bundle.mimeType }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = bundle.filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.append(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    URL.revokeObjectURL(url);
  }
}function selectField(id: string, label: string): Readonly<{
  field: HTMLDivElement;
  select: HTMLSelectElement;
}> {
  const field = element("div", "field");
  const fieldLabel = textElement("label", "field-label", label);
  fieldLabel.htmlFor = id;
  const select = element("select", "field-select");
  select.id = id;
  field.append(fieldLabel, select);
  return { field, select };
}

function installOptions(
  select: HTMLSelectElement,
  placeholder: string,
  choices: readonly Readonly<{ id: string; label: string }>[],
  selectedId: string | undefined
): void {
  const placeholderOption = document.createElement("option");
  placeholderOption.value = "";
  placeholderOption.textContent = placeholder;
  select.replaceChildren(
    placeholderOption,
    ...choices.map((choice) => {
      const option = document.createElement("option");
      option.value = choice.id;
      option.textContent = choice.label;
      return option;
    })
  );
  select.value = selectedId && choices.some((choice) => choice.id === selectedId)
    ? selectedId
    : "";
}

function workspaceStateLabel(status: InternalMoveTracerState["workspaceState"]["status"]): string {
  switch (status) {
    case "current":
      return "Current";
    case "uncertain":
      return "Refresh required";
    case "disposed":
      return "Closed";
    default:
      return "Unavailable";
  }
}

function originatingPageLabel(state: InternalMoveTracerState): string {
  const context = state.originatingPageContext;
  if (context.status !== "available") return "No captured HTTP(S) page. Click the browser action from a page to enable Save.";
  return `${context.title} (${context.domain})`;
}

function resultLabel(state: InternalMoveTracerState): string {
  if (state.workspaceState.status === "terminal") {
    return "Actions are blocked until this tracer is reopened";
  }
  if (state.failure) return "Operation failed";
  switch (state.phase) {
    case "hydrating":
      return "Refreshing snapshot";
    case "moving":
      return "Moving bookmark";
    case "saving":
      return "Saving captured page";
    case "exporting":
      return "Preparing Portable Bookmark Backup";
    case "preparing-diagnostics":
      return "Preparing Support Bundle";
    case "settled":
      if (state.supportBundle !== undefined) return "Support Bundle preview ready";
      if (state.lastPortableBackup?.status === "available") {
        return state.lastPortableBackup.omittedNodes
          ? `Portable Bookmark Backup downloaded (${state.lastPortableBackup.omittedNodes} omitted)`
          : "Portable Bookmark Backup downloaded";
      }
      if (state.lastPortableBackup?.status === "snapshot-unavailable") return "Portable Bookmark Backup unavailable";
      return state.lastOutcomeStatus === "completed" ? "Move completed" : "Move settled";
    case "ready":
      return state.workspaceState.status === "current" ? "Ready" : "Workspace unavailable";
    case "disposed":
      return "Closed";
    default:
      return "";
  }
}

function countNodes(nodes: readonly SemanticBookmarkNode[]): number {
  return nodes.reduce((count, node) => count + 1 + countNodes(node.children), 0);
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string
): HTMLElementTagNameMap[K] {
  const output = document.createElement(tag);
  output.className = className;
  return output;
}

function textElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text: string
): HTMLElementTagNameMap[K] {
  const output = element(tag, className);
  output.textContent = text;
  return output;
}
