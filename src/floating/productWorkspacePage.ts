import "./productWorkspace.css";

import { buildCategorizedBookmarksHtml, type ExportCategory } from "../bookmarks/exportHtml";
import { buildNativeCategoryModel, type NativeBookmarkItem, type NativeCategoryDefinition } from "../bookmarks/nativeCategoryModel";
import type { WriteThroughOutcome } from "../background/bookmarkOperationDispatcher";
import type { OriginatingPageContextView } from "../background/originatingPageContext";
import {
  createClassificationPreviewModule,
  type ClassificationPreviewDestination,
  type ClassificationPreviewItem,
  type ClassificationPreviewModule,
  type ClassificationPreviewState
} from "../classification/classificationPreview";
import { createChromiumBackgroundBookmarkPort, type ChromiumBackgroundBookmarkRuntime } from "../extension/backgroundBookmarkPort";
import { RuntimeOperationFailure, RuntimePortFailure } from "../extension/runtimeMessaging";
import type {
  ProviderBookmarkSearchCommand,
  ProviderBookmarkSearchResponse,
  ProviderWebSuggestion
} from "../provider/bookmarkSearchProvider";
import type {
  ProviderConfigurationCommandResult,
  ProviderConfigurationView
} from "../provider/providerConfiguration";
import { createFloatingBookmarkWorkspace, FloatingBookmarkWorkspaceWriteBlocked, type FloatingBookmarkWorkspace, type FloatingBookmarkWorkspaceState } from "./floatingBookmarkWorkspace";

const BUILD_ID = "0.1.0-product-workspace";
const ALL = "all";
const DEFAULT_PROVIDER_MODEL = "gpt-4o-mini";
type Tool = "none" | "ai-search" | "ai-organize" | "settings" | "import" | "export" | "support";
type ProviderForm = { endpointBase: string; model: string; credential: string; clearCredential: boolean };
type ImportItem = Readonly<{ id: string; title: string; url: string; folderId: string; duplicate: boolean }>;
type PageState = {
  workspaceState: FloatingBookmarkWorkspaceState;
  context?: OriginatingPageContextView;
  categoryId: string;
  query: string;
  selected: Set<string>;
  tool: Tool;
  importText: string;
  importPreview?: readonly ImportItem[];
  status: string;
  busy?: string;
  supportPreview?: string;
  providerView?: ProviderConfigurationView;
  providerForm: ProviderForm;
  providerMessage: string;
  aiSearchQuery: string;
  aiSearchFollowUp: string;
  aiSearchResult?: ProviderBookmarkSearchResponse;
  aiSearchMessage: string;
  aiPreviewState?: ClassificationPreviewState;
  aiMessage: string;
};
type Category = Readonly<{ id: string; label: string; icon: string; accent: string; folderId?: string }>;
type Model = Readonly<{ categories: readonly Category[]; nativeCategories: readonly NativeCategoryDefinition[]; allItems: readonly NativeBookmarkItem[]; active: Category; activeItems: readonly NativeBookmarkItem[]; filtered: readonly NativeBookmarkItem[]; visible: readonly NativeBookmarkItem[] }>;

const allCategory: Category = { id: ALL, label: "全部书签", icon: "📚", accent: "#2563eb" };

export function mountProductWorkspacePage(root: HTMLElement): () => void {
  const runtime = globalThis.chrome?.runtime as ChromiumBackgroundBookmarkRuntime | undefined;
  if (!runtime) {
    root.innerHTML = unavailableShell("Extension runtime unavailable");
    return () => undefined;
  }
  const workspace = createFloatingBookmarkWorkspace({ connect: () => createChromiumBackgroundBookmarkPort({ runtime, clientBuild: BUILD_ID }) });
  const classification = createClassificationPreviewModule({
    workspace: { readSnapshot: () => readCurrentSnapshot(workspace) },
    dispatcher: { dispatch: (operation) => workspace.execute(operation) }
  });
  const state: PageState = {
    workspaceState: workspace.state(),
    categoryId: ALL,
    query: "",
    selected: new Set(),
    tool: "none",
    importText: "",
    status: "正在连接浏览器书签…",
    providerForm: { endpointBase: "https://api.openai.com/v1/", model: DEFAULT_PROVIDER_MODEL, credential: "", clearCredential: false },
    providerMessage: "AI Provider 尚未读取。",
    aiSearchQuery: "",
    aiSearchFollowUp: "",
    aiSearchMessage: "输入自然语言问题，TabFolio 会先用本地索引搜索；Provider 可用时会增强结果并返回网页建议。",
    aiMessage: "选择一些书签，或直接整理当前筛选结果。"
  };
  const render = () => { normalizeState(state); root.innerHTML = renderProductWorkspace(state); syncSelectAll(root, state); };
  const unsubWorkspace = workspace.subscribe((next) => { state.workspaceState = next; if (next.status === "current") state.status = "原生书签已连接"; render(); });
  const unsubContext = workspace.subscribeOriginatingPageContextInvalidation(() => { void refreshContext(workspace, state).finally(render); });
  const unsubClassification = classification.subscribe((next) => { state.aiPreviewState = next; render(); });
  bind(root, state, workspace, classification, render);
  render();
  void workspace.hydrate()
    .then(() => Promise.all([refreshContext(workspace, state), refreshProviderConfiguration(workspace, state)]))
    .catch((error: unknown) => { state.status = formatError(error); })
    .finally(render);
  return () => { unsubClassification(); classification.dispose(); unsubContext(); unsubWorkspace(); workspace.dispose(); };
}

export function renderProductWorkspace(state: PageState): string {
  const model = createModel(state);
  const selectedCount = model.filtered.filter((item) => state.selected.has(item.id)).length;
  const tone = state.workspaceState.status === "current" ? "info" : "warn";
  return `
<div id="tabfolio-floating-root" data-visible="true" data-minimized="false">
<section class="tabfolio-window" aria-label="TabFolio bookmark workspace">
<header class="tabfolio-topbar">
  <div class="tabfolio-brand-chip"><span class="tabfolio-brand-mark">${icon("archive")}</span><span><strong>TabFolio</strong><small>书签整理器</small></span></div>
  <label class="tabfolio-search">${icon("search")}<input name="tabfolio-search" value="${esc(state.query)}" placeholder="搜索标题、URL、路径" spellcheck="false" autocomplete="off" /></label>
  <div class="tabfolio-window-actions"><button class="tabfolio-language-toggle" type="button" data-tabfolio-action="refresh">刷新</button><button type="button" data-tabfolio-action="settings">${icon("settings")}</button></div>
</header>
<div class="tabfolio-main-scroll">
  <div class="tabfolio-runtime-banner" data-tone="${tone}">${esc(statusText(state))}</div>
  <div class="tabfolio-console-head">
    ${pageCard(state, model)}
    <div class="tabfolio-summary-strip">${metric("书签", model.allItems.length)}${metric(model.active.label, model.activeItems.length)}${metric("当前结果", model.filtered.length)}</div>
    <div class="tabfolio-tool-actions"><button class="${actionClass(state, "save-current", "primary")}" data-tabfolio-action="save-current" ${canSave(state, model) ? "" : "disabled"}>${icon("archive")}保存当前页</button><button class="${actionClass(state, "category-create")}" data-tabfolio-action="category-create">新建分类</button><label class="tabfolio-field"><span>分类名</span><input name="tabfolio-new-category" maxlength="40" placeholder="例如：工作资料" /></label></div>
  </div>
  <section class="tabfolio-category-section"><div class="tabfolio-section-heading"><h2>分类</h2><span>来自浏览器书签栏中的 TabFolio 分类文件夹</span></div><div class="tabfolio-category-grid">${model.categories.map((category) => categoryTile(category, count(category.id, model.allItems), model.active.id)).join("")}</div></section>
  <section class="tabfolio-workspace"><main class="tabfolio-list-panel"><div class="tabfolio-panel-title"><div><h2>当前分类：${esc(model.active.label)}</h2><span>${esc(state.status)}</span></div><span class="tabfolio-panel-meta">${selectAll(model.filtered, state.selected)}<small>${selectedCount ? `${selectedCount} / ` : ""}${model.filtered.length} 项</small></span></div>${bulkBar(state, model)}<div class="tabfolio-bookmark-list">${bookmarkList(state, model)}</div></main></section>
</div>
${state.tool === "none" ? "" : toolPanel(state, model)}
<footer class="tabfolio-action-dock"><span>AI 搜索、AI 整理、导入导出与设置都在扩展源页面内运行。</span><div><button class="${state.tool === "ai-search" ? "is-active" : ""}" data-tabfolio-action="ai-search">${icon("spark")}AI搜索</button><button class="${state.tool === "ai-organize" ? "is-active" : ""}" data-tabfolio-action="ai-organize">${icon("organize")}AI整理</button><button class="${state.tool === "import" ? "is-active" : ""}" data-tabfolio-action="import">${icon("upload")}导入</button><button class="${state.tool === "export" ? "is-active" : ""}" data-tabfolio-action="export">${icon("download")}导出</button><button class="${state.tool === "settings" ? "is-active" : ""}" data-tabfolio-action="settings">${icon("settings")}设置</button><button class="${state.tool === "support" ? "is-active" : ""}" data-tabfolio-action="support">${icon("support")}支持包</button></div></footer>
</section>
</div>`;
}

function bind(root: HTMLElement, state: PageState, workspace: FloatingBookmarkWorkspace, classification: ClassificationPreviewModule, render: () => void): void {
  root.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const url = target.closest<HTMLElement>("[data-tabfolio-open-url]")?.dataset.tabfolioOpenUrl;
    if (url) { event.preventDefault(); void openUrl(url); return; }
    const categoryId = target.closest<HTMLElement>("[data-tabfolio-category]")?.dataset.tabfolioCategory;
    if (categoryId) { state.categoryId = categoryId; state.selected.clear(); render(); return; }
    const actionSource = target.closest<HTMLElement>("[data-tabfolio-action]");
    const action = actionSource?.dataset.tabfolioAction;
    if (!action) return;
    event.preventDefault();
    void handle(action, actionSource, root, state, workspace, classification, render);
  });
  root.addEventListener("input", (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.name === "tabfolio-search") { state.query = target.value; render(); }
    if (target instanceof HTMLTextAreaElement && target.name === "tabfolio-import-text") { state.importText = target.value; state.importPreview = undefined; }
  });
  root.addEventListener("change", (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.name === "tabfolio-select-active") {
      const model = createModel(state);
      if (target.checked) model.filtered.forEach((item) => state.selected.add(item.id));
      else model.filtered.forEach((item) => state.selected.delete(item.id));
      render();
    }
    if (target instanceof HTMLInputElement && target.name === "tabfolio-bookmark-select") {
      const id = target.dataset.tabfolioBookmarkId;
      if (!id) return;
      if (target.checked) state.selected.add(id); else state.selected.delete(id);
      render();
    }
    if (target instanceof HTMLInputElement && target.name === "tabfolio-provider-clear") state.providerForm.clearCredential = target.checked;
    if (target instanceof HTMLSelectElement && target.name === "tabfolio-ai-preview-destination") {
      const previewId = target.dataset.tabfolioPreviewId;
      const destination = previewDestinationFromValue(target.value, createModel(state));
      if (!previewId || !destination) return;
      void run(state, "ai-organize-revise", render, async () => {
        await classification.revise(previewId, destination);
        state.aiMessage = "已更新整理建议。";
      });
    }
    if (target instanceof HTMLSelectElement && target.name === "tabfolio-move-category") {
      const bookmarkId = target.dataset.tabfolioBookmarkId;
      const folderId = target.value;
      if (!bookmarkId || !folderId) return;
      void run(state, "move-bookmark", render, async () => {
        const outcome = await workspace.execute({ type: "move-bookmark", bookmarkId, destination: { type: "category-folder", folderId } });
        state.status = describe(outcome, "已移动书签");
      });
    }
  });
}

async function handle(action: string, source: HTMLElement, root: HTMLElement, state: PageState, workspace: FloatingBookmarkWorkspace, classification: ClassificationPreviewModule, render: () => void): Promise<void> {
  if (action === "refresh") return run(state, action, render, async () => { await workspace.refresh(); await refreshContext(workspace, state); await refreshProviderConfiguration(workspace, state); state.status = "已刷新原生书签"; });
  if (action === "save-current") return saveCurrent(state, workspace, render);
  if (action === "category-create") return createCategory(root, state, workspace, render);
  if (action === "bookmark-delete") return deleteBookmarks(state, workspace, render, [source.dataset.tabfolioBookmarkId].filter(isString));
  if (action === "bookmark-reorder-up" || action === "bookmark-reorder-down") return reorderBookmark(state, workspace, render, source.dataset.tabfolioBookmarkId, action === "bookmark-reorder-up" ? "up" : "down");
  if (action === "bulk-move") return bulkMove(root, state, workspace, render);
  if (action === "bulk-delete") return deleteBookmarks(state, workspace, render, [...state.selected]);
  if (action === "bulk-clear") { state.selected.clear(); render(); return; }
  if (action === "ai-search" || action === "ai-organize" || action === "settings" || action === "import" || action === "export" || action === "support") { state.tool = state.tool === action ? "none" : action; if (state.tool === "settings") await refreshProviderConfiguration(workspace, state); render(); return; }
  if (action === "tool-close") { state.tool = "none"; render(); return; }
  if (action === "import-preview") { state.importPreview = createImportPreview(state); state.status = state.importPreview.length ? `已识别 ${state.importPreview.length} 条导入候选` : "没有识别到可导入 URL"; render(); return; }
  if (action === "import-apply") return applyImport(state, workspace, render);
  if (action === "export-current") { exportBookmarks(state, "current"); render(); return; }
  if (action === "export-all") { exportBookmarks(state, "all"); render(); return; }
  if (action === "portable-backup") return portableBackup(state, workspace, render);
  if (action === "support-export") return supportBundle(state, workspace, render);
  if (action === "ai-search-run") return runAiSearch(root, state, workspace, render, false);
  if (action === "ai-search-follow-up") return runAiSearch(root, state, workspace, render, true);
  if (action === "ai-search-clear") { state.aiSearchQuery = ""; state.aiSearchFollowUp = ""; state.aiSearchResult = undefined; state.aiSearchMessage = "输入自然语言问题，TabFolio 会先用本地索引搜索；Provider 可用时会增强结果并返回网页建议。"; render(); return; }
  if (action === "ai-search-open-bookmark") return openAiBookmarkResult(source, state, render);
  if (action === "ai-search-open-web") return openAiWebSuggestion(source, state, render);
  if (action === "ai-search-save-web") return saveAiWebSuggestion(source, state, workspace, render);
  if (action === "ai-organize-generate") return generateAiOrganize(state, classification, render);
  if (action === "ai-organize-apply") return applyAiOrganize(state, classification, render);
  if (action === "ai-organize-clear") { classification.clear(); state.aiMessage = "已清空整理预览。"; render(); return; }
  if (action === "ai-preview-exclude") return excludeAiPreview(source, state, classification, render);
  if (action === "provider-save") return saveProviderSettings(root, state, workspace, render);
  if (action === "provider-review") return providerCommand(state, workspace, render, "provider-review", (space) => space.markProviderReviewed?.());
  if (action === "provider-permission") return providerCommand(state, workspace, render, "provider-permission", (space) => space.requestProviderPermission?.());
  if (action === "provider-toggle-enabled") return toggleProviderEnabled(state, workspace, render);
}

async function saveCurrent(state: PageState, workspace: FloatingBookmarkWorkspace, render: () => void): Promise<void> {
  await run(state, "save-current", render, async () => {
    const context = await workspace.readOriginatingPageContext();
    state.context = context;
    if (context.status !== "available") { state.status = `无法保存当前页：${context.code}`; return; }
    const destination = activeDestination(state);
    if (!destination) { state.status = "请先新建一个分类，再保存当前页"; return; }
    const outcome = await workspace.saveOriginatingPage({ contextId: context.contextId, destination });
    state.status = describe(outcome, `已保存：${context.title}`);
  });
}

async function createCategory(root: HTMLElement, state: PageState, workspace: FloatingBookmarkWorkspace, render: () => void): Promise<void> {
  const input = root.querySelector<HTMLInputElement>('input[name="tabfolio-new-category"]');
  const title = input?.value.trim() ?? "";
  if (!title) { state.status = "请输入分类名"; render(); return; }
  await run(state, "category-create", render, async () => {
    const outcome = await workspace.execute({ type: "create-category-folder", title });
    if (input) input.value = "";
    state.status = describe(outcome, `已创建分类：${title}`);
  });
}

async function deleteBookmarks(state: PageState, workspace: FloatingBookmarkWorkspace, render: () => void, ids: readonly string[]): Promise<void> {
  const bookmarkIds = ids.filter(Boolean);
  if (!bookmarkIds.length) return;
  await run(state, "delete-bookmarks", render, async () => {
    const outcome = await workspace.execute({ type: "delete-bookmarks", bookmarkIds });
    bookmarkIds.forEach((id) => state.selected.delete(id));
    state.status = describe(outcome, `已删除 ${bookmarkIds.length} 个书签`);
  });
}

async function reorderBookmark(state: PageState, workspace: FloatingBookmarkWorkspace, render: () => void, bookmarkId: string | undefined, direction: "up" | "down"): Promise<void> {
  if (!bookmarkId || state.categoryId === ALL) return;
  const model = createModel(state);
  const index = model.filtered.findIndex((item) => item.id === bookmarkId);
  const target = direction === "up" ? model.filtered[index - 1] : model.filtered[index + 1];
  if (!target) return;
  await run(state, `bookmark-reorder-${direction}`, render, async () => {
    const outcome = await workspace.execute({ type: "reorder-bookmark", sourceBookmarkId: bookmarkId, targetBookmarkId: target.id, placement: direction === "up" ? "before" : "after", scope: { type: "category-folder", folderId: state.categoryId } });
    state.status = describe(outcome, "已调整书签顺序");
  });
}

async function bulkMove(root: HTMLElement, state: PageState, workspace: FloatingBookmarkWorkspace, render: () => void): Promise<void> {
  const select = root.querySelector<HTMLSelectElement>('select[name="tabfolio-bulk-category"]');
  const folderId = select?.value;
  const ids = [...state.selected];
  if (!folderId || !ids.length) return;
  await run(state, "bulk-move", render, async () => {
    const outcome = await workspace.execute({ type: "move-bookmarks", items: ids.map((bookmarkId) => ({ bookmarkId, destination: { type: "category-folder", folderId } })) });
    state.selected.clear();
    state.status = describe(outcome, `已批量移动 ${ids.length} 个书签`);
  });
}

async function applyImport(state: PageState, workspace: FloatingBookmarkWorkspace, render: () => void): Promise<void> {
  const preview = state.importPreview ?? createImportPreview(state);
  state.importPreview = preview;
  const writable = preview.filter((item) => !item.duplicate);
  if (!writable.length) { state.status = "没有需要导入的新 URL"; render(); return; }
  await run(state, "import-apply", render, async () => {
    const outcome = await workspace.execute({ type: "apply-import-preview-compatibility", items: writable.map((item) => ({ previewId: item.id, title: item.title, url: item.url, destination: { type: "category-folder", folderId: item.folderId } })) });
    state.importPreview = undefined; state.importText = "";
    state.status = describe(outcome, `已导入 ${writable.length} 条书签`);
  });
}

async function portableBackup(state: PageState, workspace: FloatingBookmarkWorkspace, render: () => void): Promise<void> {
  await run(state, "portable-backup", render, async () => {
    if (!workspace.preparePortableBookmarkBackup) { state.status = "当前运行时不支持便携备份"; return; }
    const backup = await workspace.preparePortableBookmarkBackup();
    if (backup.status !== "available") { state.status = `便携备份不可用：${backup.code}`; return; }
    download(backup.filename, backup.html, backup.mimeType);
    state.status = `已导出便携备份：${backup.counts.exportedBookmarks} 个书签`;
  });
}

async function supportBundle(state: PageState, workspace: FloatingBookmarkWorkspace, render: () => void): Promise<void> {
  await run(state, "support-export", render, async () => {
    if (!workspace.prepareSupportBundle) { state.status = "当前运行时不支持本地支持包"; return; }
    const bundle = await workspace.prepareSupportBundle();
    state.supportPreview = bundle.previewJson;
    download(bundle.filename, bundle.downloadJson, bundle.mimeType);
    state.status = `已生成本地支持包：${bundle.eventCount} 条事件`;
  });
}

async function runAiSearch(root: HTMLElement, state: PageState, workspace: FloatingBookmarkWorkspace, render: () => void, followUp: boolean): Promise<void> {
  const inputName = followUp ? "tabfolio-ai-search-follow-up" : "tabfolio-ai-search-query";
  const query = (root.querySelector<HTMLInputElement>(`input[name="${inputName}"]`)?.value ?? (followUp ? state.aiSearchFollowUp : state.aiSearchQuery)).trim();
  if (!query) { state.aiSearchMessage = "请输入要搜索的问题。"; render(); return; }
  if (followUp) state.aiSearchFollowUp = query; else state.aiSearchQuery = query;
  await run(state, followUp ? "ai-search-follow-up" : "ai-search-run", render, async () => {
    if (!workspace.searchProviderBookmarks) { state.aiSearchMessage = "当前运行时不支持 AI 搜索。"; return; }
    const command: ProviderBookmarkSearchCommand = {
      query,
      ...(followUp && state.aiSearchResult?.status === "ready" ? {
        previousQuery: state.aiSearchResult.query,
        candidateBookmarkIds: state.aiSearchResult.bookmarkResults.slice(0, 5).map((item) => item.bookmarkId)
      } : {})
    };
    const result = await workspace.searchProviderBookmarks(command);
    state.aiSearchResult = result;
    if (result.status === "ready") {
      state.aiSearchMessage = result.provider.status === "available"
        ? `Provider 已增强：${result.bookmarkResults.length} 条书签，${result.webSuggestions.length} 条网页建议。`
        : `Provider fallback：${result.provider.code}，已使用本地搜索。`;
    } else if (result.status === "empty-query") {
      state.aiSearchMessage = "请输入要搜索的问题。";
    } else {
      state.aiSearchMessage = `无法读取书签快照：${result.code}`;
    }
  });
}

async function openAiBookmarkResult(source: HTMLElement, state: PageState, render: () => void): Promise<void> {
  const bookmarkId = source.dataset.tabfolioBookmarkId;
  const item = bookmarkId ? createModel(state).allItems.find((candidate) => candidate.id === bookmarkId) : undefined;
  if (!item?.url) { state.aiSearchMessage = "该搜索结果已经失效。"; render(); return; }
  await openUrl(item.url);
  state.aiSearchMessage = "已打开保存的书签。";
  render();
}

async function openAiWebSuggestion(source: HTMLElement, state: PageState, render: () => void): Promise<void> {
  const suggestion = aiSuggestionFromSource(source, state);
  if (!suggestion) return;
  await openUrl(suggestion.url);
  state.aiSearchMessage = "已打开网页建议。";
  render();
}

async function saveAiWebSuggestion(source: HTMLElement, state: PageState, workspace: FloatingBookmarkWorkspace, render: () => void): Promise<void> {
  const suggestion = aiSuggestionFromSource(source, state);
  const row = source.closest<HTMLElement>("[data-tabfolio-web-suggestion-index]");
  const folderId = row?.querySelector<HTMLSelectElement>('select[name="tabfolio-ai-web-save-category"]')?.value;
  if (!suggestion || !folderId) return;
  await run(state, "ai-search-save-web", render, async () => {
    const outcome = await workspace.saveWebSuggestion({ title: suggestion.title, url: suggestion.url, destination: { type: "category-folder", folderId } });
    state.aiSearchMessage = describe(outcome, `已保存网页建议：${suggestion.title}`);
  });
}

async function generateAiOrganize(state: PageState, classification: ClassificationPreviewModule, render: () => void): Promise<void> {
  const model = createModel(state);
  const selected = model.filtered.filter((item) => state.selected.has(item.id));
  const source = selected.length ? selected : model.filtered;
  const bookmarkIds = source.filter((item) => item.url).map((item) => item.id).slice(0, 1000);
  if (!bookmarkIds.length) { state.aiMessage = "当前范围没有可整理的网页书签。"; render(); return; }
  await run(state, "ai-organize-generate", render, async () => {
    const preview = await classification.generate({ bookmarkIds });
    state.aiMessage = `已生成 ${preview.items.length} 条整理建议；请确认后再应用。`;
  });
}

async function applyAiOrganize(state: PageState, classification: ClassificationPreviewModule, render: () => void): Promise<void> {
  await run(state, "ai-organize-apply", render, async () => {
    const result = await classification.apply();
    state.aiMessage = `AI 整理已提交：${result.status}，${result.report.items.filter((item) => item.status === "settled").length} 条已处理。`;
  });
}

async function excludeAiPreview(source: HTMLElement, state: PageState, classification: ClassificationPreviewModule, render: () => void): Promise<void> {
  const previewId = source.dataset.tabfolioPreviewId;
  if (!previewId) return;
  await run(state, "ai-preview-exclude", render, async () => {
    await classification.exclude(previewId);
    state.aiMessage = "已从本次整理中排除该项。";
  });
}

async function saveProviderSettings(root: HTMLElement, state: PageState, workspace: FloatingBookmarkWorkspace, render: () => void): Promise<void> {
  if (!workspace.saveProviderConfiguration) { state.providerMessage = "当前运行时不支持 Provider 设置。"; render(); return; }
  const endpointBase = root.querySelector<HTMLInputElement>('input[name="tabfolio-provider-endpoint"]')?.value.trim() ?? state.providerForm.endpointBase.trim();
  const model = root.querySelector<HTMLInputElement>('input[name="tabfolio-provider-model"]')?.value.trim() ?? state.providerForm.model.trim();
  const credentialText = root.querySelector<HTMLInputElement>('input[name="tabfolio-provider-credential"]')?.value ?? state.providerForm.credential;
  const clearCredential = root.querySelector<HTMLInputElement>('input[name="tabfolio-provider-clear"]')?.checked ?? state.providerForm.clearCredential;
  await run(state, "provider-save", render, async () => {
    const result = await workspace.saveProviderConfiguration!({
      endpointBase,
      model,
      credential: clearCredential ? { type: "clear" } : credentialText.trim() ? { type: "replace", credential: credentialText.trim() } : { type: "unchanged" }
    });
    applyProviderResult(state, result, result.ok ? "Provider 设置已保存；启用前请完成审查与权限授权。" : `Provider 设置未保存：${result.code}`);
  });
}

async function providerCommand(
  state: PageState,
  workspace: FloatingBookmarkWorkspace,
  render: () => void,
  busy: string,
  command: (workspace: FloatingBookmarkWorkspace) => Promise<ProviderConfigurationCommandResult> | undefined
): Promise<void> {
  await run(state, busy, render, async () => {
    const result = await command(workspace);
    if (!result) { state.providerMessage = "当前运行时不支持 Provider 设置。"; return; }
    applyProviderResult(state, result, result.ok ? "Provider 状态已更新。" : `Provider 状态未更新：${result.code}`);
  });
}

async function toggleProviderEnabled(state: PageState, workspace: FloatingBookmarkWorkspace, render: () => void): Promise<void> {
  const nextEnabled = !(state.providerView?.status === "configured" && state.providerView.enabled);
  await providerCommand(state, workspace, render, "provider-toggle-enabled", (space) => space.setProviderEnabled?.(nextEnabled));
}

async function refreshProviderConfiguration(workspace: FloatingBookmarkWorkspace, state: PageState): Promise<void> {
  try {
    const view = workspace.readProviderConfiguration ? await workspace.readProviderConfiguration() : { status: "unavailable" } as const;
    installProviderView(state, view);
    state.providerMessage = providerViewSummary(view);
  } catch (error) {
    state.providerMessage = formatError(error);
  }
}

function installProviderView(state: PageState, view: ProviderConfigurationView): void {
  state.providerView = view;
  state.providerForm.clearCredential = false;
  state.providerForm.credential = "";
  if (view.status === "configured") {
    state.providerForm.endpointBase = view.endpointBase;
    state.providerForm.model = view.model;
  }
}

function applyProviderResult(state: PageState, result: ProviderConfigurationCommandResult, message: string): void {
  installProviderView(state, result.value);
  state.providerMessage = message;
}

async function readCurrentSnapshot(workspace: FloatingBookmarkWorkspace) {
  let state = workspace.state();
  if (state.status !== "current") {
    await workspace.refresh();
    state = workspace.state();
  }
  if (state.status !== "current") throw new Error(`workspace-snapshot-not-current:${state.status}`);
  return state.snapshot;
}
async function run(state: PageState, action: string, render: () => void, task: () => Promise<void>): Promise<void> {
  if (state.busy) return;
  state.busy = action;
  render();
  try { await task(); }
  catch (error) { state.status = formatError(error); }
  finally { state.busy = undefined; render(); }
}

async function refreshContext(workspace: FloatingBookmarkWorkspace, state: PageState): Promise<void> {
  try { state.context = await workspace.readOriginatingPageContext(); }
  catch { state.context = { status: "unavailable", code: "source-context-required" }; }
}

function createModel(state: Pick<PageState, "workspaceState" | "categoryId" | "query">): Model {
  const snapshot = "snapshot" in state.workspaceState ? state.workspaceState.snapshot : undefined;
  const nativeModel = snapshot ? buildNativeCategoryModel(snapshot) : undefined;
  const nativeCategories = nativeModel?.categories ?? [];
  const categories: Category[] = [allCategory, ...nativeCategories.map((category) => ({ id: category.id, label: category.label, icon: category.icon, accent: category.accent, folderId: category.folderId }))];
  const allItems = nativeModel?.items ?? [];
  const active = categories.find((category) => category.id === state.categoryId) ?? allCategory;
  const activeItems = active.id === ALL ? allItems : allItems.filter((item) => item.categoryId === active.id);
  const filtered = filter(activeItems, state.query);
  return { categories, nativeCategories, allItems, active, activeItems, filtered, visible: filtered.slice(0, 48) };
}

function normalizeState(state: PageState): void {
  const model = createModel(state);
  if (!model.categories.some((category) => category.id === state.categoryId)) state.categoryId = ALL;
  const known = new Set(model.allItems.map((item) => item.id));
  for (const id of [...state.selected]) if (!known.has(id)) state.selected.delete(id);
}

function activeDestination(state: PageState): { type: "category-folder"; folderId: string } | undefined {
  const model = createModel(state);
  const active = model.nativeCategories.find((category) => category.id === state.categoryId);
  const fallback = active ?? model.nativeCategories[0];
  return fallback ? { type: "category-folder", folderId: fallback.folderId } : undefined;
}

function canSave(state: PageState, model: Model): boolean {
  return state.workspaceState.status === "current" && state.context?.status === "available" && model.nativeCategories.length > 0;
}

function createImportPreview(state: PageState): readonly ImportItem[] {
  const model = createModel(state);
  const destination = activeDestination(state);
  if (!destination) return [];
  const existing = new Set(model.allItems.map((item) => urlKey(item.url)).filter(isString));
  const seen = new Set<string>();
  return parseImport(state.importText).map((candidate, index) => {
    const key = urlKey(candidate.url) ?? candidate.url;
    const duplicate = existing.has(key) || seen.has(key);
    seen.add(key);
    return { id: `import-${index}-${hash(candidate.url)}`, title: candidate.title, url: candidate.url, folderId: destination.folderId, duplicate };
  });
}

function parseImport(text: string): readonly { title: string; url: string }[] {
  const anchors: { title: string; url: string }[] = [];
  const pattern = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>(.*?)<\/a>/giu;
  for (const match of text.matchAll(pattern)) {
    const url = normalizeUrl(decodeEntities(match[1] ?? ""));
    if (!url) continue;
    anchors.push({ title: stripHtml(decodeEntities(match[2] ?? "")).trim() || domain(url) || url, url });
  }
  if (anchors.length) return anchors;
  return text.split(/\r?\n/g).map((line) => line.trim()).map((line) => {
    const [rawUrl, ...titleParts] = line.split(/\s+/g);
    const url = normalizeUrl(rawUrl ?? "");
    return url ? { title: titleParts.join(" ").trim() || domain(url) || url, url } : undefined;
  }).filter((item): item is { title: string; url: string } => item !== undefined);
}

function exportBookmarks(state: PageState, scope: "current" | "all"): void {
  const model = createModel(state);
  const source = scope === "current" ? model.filtered : model.allItems;
  const items = source.filter((item) => item.url).map((item) => ({ id: item.id, title: item.title, url: item.url!, categoryId: item.categoryId }));
  if (!items.length) { state.status = "没有可导出的书签"; return; }
  const categories: ExportCategory[] = model.nativeCategories.map((category) => ({ id: category.id, label: category.label }));
  const html = buildCategorizedBookmarksHtml(items, categories, { title: scope === "current" ? `TabFolio - ${model.active.label}` : "TabFolio - 全部书签" });
  download(`tabfolio-bookmarks-${scope}-${new Date().toISOString().replace(/[:.]/g, "-")}.html`, html, "text/html;charset=utf-8");
  state.status = `已导出 ${items.length} 条书签`;
}

function describe(outcome: WriteThroughOutcome, fallback: string): string {
  const applied = outcome.report.items.filter((item) => item.status === "applied").length;
  const unchanged = outcome.report.items.filter((item) => item.status === "unchanged").length;
  const failed = outcome.report.items.filter((item) => item.status === "failed" || item.status === "rejected" || item.status === "indeterminate").length;
  if (outcome.status === "completed") return `${fallback}（${applied} applied${unchanged ? `, ${unchanged} unchanged` : ""}）`;
  if (outcome.status === "partial") return `${fallback}，但有 ${failed} 项需要检查`;
  return `操作未完成：${"code" in outcome ? outcome.code : outcome.status}`;
}

function formatError(error: unknown): string {
  if (error instanceof FloatingBookmarkWorkspaceWriteBlocked) return `当前快照不可写：${error.freshness}${error.code ? ` / ${error.code}` : ""}`;
  if (error instanceof RuntimePortFailure || error instanceof RuntimeOperationFailure) return `运行时错误：${error.code}`;
  return error instanceof Error ? error.message : "未知错误";
}

function statusText(state: PageState): string {
  if (state.workspaceState.status === "current") return state.status;
  if (state.workspaceState.status === "uncertain") return `正在重新同步，当前展示可能不是最新：${state.status}`;
  if (state.workspaceState.status === "terminal") return `运行时不可恢复：${state.workspaceState.code}`;
  if (state.workspaceState.status === "disposed") return "Workspace 已关闭";
  return state.status;
}

function filter(items: readonly NativeBookmarkItem[], query: string): readonly NativeBookmarkItem[] {
  const tokens = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!tokens.length) return items;
  return items.filter((item) => {
    const text = [item.title, item.url, ...item.path].join(" ").toLowerCase();
    return tokens.every((token) => text.includes(token));
  });
}

function count(categoryId: string, items: readonly NativeBookmarkItem[]): number {
  return categoryId === ALL ? items.length : items.filter((item) => item.categoryId === categoryId).length;
}

function pageCard(state: PageState, model: Model): string {
  const context = state.context;
  const title = context?.status === "available" ? context.title : "点击扩展图标后可保存当前页";
  const source = context?.status === "available" ? context.domain : "extension-origin workspace";
  const target = model.nativeCategories.find((category) => category.id === state.categoryId) ?? model.nativeCategories[0];
  return `<div class="tabfolio-page-card"><span>${state.workspaceState.status === "current" ? "原生书签已连接" : "等待连接"}</span><strong title="${esc(title)}">${esc(title)}</strong><small>${esc(source)}${target ? ` · 保存到 ${esc(target.label)}` : ""}</small></div>`;
}

function categoryTile(category: Category, itemCount: number, activeId: string): string {
  return `<button class="tabfolio-category-tile${category.id === activeId ? " is-active" : ""}" type="button" data-tabfolio-category="${esc(category.id)}" style="--tile-accent:${esc(category.accent)}"><span class="tabfolio-category-icon">${esc(category.icon)}</span><span>${esc(category.label)}</span><small>${itemCount}</small></button>`;
}

function bulkBar(state: PageState, model: Model): string {
  const selected = model.filtered.filter((item) => state.selected.has(item.id));
  if (!selected.length) return "";
  return `<div class="tabfolio-bulk-actions"><span>已选择 ${selected.length} 项</span><label>移动到 <select name="tabfolio-bulk-category">${categoryOptions(model.nativeCategories, model.active.id)}</select></label><button class="tabfolio-bulk-move" data-tabfolio-action="bulk-move">批量移动</button><button class="tabfolio-bulk-delete" data-tabfolio-action="bulk-delete">批量删除</button><button class="tabfolio-bulk-clear" data-tabfolio-action="bulk-clear">清除选择</button></div>`;
}

function bookmarkList(state: PageState, model: Model): string {
  if (state.workspaceState.status !== "current" && !model.allItems.length) return `<div class="tabfolio-empty">正在等待浏览器书签快照…</div>`;
  if (!model.filtered.length) return `<div class="tabfolio-empty">${state.query ? "没有匹配的书签" : "当前分类还没有书签"}</div>`;
  return model.visible.map((item, index) => row(item, index, state, model)).join("") + (model.filtered.length > model.visible.length ? `<div class="tabfolio-empty">还有 ${model.filtered.length - model.visible.length} 项未显示，继续搜索可缩小范围。</div>` : "");
}

function row(item: NativeBookmarkItem, index: number, state: PageState, model: Model): string {
  const checked = state.selected.has(item.id) ? "checked" : "";
  const canReorder = model.active.id !== ALL && state.workspaceState.status === "current";
  const url = item.url ?? "";
  const path = item.path.length ? item.path.join(" / ") : "未分类";
  return `<div class="tabfolio-bookmark-row" data-tabfolio-bookmark-id="${esc(item.id)}" ${checked ? 'data-selected="true"' : ""}><input name="tabfolio-bookmark-select" data-tabfolio-bookmark-id="${esc(item.id)}" type="checkbox" ${checked} aria-label="选择 ${esc(item.title || "Untitled")}" /><button class="tabfolio-bookmark-main" type="button" data-tabfolio-open-url="${esc(url)}" ${url ? "" : "disabled"}>${favicon(item)}<span><strong>${esc(item.title || "Untitled")}</strong><small>${esc(path)}${url ? ` · ${esc(domain(url))}` : ""}</small></span></button><div class="tabfolio-row-actions"><div class="tabfolio-order-controls"><button class="tabfolio-order-button" data-tabfolio-action="bookmark-reorder-up" data-tabfolio-bookmark-id="${esc(item.id)}" ${canReorder && index > 0 ? "" : "disabled"}>▲</button><button class="tabfolio-order-button" data-tabfolio-action="bookmark-reorder-down" data-tabfolio-bookmark-id="${esc(item.id)}" ${canReorder && index < model.visible.length - 1 ? "" : "disabled"}>▼</button></div><label class="tabfolio-move-select"><span>移动到</span><select name="tabfolio-move-category" data-tabfolio-bookmark-id="${esc(item.id)}" ${state.workspaceState.status === "current" ? "" : "disabled"}>${categoryOptions(model.nativeCategories, item.categoryId)}</select></label><button class="tabfolio-bookmark-delete" data-tabfolio-action="bookmark-delete" data-tabfolio-bookmark-id="${esc(item.id)}" ${state.workspaceState.status === "current" ? "" : "disabled"}>${icon("trash")}</button></div></div>`;
}

function toolPanel(state: PageState, model: Model): string {
  if (state.tool === "ai-search") return panel("AI 搜索", "自然语言搜索已保存书签；Provider 可用时会增强结果，并可给出未保存的网页建议。", aiSearchPanel(state, model));
  if (state.tool === "ai-organize") return panel("AI 整理", "先生成可审查预览，再显式应用到浏览器书签。当前版本使用本地规则预览。", aiOrganizePanel(state, model));
  if (state.tool === "settings") return panel("设置 / AI Provider", "配置兼容 Chat Completions 的 HTTPS Provider，或 http:// + IP/localhost 的本地 Provider。", settingsPanel(state));
  if (state.tool === "import") return panel("导入 bookmarks.html", "粘贴浏览器导出的书签 HTML，或每行一个 URL", importPanel(state));
  if (state.tool === "export") return panel("导出书签", "生成浏览器可导入的 bookmarks.html", `<div class="tabfolio-tool-grid"><div class="tabfolio-tool-summary"><strong>${model.filtered.length}</strong><span>当前结果</span></div><div class="tabfolio-tool-summary"><strong>${model.allItems.length}</strong><span>全部书签</span></div><div class="tabfolio-tool-summary"><strong>${model.nativeCategories.length}</strong><span>分类</span></div></div><div class="tabfolio-tool-actions"><button class="tabfolio-tool-action tabfolio-tool-action-secondary" data-tabfolio-action="export-current">导出当前筛选</button><button class="tabfolio-tool-action tabfolio-tool-action-primary" data-tabfolio-action="export-all">导出全部书签</button><button class="tabfolio-tool-action tabfolio-tool-action-secondary" data-tabfolio-action="portable-backup">导出便携备份</button></div>`);
  const preview = state.supportPreview ? `<pre class="tabfolio-support-preview">${esc(state.supportPreview.slice(0, 2400))}${state.supportPreview.length > 2400 ? "\n…" : ""}</pre>` : `<div class="tabfolio-backup-snapshot is-empty">支持包只包含本地诊断、能力状态和构建信息；不会上传网络，也不会附带隐藏文件。</div>`;
  return panel("本地支持包", "导出可由用户手动发送的诊断 JSON", `${preview}<div class="tabfolio-tool-actions"><button class="${actionClass(state, "support-export", "primary")}" data-tabfolio-action="support-export">导出支持包</button><button class="${actionClass(state, "portable-backup")}" data-tabfolio-action="portable-backup">导出便携备份</button></div>`);
}

function aiSearchPanel(state: PageState, model: Model): string {
  const result = state.aiSearchResult;
  const canFollowUp = result?.status === "ready" && result.bookmarkResults.length > 0;
  const resultHtml = result?.status === "ready" ? aiSearchResults(result, model) : "";
  return `<div class="tabfolio-ai-search-form"><label class="tabfolio-field tabfolio-field-wide"><span>搜索问题</span><input name="tabfolio-ai-search-query" value="${esc(state.aiSearchQuery)}" placeholder="例如：React 性能优化文章" autocomplete="off" /></label><div class="tabfolio-tool-actions tabfolio-ai-search-actions"><button class="${actionClass(state, "ai-search-run", "primary")}" data-tabfolio-action="ai-search-run">搜索</button><button class="${actionClass(state, "ai-search-clear")}" data-tabfolio-action="ai-search-clear">清空</button></div></div><div class="tabfolio-ai-search-state ${state.busy === "ai-search-run" || state.busy === "ai-search-follow-up" ? "is-loading" : ""}"><strong>${state.busy === "ai-search-run" || state.busy === "ai-search-follow-up" ? "正在搜索…" : "搜索状态"}</strong><span>${esc(state.aiSearchMessage)}</span></div>${resultHtml}${canFollowUp ? `<div class="tabfolio-ai-search-followup"><label class="tabfolio-field"><span>追问 / 缩小范围</span><input name="tabfolio-ai-search-follow-up" value="${esc(state.aiSearchFollowUp)}" placeholder="只看中文资料 / 只看 GitHub" autocomplete="off" /></label><button class="${actionClass(state, "ai-search-follow-up", "primary")}" data-tabfolio-action="ai-search-follow-up">追问</button></div>` : ""}`;
}

function aiSearchResults(result: Extract<ProviderBookmarkSearchResponse, { status: "ready" }>, model: Model): string {
  const providerNotice = result.provider.status === "available"
    ? `<div class="tabfolio-ai-search-answer"><strong>Provider 已增强</strong><span>书签 ${result.provider.bookmarkResultCount} 条，网页建议 ${result.provider.webSuggestionCount} 条，丢弃无效引用 ${result.provider.droppedBookmarkReferences} 条。</span></div>`
    : `<div class="tabfolio-ai-search-notice"><strong>本地 fallback</strong><span>${esc(result.provider.code)}。AI Provider 未启用或不可用时，TabFolio 会继续使用本地索引。</span></div>`;
  const bookmarkRows = result.bookmarkResults.length
    ? result.bookmarkResults.map((item, index) => `<div class="tabfolio-ai-search-row" data-ai-kind="bookmark"><span class="tabfolio-favicon">${index + 1}</span><span class="tabfolio-ai-search-main"><strong>${esc(item.title)}</strong><small>${esc(item.location.join(" / ") || "未分类")} · ${esc(item.domain)}</small></span><span class="tabfolio-ai-search-score">${esc(item.matchReasons.join("+"))}</span><span class="tabfolio-ai-search-row-actions"><button data-tabfolio-action="ai-search-open-bookmark" data-tabfolio-bookmark-id="${esc(item.bookmarkId)}">打开</button></span></div>`).join("")
    : `<div class="tabfolio-empty">没有匹配的已保存书签。</div>`;
  const webRows = result.webSuggestions.length
    ? result.webSuggestions.map((item, index) => webSuggestionRow(item, index, model)).join("")
    : `<div class="tabfolio-empty">暂无网页建议。</div>`;
  return `${providerNotice}<div class="tabfolio-ai-search-results"><section class="tabfolio-ai-search-section"><h3>已保存书签</h3><div class="tabfolio-ai-search-candidates">${bookmarkRows}</div></section><section class="tabfolio-ai-search-section"><h3>网页建议（未保存 / 未验证）</h3><div class="tabfolio-ai-search-candidates">${webRows}</div></section></div>`;
}

function webSuggestionRow(item: ProviderWebSuggestion, index: number, model: Model): string {
  return `<div class="tabfolio-ai-search-row" data-ai-kind="web" data-tabfolio-web-suggestion-index="${index}"><span class="tabfolio-favicon">+</span><span class="tabfolio-ai-search-main"><strong>${esc(item.title)}</strong><small>${esc(item.domain)} · ${esc(item.url)}</small>${item.reason ? `<em>${esc(item.reason)}</em>` : ""}</span><span class="tabfolio-ai-search-score">web</span><span class="tabfolio-ai-search-row-actions"><button data-tabfolio-action="ai-search-open-web" data-tabfolio-web-suggestion-index="${index}">打开</button><label class="tabfolio-ai-search-save-target"><span>保存到</span><select name="tabfolio-ai-web-save-category">${categoryOptions(model.nativeCategories)}</select></label><button data-tabfolio-action="ai-search-save-web" data-tabfolio-web-suggestion-index="${index}">保存</button></span></div>`;
}

function aiOrganizePanel(state: PageState, model: Model): string {
  const previewState = state.aiPreviewState ?? { status: "idle" };
  const sourceCount = state.selected.size ? model.filtered.filter((item) => state.selected.has(item.id)).length : model.filtered.length;
  const preview = (previewState.status === "ready" || previewState.status === "applying" || previewState.status === "generating") && previewState.preview
    ? classificationPreview(previewState.preview.items, model)
    : `<div class="tabfolio-backup-snapshot is-empty">将对 ${sourceCount} 条当前范围书签生成整理预览。不会自动写入，必须点击“应用整理”。</div>`;
  const canApply = previewState.status === "ready" && previewState.preview.items.some((item) => item.status === "applicable");
  return `<div class="tabfolio-tool-grid"><div class="tabfolio-tool-summary"><strong>${sourceCount}</strong><span>${state.selected.size ? "已选书签" : "当前范围"}</span></div><div class="tabfolio-tool-summary"><strong>${model.nativeCategories.length}</strong><span>可用分类</span></div><div class="tabfolio-tool-summary"><strong>${previewState.status}</strong><span>预览状态</span></div></div><div class="tabfolio-ai-search-state"><strong>整理状态</strong><span>${esc(state.aiMessage)}</span></div>${preview}<div class="tabfolio-tool-actions"><button class="${actionClass(state, "ai-organize-generate", "primary")}" data-tabfolio-action="ai-organize-generate" ${state.workspaceState.status === "current" ? "" : "disabled"}>生成整理预览</button><button class="${actionClass(state, "ai-organize-apply", "primary")}" data-tabfolio-action="ai-organize-apply" ${canApply ? "" : "disabled"}>应用整理</button><button class="${actionClass(state, "ai-organize-clear")}" data-tabfolio-action="ai-organize-clear">清空预览</button></div>`;
}

function classificationPreview(items: readonly ClassificationPreviewItem[], model: Model): string {
  const rows = items.slice(0, 40).map((item) => `<div class="tabfolio-preview-row"><span class="tabfolio-favicon">${item.status === "applicable" ? "→" : "·"}</span><span class="tabfolio-preview-main"><strong>${esc(item.basis.title)}</strong><small>${esc(item.basis.ancestorPath.join(" / ") || "未分类")} · ${esc(item.proposal.reason)}</small></span><span><select name="tabfolio-ai-preview-destination" data-tabfolio-preview-id="${esc(item.previewId)}" ${item.status === "excluded" ? "disabled" : ""}>${classificationDestinationOptions(model, item.proposal.destination)}</select><button data-tabfolio-action="ai-preview-exclude" data-tabfolio-preview-id="${esc(item.previewId)}" ${item.status === "excluded" ? "disabled" : ""}>排除</button></span></div>`).join("");
  return `<div class="tabfolio-classification-preview"><div class="tabfolio-preview-head"><span><strong>整理预览</strong><small>${items.length} 条建议，最多显示前 40 条。</small></span></div><div class="tabfolio-preview-list">${rows || `<div class="tabfolio-empty">暂无整理建议。</div>`}</div></div>`;
}

function settingsPanel(state: PageState): string {
  const view = state.providerView;
  const configured = view?.status === "configured";
  return `<div class="tabfolio-ai-search-state"><strong>Provider 状态</strong><span>${esc(providerViewSummary(view))}</span><small>${esc(state.providerMessage)}</small></div><div class="tabfolio-tool-grid tabfolio-settings-grid"><label class="tabfolio-field"><span>Endpoint Base</span><input name="tabfolio-provider-endpoint" value="${esc(state.providerForm.endpointBase)}" placeholder="https://api.example.com/v1/" autocomplete="off" /></label><label class="tabfolio-field"><span>Model</span><input name="tabfolio-provider-model" value="${esc(state.providerForm.model)}" placeholder="${DEFAULT_PROVIDER_MODEL}" autocomplete="off" /></label><label class="tabfolio-field"><span>API Key / Token</span><input name="tabfolio-provider-credential" value="${esc(state.providerForm.credential)}" placeholder="${configured ? "留空表示不更改" : "首次配置必填"}" autocomplete="off" type="password" /></label><label class="tabfolio-toggle-field"><input name="tabfolio-provider-clear" type="checkbox" ${state.providerForm.clearCredential ? "checked" : ""} /><span>清空配置</span></label></div><div class="tabfolio-ai-search-notice"><strong>权限说明</strong><span>Manifest 已允许 optional host permissions: https://*/* 与 http://*/*。保存配置后仍需“审查 → 请求权限 → 启用”。Provider 请求只发往配置的 origin，重定向会被拒绝。</span></div><div class="tabfolio-tool-actions"><button class="${actionClass(state, "provider-save", "primary")}" data-tabfolio-action="provider-save">保存 Provider</button><button class="${actionClass(state, "provider-review")}" data-tabfolio-action="provider-review" ${configured && view.review === "pending-review" ? "" : "disabled"}>我已审查</button><button class="${actionClass(state, "provider-permission")}" data-tabfolio-action="provider-permission" ${configured && view.review === "reviewed" && view.permission !== "granted" ? "" : "disabled"}>请求权限</button><button class="${actionClass(state, "provider-toggle-enabled", "primary")}" data-tabfolio-action="provider-toggle-enabled" ${configured && view.review === "reviewed" && view.permission === "granted" ? "" : "disabled"}>${configured && view.enabled ? "停用 AI" : "启用 AI"}</button></div>`;
}
function importPanel(state: PageState): string {
  const preview = state.importPreview ?? [];
  const duplicateCount = preview.filter((item) => item.duplicate).length;
  const rows = preview.slice(0, 16).map((item) => `<div class="tabfolio-preview-row ${item.duplicate ? "is-duplicate" : ""}"><span class="tabfolio-favicon">${item.duplicate ? "!" : "+"}</span><span class="tabfolio-preview-main"><strong>${esc(item.title)}</strong><small>${esc(item.url)}</small></span><span class="${item.duplicate ? "tabfolio-preview-duplicate" : "tabfolio-preview-created"}">${item.duplicate ? "重复" : "新增"}</span></div>`).join("");
  return `<div class="tabfolio-tool-grid tabfolio-import-grid"><label class="tabfolio-field tabfolio-field-wide"><span>导入内容</span><textarea name="tabfolio-import-text" spellcheck="false" placeholder="粘贴 bookmarks.html，或每行一个 https:// / http:// URL">${esc(state.importText)}</textarea></label><div class="tabfolio-tool-summary"><strong>${preview.length}</strong><span>候选</span></div><div class="tabfolio-tool-summary"><strong>${duplicateCount}</strong><span>重复跳过</span></div></div>${preview.length ? `<div class="tabfolio-classification-preview tabfolio-import-preview"><div class="tabfolio-preview-list">${rows}</div></div>` : ""}<div class="tabfolio-tool-actions"><button class="${actionClass(state, "import-preview")}" data-tabfolio-action="import-preview">识别导入内容</button><button class="${actionClass(state, "import-apply", "primary")}" data-tabfolio-action="import-apply" ${preview.length ? "" : "disabled"}>写入浏览器书签</button></div>`;
}

function panel(title: string, subtitle: string, body: string): string {
  return `<section class="tabfolio-tool-panel"><div class="tabfolio-tool-head"><div><h2>${esc(title)}</h2><span>${esc(subtitle)}</span></div><button type="button" data-tabfolio-action="tool-close">${icon("x")}</button></div>${body}</section>`;
}

function selectAll(items: readonly NativeBookmarkItem[], selected: ReadonlySet<string>): string {
  if (!items.length) return "";
  const selectedCount = items.filter((item) => selected.has(item.id)).length;
  return `<label class="tabfolio-select-active"><input name="tabfolio-select-active" type="checkbox" ${selectedCount > 0 && selectedCount === items.length ? "checked" : ""} /><span>全选</span></label>`;
}

function syncSelectAll(root: HTMLElement, state: PageState): void {
  const input = root.querySelector<HTMLInputElement>('input[name="tabfolio-select-active"]');
  if (!input) return;
  const model = createModel(state);
  const selectedCount = model.filtered.filter((item) => state.selected.has(item.id)).length;
  input.indeterminate = selectedCount > 0 && selectedCount < model.filtered.length;
}

function categoryOptions(categories: readonly NativeCategoryDefinition[], selectedId?: string): string {
  if (!categories.length) return `<option value="">请先新建分类</option>`;
  return categories.map((category) => `<option value="${esc(category.folderId)}" ${category.id === selectedId || category.folderId === selectedId ? "selected" : ""}>${esc(category.label)}</option>`).join("");
}

function classificationDestinationOptions(model: Model, selected: ClassificationPreviewDestination): string {
  const selectedValue = classificationDestinationValue(selected);
  return [`<option value="uncategorized" ${selectedValue === "uncategorized" ? "selected" : ""}>未分类</option>`, ...model.nativeCategories.map((category) => `<option value="category:${esc(category.folderId)}" ${selectedValue === `category:${category.folderId}` ? "selected" : ""}>${esc(category.label)}</option>`)].join("");
}

function classificationDestinationValue(destination: ClassificationPreviewDestination): string {
  return destination.type === "uncategorized" ? "uncategorized" : `category:${destination.folderId}`;
}

function previewDestinationFromValue(value: string, model: Model): ClassificationPreviewDestination | undefined {
  if (value === "uncategorized") return { type: "uncategorized", title: "未分类" };
  if (!value.startsWith("category:")) return undefined;
  const folderId = value.slice("category:".length);
  const category = model.nativeCategories.find((item) => item.folderId === folderId);
  return category ? { type: "category-folder", folderId, title: category.label } : undefined;
}

function providerViewSummary(view: ProviderConfigurationView | undefined): string {
  if (!view) return "Provider 尚未读取。";
  if (view.status === "configured") return `${view.enabled ? "已启用" : "未启用"} · ${view.model} · ${view.origin} · ${view.review === "reviewed" ? "已审查" : "待审查"} · 权限 ${view.permission}`;
  if (view.status === "not-configured") return "尚未配置 AI Provider。";
  if (view.status === "corrupt") return "Provider 配置损坏，需要清空后重设。";
  if (view.status === "incompatible") return `Provider 配置版本不兼容：${view.storedSchemaVersion}`;
  if (view.status === "missing") return "Provider 存储缺失。";
  return "Provider 存储不可用。";
}

function aiSuggestionFromSource(source: HTMLElement, state: PageState): ProviderWebSuggestion | undefined {
  const indexText = source.dataset.tabfolioWebSuggestionIndex ?? source.closest<HTMLElement>("[data-tabfolio-web-suggestion-index]")?.dataset.tabfolioWebSuggestionIndex;
  const index = indexText === undefined ? Number.NaN : Number(indexText);
  return state.aiSearchResult?.status === "ready" && Number.isInteger(index)
    ? state.aiSearchResult.webSuggestions[index]
    : undefined;
}
function metric(label: string, value: number): string { return `<div class="tabfolio-summary-metric"><strong>${value}</strong><span>${esc(label)}</span></div>`; }
function actionClass(state: PageState, action: string, tone: "primary" | "secondary" = "secondary"): string { return ["tabfolio-tool-action", `tabfolio-tool-action-${tone}`, state.busy === action ? "is-loading" : ""].filter(Boolean).join(" "); }
function favicon(item: Pick<NativeBookmarkItem, "title" | "url">): string { const initial = (item.title || domain(item.url ?? "") || "?").trim().charAt(0).toUpperCase() || "?"; return `<span class="tabfolio-favicon" style="--favicon-bg:${color(item.url || item.title)}">${esc(initial)}</span>`; }
function color(value: string): string { let hashValue = 0; for (let index = 0; index < value.length; index += 1) hashValue = (hashValue * 31 + value.charCodeAt(index)) | 0; return `hsl(${Math.abs(hashValue) % 360} 72% 46%)`; }
function icon(name: string): string { return `<span aria-hidden="true">${({ archive: "▣", search: "⌕", settings: "⚙", upload: "⇧", download: "⇩", trash: "🗑", x: "×", spark: "✦", organize: "⇄", support: "?" } as Record<string, string>)[name] ?? "▣"}</span>`; }
function unavailableShell(message: string): string { return `<div id="tabfolio-floating-root" data-visible="true"><section class="tabfolio-window"><header class="tabfolio-topbar"><div class="tabfolio-brand-chip"><span class="tabfolio-brand-mark">${icon("archive")}</span><span><strong>TabFolio</strong><small>Workspace</small></span></div></header><div class="tabfolio-runtime-banner" data-tone="warn">${esc(message)}</div></section></div>`; }

async function openUrl(raw: string): Promise<void> { const url = normalizeUrl(raw); if (!url) return; const tabs = globalThis.chrome?.tabs; if (tabs?.create) { await tabs.create({ url }); return; } globalThis.open(url, "_blank", "noopener,noreferrer"); }
function download(filename: string, content: string, mimeType: string): void { const blob = new Blob([content], { type: mimeType }); const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url); }
function normalizeUrl(value: string): string | undefined { try { const url = new URL(value.trim()); return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined; } catch { return undefined; } }
function urlKey(value: string | undefined): string | undefined { return value ? normalizeUrl(value)?.replace(/\/$/, "").toLowerCase() : undefined; }
function domain(value: string): string { try { return new URL(value).hostname.replace(/^www\./, ""); } catch { return value.replace(/^https?:\/\//, ""); } }
function stripHtml(value: string): string { return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(); }
function decodeEntities(value: string): string { return value.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#039;/g, "'"); }
function hash(value: string): string { let hashValue = 0; for (let index = 0; index < value.length; index += 1) hashValue = (hashValue * 31 + value.charCodeAt(index)) | 0; return Math.abs(hashValue).toString(36); }
function isString(value: unknown): value is string { return typeof value === "string" && value.length > 0; }
function esc(value: string): string { return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;").replace(/'/g, "&#039;"); }

const appRoot = globalThis.document?.querySelector<HTMLElement>("#app");
if (appRoot) mountProductWorkspacePage(appRoot);
