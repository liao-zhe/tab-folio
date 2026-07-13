import { buildCategorizedBookmarksHtml, type ExportCategory } from "../bookmarks/exportHtml";
import type { PlatformTreeProjection, SemanticBookmarkNode } from "../bookmarks/categoryHomeLocator";
import { resolveCategoryRenameInteraction } from "../bookmarks/categoryFolderInteraction";
import type { BookmarkMutationIntent, CanonicalTree } from "../bookmarks/canonicalTree";
import {
  installAndSettleBookmarkTransportResponse,
  resolveBookmarkInteraction,
  type BookmarkInteractionResolution
} from "../bookmarks/bookmarkInteraction";
import { buildNativeCategoryModel, type NativeCategoryModel } from "../bookmarks/nativeCategoryModel";
import type {
  RestorePreview
} from "../bookmarks/bookmarkRestorePreview";
import type {
  DirectUndoOperation,
  WriteThroughOutcome
} from "../background/bookmarkOperationDispatcher";
import type { LegacyBookmarkFailureCode } from "../background/legacyBookmarkOperationResponses";
import type {
  RecoveryListResult,
  RecoveryRecord
} from "../recovery/recoveryRepository";
import {
  createChromiumRuntimeMessageTransport,
  createRuntimeMessageClient,
  installAndUnwrapRuntimeWriteResponse,
  RuntimeOperationFailure,
  type RuntimeWriteResponse
} from "../extension/runtimeMessaging";
import {
  createWorkspaceSnapshotGate,
  type WorkspaceSnapshotGate
} from "./workspaceSnapshotGate";
import {
  WorkspaceStorageFailure,
  workspaceRuntimeFailureMessage
} from "./workspaceRuntimeFailures";
import {
  directUndoCommandForRecoveryRecord,
  listReviewableRecoveryRecords,
  parseRestorePreview,
  renderRecoveryPanel,
  type RecoveryPanelRecord
} from "./recoveryPanel";
import {
  createFloatingRecoveryRuntimeClient,
  directUndoRecoveryRecordThroughRuntime,
  exportRecoveryRecordThroughRuntime
} from "./recoveryRuntimeClient";

const runtimeMessageClient = createRuntimeMessageClient(
  createChromiumRuntimeMessageTransport()
);
const recoveryRuntimeClient = createFloatingRecoveryRuntimeClient(recoveryRuntimeData);

type RuntimeResponse<T> = RuntimeWriteResponse<
  T,
  PlatformTreeProjection,
  LegacyBookmarkFailureCode
>;

type RecoveryAwareWriteResult = Readonly<{
  recovery?: WriteThroughOutcome["recovery"];
}>;

type BookmarkNode = {
  id: string;
  parentId?: string;
  index?: number;
  title: string;
  url?: string;
  dateAdded?: number;
  children?: BookmarkNode[];
};

type FlatBookmark = {
  id: string;
  title: string;
  url?: string;
  path: string[];
  isFolder: boolean;
};

type BookmarkItem = FlatBookmark & {
  categoryId: CategoryId;
};

type CategoryId = string;

type ToolPanel = "none" | "import" | "export" | "ai" | "settings";
type ExportScope = "visible" | "all";

type RemoveBookmarksResult = {
  removedIds: string[];
  failed: Array<{ id: string; code: LegacyBookmarkFailureCode }>;
  tree?: PlatformTreeProjection;
};

type NativeCategoryCommandResponse = {
  status: "created" | "reused" | "renamed" | "unchanged";
  categoryId: string;
  folderId: string;
  tree: PlatformTreeProjection;
};

type NativeBookmarkCommandResponse = {
  status: "created" | "duplicate" | "moved" | "unchanged";
  bookmarkId: string;
  categoryId: string;
  folderId: string;
  tree: PlatformTreeProjection;
};
type NativeBookmarkMutationResponse = (
  | {
      status: "moved" | "unchanged";
      operation: BookmarkMutationIntent["type"];
      bookmarkId: string;
      parentId: string;
      tree: PlatformTreeProjection;
    }
  | {
      status: "failed";
      operation: BookmarkMutationIntent["type"];
      bookmarkId: string;
      parentId: string;
      code: LegacyBookmarkFailureCode;
      tree: PlatformTreeProjection;
    }
  ) & RecoveryAwareWriteResult;
type NativeDeleteCategoryCommandResponse = {
  status: "deleted" | "partial";
  categoryId?: string;
  folderId: string;
  transferFolderId?: string;
  movedIds: string[];
  failed: Array<{ id: string; title: string; code: LegacyBookmarkFailureCode }>;
  tree: PlatformTreeProjection;
};
type NativeReorderCommandResponse = {
  status: "moved" | "unchanged";
  movedId: string;
  parentId: string;
  tree: PlatformTreeProjection;
};
type CategoryDefinition = {
  id: CategoryId;
  label: string;
  icon: string;
  accent: string;
  custom?: boolean;
  folderId?: string;
  native?: boolean;
};


type AISettings = {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
};

type AIClassification = {
  id: string;
  categoryId: CategoryId;
  confidence?: number;
  reason?: string;
};

type AICategoryPayload = {
  id: CategoryId;
  name: string;
  description: string;
  keywords: string[];
};

type WindowLayout = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type WindowInteraction = {
  type: "move" | "resize";
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startLayout: WindowLayout;
};

type AIProgress = {
  scope: "visible" | "all";
  mode: "ai" | "local-rule";
  active: boolean;
  processed: number;
  total: number;
  batchIndex: number;
  batches: number;
  currentBatchSize: number;
  message: string;
};

type ClassificationPreviewItem = {
  bookmarkId: string;
  title: string;
  url?: string;
  categoryId: CategoryId;
};

type ClassificationPreview = {
  scope: "visible" | "all";
  items: ClassificationPreviewItem[];
  failed?: Array<{ id: string; categoryId: string; code: LegacyBookmarkFailureCode }>;
};

type NativeClassificationApplyResponse = {
  status: "applied" | "partial";
  movedIds: string[];
  failed: Array<{ id: string; categoryId: string; code: LegacyBookmarkFailureCode }>;
  tree: PlatformTreeProjection;
};
type ImportPreviewItem = {
  previewId: string;
  title: string;
  url: string;
  categoryId: CategoryId;
  duplicate: boolean;
};

type ImportPreview = {
  items: ImportPreviewItem[];
  createdIds?: string[];
  duplicateIds?: string[];
  failed?: Array<{ previewId?: string; title: string; url: string; categoryId: string; code: LegacyBookmarkFailureCode }>;
};

type ImportProgress = {
  active: boolean;
  processed: number;
  total: number;
  created: number;
  duplicates: number;
  failed: number;
  message: string;
};

type BackupSnapshot = {
  filename: string;
  html: string;
  itemCount: number;
  reason: string;
  createdAt: string;
};

type NativeImportApplyResponse = {
  status: "applied" | "partial";
  createdIds: string[];
  duplicateIds: string[];
  failed: Array<{ previewId?: string; title: string; url: string; categoryId: string; code: LegacyBookmarkFailureCode }>;
  tree: PlatformTreeProjection;
};
type State = {
  category: CategoryId;
  query: string;
  activeTool: ToolPanel;
  activeToolAction?: string;
  aiProgress?: AIProgress;
  classificationPreview?: ClassificationPreview;
  migrationPreview?: ClassificationPreview;
  recoveryRecords: RecoveryPanelRecord[];
  recoveryDirectUndoById: Map<string, DirectUndoOperation>;
  selectedRecoveryId?: string;
  recoveryPreview?: RestorePreview;
  displaySource: "mock" | "native";
  status: string;
  currentTitle: string;
  currentUrl: string;
  bookmarks: BookmarkNode[];
  nativeCategoryModel?: NativeCategoryModel;
  categoryOverrides: Partial<Record<string, CategoryId>>;
  importText: string;
  importPreview?: ImportPreview;
  importProgress?: ImportProgress;
  lastBackup?: BackupSnapshot;
  selectedBookmarkIds: Set<string>;
  bulkMoveCategoryId?: CategoryId;
  aiSettings: AISettings;
  customCategories: CategoryDefinition[];
  customCategoryName: string;
  windowLayout: WindowLayout;
  windowInteraction?: WindowInteraction;
  draggedBookmarkId?: string;
  dragTargetBookmarkId?: string;
  dragTargetBookmarkPlacement?: "before" | "after";
  draggedCategoryId?: CategoryId;
  dragTargetCategoryId?: CategoryId;
  dragTargetCategoryPlacement?: "before" | "after";
  suppressCategoryClick?: boolean;
  workspaceSnapshotGate?: WorkspaceSnapshotGate<PlatformTreeProjection>;
};

declare global {
  interface Window {
    __TABFOLIO_FLOATING_TOGGLE__?: () => void;
  }
}

const rootId = "tabfolio-floating-root";
const aiSettingsStorageKey = "tabfolio.aiSettings";
const categorySettingsStorageKey = "tabfolio.categories";
const bookmarkCategoryStorageKey = "tabfolio.bookmarkCategories";
const windowLayoutStorageKey = "tabfolio.windowLayout";
const legacyCustomCategoriesStorageKey = "tabfolio.customCategories";
const categoryTransferType = "application/x-tabfolio-category";
const categoryTransferTextPrefix = "tabfolio-category:";
const aiClassificationBatchSize = 35;
const aiClassificationTimeoutMs = 90000;

const aiClassificationSystemPrompt = [
  "你是 TabFolio 的浏览器书签分类助手。",
  "任务：根据书签标题、URL、原始文件夹路径，把每个书签归入最合适的分类。",
  "硬性规则：",
  "1. 只能使用用户提供的 categories[].id，禁止发明新分类。",
  "2. 每个输入 bookmark 都必须返回一条结果，不要遗漏，也不要新增。",
  "3. 如果多个分类都合适，优先选择更具体、更能体现长期用途的分类。",
  "4. 如果信息不足或无法判断，选择待整理/未知/收件箱类分类；如果没有这类分类，选择最接近的分类。",
  "5. 不要访问网页，不要根据标题之外的内容臆测。",
  "6. 返回 JSON 对象，不要 Markdown，不要解释性正文。",
  '输出格式：{"items":[{"id":"bookmark id","categoryId":"category id","confidence":0.0,"reason":"20字内中文理由"}]}',
  "confidence 范围 0 到 1；reason 只解释分类依据。"
].join("\n");

const builtInCategoryDefinitions: CategoryDefinition[] = [
  { id: "all", label: "全部", icon: "globe", accent: "#2f80ed" },
  { id: "unknown", label: "未知网站", icon: "help", accent: "#667085" },
  { id: "dev", label: "开发相关", icon: "code", accent: "#2563eb" },
  { id: "study", label: "学习资料", icon: "cap", accent: "#44725d" },
  { id: "design", label: "设计资源", icon: "palette", accent: "#c99021" },
  { id: "product", label: "产品运营", icon: "megaphone", accent: "#d9534f" },
  { id: "tools", label: "工具平台", icon: "wrench", accent: "#7c3aed" },
  { id: "docs", label: "文档社区", icon: "book", accent: "#0f766e" },
  { id: "fun", label: "娱乐休闲", icon: "smile", accent: "#ca8a04" },
];

let categoryDefinitions: CategoryDefinition[] = [cloneCategory(builtInCategoryDefinitions[0]), ...createDefaultEditableCategories()];
const customCategoryAccents = ["#0e7490", "#be123c", "#7c2d12", "#166534", "#6d28d9", "#b45309", "#0f766e"];

function cloneCategory(category: CategoryDefinition): CategoryDefinition {
  return { ...category };
}

function createDefaultEditableCategories() {
  return builtInCategoryDefinitions.filter((category) => category.id !== "all").map(cloneCategory);
}

const mockBookmarks: BookmarkNode[] = [
  {
    id: "bar",
    title: "书签栏",
    children: [
      {
        id: "dev-folder",
        title: "开发相关",
        children: [
          { id: "github", title: "GitHub: Let’s build from here", url: "https://github.com/" },
          { id: "mdn", title: "MDN Web Docs", url: "https://developer.mozilla.org/" },
          { id: "react", title: "React 官方文档", url: "https://react.dev/" },
          { id: "vue", title: "Vue.js - 渐进式 JavaScript 框架", url: "https://vuejs.org/" },
          { id: "ts", title: "TypeScript: JavaScript With Syntax", url: "https://www.typescriptlang.org/" },
          { id: "chrome", title: "Chrome 扩展开发文档", url: "https://developer.chrome.com/docs/extensions/" }
        ]
      },
      {
        id: "study-folder",
        title: "学习资料",
        children: [
          { id: "youtube", title: "YouTube", url: "https://www.youtube.com/" },
          { id: "latex", title: "在线 LaTeX 公式编辑器", url: "https://www.latexlive.com/" }
        ]
      },
      {
        id: "tools-folder",
        title: "工具平台",
        children: [
          { id: "processon", title: "ProcessOn - 我的流程图", url: "https://www.processon.com/" },
          { id: "translate", title: "在线翻译，有道", url: "https://fanyi.youdao.com/" }
        ]
      },
      { id: "unknown-one", title: "聚合数据", url: "https://www.juhe.cn/" }
    ]
  }
];

const initialState: State = {
  category: "dev",
  query: "",
  activeTool: "none",
  activeToolAction: undefined,
  classificationPreview: undefined,
  migrationPreview: undefined,
  recoveryRecords: [],
  recoveryDirectUndoById: new Map<string, DirectUndoOperation>(),
  selectedRecoveryId: undefined,
  recoveryPreview: undefined,
  displaySource: "mock",
  status: "悬浮整理台已就绪",
  currentTitle: "",
  currentUrl: "",
  bookmarks: mockBookmarks,
  nativeCategoryModel: undefined,
  categoryOverrides: {},
  importText: "",
  importPreview: undefined,
  importProgress: undefined,
  lastBackup: undefined,
  selectedBookmarkIds: new Set<string>(),
  bulkMoveCategoryId: undefined,
  aiSettings: {
    enabled: false,
    baseUrl: "",
    apiKey: "",
    model: "mimo"
  },
  customCategories: createDefaultEditableCategories(),
  customCategoryName: "",
  windowLayout: getDefaultWindowLayout()
};

if (window.__TABFOLIO_FLOATING_TOGGLE__) {
  window.__TABFOLIO_FLOATING_TOGGLE__();
} else {
  mount();
}

function mount() {
  const host = document.createElement("div");
  host.id = rootId;
  host.dataset.visible = "true";
  document.documentElement.appendChild(host);

  const state: State = {
    ...initialState,
    currentTitle: document.title || "Untitled",
    currentUrl: location.href,
    categoryOverrides: {},
    recoveryRecords: [],
    recoveryDirectUndoById: new Map<string, DirectUndoOperation>(),
    selectedRecoveryId: undefined,
    recoveryPreview: undefined,
    selectedBookmarkIds: new Set<string>(),
    bulkMoveCategoryId: undefined,
    customCategories: initialState.customCategories.map(cloneCategory),
    windowLayout: getDefaultWindowLayout(),
    windowInteraction: undefined
  };

  applyWindowLayout(host, state.windowLayout);

  window.__TABFOLIO_FLOATING_TOGGLE__ = () => {
    const becomingVisible = host.dataset.visible === "false";
    host.dataset.visible = becomingVisible ? "true" : "false";
    if (becomingVisible) {
      void Promise.all([
        refreshNativeBookmarkTree(state),
        refreshRecoveryRecords(state)
      ]).then(
        () => render(host, state),
        (error: unknown) => {
          state.status = formatError(error);
          render(host, state);
        }
      );
    }
  };

  bindHost(host, state);
  void hydrateFromExtension(host, state);
}

function bindHost(host: HTMLElement, state: State) {
  render(host, state);

  host.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const actionElement = target.closest<HTMLElement>("[data-tabfolio-action]");
    const action = actionElement?.dataset.tabfolioAction;
    const category = target.closest<HTMLElement>("[data-tabfolio-category]")?.dataset.tabfolioCategory as
      | CategoryId
      | undefined;
    const openUrl = target.closest<HTMLElement>("[data-tabfolio-open-url]")?.dataset.tabfolioOpenUrl;

    if (action) {
      void handleAction(action, host, state, actionElement);
      return;
    }

    if (category) {
      if (state.suppressCategoryClick) {
        state.suppressCategoryClick = false;
        return;
      }
      state.category = category;
      state.status = `正在查看${getCategoryLabel(category)}`;
      render(host, state);
      return;
    }

    if (openUrl) {
      window.open(openUrl, "_blank", "noopener,noreferrer");
    }
  });

  host.addEventListener("input", (event) => {
    const target = event.target;

    if (target instanceof HTMLInputElement && target.name === "tabfolio-search") {
      const selectionStart = target.selectionStart ?? target.value.length;
      const selectionEnd = target.selectionEnd ?? target.value.length;
      state.query = target.value;
      render(host, state);
      restoreSearchFocus(host, selectionStart, selectionEnd);
      return;
    }

    if (target instanceof HTMLInputElement && target.name === "tabfolio-ai-base-url") {
      state.aiSettings.baseUrl = target.value;
      return;
    }

    if (target instanceof HTMLInputElement && target.name === "tabfolio-ai-api-key") {
      state.aiSettings.apiKey = target.value;
      return;
    }

    if (target instanceof HTMLInputElement && target.name === "tabfolio-ai-model") {
      state.aiSettings.model = target.value;
      return;
    }

    if (target instanceof HTMLInputElement && target.name === "tabfolio-custom-category-name") {
      state.customCategoryName = target.value;
      return;
    }

    if (target instanceof HTMLTextAreaElement && target.name === "tabfolio-import-text") {
      state.importText = target.value;
    }
  });

  host.addEventListener("change", (event) => {
    const target = event.target;

    if (target instanceof HTMLInputElement && target.name === "tabfolio-bookmark-select") {
      const bookmarkId = target.dataset.tabfolioBookmarkId;
      if (bookmarkId) {
        if (target.checked) state.selectedBookmarkIds.add(bookmarkId);
        else state.selectedBookmarkIds.delete(bookmarkId);
        state.status = state.selectedBookmarkIds.size > 0 ? `已选择 ${state.selectedBookmarkIds.size} 项` : "已清除选择";
        render(host, state);
      }
      return;
    }

    if (target instanceof HTMLSelectElement && target.name === "tabfolio-bulk-category") {
      const categoryId = target.value as CategoryId;
      if (isMovableCategory(categoryId)) {
        state.bulkMoveCategoryId = categoryId;
        state.status = `批量移动目标：${getCategoryLabel(categoryId)}`;
        render(host, state);
      }
      return;
    }
    if (target instanceof HTMLSelectElement && target.name === "tabfolio-move-category") {
      const bookmarkId = target.dataset.tabfolioBookmarkId;
      const categoryId = target.value as CategoryId;
      if (bookmarkId && isMovableCategory(categoryId)) {
        void moveBookmarkToCategory(state, bookmarkId, categoryId)
          .catch((error) => {
            state.status = `保存分类结果失败：${formatError(error)}`;
          })
          .finally(() => render(host, state));
      }
      return;
    }

    if (target instanceof HTMLSelectElement && target.name === "tabfolio-preview-category") {
      const bookmarkId = target.dataset.tabfolioBookmarkId;
      const previewItem = state.classificationPreview?.items.find((item) => item.bookmarkId === bookmarkId);
      const categoryId = target.value as CategoryId;
      if (previewItem && isMovableCategory(categoryId)) {
        previewItem.categoryId = categoryId;
        state.status = `已调整预览分类：${previewItem.title || "Untitled"}`;
        render(host, state);
      }
      return;
    }
    if (target instanceof HTMLSelectElement && target.name === "tabfolio-recovery-record") {
      selectRecoveryRecord(state, target.value);
      state.status = "已切换恢复记录";
      render(host, state);
      return;
    }
    if (target instanceof HTMLInputElement && target.name === "tabfolio-recovery-excluded") {
      const itemId = target.dataset.tabfolioRecoveryItemId;
      if (!itemId) return;
      const excluded = target.checked;
      state.status = excluded ? "正在排除此恢复项" : "正在重新纳入此恢复项";
      render(host, state);
      void reviseRecoveryPreview(state, itemId, excluded)
        .catch((error) => {
          state.status = `调整恢复预览失败：${formatError(error)}`;
        })
        .finally(() => render(host, state));
      return;
    }
    if (target instanceof HTMLInputElement && target.name === "tabfolio-ai-enabled") {
      state.aiSettings.enabled = target.checked;
      state.status = target.checked ? "AI 整理已启用" : "AI 整理已关闭，保留本地规则";
      render(host, state);
    }
  });

  host.addEventListener("keydown", (event) => {
    const target = event.target;
    if (event.key !== "Enter" || !(target instanceof HTMLInputElement)) return;
    if (target.name !== "tabfolio-custom-category-name") return;

    event.preventDefault();
    void handleAction("custom-category-create", host, state);
  });

  host.addEventListener("pointerdown", (event) => {
    const target = event.target;
    if (!(target instanceof Element) || event.button !== 0) return;

    const resizeHandle = target.closest<HTMLElement>("[data-tabfolio-resize-handle]");
    if (resizeHandle) {
      startWindowInteraction(host, state, event, "resize");
      return;
    }

    const dragZone = target.closest<HTMLElement>("[data-tabfolio-window-drag]");
    if (dragZone && canStartWindowDrag(target)) {
      startWindowInteraction(host, state, event, "move");
      return;
    }

    const handle = target.closest(".tabfolio-drag-handle");
    const row = target.closest<HTMLElement>("[data-tabfolio-bookmark-id]");
    const bookmarkId = row?.dataset.tabfolioBookmarkId;
    if (!handle || !row || !bookmarkId) return;

    event.preventDefault();
    state.draggedBookmarkId = bookmarkId;
    state.dragTargetBookmarkId = undefined;
    state.dragTargetBookmarkPlacement = undefined;
    clearDropTargets(host);
    row.dataset.dragging = "true";
  });

  document.addEventListener("pointermove", (event) => {
    if (state.windowInteraction) {
      updateWindowInteraction(host, state, event);
      return;
    }

    if (!state.draggedBookmarkId) return;

    const target = document.elementFromPoint(event.clientX, event.clientY);
    if (!(target instanceof Element)) return;

    const row = target.closest<HTMLElement>("[data-tabfolio-bookmark-id]");
    const targetId = row?.dataset.tabfolioBookmarkId;
    if (!row || !targetId || targetId === state.draggedBookmarkId) {
      clearBookmarkDropTargets(host);
      state.dragTargetBookmarkId = undefined;
      state.dragTargetBookmarkPlacement = undefined;
      return;
    }

    const placement = getBookmarkDropPlacement(row, event);
    if (
      state.dragTargetBookmarkId === targetId
      && state.dragTargetBookmarkPlacement === placement
    ) return;
    clearBookmarkDropTargets(host);
    row.dataset.dropTarget = placement;
    state.dragTargetBookmarkId = targetId;
    state.dragTargetBookmarkPlacement = placement;
  });

  document.addEventListener("pointerup", () => {
    if (state.windowInteraction) {
      finishWindowInteraction(host, state);
      return;
    }

    const sourceId = state.draggedBookmarkId;
    const targetId = state.dragTargetBookmarkId;
    const placement = state.dragTargetBookmarkPlacement;
    if (!sourceId) return;

    if (targetId && placement && sourceId !== targetId) {
      void reorderBookmarkFromDrop(host, state, sourceId, targetId, placement);
      return;
    }

    state.draggedBookmarkId = undefined;
    state.dragTargetBookmarkId = undefined;
    state.dragTargetBookmarkPlacement = undefined;
    clearDropTargets(host);
    render(host, state);
  });

  window.addEventListener("resize", () => {
    const normalized = normalizeWindowLayout(state.windowLayout);
    state.windowLayout = normalized;
    applyWindowLayout(host, normalized);
  });
  host.addEventListener("dragstart", (event) => {
    const target = event.target;
    if (!(target instanceof Element) || !event.dataTransfer) return;

    const categoryTile = target.closest<HTMLElement>("[data-tabfolio-category-drag-id]");
    const categoryId = categoryTile?.dataset.tabfolioCategoryDragId;
    if (categoryTile && categoryId && isReorderableCategory(state, categoryId)) {
      state.draggedCategoryId = categoryId;
      state.dragTargetCategoryId = undefined;
      state.dragTargetCategoryPlacement = undefined;
      clearDropTargets(host);
      categoryTile.dataset.dragging = "true";
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData(categoryTransferType, categoryId);
      event.dataTransfer.setData("text/plain", `${categoryTransferTextPrefix}${categoryId}`);
      return;
    }
  });

  host.addEventListener("dragover", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    if (state.draggedCategoryId) {
      const categoryTile = target.closest<HTMLElement>("[data-tabfolio-category-drag-id]");
      const targetId = categoryTile?.dataset.tabfolioCategoryDragId;
      if (!categoryTile || !targetId || targetId === state.draggedCategoryId || !isReorderableCategory(state, targetId)) return;

      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      const placement = getCategoryDropPlacement(categoryTile, event);
      clearCategoryDropTargets(host);
      categoryTile.dataset.categoryDropTarget = placement;
      state.dragTargetCategoryId = targetId;
      state.dragTargetCategoryPlacement = placement;
      return;
    }
  });

  host.addEventListener("drop", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const categoryTile = target.closest<HTMLElement>("[data-tabfolio-category-drag-id]");
    const categorySourceId = state.draggedCategoryId ?? readCategoryTransfer(event);
    const categoryTargetId = categoryTile?.dataset.tabfolioCategoryDragId;
    if (categorySourceId) {
      event.preventDefault();
      if (!categoryTile || !categoryTargetId || categorySourceId === categoryTargetId) {
        clearCategoryDragState(state);
        clearDropTargets(host);
        return;
      }

      const placement = state.dragTargetCategoryPlacement ?? getCategoryDropPlacement(categoryTile, event);
      void reorderCategoryFromDrop(host, state, categorySourceId, categoryTargetId, placement);
      return;
    }
  });

  host.addEventListener("dragend", () => {
    state.draggedBookmarkId = undefined;
    state.dragTargetBookmarkId = undefined;
    state.dragTargetBookmarkPlacement = undefined;
    clearCategoryDragState(state);
    clearDropTargets(host);
  });
}

function canStartWindowDrag(target: Element) {
  return !target.closest(
    "button, input, select, textarea, a, label, [data-tabfolio-action], [data-tabfolio-category], [data-tabfolio-open-url], [draggable='true'], .tabfolio-search, .tabfolio-drag-handle"
  );
}

function startWindowInteraction(host: HTMLElement, state: State, event: PointerEvent, type: WindowInteraction["type"]) {
  event.preventDefault();
  state.windowInteraction = {
    type,
    pointerId: event.pointerId,
    startClientX: event.clientX,
    startClientY: event.clientY,
    startLayout: { ...state.windowLayout }
  };
  host.dataset.windowDragging = type === "move" ? "true" : "false";
  host.dataset.windowResizing = type === "resize" ? "true" : "false";
  const target = event.target;
  if (target instanceof HTMLElement && typeof target.setPointerCapture === "function") {
    try {
      target.setPointerCapture(event.pointerId);
    } catch {
      // Some pages reject capture for detached targets; document-level listeners still handle the drag.
    }
  }
}

function updateWindowInteraction(host: HTMLElement, state: State, event: PointerEvent) {
  const interaction = state.windowInteraction;
  if (!interaction || event.pointerId !== interaction.pointerId) return;

  const deltaX = event.clientX - interaction.startClientX;
  const deltaY = event.clientY - interaction.startClientY;
  const nextLayout = interaction.type === "move"
    ? {
        ...interaction.startLayout,
        x: interaction.startLayout.x + deltaX,
        y: interaction.startLayout.y + deltaY
      }
    : {
        ...interaction.startLayout,
        width: interaction.startLayout.width + deltaX,
        height: interaction.startLayout.height + deltaY
      };

  state.windowLayout = normalizeWindowLayout(nextLayout);
  applyWindowLayout(host, state.windowLayout);
}

function finishWindowInteraction(host: HTMLElement, state: State) {
  state.windowInteraction = undefined;
  delete host.dataset.windowDragging;
  delete host.dataset.windowResizing;
  void saveWindowLayout(state.windowLayout).catch((error) => {
    state.status = `保存窗口布局失败：${formatError(error)}`;
    render(host, state);
  });
}

function clearDropTargets(host: HTMLElement) {
  host.querySelectorAll<HTMLElement>("[data-drop-target], [data-dragging], [data-category-drop-target]").forEach((row) => {
    delete row.dataset.dropTarget;
    delete row.dataset.dragging;
    delete row.dataset.categoryDropTarget;
  });
}

function clearBookmarkDropTargets(host: HTMLElement) {
  host.querySelectorAll<HTMLElement>("[data-drop-target]").forEach((row) => {
    delete row.dataset.dropTarget;
  });
}

function getBookmarkDropPlacement(row: HTMLElement, event: PointerEvent): "before" | "after" {
  const rect = row.getBoundingClientRect();
  return event.clientY < rect.top + rect.height / 2 ? "before" : "after";
}

function clearCategoryDropTargets(host: HTMLElement) {
  host.querySelectorAll<HTMLElement>("[data-category-drop-target]").forEach((tile) => {
    delete tile.dataset.categoryDropTarget;
  });
}
function readCategoryTransfer(event: DragEvent) {
  const customValue = event.dataTransfer?.getData(categoryTransferType);
  if (customValue) return customValue;

  const plainValue = event.dataTransfer?.getData("text/plain") ?? "";
  return plainValue.startsWith(categoryTransferTextPrefix) ? plainValue.slice(categoryTransferTextPrefix.length) : "";
}

function getCategoryDropPlacement(tile: HTMLElement, event: DragEvent): "before" | "after" {
  const rect = tile.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const horizontalWeight = Math.abs(event.clientX - centerX) / Math.max(rect.width, 1);
  const verticalWeight = Math.abs(event.clientY - centerY) / Math.max(rect.height, 1);

  if (horizontalWeight >= verticalWeight) return event.clientX > centerX ? "after" : "before";
  return event.clientY > centerY ? "after" : "before";
}

async function reorderCategoryFromDrop(
  host: HTMLElement,
  state: State,
  sourceId: CategoryId,
  targetId: CategoryId,
  placement: "before" | "after"
) {
  try {
    const moved = await reorderCategory(state, sourceId, targetId, placement);
    if (moved) {
      state.suppressCategoryClick = true;
      window.setTimeout(() => {
        state.suppressCategoryClick = false;
      }, 250);
    }
  } catch (error) {
    state.status = `调整分类顺序失败：${formatError(error)}`;
  } finally {
    clearCategoryDragState(state);
    clearDropTargets(host);
    render(host, state);
  }
}

async function reorderCategory(
  state: State,
  sourceId: CategoryId,
  targetId: CategoryId,
  placement: "before" | "after"
) {
  if (!isReorderableCategory(state, sourceId) || !isReorderableCategory(state, targetId)) {
    state.status = "全部分类固定在首位，其余分类可拖拽排序";
    return false;
  }

  const movedCategory = getCategoryDefinition(sourceId);
  createBackupSnapshot(state, `调整分类顺序：${movedCategory?.label ?? sourceId}`);
  const result = await reorderNativeCategory(state, sourceId, targetId, placement);
  state.status = result.status === "moved" ? `已调整分类顺序：${movedCategory?.label ?? sourceId}` : "分类顺序未变化";
  return result.status === "moved";
}

function isReorderableCategory(state: State, categoryId: CategoryId | undefined) {
  return Boolean(categoryId && categoryId !== "all" && state.customCategories.some((category) => category.id === categoryId));
}

function clearCategoryDragState(state: State) {
  state.draggedCategoryId = undefined;
  state.dragTargetCategoryId = undefined;
  state.dragTargetCategoryPlacement = undefined;
}

async function reorderNativeCategory(
  state: State,
  sourceFolderId: string,
  targetFolderId: string,
  placement: "before" | "after"
) {
  return runtimeDataOrThrow(state, () => (
    sendMessage<NativeReorderCommandResponse>({
      type: "tabfolio:reorder-category-folder",
      sourceFolderId,
      targetFolderId,
      placement
    })
  ));
}

async function reorderBookmarkFromDrop(
  host: HTMLElement,
  state: State,
  sourceId: string,
  targetId: string,
  placement: "before" | "after"
) {
  try {
    const resolution = resolveBookmarkInteraction({
      source: "native",
      view: bookmarkReorderView(state),
      action: {
        type: "drag",
        sourceBookmarkId: sourceId,
        targetBookmarkId: targetId,
        placement
      }
    });
    await applyBookmarkReorderResolution(state, resolution);
  } catch (error) {
    state.status = `调整书签顺序失败：${formatError(error)}`;
  } finally {
    state.draggedBookmarkId = undefined;
    state.dragTargetBookmarkId = undefined;
    state.dragTargetBookmarkPlacement = undefined;
    clearDropTargets(host);
    render(host, state);
  }
}

async function reorderBookmarkFromDirection(
  state: State,
  source: HTMLElement | undefined,
  direction: "up" | "down"
) {
  const bookmarkId = source?.dataset.tabfolioBookmarkId
    ?? source?.closest<HTMLElement>("[data-tabfolio-bookmark-id]")?.dataset.tabfolioBookmarkId;
  if (!bookmarkId) throw new Error("Bookmark row is unavailable");

  const resolution = resolveBookmarkInteraction({
    source: "native",
    view: bookmarkReorderView(state),
    installedTree: getCurrentCategoryModel(state).canonicalTree,
    action: { type: "direction", bookmarkId, direction }
  });
  await applyBookmarkReorderResolution(state, resolution);
}

async function applyBookmarkReorderResolution(
  state: State,
  resolution: BookmarkInteractionResolution
) {
  if (resolution.status === "rejected") {
    throw new Error(bookmarkInteractionFailureMessage(resolution.code));
  }
  if (resolution.status === "no-op") {
    state.status = resolution.code === "sibling-edge"
      ? resolution.direction === "up" ? "书签已在当前文件夹顶部" : "书签已在当前文件夹底部"
      : "书签顺序未变化";
    return false;
  }
  if (resolution.intent.type !== "reorder-bookmark") {
    throw new Error("Bookmark reorder resolved to an unexpected operation");
  }

  if (resolution.status !== "submit-native") {
    throw new Error("Bookmark reorder did not resolve to a native operation");
  }

  createBackupSnapshot(state, "调整书签顺序");
  const settlement = await submitNativeBookmarkMutation(state, resolution.intent);
  if (settlement.outcome === "failed") throw new RuntimeOperationFailure(settlement.code);
  state.status = settlement.outcome === "moved" ? "已调整原生书签顺序" : "书签顺序未变化";
  return settlement.outcome === "moved";
}

async function submitNativeBookmarkMutation(state: State, intent: BookmarkMutationIntent) {
  let start: () => Promise<RuntimeResponse<NativeBookmarkMutationResponse>>;
  if (intent.type === "move-bookmark") {
    if (intent.destination.type === "all-bookmarks") {
      throw new Error(bookmarkInteractionFailureMessage("all-bookmarks-not-destination"));
    }
    const categoryId = intent.destination.folderId;
    start = () => sendMessage<NativeBookmarkMutationResponse>({
      type: "tabfolio:move-bookmark-to-category",
      bookmarkId: intent.bookmarkId,
      categoryId
    });
  } else {
    if (intent.scope.type === "all-bookmarks") {
      throw new Error(bookmarkInteractionFailureMessage("all-bookmarks-order-unsupported"));
    }
    const scopeFolderId = intent.scope.folderId;
    start = () => sendMessage<NativeBookmarkMutationResponse>({
      type: "tabfolio:reorder-bookmark",
      sourceBookmarkId: intent.sourceBookmarkId,
      targetBookmarkId: intent.targetBookmarkId,
      placement: intent.placement,
      scopeFolderId
    });
  }

  return workspaceSnapshotGateFor(state).execute(async (installKnownSnapshot) => {
    const response = await start();
    if (response.ok) {
      rememberDirectUndoFromWriteResult(state, response.data);
    }
    const settlement = await installAndSettleBookmarkTransportResponse(
      response,
      installKnownSnapshot
    );
    if (settlement.status === "refresh-required") {
      throw new RuntimeOperationFailure(settlement.code);
    }
    return settlement;
  });
}

function bookmarkReorderView(state: State) {
  return state.category === "all"
    ? ({ type: "all-bookmarks" } as const)
    : ({ type: "category-folder", folderId: state.category } as const);
}

function bookmarkInteractionFailureMessage(
  code: Extract<BookmarkInteractionResolution, { status: "rejected" }>["code"]
) {
  return code === "all-bookmarks-order-unsupported"
    ? "全部书签视图不支持全局排序"
    : "全部书签不能作为移动目标";
}

async function refreshNativeBookmarkTree(state: State) {
  await workspaceSnapshotGateFor(state).refresh();
}

function installNativeBookmarkProjection(state: State, projection: PlatformTreeProjection) {
  state.nativeCategoryModel = buildNativeCategoryModel(projection);
  state.bookmarks = projection.roots.map(toLegacyWorkspaceBookmarkNode);
  state.displaySource = "native";
}

function workspaceSnapshotGateFor(state: State) {
  state.workspaceSnapshotGate ??= createWorkspaceSnapshotGate({
    loadSnapshot: async () => {
      const response = await sendMessage<PlatformTreeProjection>({
        type: "tabfolio:get-bookmark-tree"
      });
      if (!response.ok) throw new RuntimeOperationFailure(response.code);
      return response.data;
    },
    installSnapshot: (projection) => installNativeBookmarkProjection(state, projection)
  });
  return state.workspaceSnapshotGate;
}

function runtimeDataOrThrow<
  T extends { tree: PlatformTreeProjection } & RecoveryAwareWriteResult
>(
  state: State,
  start: () => Promise<RuntimeResponse<T>>
): Promise<T> {
  return workspaceSnapshotGateFor(state).execute(async (installKnownSnapshot) => {
    const result = await installAndUnwrapRuntimeWriteResponse(
      start(),
      installKnownSnapshot
    );
    rememberDirectUndoFromWriteResult(state, result);
    await installKnownSnapshot(result.tree);
    return result;
  });
}

function rememberDirectUndoFromWriteResult(
  state: State,
  result: RecoveryAwareWriteResult
): void {
  const recovery = result.recovery;
  const command = recovery?.directUndo;
  if (recovery && command && command.recoveryId === recovery.recordId) {
    state.recoveryDirectUndoById.set(recovery.recordId, command);
  }
}

// Final consumer: legacy host-page floating workspace. Delete with A11.
function toLegacyWorkspaceBookmarkNode(node: SemanticBookmarkNode): BookmarkNode {
  return {
    id: node.id,
    parentId: node.parentId,
    index: node.index,
    title: node.title,
    url: node.url,
    dateAdded: node.dateAdded,
    children: node.children.map(toLegacyWorkspaceBookmarkNode)
  };
}
function restoreSearchFocus(host: HTMLElement, selectionStart: number, selectionEnd: number) {
  const input = host.querySelector<HTMLInputElement>('input[name="tabfolio-search"]');
  if (!input) return;

  input.focus({ preventScroll: true });
  input.setSelectionRange(selectionStart, selectionEnd);
}

async function handleAction(action: string, host: HTMLElement, state: State, source?: HTMLElement) {
  if (action === "close" || action === "minimize") {
    host.dataset.visible = "false";
    return;
  }


  switch (action) {
    case "import":
    case "export":
    case "ai":
    case "settings":
      state.activeTool = state.activeTool === action ? "none" : action;
      state.activeToolAction = undefined;
      state.status = getToolStatus(state.activeTool);
      break;
    case "tool-close":
      state.activeTool = "none";
      state.activeToolAction = undefined;
      state.status = "工具面板已收起";
      break;
    case "recovery-direct-undo":
      try {
        const outcome = await directUndoRecoveryRecord(
          state,
          recoveryRecordIdFromAction(state, source)
        );
        state.status = outcome.status === "completed"
          ? "直接撤销已完成"
          : outcome.status === "partial"
            ? "直接撤销已部分完成，请查看恢复记录"
            : outcome.status === "indeterminate"
              ? "直接撤销结果不确定，请查看恢复记录"
              : "code" in outcome && outcome.code === "direct-undo-drifted"
                ? "书签状态已变化，已转入恢复预览"
                : "直接撤销不可用，请查看恢复记录";
      } catch (error) {
        state.status = `直接撤销失败：${formatError(error)}`;
      }
      break;
    case "recovery-preview":
      try {
        await generateRecoveryPreview(state, recoveryRecordIdFromAction(state, source));
        state.status = "恢复预览已按最新书签状态更新";
      } catch (error) {
        state.status = `生成恢复预览失败：${formatError(error)}`;
      }
      break;
    case "recovery-apply":
      if (!window.confirm("应用当前恢复预览？仅标记为可恢复的项目会写入浏览器书签。")) break;
      try {
        const outcome = await applyRecoveryPreview(state, recoveryRecordIdFromAction(state, source));
        state.status = outcome.status === "completed"
          ? "恢复预览已应用"
          : outcome.status === "partial"
            ? "恢复预览已部分应用，剩余项目仍需处理"
            : "恢复结果不确定，请查看新的恢复记录";
      } catch (error) {
        state.status = `应用恢复预览失败：${formatError(error)}`;
      }
      break;
    case "recovery-export":
      try {
        await exportRecoveryRecord(state, recoveryRecordIdFromAction(state, source));
        state.status = "恢复记录已导出";
      } catch (error) {
        state.status = `导出恢复记录失败：${formatError(error)}`;
      }
      break;
    case "recovery-remove":
      if (!window.confirm("移除此恢复记录？移除后无法再从 TabFolio 恢复该操作。")) break;
      try {
        await removeRecoveryRecord(state, recoveryRecordIdFromAction(state, source));
        state.status = "恢复记录已移除";
      } catch (error) {
        state.status = `移除恢复记录失败：${formatError(error)}`;
      }
      break;
    case "bulk-move":
      try {
        await bulkMoveSelectedBookmarks(state);
      } catch (error) {
        state.status = `批量移动失败：${formatError(error)}`;
      }
      break;
    case "bulk-delete":
      try {
        await bulkDeleteSelectedBookmarks(state);
      } catch (error) {
        state.status = `批量删除失败：${formatError(error)}`;
      }
      break;
    case "bulk-clear":
      state.selectedBookmarkIds.clear();
      state.status = "已清除选择";
      break;
    case "bookmark-delete":
      try {
        await deleteBookmarkFromControl(state, source);
      } catch (error) {
        state.status = `删除书签失败：${formatError(error)}`;
      }
      break;
    case "bookmark-reorder-up":
    case "bookmark-reorder-down":
      try {
        await reorderBookmarkFromDirection(
          state,
          source,
          action === "bookmark-reorder-up" ? "up" : "down"
        );
      } catch (error) {
        state.status = `调整书签顺序失败：${formatError(error)}`;
      }
      break;
    case "save-current":
      try {
        await saveCurrentPage(state);
      } catch (error) {
        state.status = `保存当前页面失败：${formatError(error)}`;
      }
      break;
    case "import-preview":
      state.activeToolAction = "import-preview";
      previewImport(state);
      break;
    case "import-apply":
      state.activeToolAction = "import-apply";
      try {
        await applyImport(host, state);
      } catch (error) {
        state.status = `保存导入分类失败：${formatError(error)}`;
      }
      break;
    case "export-current":
      state.activeToolAction = "export-current";
      exportBookmarks(state, "visible");
      break;
    case "export-all":
      state.activeToolAction = "export-all";
      exportBookmarks(state, "all");
      break;
    case "export-backup":
      state.activeToolAction = "export-backup";
      exportLastBackup(state);
      break;
    case "ai-classify-visible":
      state.activeToolAction = "ai-classify-visible";
      state.status = getAIClassifyPendingStatus(state);
      render(host, state);
      await applyAIClassification(host, state, "visible");
      break;
    case "ai-classify-all":
      state.activeToolAction = "ai-classify-all";
      state.status = getAIClassifyPendingStatus(state);
      render(host, state);
      await applyAIClassification(host, state, "all");
      break;
    case "ai-apply-preview":
      state.activeToolAction = "ai-apply-preview";
      try {
        await applyClassificationPreviewToBrowser(host, state);
      } catch (error) {
        state.status = `应用分类预览失败：${formatError(error)}`;
      }
      break;
    case "migration-apply":
      state.activeToolAction = "migration-apply";
      try {
        await applyMigrationPreviewToBrowser(host, state);
      } catch (error) {
        state.status = `写入浏览器书签失败：${formatError(error)}`;
      }
      break;
    case "migration-dismiss":
      state.activeToolAction = "migration-dismiss";
      await dismissMigrationPreview(state);
      break;
    case "settings-save":
      state.activeToolAction = "settings-save";
      state.aiSettings.enabled = true;
      try {
        state.aiSettings = await saveAISettings(state.aiSettings);
        state.status = `已保存 AI 设置：${state.aiSettings.model || "mimo"}`;
      } catch (error) {
        state.status = `保存 AI 设置失败：${formatError(error)}`;
      }
      break;
    case "custom-category-create":
      try {
        await createCustomCategory(state);
      } catch (error) {
        state.status = `创建分类失败：${formatError(error)}`;
      }
      break;
    case "category-update":
      try {
        await updateCategoryFromControl(host, state, source);
      } catch (error) {
        state.status = `更新分类失败：${formatError(error)}`;
      }
      break;
    case "category-delete":
      try {
        await deleteCategoryFromControl(state, source);
      } catch (error) {
        state.status = `删除分类失败：${formatError(error)}`;
      }
      break;
    default:
      state.status = "操作已记录";
  }

  if (actionCreatesRecoveryEvidence(action)) {
    try {
      await refreshRecoveryRecords(state);
    } catch {
      state.status = "操作已完成，但恢复记录暂时无法读取";
    }
  }

  render(host, state);
}

function getToolStatus(tool: ToolPanel) {
  const messages: Record<ToolPanel, string> = {
    none: "工具面板已收起",
    import: "导入面板已打开，可粘贴 bookmarks.html 或 URL 列表",
    export: "导出面板已打开，可下载浏览器可导入的 bookmarks.html",
    ai: "AI 整理面板已打开，可先生成分类建议",
    settings: "设置面板已打开，可配置 OpenAI-compatible 接口"
  };
  return messages[tool];
}

async function saveCurrentPage(state: State) {
  if (!state.currentUrl) {
    state.status = "当前页面没有可保存 URL";
    return;
  }

  const result = await saveNativeCurrentPage(state);
  applyNativeBookmarkCommandResult(state, result, true);
  state.status = result.status === "duplicate"
    ? "当前页面已在浏览器书签中，未重复保存"
    : `已保存当前页到 ${getCategoryLabel(result.categoryId)}`;
}

async function moveBookmarkToCategory(state: State, bookmarkId: string, categoryId: CategoryId, options: { backup?: boolean } = {}) {
  const title = findBookmarkTitle(state.bookmarks, bookmarkId) ?? "选中书签";
  const resolution = resolveBookmarkInteraction({
    source: "native",
    view: bookmarkReorderView(state),
    action: {
      type: "move-to-category",
      bookmarkId,
      destination: categoryId === "all"
        ? { type: "all-bookmarks" }
        : { type: "category-folder", folderId: categoryId }
    }
  });

  if (resolution.status === "rejected") {
    throw new Error(bookmarkInteractionFailureMessage(resolution.code));
  }
  if (resolution.status === "no-op" || resolution.intent.type !== "move-bookmark") {
    state.status = `「${title}」的分类未变化`;
    return;
  }

  if (resolution.status !== "submit-native") {
    throw new Error("Bookmark move did not resolve to a native operation");
  }

  if (options.backup !== false) createBackupSnapshot(state, `移动书签：${title}`);
  const settlement = await submitNativeBookmarkMutation(state, resolution.intent);
  if (settlement.outcome === "failed") {
    state.status = `移动「${title}」失败：${legacyBookmarkFailureMessage(settlement.code)}`;
    throw new RuntimeOperationFailure(settlement.code);
  }
  state.status = settlement.outcome === "no-op"
    ? `「${title}」已经在 ${getCategoryLabel(categoryId)}`
    : `已将「${title}」移动到 ${getCategoryLabel(categoryId)}`;
}

async function saveNativeCurrentPage(state: State) {
  return runtimeDataOrThrow(state, () => (
    sendMessage<NativeBookmarkCommandResponse>({
      type: "tabfolio:save-bookmark-to-category",
      categoryId: state.category,
      title: state.currentTitle || domainLabel(state.currentUrl),
      url: state.currentUrl
    })
  ));
}

function applyNativeBookmarkCommandResult(state: State, result: NativeBookmarkCommandResponse, activateCategory: boolean) {
  if (activateCategory) state.category = result.categoryId;
}
async function deleteBookmarkFromControl(state: State, source?: HTMLElement) {
  const bookmarkId = source?.dataset.tabfolioBookmarkId ?? source?.closest<HTMLElement>("[data-tabfolio-bookmark-id]")?.dataset.tabfolioBookmarkId;
  if (!bookmarkId) {
    state.status = "没有找到要删除的书签";
    return;
  }

  const item = getCategorizedBookmarkItems(state).find((bookmark) => bookmark.id === bookmarkId);
  const title = item?.title || "选中书签";
  createBackupSnapshot(state, `删除书签：${title}`);
  const result = await deleteBookmarkIds(state, [bookmarkId]);
  state.status = result.removedCount > 0
    ? `已删除「${title}」${result.failed.length ? `，${result.failed.length} 条浏览器书签删除失败` : ""}`
    : `未能删除「${title}」${result.failed.length ? `：${legacyBookmarkFailureMessage(result.failed[0]?.code)}` : ""}`;
}

async function bulkMoveSelectedBookmarks(state: State) {
  const items = getSelectedBookmarkItems(state);
  if (items.length === 0) {
    state.status = "请先勾选要移动的书签";
    return;
  }

  const categoryId = getBulkMoveCategoryId(state);
  if (!isMovableCategory(categoryId)) {
    state.status = "请选择有效的目标分类";
    return;
  }

  createBackupSnapshot(state, `批量移动 ${items.length} 项到 ${getCategoryLabel(categoryId)}`);
  const result = await runtimeDataOrThrow(
    state,
    () => sendMessage<NativeClassificationApplyResponse>({
      type: "tabfolio:move-bookmarks-to-category",
      bookmarkIds: items.map((item) => item.id),
      categoryId
    })
  );
  const failedIds = new Set(result.failed.map((item) => item.id));
  items.forEach((item) => {
    if (!failedIds.has(item.id)) state.selectedBookmarkIds.delete(item.id);
  });
  state.status = result.failed.length > 0
    ? `已移动 ${items.length - result.failed.length} 项到 ${getCategoryLabel(categoryId)}，${result.failed.length} 项失败`
    : `已移动 ${items.length} 项到 ${getCategoryLabel(categoryId)}`;
}

async function bulkDeleteSelectedBookmarks(state: State) {
  const items = getSelectedBookmarkItems(state);
  if (items.length === 0) {
    state.status = "请先勾选要删除的书签";
    return;
  }

  const confirmed = window.confirm(`删除选中的 ${items.length} 个书签？此操作会同步删除浏览器原生书签。`);
  if (!confirmed) {
    state.status = "已取消批量删除";
    return;
  }

  createBackupSnapshot(state, `批量删除 ${items.length} 项`);

  const result = await deleteBookmarkIds(state, items.map((item) => item.id));
  const failedIds = new Set(result.failed.map((item) => item.id));
  items.forEach((item) => {
    if (!failedIds.has(item.id)) state.selectedBookmarkIds.delete(item.id);
  });
  state.status = result.failed.length > 0
    ? `已删除 ${result.removedCount} 项，${result.failed.length} 项失败`
    : `已删除 ${result.removedCount} 项`;
}

function getSelectedBookmarkItems(state: State) {
  const selectedIds = state.selectedBookmarkIds;
  if (selectedIds.size === 0) return [];
  return getCategorizedBookmarkItems(state).filter((item) => selectedIds.has(item.id));
}

function getBulkMoveCategoryId(state: State) {
  return isMovableCategory(state.bulkMoveCategoryId ?? "") ? (state.bulkMoveCategoryId as CategoryId) : getFallbackCategoryId();
}

function pruneSelectedBookmarks(state: State, items: BookmarkItem[]) {
  if (state.selectedBookmarkIds.size === 0) return;
  const validIds = new Set(items.map((item) => item.id));
  for (const bookmarkId of [...state.selectedBookmarkIds]) {
    if (!validIds.has(bookmarkId)) state.selectedBookmarkIds.delete(bookmarkId);
  }
}

async function deleteBookmarkIds(state: State, bookmarkIds: string[]) {
  const uniqueIds = [...new Set(bookmarkIds)].filter(Boolean);
  const nativeResult = await deleteNativeBookmarks(state, uniqueIds);
  nativeResult.removedIds.forEach((id) => delete state.categoryOverrides[id]);
  await saveCategoryOverrides(state);

  return {
    removedCount: nativeResult.removedIds.length,
    failed: nativeResult.failed
  };
}

async function deleteNativeBookmarks(state: State, bookmarkIds: string[]): Promise<RemoveBookmarksResult> {
  if (bookmarkIds.length === 0) return { removedIds: [], failed: [] };

  return runtimeDataOrThrow(state, () => (
    sendMessage<RemoveBookmarksResult & { tree: PlatformTreeProjection }>({
      type: "tabfolio:remove-bookmarks",
      ids: bookmarkIds
    })
  ));
}

function previewImport(state: State) {
  const preview = createImportPreview(state);
  state.importPreview = preview;
  state.importProgress = undefined;
  const duplicateCount = preview.items.filter((item) => item.duplicate).length;
  state.status = preview.items.length
    ? `已识别 ${preview.items.length} 条导入书签${duplicateCount ? `，其中 ${duplicateCount} 条将跳过重复 URL` : ""}`
    : "请先粘贴 bookmarks.html 内容或每行一个 URL";
}

async function applyImport(host: HTMLElement, state: State) {
  if (!state.importPreview) previewImport(state);
  const preview = state.importPreview;
  if (!preview || preview.items.length === 0) {
    state.status = "没有可导入的书签";
    return;
  }

  const writableItems = preview.items.filter((item) => !item.duplicate);
  if (writableItems.length === 0) {
    state.importProgress = createImportProgress(false, preview.items.length, preview.items.length, 0, preview.items.length, 0, "全部都是重复 URL，已跳过");
    state.status = "导入内容全部与现有书签重复，没有写入新书签";
    return;
  }

  createBackupSnapshot(state, `导入写入 ${writableItems.length} 项`);
  state.importProgress = createImportProgress(true, 0, writableItems.length, 0, preview.items.length - writableItems.length, 0, "正在写入浏览器书签");
  render(host, state);

  const result = await runtimeDataOrThrow(state, () => (
    sendMessage<NativeImportApplyResponse>({
      type: "tabfolio:apply-import-preview",
      items: writableItems.map((item) => ({
        previewId: item.previewId,
        title: item.title,
        url: item.url,
        categoryId: item.categoryId
      }))
    })
  ));
  state.importPreview = {
    ...preview,
    createdIds: result.createdIds,
    duplicateIds: result.duplicateIds,
    failed: result.failed
  };
  const duplicateCount = (preview.items.length - writableItems.length) + result.duplicateIds.length;
  const processed = result.createdIds.length + result.duplicateIds.length + result.failed.length;
  state.importProgress = createImportProgress(false, processed, writableItems.length, result.createdIds.length, duplicateCount, result.failed.length, "写入完成");
  state.category = "all";
  state.status = result.status === "partial"
    ? `已导入 ${result.createdIds.length} 条，跳过 ${duplicateCount} 条重复，${result.failed.length} 条失败`
    : `已导入 ${result.createdIds.length} 条到浏览器书签，跳过 ${duplicateCount} 条重复`;
}

function createImportPreview(state: State): ImportPreview {
  const imported = parseImportedBookmarks(state.importText);
  const existingUrls = new Set(
    getCategorizedBookmarkItems(state)
      .map((item) => normalizeBookmarkUrlKey(item.url))
      .filter(Boolean)
  );
  const items = imported.map((bookmark) => {
    const categoryId = resolveItemCategory(
      detectCategory({
        id: bookmark.id,
        title: bookmark.title,
        url: bookmark.url,
        path: ["TabFolio 导入", bookmark.title],
        isFolder: false
      })
    );
    return {
      previewId: bookmark.id,
      title: bookmark.title || domainLabel(bookmark.url ?? ""),
      url: bookmark.url ?? "",
      categoryId,
      duplicate: existingUrls.has(normalizeBookmarkUrlKey(bookmark.url))
    };
  });

  return { items };
}

function createImportProgress(active: boolean, processed: number, total: number, created: number, duplicates: number, failed: number, message: string): ImportProgress {
  return { active, processed, total, created, duplicates, failed, message };
}
async function applyAIClassification(host: HTMLElement, state: State, scope: "visible" | "all") {
  const allItems = getCategorizedBookmarkItems(state);
  const targets = scope === "visible" ? filterBookmarks(getItemsForCategory(allItems, state.category), state.query) : allItems;

  if (targets.length === 0) {
    state.classificationPreview = undefined;
    state.aiProgress = createAIProgress(scope, "local-rule", 0, 0, false, "当前没有可整理的书签");
    state.status = "当前没有可整理的书签";
    return;
  }

  if (movableCategories().length === 0) {
    state.classificationPreview = undefined;
    state.aiProgress = createAIProgress(scope, "local-rule", 0, 0, false, "请先创建分类");
    state.status = "请先创建至少一个可整理分类";
    return;
  }

  setClassificationPreview(state, scope, createLocalClassificationPreviewItems(targets));

  if (!hasAIConfig(state.aiSettings)) {
    state.aiProgress = createAIProgress(scope, "local-rule", targets.length, 1, false, "本地规则已生成预览", targets.length, 1, targets.length);
    state.status = `本地规则已生成 ${targets.length} 条分类预览，确认后再写回浏览器书签`;
    return;
  }

  const batches = chunkItems(targets, aiClassificationBatchSize);
  let applied = 0;
  let processed = 0;
  state.aiProgress = createAIProgress(scope, "ai", targets.length, batches.length, true, "准备请求 AI 分析");
  render(host, state);

  try {
    for (let index = 0; index < batches.length; index += 1) {
      const batch = batches[index];
      state.aiProgress = createAIProgress(
        scope,
        "ai",
        targets.length,
        batches.length,
        true,
        `第 ${index + 1}/${batches.length} 批请求中`,
        processed,
        index + 1,
        batch.length
      );
      state.status = `AI 整理中：第 ${index + 1}/${batches.length} 批，当前 ${batch.length} 条书签`;
      render(host, state);

      const classifications = await requestAIClassification(batch, state.aiSettings);
      applied += mergeAIClassificationResultsIntoPreview(state, batch, classifications);
      processed = Math.min(targets.length, processed + batch.length);
      state.aiProgress = createAIProgress(
        scope,
        "ai",
        targets.length,
        batches.length,
        index + 1 < batches.length,
        `已完成 ${processed}/${targets.length} 条`,
        processed,
        index + 1,
        batch.length
      );
      render(host, state);
    }

    state.aiProgress = createAIProgress(scope, "ai", targets.length, batches.length, false, "AI 分类预览已生成", targets.length, batches.length, 0);
    state.status = `AI 已生成 ${applied}/${targets.length} 条分类预览，确认后再写回浏览器书签`;
  } catch (error) {
    state.aiProgress = createAIProgress(scope, "ai", targets.length, batches.length, false, "AI 请求失败，保留本地规则预览", processed, Math.min(batches.length, Math.max(1, state.aiProgress?.batchIndex ?? 1)), state.aiProgress?.currentBatchSize ?? 0);
    state.status = applied
      ? `AI 已完成 ${applied}/${targets.length} 条，剩余保留本地规则预览：${formatError(error)}`
      : `AI 请求失败，已改用本地规则生成 ${targets.length} 条预览：${formatError(error)}`;
  }
}
function createAIProgress(
  scope: "visible" | "all",
  mode: "ai" | "local-rule",
  total: number,
  batches: number,
  active: boolean,
  message: string,
  processed = 0,
  batchIndex = 0,
  currentBatchSize = 0
): AIProgress {
  return {
    scope,
    mode,
    active,
    processed: Math.min(Math.max(processed, 0), Math.max(total, 0)),
    total,
    batchIndex,
    batches,
    currentBatchSize,
    message
  };
}

function getAIClassifyPendingStatus(state: State) {
  return hasAIConfig(state.aiSettings) ? "正在分批请求 AI 分析书签..." : "未配置 AI，正在使用本地规则整理...";
}

function hasAIConfig(settings: AISettings) {
  return Boolean(settings.enabled && settings.baseUrl.trim() && settings.apiKey.trim());
}

function normalizeAISettings(value: unknown): AISettings {
  const candidate = isRecord(value) ? value : {};
  const model = typeof candidate.model === "string" && candidate.model.trim() ? candidate.model.trim() : "mimo";

  return {
    enabled: typeof candidate.enabled === "boolean" ? candidate.enabled : false,
    baseUrl: typeof candidate.baseUrl === "string" ? candidate.baseUrl.trim() : "",
    apiKey: typeof candidate.apiKey === "string" ? candidate.apiKey.trim() : "",
    model
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

async function loadAISettings(): Promise<AISettings | undefined> {
  const stored = await readAISettingsFromExtensionStorage();
  if (stored) return normalizeAISettings(stored);

  try {
    const raw = localStorage.getItem(aiSettingsStorageKey);
    return raw ? normalizeAISettings(JSON.parse(raw)) : undefined;
  } catch {
    return undefined;
  }
}

async function saveAISettings(settings: AISettings): Promise<AISettings> {
  const normalized = normalizeAISettings(settings);

  if (hasExtensionStorage()) {
    await new Promise<void>((resolve, reject) => {
      chrome.storage.local.set({ [aiSettingsStorageKey]: normalized }, () => {
        const error = chrome.runtime.lastError;
        if (error) reject(new WorkspaceStorageFailure("workspace-storage-write-failed", error.message));
        else resolve();
      });
    });
    return normalized;
  }

  localStorage.setItem(aiSettingsStorageKey, JSON.stringify(normalized));
  return normalized;
}

async function readAISettingsFromExtensionStorage(): Promise<unknown | undefined> {
  return readFromExtensionStorage(aiSettingsStorageKey);
}

async function loadWindowLayout(): Promise<WindowLayout | undefined> {
  const stored = await readFromExtensionStorage(windowLayoutStorageKey);
  if (stored !== undefined) return normalizeWindowLayout(stored);

  try {
    const raw = localStorage.getItem(windowLayoutStorageKey);
    return raw ? normalizeWindowLayout(JSON.parse(raw)) : undefined;
  } catch {
    return undefined;
  }
}

async function saveWindowLayout(layout: WindowLayout): Promise<WindowLayout> {
  const normalized = normalizeWindowLayout(layout);

  if (hasExtensionStorage()) {
    await new Promise<void>((resolve, reject) => {
      chrome.storage.local.set({ [windowLayoutStorageKey]: normalized }, () => {
        const error = chrome.runtime.lastError;
        if (error) reject(new WorkspaceStorageFailure("workspace-storage-write-failed", error.message));
        else resolve();
      });
    });
    return normalized;
  }

  localStorage.setItem(windowLayoutStorageKey, JSON.stringify(normalized));
  return normalized;
}

function getDefaultWindowLayout(): WindowLayout {
  const viewport = getViewportSize();
  const width = Math.min(880, Math.max(320, viewport.width - 40));
  const height = Math.min(720, Math.max(360, viewport.height - 76));
  return normalizeWindowLayout({
    x: viewport.width - width - 24,
    y: 56,
    width,
    height
  });
}

function normalizeWindowLayout(value: unknown): WindowLayout {
  const viewport = getViewportSize();
  const margin = viewport.width <= 760 ? 8 : 12;
  const availableWidth = Math.max(280, viewport.width - margin * 2);
  const availableHeight = Math.max(280, viewport.height - margin * 2);
  const minWidth = Math.min(360, availableWidth);
  const minHeight = Math.min(380, availableHeight);
  const candidate = isRecord(value) ? value : {};
  const width = clampNumber(readFiniteNumber(candidate.width, 880), minWidth, availableWidth);
  const height = clampNumber(readFiniteNumber(candidate.height, 720), minHeight, availableHeight);
  const maxX = Math.max(margin, viewport.width - width - margin);
  const maxY = Math.max(margin, viewport.height - height - margin);
  const x = clampNumber(readFiniteNumber(candidate.x, viewport.width - width - 24), margin, maxX);
  const y = clampNumber(readFiniteNumber(candidate.y, 56), margin, maxY);

  return { x, y, width, height };
}

function applyWindowLayout(host: HTMLElement, layout: WindowLayout) {
  host.style.left = `${Math.round(layout.x)}px`;
  host.style.top = `${Math.round(layout.y)}px`;
  host.style.width = `${Math.round(layout.width)}px`;
  host.style.height = `${Math.round(layout.height)}px`;
  host.style.right = "auto";
  host.style.bottom = "auto";
}

function getViewportSize() {
  return {
    width: Math.max(document.documentElement.clientWidth || 0, window.innerWidth || 0, 320),
    height: Math.max(document.documentElement.clientHeight || 0, window.innerHeight || 0, 320)
  };
}

function readFiniteNumber(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clampNumber(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

async function loadStoredCategoryOverrides(): Promise<unknown | undefined> {
  const stored = await readFromExtensionStorage(bookmarkCategoryStorageKey);
  if (stored !== undefined) return stored;

  try {
    const raw = localStorage.getItem(bookmarkCategoryStorageKey);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

async function saveCategoryOverrides(state: State): Promise<Partial<Record<string, CategoryId>>> {
  const normalized = normalizeCategoryOverrides(state.categoryOverrides);
  state.categoryOverrides = normalized;

  if (hasExtensionStorage()) {
    await new Promise<void>((resolve, reject) => {
      chrome.storage.local.set({ [bookmarkCategoryStorageKey]: normalized }, () => {
        const error = chrome.runtime.lastError;
        if (error) reject(new WorkspaceStorageFailure("workspace-storage-write-failed", error.message));
        else resolve();
      });
    });
    return normalized;
  }

  localStorage.setItem(bookmarkCategoryStorageKey, JSON.stringify(normalized));
  return normalized;
}

function normalizeCategoryOverrides(value: unknown): Partial<Record<string, CategoryId>> {
  const normalized: Partial<Record<string, CategoryId>> = {};
  if (!isRecord(value)) return normalized;

  Object.entries(value)
    .slice(0, 20000)
    .forEach(([bookmarkId, categoryId]) => {
      const safeBookmarkId = bookmarkId.trim().slice(0, 256);
      if (!safeBookmarkId || typeof categoryId !== "string") return;

      const resolvedCategoryId = resolveItemCategory(categoryId);
      if (isMovableCategory(resolvedCategoryId)) normalized[safeBookmarkId] = resolvedCategoryId;
    });

  return normalized;
}

async function readFromExtensionStorage(key: string): Promise<unknown | undefined> {
  if (!hasExtensionStorage()) return undefined;

  return new Promise((resolve) => {
    chrome.storage.local.get(key, (items) => {
      const error = chrome.runtime.lastError;
      resolve(error ? undefined : items[key]);
    });
  });
}

function hasExtensionStorage() {
  return typeof chrome !== "undefined" && Boolean(chrome.storage?.local);
}

async function createCustomCategory(state: State) {
  const label = normalizeCategoryLabel(state.customCategoryName);
  if (!label) {
    state.status = "请输入分类名称";
    return;
  }

  if (isAllBookmarksLabel(label)) {
    state.status = "全部是聚合视图，不能创建为原生分类";
    return;
  }

  const result = await createNativeCategory(state, label);
  state.customCategoryName = "";
  state.category = result.categoryId;
  state.status = result.status === "reused" ? `分类已存在，已切换到：${label}` : `已创建原生分类：${label}`;
}
async function updateCategoryFromControl(host: HTMLElement, state: State, source?: HTMLElement) {
  const categoryId = source?.dataset.tabfolioCategoryId;
  if (!categoryId || categoryId === "all") {
    state.status = "全部分类不可修改";
    return;
  }

  const row = source?.closest(".tabfolio-category-editor-row");
  const input = row?.querySelector<HTMLInputElement>('input[name="tabfolio-category-label"]');
  const label = normalizeCategoryLabel(input?.value ?? "");
  await updateCategory(state, categoryId, label);
  input?.blur();
}

async function updateCategory(state: State, categoryId: CategoryId, label: string) {
  const interaction = resolveCategoryRenameInteraction({
    source: "native",
    categoryId,
    label,
    categories: categoryDefinitions,
    allBookmarksCategoryId: "all",
    allBookmarksLabels: ["all", getCategoryDefinition("all")?.label ?? ""]
  });

  if (interaction.status === "rejected") {
    switch (interaction.code) {
      case "empty-label":
        state.status = "分类名称不能为空";
        break;
      case "all-bookmarks-view":
        state.status = "全部是聚合视图，不能作为原生分类名称";
        break;
      case "category-not-found":
        state.status = "分类不存在或不可修改";
        break;
      case "duplicate-label":
        state.status = `分类已存在：${interaction.conflict.label}`;
        break;
    }
    return;
  }

  if (interaction.status !== "submit-native") {
    throw new Error("Category rename did not resolve to a native operation");
  }

  createBackupSnapshot(state, `重命名分类：${interaction.previousLabel}`);
  const result = await renameNativeCategory(
    state,
    interaction.intent.folderId,
    interaction.intent.title
  );
  state.category = result.categoryId;
  state.status = result.status === "unchanged"
    ? `分类名称未变化：${interaction.intent.title}`
    : `已重命名原生分类：${interaction.intent.title}`;
}

async function createNativeCategory(state: State, label: string) {
  const result = await runtimeDataOrThrow(state, () => (
    sendMessage<NativeCategoryCommandResponse>({ type: "tabfolio:create-category-folder", title: label })
  ));
  applyNativeCategoryCommandResult(state, result);
  return result;
}

async function renameNativeCategory(state: State, folderId: string, label: string) {
  const result = await runtimeDataOrThrow(state, () => (
    sendMessage<NativeCategoryCommandResponse>({
      type: "tabfolio:rename-category-folder",
      folderId,
      title: label
    })
  ));
  applyNativeCategoryCommandResult(state, result);
  return result;
}

function applyNativeCategoryCommandResult(state: State, result: NativeCategoryCommandResponse) {
  state.category = result.categoryId;
}

function isAllBookmarksLabel(label: string) {
  const allCategory = getCategoryDefinition("all");
  return label.toLowerCase() === "all" || allCategory?.label.toLowerCase() === label.toLowerCase();
}

async function deleteCategoryFromControl(state: State, source?: HTMLElement) {
  const categoryId = source?.dataset.tabfolioCategoryId;
  if (!categoryId || categoryId === "all") {
    state.status = "全部分类不可删除";
    return;
  }

  await deleteCategory(state, categoryId);
}

async function deleteCategory(state: State, categoryId: CategoryId) {
  const category = state.customCategories.find((item) => item.id === categoryId);
  if (!category) {
    state.status = "分类不存在或不可删除";
    return;
  }

  const confirmed = window.confirm(`删除分类「${category.label}」？非空分类会先把内容转移到“未分类”。`);
  if (!confirmed) {
    state.status = "已取消删除分类";
    return;
  }

  createBackupSnapshot(state, `删除分类：${category.label}`);
  const result = await deleteNativeCategory(state, category.folderId ?? category.id);
  if (result.categoryId) state.category = result.categoryId;
  if (result.status === "partial") {
    state.status = `部分转移失败，未删除「${category.label}」：${result.failed.length} 项需要处理`;
  } else {
    state.status = result.movedIds.length > 0
      ? `已删除「${category.label}」，并转移 ${result.movedIds.length} 项到未分类`
      : `已删除空分类：${category.label}`;
  }
}

async function deleteNativeCategory(state: State, folderId: string) {
  return runtimeDataOrThrow(state, () => (
    sendMessage<NativeDeleteCategoryCommandResponse>({
      type: "tabfolio:delete-category-folder",
      folderId
    })
  ));
}

function normalizeCategoryLabel(value: string) {
  return value.trim().replace(/\s+/g, " ").slice(0, 24);
}

function createCustomCategoryId(label: string, customCategories: CategoryDefinition[]) {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const base = `custom-${slug || hashString(label)}`;
  const usedIds = new Set([...builtInCategoryDefinitions, ...customCategories].map((category) => category.id));
  let id = base;
  let index = 2;

  while (usedIds.has(id)) {
    id = `${base}-${index}`;
    index += 1;
  }

  return id;
}

function getCustomCategoryAccent(index: number) {
  return customCategoryAccents[index % customCategoryAccents.length];
}

function syncCategoryDefinitions(editableCategories: CategoryDefinition[]) {
  categoryDefinitions = [cloneCategory(builtInCategoryDefinitions[0]), ...editableCategories.map(cloneCategory)];
}

async function loadCustomCategories(): Promise<CategoryDefinition[]> {
  const stored = await readStoredCategoriesFromExtensionStorage(categorySettingsStorageKey);
  if (stored !== undefined) return normalizeEditableCategories(stored);

  const legacyStored = await readStoredCategoriesFromExtensionStorage(legacyCustomCategoriesStorageKey);
  if (legacyStored !== undefined) {
    return mergeEditableCategories(createDefaultEditableCategories(), normalizeEditableCategories(legacyStored));
  }

  try {
    const raw = localStorage.getItem(categorySettingsStorageKey);
    if (raw !== null) return normalizeEditableCategories(JSON.parse(raw));

    const legacyRaw = localStorage.getItem(legacyCustomCategoriesStorageKey);
    if (legacyRaw !== null) {
      return mergeEditableCategories(createDefaultEditableCategories(), normalizeEditableCategories(JSON.parse(legacyRaw)));
    }
  } catch {
    return createDefaultEditableCategories();
  }

  return createDefaultEditableCategories();
}

async function readStoredCategoriesFromExtensionStorage(key: string): Promise<unknown | undefined> {
  return readFromExtensionStorage(key);
}

function mergeEditableCategories(defaultCategories: CategoryDefinition[], extraCategories: CategoryDefinition[]) {
  const usedIds = new Set(defaultCategories.map((category) => category.id));
  const usedLabels = new Set(defaultCategories.map((category) => category.label.toLowerCase()));
  const merged = defaultCategories.map(cloneCategory);

  extraCategories.forEach((category) => {
    if (usedIds.has(category.id) || usedLabels.has(category.label.toLowerCase())) return;
    usedIds.add(category.id);
    usedLabels.add(category.label.toLowerCase());
    merged.push(cloneCategory(category));
  });

  return merged;
}

function normalizeEditableCategories(value: unknown): CategoryDefinition[] {
  if (!Array.isArray(value)) return [];

  const usedIds = new Set(["all"]);
  const categories: CategoryDefinition[] = [];

  value.slice(0, 40).forEach((item, index) => {
    if (!isRecord(item)) return;

    const rawLabel = typeof item.label === "string" ? item.label : "";
    const label = normalizeCategoryLabel(rawLabel);
    if (!label) return;

    const rawId = typeof item.id === "string" ? item.id : "";
    const builtIn = builtInCategoryDefinitions.find((category) => category.id === rawId && category.id !== "all");
    const isReusableCustomId = /^custom-[a-z0-9-]+$/.test(rawId);
    let id = builtIn ? builtIn.id : isReusableCustomId ? rawId : createCustomCategoryId(label, categories);
    let suffix = 2;

    while (usedIds.has(id)) {
      id = `${builtIn ? builtIn.id : rawId || "custom"}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);

    categories.push({
      id,
      label,
      icon: builtIn?.icon ?? "archive",
      accent: typeof item.accent === "string" && item.accent ? item.accent : builtIn?.accent ?? getCustomCategoryAccent(index),
      custom: builtIn ? builtIn.custom : true
    });
  });

  return categories;
}
function createMigrationPreviewFromOverrides(state: State, overrides: Partial<Record<string, CategoryId>>): ClassificationPreview | undefined {
  const itemsById = new Map(getCategorizedBookmarkItems(state).map((item) => [item.id, item]));
  const items = Object.entries(overrides)
    .slice(0, 5000)
    .flatMap(([bookmarkId, categoryId]) => {
      if (!categoryId || !isMovableCategory(categoryId)) return [];
      const item = itemsById.get(bookmarkId);
      if (!item || item.categoryId === categoryId) return [];
      return [{ bookmarkId, title: item.title || "Untitled", url: item.url, categoryId }];
    });

  if (items.length === 0) return undefined;
  return { scope: "all", items };
}

async function applyMigrationPreviewToBrowser(host: HTMLElement, state: State) {
  const preview = state.migrationPreview;
  if (!preview || preview.items.length === 0) {
    state.status = "没有可应用的迁移预览";
    return;
  }

  if (state.displaySource !== "native") {
    state.status = "迁移预览需要连接浏览器原生书签树";
    return;
  }

  createBackupSnapshot(state, `迁移旧分类 ${preview.items.length} 项`);
  state.aiProgress = createAIProgress("all", "local-rule", preview.items.length, 1, true, "正在迁移旧分类数据", 0, 1, preview.items.length);
  render(host, state);
  const result = await runtimeDataOrThrow(state, () => (
    sendMessage<NativeClassificationApplyResponse>({
      type: "tabfolio:apply-classification-preview",
      items: preview.items.map((item) => ({ bookmarkId: item.bookmarkId, categoryId: item.categoryId }))
    })
  ));
  state.categoryOverrides = {};
  await saveCategoryOverrides(state);
  state.aiProgress = createAIProgress("all", "local-rule", preview.items.length, 1, false, "迁移完成", result.movedIds.length, 1, 0);
  state.migrationPreview = result.failed.length > 0
    ? { ...preview, failed: result.failed }
    : undefined;
  state.status = result.status === "partial"
    ? `已迁移 ${result.movedIds.length} 条，${result.failed.length} 条失败；旧本地分类已清空`
    : `已迁移 ${result.movedIds.length} 条旧分类到浏览器书签树，旧本地分类已清空`;
}

async function dismissMigrationPreview(state: State) {
  state.migrationPreview = undefined;
  state.categoryOverrides = {};
  await saveCategoryOverrides(state);
  state.status = "已忽略旧分类记录，后续分类只按浏览器原生书签树显示";
}
function createLocalClassificationPreviewItems(items: BookmarkItem[]): ClassificationPreviewItem[] {
  return items.map((item) => ({
    bookmarkId: item.id,
    title: item.title || "Untitled",
    url: item.url,
    categoryId: resolveItemCategory(detectCategory(item))
  }));
}

function setClassificationPreview(state: State, scope: "visible" | "all", items: ClassificationPreviewItem[]) {
  state.classificationPreview = {
    scope,
    items,
    failed: undefined
  };
}

function mergeAIClassificationResultsIntoPreview(state: State, targets: BookmarkItem[], classifications: AIClassification[]) {
  const preview = state.classificationPreview;
  if (!preview) return 0;

  const targetIds = new Set(targets.map((item) => item.id));
  const validCategoryIds = new Set(movableCategories().map((category) => category.id));
  let applied = 0;

  classifications.forEach((classification) => {
    if (!targetIds.has(classification.id) || !validCategoryIds.has(classification.categoryId)) return;
    const previewItem = preview.items.find((item) => item.bookmarkId === classification.id);
    if (!previewItem) return;
    previewItem.categoryId = classification.categoryId;
    applied += 1;
  });

  return applied;
}

async function applyClassificationPreviewToBrowser(host: HTMLElement, state: State) {
  const preview = state.classificationPreview;
  if (!preview || preview.items.length === 0) {
    state.status = "没有可应用的分类预览";
    return;
  }

  const validItems = preview.items.filter((item) => isMovableCategory(item.categoryId));
  if (validItems.length === 0) {
    state.status = "分类预览里没有可写回的目标分类";
    return;
  }

  createBackupSnapshot(state, `应用分类预览 ${validItems.length} 项`);
  state.aiProgress = createAIProgress(preview.scope, "local-rule", validItems.length, 1, true, "正在写回浏览器书签", 0, 1, validItems.length);
  render(host, state);

  const result = await runtimeDataOrThrow(state, () => (
    sendMessage<NativeClassificationApplyResponse>({
      type: "tabfolio:apply-classification-preview",
      items: validItems.map((item) => ({ bookmarkId: item.bookmarkId, categoryId: item.categoryId }))
    })
  ));
  state.classificationPreview = {
    ...preview,
    items: validItems,
    failed: result.failed
  };
  state.aiProgress = createAIProgress(preview.scope, "local-rule", validItems.length, 1, false, "写回完成", result.movedIds.length, 1, 0);
  state.status = result.status === "partial"
    ? `已写回 ${result.movedIds.length} 条，${result.failed.length} 条失败`
    : `已写回 ${result.movedIds.length} 条分类结果到浏览器书签`;
}
function chunkItems<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}
async function requestAIClassification(items: BookmarkItem[], settings: AISettings): Promise<AIClassification[]> {
  const endpoint = new URL("chat/completions", ensureTrailingSlash(settings.baseUrl.trim()));
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => {
    controller.abort(new Error(`AI 单批请求超过 ${Math.round(aiClassificationTimeoutMs / 1000)} 秒未返回`));
  }, aiClassificationTimeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.apiKey}`
      },
      body: JSON.stringify({
        model: settings.model || "mimo",
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: aiClassificationSystemPrompt
          },
          {
            role: "user",
            content: JSON.stringify({
              task: "classify-browser-bookmarks",
              outputLanguage: "zh-CN",
              categories: getAICategoriesPayload(),
              bookmarks: items.map((item) => ({
                id: item.id,
                title: item.title,
                url: item.url,
                originalPath: item.path
              }))
            })
          }
        ]
      })
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) throw new Error("响应没有 content");

    const parsed = parseAIClassificationContent(content);
    return parsed.items ?? [];
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`AI 单批请求超过 ${Math.round(aiClassificationTimeoutMs / 1000)} 秒未返回`);
    }
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function parseAIClassificationContent(content: string): { items?: AIClassification[] } {
  try {
    return JSON.parse(content) as { items?: AIClassification[] };
  } catch {
    const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/) ?? content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("响应不是 JSON");
    const json = jsonMatch[1] ?? jsonMatch[0];
    return JSON.parse(json) as { items?: AIClassification[] };
  }
}

function getAICategoriesPayload(): AICategoryPayload[] {
  return movableCategories().map((category) => ({
    id: category.id,
    name: category.label,
    ...getCategoryAIHint(category.id)
  }));
}

function getCategoryAIHint(categoryId: CategoryId): { description: string; keywords: string[] } {
  const hints: Record<string, { description: string; keywords: string[] }> = {
    unknown: {
      description: "暂时无法可靠判断用途的网页。",
      keywords: ["unknown", "misc", "未分类", "待整理"]
    },
    dev: {
      description: "开发文档、代码托管、框架、语言、API、工程工具。",
      keywords: ["github", "developer", "mdn", "react", "vue", "typescript", "api", "docs/extensions"]
    },
    study: {
      description: "课程、教程、学习资料、论文、长期阅读材料。",
      keywords: ["course", "learn", "tutorial", "youtube", "bilibili", "latex", "学习", "课程"]
    },
    design: {
      description: "设计资源、图标、字体、配色、图片素材、灵感参考。",
      keywords: ["figma", "icon", "font", "design", "dribbble", "behance", "素材"]
    },
    product: {
      description: "产品运营、增长、数据看板、广告投放、用户分析。",
      keywords: ["product", "analytics", "growth", "运营", "产品", "广告"]
    },
    tools: {
      description: "在线工具、效率平台、转换器、流程图、翻译、协作工具。",
      keywords: ["tool", "processon", "translate", "notion", "converter", "工具", "平台"]
    },
    docs: {
      description: "文档社区、百科、论坛、问答社区、手册。",
      keywords: ["wiki", "docs", "community", "stackoverflow", "文档", "社区", "手册"]
    },
    fun: {
      description: "娱乐、游戏、音乐、电影、休闲内容消费。",
      keywords: ["music", "movie", "game", "video", "娱乐", "休闲", "游戏"]
    }
  };

  return hints[categoryId] ?? { description: "用户自定义分类。", keywords: [] };
}

function formatError(error: unknown) {
  const runtimeFailureMessage = workspaceRuntimeFailureMessage(error);
  if (runtimeFailureMessage) return runtimeFailureMessage;
  if (error instanceof RuntimeOperationFailure) {
    return legacyBookmarkFailureMessage(error.code as LegacyBookmarkFailureCode);
  }
  if (error instanceof Error) {
    if (/Unsupported TabFolio message/i.test(error.message)) {
      return "扩展后台仍是旧版本，请在 chrome://extensions 里重新加载 TabFolio 后再试";
    }    if (error.name === "AbortError" || /aborted|abort/i.test(error.message)) {
      return "AI 请求超时，已自动中止";
    }
    return error.message.slice(0, 80);
  }
  return "未知错误";
}

function legacyBookmarkFailureMessage(code?: LegacyBookmarkFailureCode) {
  if (!code) return "浏览器书签操作失败";
  if (code === "unsupported-message") {
    return "扩展后台仍是旧版本，请重新加载 TabFolio 后再试";
  }
  if (
    code === "plan-snapshot-unavailable"
    || code === "final-snapshot-unavailable"
    || code === "native-read-failed"
  ) {
    return "书签状态需要刷新，暂时只能查看";
  }
  if (
    code === "bookmark-not-found"
    || code === "source-not-bookmark"
    || code === "destination-not-category-folder"
    || code === "batch-stopped"
  ) {
    return "书签状态已变化，本次操作已停止";
  }
  return "浏览器书签操作未完成";
}

function ensureTrailingSlash(value: string) {
  return value.endsWith("/") ? value : `${value}/`;
}

function parseImportedBookmarks(input: string): BookmarkNode[] {
  const imported = new Map<string, BookmarkNode>();
  const anchorPattern = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>(.*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  let index = 0;

  while ((match = anchorPattern.exec(input))) {
    const url = normalizeImportUrl(decodeBasicEntities(match[1]));
    if (!url || imported.has(url)) continue;
    const title = stripHtml(decodeBasicEntities(match[2])).trim() || domainLabel(url);
    imported.set(url, { id: createBookmarkId("import", url, index), title, url });
    index += 1;
  }

  const urlPattern = /https?:\/\/[^\s<>"']+/gi;
  for (const matchUrl of input.match(urlPattern) ?? []) {
    const url = normalizeImportUrl(decodeBasicEntities(matchUrl));
    if (!url || imported.has(url)) continue;
    imported.set(url, { id: createBookmarkId("import", url, index), title: domainLabel(url), url });
    index += 1;
  }

  return [...imported.values()];
}

function normalizeBookmarkUrlKey(value?: string) {
  if (!value) return "";
  try {
    const url = new URL(value);
    url.hash = "";
    return url.toString();
  } catch {
    return value.trim();
  }
}
function normalizeImportUrl(value: string) {
  try {
    return new URL(value).toString();
  } catch {
    return undefined;
  }
}

function stripHtml(value: string) {
  return value.replace(/<[^>]*>/g, "").replace(/\s+/g, " ");
}

function decodeBasicEntities(value: string) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'");
}

function createBookmarkId(prefix: string, value: string, index: number) {
  return `${prefix}-${hashString(value)}-${index}`;
}

function hashString(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash.toString(36);
}

function findBookmarkTitle(nodes: BookmarkNode[], id: string): string | undefined {
  for (const node of nodes) {
    if (node.id === id) return node.title;
    const childTitle = findBookmarkTitle(node.children ?? [], id);
    if (childTitle) return childTitle;
  }
  return undefined;
}

async function refreshRecoveryRecords(state: State): Promise<void> {
  const result = await recoveryRuntimeClient.list();
  installRecoveryRecords(state, result);
}

function installRecoveryRecords(state: State, result: RecoveryListResult): void {
  if (result.status !== "available") {
    throw new RuntimeOperationFailure(`recovery-${result.status}`);
  }
  const listedIds = new Set(result.value.map((record) => record.id));
  state.recoveryRecords = result.value.map((record): RecoveryPanelRecord => {
    const directUndo = state.recoveryDirectUndoById.get(record.id);
    const candidate: RecoveryPanelRecord = directUndo
      ? { ...record, directUndo }
      : record;
    if (directUndoCommandForRecoveryRecord(candidate) === undefined) {
      state.recoveryDirectUndoById.delete(record.id);
      return record;
    }
    return candidate;
  });
  for (const recoveryId of state.recoveryDirectUndoById.keys()) {
    if (!listedIds.has(recoveryId)) state.recoveryDirectUndoById.delete(recoveryId);
  }
  const reviewable = reviewableRecoveryRecords(state);
  const selectedId = reviewable.some((record) => record.id === state.selectedRecoveryId)
    ? state.selectedRecoveryId
    : reviewable[0]?.id;
  selectRecoveryRecord(state, selectedId);
}

function selectRecoveryRecord(state: State, recoveryId: string | undefined): void {
  state.selectedRecoveryId = recoveryId;
  const selected = state.recoveryRecords.find((record) => record.id === recoveryId);
  state.recoveryPreview = selected?.review?.status === "active-preview"
    ? parseRestorePreview(selected.review.preview)
    : undefined;
}

function reviewableRecoveryRecords(state: State): RecoveryPanelRecord[] {
  return listReviewableRecoveryRecords(state.recoveryRecords);
}

async function directUndoRecoveryRecord(
  state: State,
  recoveryId: string
): Promise<WriteThroughOutcome> {
  const command = directUndoCommandForRecoveryRecord(
    requireRecoveryRecord(state, recoveryId)
  );
  if (!command) throw new RuntimeOperationFailure("direct-undo-unavailable");

  try {
    const result = await directUndoRecoveryRecordThroughRuntime({
      client: recoveryRuntimeClient,
      command
    });
    state.recoveryDirectUndoById.delete(recoveryId);
    installRecoveryRecords(state, result.records);
    selectRecoveryRecord(state, recoveryId);
    if (result.outcome.status !== "rejected") {
      await refreshNativeBookmarkTree(state);
    }
    return result.outcome;
  } finally {
    state.recoveryDirectUndoById.delete(recoveryId);
  }
}

async function generateRecoveryPreview(state: State, recoveryId: string): Promise<void> {
  const record = requireRecoveryRecord(state, recoveryId);
  const excludedItemIds = state.recoveryPreview?.sourceRecoveryId === recoveryId
    ? state.recoveryPreview.items
      .filter((item) => item.status === "excluded")
      .map((item) => item.itemId)
    : [];
  await requestRecoveryPreview(state, record, excludedItemIds);
}

async function reviseRecoveryPreview(
  state: State,
  itemId: string,
  excluded: boolean
): Promise<void> {
  const recoveryId = state.selectedRecoveryId;
  if (!recoveryId || !state.recoveryPreview) {
    throw new RuntimeOperationFailure("restore-preview-unavailable");
  }
  const record = requireRecoveryRecord(state, recoveryId);
  const excludedItemIds = new Set(
    state.recoveryPreview.items
      .filter((item) => item.status === "excluded")
      .map((item) => item.itemId)
  );
  if (excluded) excludedItemIds.add(itemId);
  else excludedItemIds.delete(itemId);
  await requestRecoveryPreview(state, record, [...excludedItemIds]);
}

async function requestRecoveryPreview(
  state: State,
  record: RecoveryRecord,
  excludedItemIds: readonly string[]
): Promise<void> {
  const result = await recoveryRuntimeClient.preview({
    recoveryId: record.id,
    expectedRevision: record.revision,
    excludedItemIds: [...excludedItemIds]
  });
  if (result.status !== "available") throw new RuntimeOperationFailure(result.code);
  await refreshRecoveryRecords(state);
  selectRecoveryRecord(state, record.id);
}

async function applyRecoveryPreview(
  state: State,
  recoveryId: string
): Promise<WriteThroughOutcome> {
  const record = requireRecoveryRecord(state, recoveryId);
  const preview = state.recoveryPreview;
  if (!preview || preview.sourceRecoveryId !== recoveryId) {
    throw new RuntimeOperationFailure("restore-preview-unavailable");
  }
  const outcome = await recoveryRuntimeClient.apply({
    recoveryId,
    expectedRevision: record.revision,
    previewToken: preview.token
  });
  if (outcome.status === "rejected") throw new RuntimeOperationFailure(outcome.code);
  await Promise.all([
    refreshNativeBookmarkTree(state),
    refreshRecoveryRecords(state)
  ]);
  return outcome;
}

async function exportRecoveryRecord(state: State, recoveryId: string): Promise<void> {
  const record = requireRecoveryRecord(state, recoveryId);
  const result = await exportRecoveryRecordThroughRuntime({
    client: recoveryRuntimeClient,
    command: {
      recordId: recoveryId,
      expectedRevision: record.revision
    },
    download(bytes) {
      downloadTextFile(
        `tabfolio-recovery-${recoveryId}-${filenameTimestamp()}.json`,
        bytes,
        "application/json;charset=utf-8"
      );
    }
  });
  if (result.status !== "released") throw new RuntimeOperationFailure(`recovery-${result.status}`);
  state.recoveryDirectUndoById.delete(recoveryId);
  await refreshRecoveryRecords(state);
}

async function removeRecoveryRecord(state: State, recoveryId: string): Promise<void> {
  const record = requireRecoveryRecord(state, recoveryId);
  const result = await recoveryRuntimeClient.remove({
    recordId: recoveryId,
    expectedRevision: record.revision
  });
  if (result.status !== "removed") throw new RuntimeOperationFailure(`recovery-${result.status}`);
  state.recoveryDirectUndoById.delete(recoveryId);
  await refreshRecoveryRecords(state);
}

async function recoveryRuntimeData<T>(message: unknown): Promise<T> {
  const response = await sendMessage<T>(message);
  if (!response.ok) throw new RuntimeOperationFailure(response.code);
  return response.data;
}

function requireRecoveryRecord(state: State, recoveryId: string): RecoveryPanelRecord {
  const record = state.recoveryRecords.find((candidate) => candidate.id === recoveryId);
  if (!record) throw new RuntimeOperationFailure("recovery-missing");
  return record;
}

function recoveryRecordIdFromAction(state: State, source?: HTMLElement): string {
  const recoveryId = source?.dataset.tabfolioRecoveryId ?? state.selectedRecoveryId;
  if (!recoveryId) throw new RuntimeOperationFailure("recovery-missing");
  return recoveryId;
}

function actionCreatesRecoveryEvidence(action: string): boolean {
  return [
    "bulk-move",
    "bulk-delete",
    "bookmark-delete",
    "bookmark-reorder-up",
    "bookmark-reorder-down",
    "save-current",
    "import-apply",
    "ai-apply-preview",
    "migration-apply",
    "custom-category-create",
    "category-update",
    "category-delete"
  ].includes(action);
}

async function hydrateFromExtension(host: HTMLElement, state: State) {
  const [treeRefresh, pageResponse, settingsResponse, categoriesResponse, overridesResponse, layoutResponse, recoveryRefresh] = await Promise.allSettled([
    refreshNativeBookmarkTree(state),
    sendMessage<{ title?: string; url?: string }>({ type: "tabfolio:get-current-page" }),
    loadAISettings(),
    loadCustomCategories(),
    loadStoredCategoryOverrides(),
    loadWindowLayout(),
    refreshRecoveryRecords(state)
  ]);

  if (treeRefresh.status === "rejected") {
    state.status = formatError(treeRefresh.reason);
  }

  if (pageResponse.status === "fulfilled" && pageResponse.value.ok) {
    state.currentTitle = pageResponse.value.data.title || state.currentTitle;
    state.currentUrl = pageResponse.value.data.url || state.currentUrl;
  }

  if (settingsResponse.status === "fulfilled" && settingsResponse.value) {
    state.aiSettings = settingsResponse.value;
  }

  if (categoriesResponse.status === "fulfilled") {
    state.customCategories = categoriesResponse.value;
    syncCategoryDefinitions(state.customCategories);
  }

  if (overridesResponse.status === "fulfilled" && overridesResponse.value !== undefined) {
    const legacyOverrides = normalizeCategoryOverrides(overridesResponse.value);
    if (state.displaySource === "native") {
      state.categoryOverrides = {};
      state.migrationPreview = createMigrationPreviewFromOverrides(state, legacyOverrides);
      if (state.migrationPreview) state.status = `发现 ${state.migrationPreview.items.length} 条旧分类记录，可迁移到浏览器书签树`;
    } else {
      state.categoryOverrides = legacyOverrides;
    }
  }

  if (layoutResponse.status === "fulfilled" && layoutResponse.value) {
    state.windowLayout = layoutResponse.value;
    applyWindowLayout(host, state.windowLayout);
  }

  if (recoveryRefresh.status === "rejected" && treeRefresh.status !== "rejected") {
    state.status = "恢复记录暂时无法读取";
  }

  render(host, state);
}

function syncNativeCategoryDefinitions(state: State): NativeCategoryModel {
  const model = getCurrentCategoryModel(state);
  const nativeCategories = model.categories.map<CategoryDefinition>((category) => ({
    id: category.id,
    label: category.label,
    icon: category.icon,
    accent: category.accent,
    folderId: category.folderId,
    native: true
  }));

  categoryDefinitions = [cloneCategory(builtInCategoryDefinitions[0]), ...nativeCategories.map(cloneCategory)];
  state.customCategories = nativeCategories.map(cloneCategory);
  if (!categoryDefinitions.some((category) => category.id === state.category)) state.category = "all";
  return model;
}

function getCurrentCategoryModel(state: State): NativeCategoryModel {
  return state.nativeCategoryModel ?? buildMockCategoryModel(state.bookmarks);
}

function buildMockCategoryModel(nodes: BookmarkNode[]): NativeCategoryModel {
  // Final consumer: legacy host-page floating workspace mock state. Delete with A11.
  const rootId = "tabfolio-mock-platform-root";
  const categoryHomeId = nodes[0]?.id ?? "tabfolio-mock-category-home";
  const children = nodes.map((node, index) => toMockSemanticBookmarkNode(node, rootId, index === 0));
  return buildNativeCategoryModel({
    roots: [
      {
        id: rootId,
        title: "",
        kind: "folder",
        rootRole: "root",
        children
      }
    ],
    categoryHomeIdentity: {
      status: "supported",
      rootId,
      expectedCategoryHomeId: categoryHomeId,
      categoryHomeRole: "category-home"
    }
  });
}

function toMockSemanticBookmarkNode(
  node: BookmarkNode,
  parentId: string,
  categoryHome = false
): SemanticBookmarkNode {
  return {
    id: node.id,
    parentId,
    index: node.index,
    title: node.title,
    dateAdded: node.dateAdded,
    kind: node.url === undefined ? "folder" : "bookmark",
    rootRole: categoryHome ? "category-home" : undefined,
    url: node.url,
    children: (node.children ?? []).map((child) => toMockSemanticBookmarkNode(child, node.id))
  };
}

function render(host: HTMLElement, state: State) {
  const nativeCategoryModel = syncNativeCategoryDefinitions(state);
  const allItems = getCategorizedBookmarkItems(state, nativeCategoryModel);
  pruneSelectedBookmarks(state, allItems);
  if (!isMovableCategory(state.bulkMoveCategoryId ?? "")) state.bulkMoveCategoryId = getFallbackCategoryId();
  if (!getCategoryDefinition(state.category)) state.category = "all";

  const activeCategory = getCategoryDefinition(state.category) ?? categoryDefinitions[0];
  const activeItems = getItemsForCategory(allItems, state.category);
  const filteredActiveItems = filterBookmarks(activeItems, state.query);
  const visibleItems = filteredActiveItems.slice(0, 24);
  const currentDomain = domainLabel(state.currentUrl || state.currentTitle || "当前页面");
  const pendingCategory = getFallbackCategoryDefinition();

  host.innerHTML = `
    <section class="tabfolio-window" aria-label="TabFolio floating bookmark organizer">
      <header class="tabfolio-topbar" data-tabfolio-window-drag="true">
        <div class="tabfolio-brand-chip" aria-label="TabFolio 标签页收纳册">
          <span class="tabfolio-brand-mark">${icon("archive")}</span>
          <span>
            <strong>TabFolio</strong>
            <small>书签整理台</small>
          </span>
        </div>

        <label class="tabfolio-search" aria-label="搜索书签">
          ${icon("search")}
          <input name="tabfolio-search" value="${escapeAttribute(state.query)}" placeholder="搜索标题、URL、域名" spellcheck="false" autocomplete="off" autocapitalize="off" />
        </label>

        <div class="tabfolio-window-actions">

          <button type="button" title="收起" aria-label="收起 TabFolio" data-tabfolio-action="minimize">${icon("minimize")}</button>
          <button type="button" title="关闭" aria-label="关闭 TabFolio" data-tabfolio-action="close">${icon("x")}</button>
        </div>
      </header>

      <div class="tabfolio-main-scroll">
        <div class="tabfolio-console-head">
        <div class="tabfolio-page-card">
          <span>${state.displaySource === "native" ? "原生书签已连接" : "原型数据预览"}</span>
          <strong title="${escapeAttribute(state.currentTitle || "Untitled")}">${escapeHtml(state.currentTitle || "Untitled")}</strong>
          <small>${escapeHtml(currentDomain)}</small>
        </div>

        <div class="tabfolio-summary-strip" aria-label="整理概览">
          ${summaryMetric("书签", allItems.length)}
          ${summaryMetric(activeCategory.label, activeItems.length)}
          ${summaryMetric(pendingCategory?.label ?? "可整理", pendingCategory ? getCategoryCount(pendingCategory, allItems) : 0)}
        </div>

        <button class="tabfolio-primary" type="button" data-tabfolio-action="save-current">${icon("archive")}保存当前页</button>
      </div>

      <section class="tabfolio-category-section" aria-label="分类">
        <div class="tabfolio-section-heading">
          <h2>分类</h2>
          <span>AI 预分类后可手动调整</span>
        </div>
        <div class="tabfolio-category-grid">
          ${categoryDefinitions.map((category) => categoryTile(category, getCategoryCount(category, allItems), state.category)).join("")}
        </div>
      </section>

      ${recoveryPanel(state)}

      ${migrationPreviewPanel(state)}

      <section class="tabfolio-workspace">
        <main class="tabfolio-list-panel">
          <div class="tabfolio-panel-title">
            <div>
              <h2>当前分类：${escapeHtml(activeCategory.label)}</h2>
              <span>${state.status}</span>
            </div>
            <small>${activeItems.length} 项</small>
          </div>
          ${bulkActionsBar(state)}
          <div class="tabfolio-bookmark-list" aria-label="${escapeAttribute(activeCategory.label)}">
            ${bookmarkList(
              visibleItems,
              state.query,
              state.category !== "all",
              state.selectedBookmarkIds,
              state,
              nativeCategoryModel.canonicalTree
            )}
          </div>
        </main>
      </section>

      </div>

      ${state.activeTool === "none" ? "" : toolPanel(state, filteredActiveItems, allItems)}

      <footer class="tabfolio-action-dock" aria-label="整理操作">
        <span>导入、导出、AI 整理、设置都在当前浮窗内完成</span>
        <div>
          <button class="${state.activeTool === "import" ? "is-active" : ""}" type="button" data-tabfolio-action="import">${icon("upload")}导入</button>
          <button class="${state.activeTool === "export" ? "is-active" : ""}" type="button" data-tabfolio-action="export">${icon("download")}导出</button>
          <button class="${state.activeTool === "ai" ? "is-active" : ""}" type="button" data-tabfolio-action="ai">${icon("spark")}AI 整理</button>
          <button class="${state.activeTool === "settings" ? "is-active" : ""}" type="button" data-tabfolio-action="settings">${icon("settings")}设置</button>
        </div>
      </footer>
      <span class="tabfolio-resize-handle" data-tabfolio-resize-handle="true" title="拖拽调整窗口大小" aria-hidden="true"></span>
    </section>
  `;
}


function bulkActionsBar(state: State) {
  const selectedCount = state.selectedBookmarkIds.size;
  if (selectedCount === 0) return "";
  const targetCategoryId = getBulkMoveCategoryId(state);

  return `
    <div class="tabfolio-bulk-actions" aria-label="批量书签操作">
      <strong>已选择 ${selectedCount} 项</strong>
      <label>
        <span>移动到</span>
        <select name="tabfolio-bulk-category" aria-label="批量移动目标分类">
          ${categoryOptions(targetCategoryId)}
        </select>
      </label>
      <button class="tabfolio-bulk-move" type="button" data-tabfolio-action="bulk-move">${icon("archive")}批量移动</button>
      <button class="tabfolio-bulk-delete" type="button" data-tabfolio-action="bulk-delete">${icon("trash")}批量删除</button>
      <button class="tabfolio-bulk-clear" type="button" data-tabfolio-action="bulk-clear">${icon("x")}清除选择</button>
    </div>
  `;
}
function recoveryPanel(state: State) {
  return renderRecoveryPanel({
    records: state.recoveryRecords,
    selectedRecoveryId: state.selectedRecoveryId,
    preview: state.recoveryPreview,
    actionClass: (action, tone) => toolActionClass(state, action, tone),
    icon
  });
}
function migrationPreviewPanel(state: State) {
  const preview = state.migrationPreview;
  if (!preview || preview.items.length === 0) return "";

  const failedCount = preview.failed?.length ?? 0;
  const rows = preview.items.slice(0, 8).map((item) => `
    <div class="tabfolio-preview-row">
      ${faviconBadge({ id: item.bookmarkId, title: item.title, url: item.url, path: [], isFolder: false, categoryId: item.categoryId })}
      <span class="tabfolio-preview-main">
        <strong title="${escapeAttribute(item.title || "Untitled")}">${escapeHtml(item.title || "Untitled")}</strong>
        <small>${escapeHtml(item.url ? domainLabel(item.url) : item.bookmarkId)}</small>
      </span>
      <select name="tabfolio-migration-category" data-tabfolio-bookmark-id="${escapeAttribute(item.bookmarkId)}" aria-label="调整 ${escapeAttribute(item.title || "Untitled")} 的迁移分类">
        ${categoryOptions(item.categoryId)}
      </select>
    </div>
  `).join("");
  const extra = preview.items.length > 8 ? `<div class="tabfolio-preview-extra">还有 ${preview.items.length - 8} 条未显示，应用时会一起迁移。</div>` : "";

  return `
    <section class="tabfolio-migration-panel" aria-label="旧版分类记录处理">
      <div class="tabfolio-preview-head">
        <span>
          <strong>检测到旧版分类记录</strong>
          <small>${preview.items.length} 条旧版分类建议 · ${failedCount} 条失败</small>
        </span>
        <span class="tabfolio-migration-actions">
          <button class="${toolActionClass(state, "migration-dismiss", "secondary")}" type="button" data-tabfolio-action="migration-dismiss">忽略旧分类</button>
          <button class="${toolActionClass(state, "migration-apply", "primary")}" type="button" data-tabfolio-action="migration-apply">写入浏览器书签</button>
        </span>
      </div>
      <div class="tabfolio-preview-list">
        ${rows}
        ${extra}
      </div>
    </section>
  `;
}
function toolPanel(state: State, currentItems: BookmarkItem[], allItems: BookmarkItem[]) {
  if (state.activeTool === "import") return importToolPanel(state);
  if (state.activeTool === "export") return exportToolPanel(state, currentItems, allItems);
  if (state.activeTool === "ai") return aiToolPanel(state, currentItems, allItems);
  if (state.activeTool === "settings") return settingsToolPanel(state);
  return "";
}

function toolPanelShell(title: string, subtitle: string, body: string) {
  return `
    <section class="tabfolio-tool-panel" aria-label="${escapeAttribute(title)}">
      <div class="tabfolio-tool-head">
        <div>
          <h2>${escapeHtml(title)}</h2>
          <span>${escapeHtml(subtitle)}</span>
        </div>
        <button type="button" title="收起面板" aria-label="收起面板" data-tabfolio-action="tool-close">${icon("x")}</button>
      </div>
      ${body}
    </section>
  `;
}

function toolActionClass(state: State, action: string, tone: "primary" | "secondary" = "secondary") {
  return [
    "tabfolio-tool-action",
    `tabfolio-tool-action-${tone}`,
    state.activeToolAction === action ? "is-active" : ""
  ].filter(Boolean).join(" ");
}
function importToolPanel(state: State) {
  const parsedCount = parseImportedBookmarks(state.importText).length;
  const previewCount = state.importPreview?.items.length ?? 0;
  const duplicateCount = state.importPreview?.items.filter((item) => item.duplicate).length ?? 0;
  return toolPanelShell(
    "导入书签",
    "先生成导入预览，确认分类后再写入浏览器书签",
    `
      <div class="tabfolio-tool-grid tabfolio-import-grid">
        <label class="tabfolio-field tabfolio-field-wide">
          <span>导入内容</span>
          <textarea name="tabfolio-import-text" spellcheck="false" placeholder="粘贴浏览器导出的 bookmarks.html，或每行一个 https://...">${escapeHtml(state.importText)}</textarea>
        </label>
        <div class="tabfolio-tool-summary">
          <strong>${previewCount || parsedCount}</strong>
          <span>${previewCount ? "预览条目" : "可识别条目"}</span>
          <small>${duplicateCount ? `${duplicateCount} 条重复 URL 会跳过。` : "识别后可逐条调整目标分类。"}</small>
        </div>
      </div>
      ${importProgressPanel(state)}
      ${importPreviewPanel(state)}
      <div class="tabfolio-tool-actions">
        <button class="${toolActionClass(state, "import-preview", "secondary")}" type="button" data-tabfolio-action="import-preview">识别导入内容</button>
        <button class="${toolActionClass(state, "import-apply", "primary")}" type="button" data-tabfolio-action="import-apply">写入浏览器书签</button>
      </div>
    `
  );
}
function importProgressPanel(state: State) {
  const progress = state.importProgress;
  if (!progress) return "";
  const percent = progress.total > 0 ? Math.min(100, Math.round((progress.processed / progress.total) * 100)) : 0;
  const className = ["tabfolio-ai-progress", progress.active ? "is-running" : "is-complete"].join(" ");
  return `
    <div class="${className}" style="--progress-value:${percent}%" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}">
      <div class="tabfolio-ai-progress-head">
        <span>${escapeHtml(progress.message)}</span>
        <strong>${percent}%</strong>
      </div>
      <div class="tabfolio-ai-progress-track"><span></span></div>
      <div class="tabfolio-ai-progress-meta">
        <span>新增 ${progress.created} · 重复 ${progress.duplicates} · 失败 ${progress.failed}</span>
        <span>${progress.active ? "写入中" : "已完成"}</span>
      </div>
    </div>
  `;
}

function importPreviewPanel(state: State) {
  const preview = state.importPreview;
  if (!preview || preview.items.length === 0) return "";

  const duplicateCount = preview.items.filter((item) => item.duplicate).length;
  const failedCount = preview.failed?.length ?? 0;
  const rows = preview.items.slice(0, 24).map((item) => `
    <div class="tabfolio-preview-row ${item.duplicate ? "is-duplicate" : ""}">
      ${faviconBadge({ id: item.previewId, title: item.title, url: item.url, path: [], isFolder: false, categoryId: item.categoryId })}
      <span class="tabfolio-preview-main">
        <strong title="${escapeAttribute(item.title || "Untitled")}">${escapeHtml(item.title || "Untitled")}</strong>
        <small>${escapeHtml(domainLabel(item.url))}${item.duplicate ? " · 重复跳过" : ""}</small>
      </span>
      <select name="tabfolio-import-category" data-tabfolio-import-id="${escapeAttribute(item.previewId)}" ${item.duplicate ? "disabled" : ""} aria-label="调整 ${escapeAttribute(item.title || "Untitled")} 的导入分类">
        ${categoryOptions(item.categoryId)}
      </select>
    </div>
  `).join("");
  const extra = preview.items.length > 24 ? `<div class="tabfolio-preview-extra">还有 ${preview.items.length - 24} 条未显示，写入时会一起处理。</div>` : "";

  return `
    <div class="tabfolio-classification-preview">
      <div class="tabfolio-preview-head">
        <span>
          <strong>导入预览</strong>
          <small>${preview.items.length} 条 · ${duplicateCount} 条重复 · ${failedCount} 条失败</small>
        </span>
        ${duplicateCount ? `<span class="tabfolio-preview-duplicate">跳过 ${duplicateCount}</span>` : ""}
      </div>
      <div class="tabfolio-preview-list">
        ${rows}
        ${extra}
      </div>
    </div>
  `;
}
function exportToolPanel(state: State, currentItems: BookmarkItem[], allItems: BookmarkItem[]) {
  return toolPanelShell(
    "导出书签",
    "生成浏览器可导入的 bookmarks.html",
    `
      <div class="tabfolio-tool-grid">
        <div class="tabfolio-tool-summary">
          <strong>${currentItems.length}</strong>
          <span>当前筛选</span>
          <small>只导出当前分类和搜索结果。</small>
        </div>
        <div class="tabfolio-tool-summary">
          <strong>${allItems.length}</strong>
          <span>全部书签</span>
          <small>按 TabFolio 分类生成可导入文件夹。</small>
        </div>
        <div class="tabfolio-tool-summary">
          <strong>HTML</strong>
          <span>浏览器导入格式</span>
          <small>兼容 Chrome、Edge、Firefox、Safari。</small>
        </div>
      </div>
      ${backupSnapshotPanel(state)}
      <div class="tabfolio-tool-actions">
        <button class="${toolActionClass(state, "export-current", "secondary")}" type="button" data-tabfolio-action="export-current">导出当前筛选</button>
        <button class="${toolActionClass(state, "export-all", "primary")}" type="button" data-tabfolio-action="export-all">导出全部书签</button>
      </div>
    `
  );
}
function backupSnapshotPanel(state: State) {
  const snapshot = state.lastBackup;
  if (!snapshot) {
    return `
      <div class="tabfolio-backup-snapshot is-empty">
        <strong>操作前备份</strong>
        <span>还没有批量写入或删除前的备份快照。</span>
      </div>
    `;
  }

  return `
    <div class="tabfolio-backup-snapshot">
      <span>
        <strong>操作前备份</strong>
        <small>${escapeHtml(snapshot.reason)}，${snapshot.itemCount} 条，${escapeHtml(formatBackupCreatedAt(snapshot.createdAt))}</small>
      </span>
      <button class="${toolActionClass(state, "export-backup", "secondary")}" type="button" data-tabfolio-action="export-backup">导出备份</button>
    </div>
  `;
}

function aiToolPanel(state: State, currentItems: BookmarkItem[], allItems: BookmarkItem[]) {
  const configured = state.aiSettings.enabled && state.aiSettings.baseUrl && state.aiSettings.apiKey;
  return toolPanelShell(
    "AI 整理",
    configured ? `使用 ${state.aiSettings.model || "mimo"} 进行智能分析` : "未配置 API Key 时先用本地规则生成分类预览",
    `
      <div class="tabfolio-tool-grid">
        <div class="tabfolio-tool-summary">
          <strong>${currentItems.length}</strong>
          <span>当前筛选</span>
          <small>整理当前分类和搜索结果，数量与实际处理范围一致。</small>
        </div>
        <div class="tabfolio-tool-summary">
          <strong>${allItems.length}</strong>
          <span>全部书签</span>
          <small>批量生成预览后，仍可用每行下拉框手动纠正。</small>
        </div>
        <div class="tabfolio-tool-summary">
          <strong>${configured ? "AI" : "规则"}</strong>
          <span>${configured ? "已配置" : "待配置"}</span>
          <small>${configured ? escapeHtml(state.aiSettings.baseUrl) : "打开设置填写 baseURL、API Key 和模型。"}</small>
        </div>
      </div>
      ${aiProgressPanel(state)}
      ${classificationPreviewPanel(state)}
      <div class="tabfolio-tool-actions">
        <button class="${toolActionClass(state, "ai-classify-visible", "secondary")}" type="button" data-tabfolio-action="ai-classify-visible">生成当前预览</button>
        <button class="${toolActionClass(state, "ai-classify-all", "secondary")}" type="button" data-tabfolio-action="ai-classify-all">生成全部预览</button>
        <button class="${toolActionClass(state, "ai-apply-preview", "primary")}" type="button" data-tabfolio-action="ai-apply-preview">应用到浏览器书签</button>
      </div>
    `
  );
}
function aiProgressPanel(state: State) {
  const progress = state.aiProgress;
  const percent = progress && progress.total > 0 ? Math.min(100, Math.round((progress.processed / progress.total) * 100)) : 0;
  const modeLabel = progress?.mode === "ai" ? "AI 分析" : "本地规则";
  const scopeLabel = progress?.scope === "all" ? "全部书签" : "当前筛选";
  const detail = progress
    ? `${progress.processed}/${progress.total} 条 · ${progress.batches ? `第 ${Math.max(progress.batchIndex, 1)}/${progress.batches} 批` : "等待批次"} · ${modeLabel}`
    : "选择整理范围后显示实时进度";
  const title = progress ? `${scopeLabel} · ${progress.message}` : "整理进度";
  const className = ["tabfolio-ai-progress", progress?.active ? "is-running" : progress ? "is-complete" : ""].filter(Boolean).join(" ");
  const statusLabel = progress?.active ? "整理中" : progress ? (progress.processed >= progress.total && progress.total > 0 ? "已完成" : "已停止") : "未开始";

  return `
    <div class="${className}" style="--progress-value:${percent}%" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}">
      <div class="tabfolio-ai-progress-head">
        <span>${escapeHtml(title)}</span>
        <strong>${percent}%</strong>
      </div>
      <div class="tabfolio-ai-progress-track"><span></span></div>
      <div class="tabfolio-ai-progress-meta">
        <span>${escapeHtml(detail)}</span>
        <span>${statusLabel}</span>
      </div>
    </div>
  `;
}
function classificationPreviewPanel(state: State) {
  const preview = state.classificationPreview;
  if (!preview || preview.items.length === 0) return "";

  const byCategory = new Map<CategoryId, number>();
  preview.items.forEach((item) => {
    byCategory.set(item.categoryId, (byCategory.get(item.categoryId) ?? 0) + 1);
  });
  const categorySummary = [...byCategory.entries()]
    .map(([categoryId, count]) => `${getCategoryLabel(categoryId)} ${count}`)
    .join(" · ");
  const failedText = preview.failed?.length ? `<span class="tabfolio-preview-failed">${preview.failed.length} 条失败</span>` : "";
  const rows = preview.items.slice(0, 24).map((item) => `
    <div class="tabfolio-preview-row">
      ${faviconBadge({ id: item.bookmarkId, title: item.title, url: item.url, path: [], isFolder: false, categoryId: item.categoryId })}
      <span class="tabfolio-preview-main">
        <strong title="${escapeAttribute(item.title || "Untitled")}">${escapeHtml(item.title || "Untitled")}</strong>
        <small>${escapeHtml(item.url ? domainLabel(item.url) : item.bookmarkId)}</small>
      </span>
      <select name="tabfolio-preview-category" data-tabfolio-bookmark-id="${escapeAttribute(item.bookmarkId)}" aria-label="调整 ${escapeAttribute(item.title || "Untitled")} 的目标分类">
        ${categoryOptions(item.categoryId)}
      </select>
    </div>
  `).join("");
  const extra = preview.items.length > 24 ? `<div class="tabfolio-preview-extra">还有 ${preview.items.length - 24} 条未显示，应用时会一起写回。</div>` : "";

  return `
    <div class="tabfolio-classification-preview">
      <div class="tabfolio-preview-head">
        <span>
          <strong>分类预览</strong>
          <small>${escapeHtml(preview.scope === "all" ? "全部书签" : "当前筛选")} · ${preview.items.length} 条 · ${escapeHtml(categorySummary || "待分类")}</small>
        </span>
        ${failedText}
      </div>
      <div class="tabfolio-preview-list">
        ${rows}
        ${extra}
      </div>
    </div>
  `;
}
function settingsToolPanel(state: State) {
  return toolPanelShell(
    "设置",
    "默认 OpenAI-compatible，模型先按 mimo 保存",
    `
      <div class="tabfolio-tool-grid tabfolio-settings-grid">
        <label class="tabfolio-field">
          <span>Base URL</span>
          <input name="tabfolio-ai-base-url" value="${escapeAttribute(state.aiSettings.baseUrl)}" placeholder="https://api.example.com/v1/" spellcheck="false" autocomplete="off" />
        </label>
        <label class="tabfolio-field">
          <span>API Key</span>
          <input name="tabfolio-ai-api-key" value="${escapeAttribute(state.aiSettings.apiKey)}" placeholder="sk-..." type="password" spellcheck="false" autocomplete="off" />
        </label>
        <label class="tabfolio-field">
          <span>模型</span>
          <input name="tabfolio-ai-model" value="${escapeAttribute(state.aiSettings.model)}" placeholder="mimo" spellcheck="false" autocomplete="off" />
        </label>
        <label class="tabfolio-toggle-field">
          <input name="tabfolio-ai-enabled" type="checkbox" ${state.aiSettings.enabled ? "checked" : ""} />
          <span>启用 AI 整理</span>
        </label>
      </div>
      <div class="tabfolio-tool-actions">
        <button class="${toolActionClass(state, "settings-save", "primary")}" type="button" data-tabfolio-action="settings-save">保存设置</button>
      </div>
      <div class="tabfolio-custom-category-panel">
        <div class="tabfolio-custom-category-head">
          <strong>分类管理</strong>
          <span>全部已锁定，其余 ${state.customCategories.length} 个分类可编辑</span>
        </div>
        <div class="tabfolio-custom-category-form">
          <label class="tabfolio-field">
            <span>新分类名称</span>
            <input name="tabfolio-custom-category-name" value="${escapeAttribute(state.customCategoryName)}" placeholder="例如：客户项目" maxlength="24" spellcheck="false" autocomplete="off" />
          </label>
          <button type="button" data-tabfolio-action="custom-category-create">创建分类</button>
        </div>
        <div class="tabfolio-custom-category-list" aria-label="可编辑分类列表">
          ${categoryEditorRows(state.customCategories)}
        </div>
      </div>
    `
  );
}

function categoryEditorRows(categories: CategoryDefinition[]) {
  if (categories.length === 0) return `<span class="tabfolio-custom-category-empty">还没有可编辑分类</span>`;

  return categories
    .map(
      (category) => `
        <div class="tabfolio-category-editor-row" data-tabfolio-category-editor-id="${escapeAttribute(category.id)}" style="--chip-accent:${category.accent}">
          <span class="tabfolio-category-editor-dot"></span>
          <input name="tabfolio-category-label" data-tabfolio-category-id="${escapeAttribute(category.id)}" value="${escapeAttribute(category.label)}" maxlength="24" spellcheck="false" autocomplete="off" aria-label="编辑 ${escapeAttribute(category.label)} 分类名称" />
          <button class="tabfolio-category-save-button" type="button" data-tabfolio-action="category-update" data-tabfolio-category-id="${escapeAttribute(category.id)}">保存</button>
          <button class="tabfolio-category-delete-button is-danger" type="button" data-tabfolio-action="category-delete" data-tabfolio-category-id="${escapeAttribute(category.id)}">删除</button>
        </div>
      `
    )
    .join("");
}


function summaryMetric(label: string, value: number) {
  return `
    <div class="tabfolio-summary-metric">
      <strong>${value}</strong>
      <span>${escapeHtml(label)}</span>
    </div>
  `;
}

function categoryTile(category: CategoryDefinition, count: number, activeCategory: CategoryId) {
  const dragAttributes = category.id === "all"
    ? 'draggable="false" title="全部分类固定在首位"'
    : `draggable="true" data-tabfolio-category-drag-id="${escapeAttribute(category.id)}" title="拖拽调整分类顺序"`;

  return `
    <button class="${category.id === activeCategory ? "tabfolio-category-tile is-active" : "tabfolio-category-tile"}" type="button" data-tabfolio-category="${escapeAttribute(category.id)}" ${dragAttributes} style="--tile-accent:${category.accent}">
      <span class="tabfolio-category-icon">${icon(category.icon)}</span>
      <span>
        <strong>${escapeHtml(category.label)}</strong>
        <small>${count} 项</small>
      </span>
    </button>
  `;
}

function categoryOptions(activeCategory: CategoryId) {
  const categories = movableCategories();
  if (categories.length === 0) return `<option value="" selected disabled>暂无可移动分类</option>`;

  return categories
    .map((category) => {
      const selected = category.id === activeCategory ? "selected" : "";
      return `<option value="${escapeAttribute(category.id)}" ${selected}>${escapeHtml(category.label)}</option>`;
    })
    .join("");
}

function movableCategories() {
  return categoryDefinitions.filter((category) => category.id !== "all");
}

function isMovableCategory(categoryId: CategoryId) {
  return movableCategories().some((category) => category.id === categoryId);
}

function getCategoryDefinition(categoryId: CategoryId) {
  return categoryDefinitions.find((category) => category.id === categoryId);
}

function getFallbackCategoryDefinition() {
  return movableCategories().find((category) => category.id === "unknown") ?? movableCategories()[0];
}

function getFallbackCategoryId() {
  return getFallbackCategoryDefinition()?.id ?? "all";
}

function resolveItemCategory(categoryId: CategoryId) {
  return isMovableCategory(categoryId) ? categoryId : getFallbackCategoryId();
}

function bookmarkList(
  items: BookmarkItem[],
  query: string,
  allowSorting: boolean,
  selectedBookmarkIds: Set<string>,
  state: State,
  installedTree: CanonicalTree
) {
  if (items.length === 0) {
    const emptyText = query ? "没有匹配的书签" : "这个分类暂时为空";
    return `<div class="tabfolio-empty">${escapeHtml(emptyText)}</div>`;
  }

  return items
    .map((item) => bookmarkRow(item, allowSorting, selectedBookmarkIds.has(item.id), state, installedTree))
    .join("");
}

function bookmarkRow(
  item: BookmarkItem,
  allowSorting: boolean,
  selected: boolean,
  state: State,
  installedTree: CanonicalTree
) {
  const url = item.url ?? "";
  const domain = url ? domainLabel(url) : item.path.join(" / ");
  const selectedAttribute = selected ? 'data-selected="true"' : "";
  const checkedAttribute = selected ? "checked" : "";
  const orderControls = allowSorting ? bookmarkOrderControls(item, state, installedTree) : "";

  return `
    <div class="tabfolio-bookmark-row" data-tabfolio-bookmark-id="${escapeAttribute(item.id)}" ${selectedAttribute}>
      <input name="tabfolio-bookmark-select" data-tabfolio-bookmark-id="${escapeAttribute(item.id)}" type="checkbox" ${checkedAttribute} aria-label="选择 ${escapeAttribute(item.title || "Untitled")}" />
      <button class="tabfolio-bookmark-main" type="button" data-tabfolio-open-url="${escapeAttribute(url)}" title="${escapeAttribute(item.title || "Untitled")}">
        ${faviconBadge(item)}
        <span>
          <strong>${escapeHtml(item.title || "Untitled")}</strong>
          <small>${escapeHtml(domain)}</small>
        </span>
      </button>
      <div class="tabfolio-row-actions" aria-label="拖拽和移动到分类">
        <label class="tabfolio-move-select">
          <span>移动到</span>
          <select name="tabfolio-move-category" data-tabfolio-bookmark-id="${escapeAttribute(item.id)}" aria-label="移动 ${escapeAttribute(item.title || "Untitled")} 到分类">
            ${categoryOptions(item.categoryId)}
          </select>
        </label>
        <button class="tabfolio-bookmark-delete" type="button" data-tabfolio-action="bookmark-delete" data-tabfolio-bookmark-id="${escapeAttribute(item.id)}" title="删除书签" aria-label="删除 ${escapeAttribute(item.title || "Untitled")}">${icon("trash")}</button>
        ${orderControls}
      </div>
    </div>
  `;
}

function bookmarkOrderControls(item: BookmarkItem, state: State, installedTree: CanonicalTree) {
  const canMove = (direction: "up" | "down") => {
    const resolution = resolveBookmarkInteraction({
      source: "native",
      view: bookmarkReorderView(state),
      installedTree,
      action: { type: "direction", bookmarkId: item.id, direction }
    });
    return resolution.status === "submit-native";
  };
  const title = escapeAttribute(item.title || "Untitled");

  return `<div class="tabfolio-order-controls" role="group" aria-label="\u8c03\u6574 ${title} \u7684\u987a\u5e8f">
    <button class="tabfolio-order-button" type="button" data-tabfolio-action="bookmark-reorder-up" data-tabfolio-bookmark-id="${escapeAttribute(item.id)}" title="\u4e0a\u79fb\u4e66\u7b7e" aria-label="\u4e0a\u79fb ${title}" ${canMove("up") ? "" : "disabled"}>${icon("chevron-up")}</button>
    <button class="tabfolio-order-button" type="button" data-tabfolio-action="bookmark-reorder-down" data-tabfolio-bookmark-id="${escapeAttribute(item.id)}" title="\u4e0b\u79fb\u4e66\u7b7e" aria-label="\u4e0b\u79fb ${title}" ${canMove("down") ? "" : "disabled"}>${icon("chevron-down")}</button>
    <button class="tabfolio-drag-handle" type="button" title="\u62d6\u62fd\u6392\u5e8f" aria-label="\u62d6\u62fd ${title} \u6392\u5e8f">${icon("grip")}</button>
  </div>`;
}


function faviconBadge(item: BookmarkItem) {
  const initial = (domainLabel(item.url ?? item.title).replace(/^www\./, "").charAt(0) || "T").toUpperCase();
  return `<span class="tabfolio-favicon" style="--favicon-bg:${colorFromString(item.url || item.title)}">${escapeHtml(initial)}</span>`;
}

function getCategorizedBookmarkItems(state: State, model = getCurrentCategoryModel(state)): BookmarkItem[] {
  return model.items.map((item) => ({
    id: item.id,
    title: item.title,
    url: item.url,
    path: item.path,
    isFolder: item.isFolder,
    categoryId: item.categoryId
  }));
}

function exportBookmarks(state: State, scope: ExportScope) {
  const allItems = getCategorizedBookmarkItems(state);
  const scopedItems = scope === "visible"
    ? filterBookmarks(getItemsForCategory(allItems, state.category), state.query)
    : allItems;
  const exportableItems = scopedItems.filter((item) => item.url);

  if (exportableItems.length === 0) {
    state.status = scope === "visible" ? "当前筛选没有可导出的书签" : "没有可导出的书签";
    return;
  }

  const title = scope === "visible" ? "TabFolio 当前筛选" : "TabFolio 全部书签";
  const html = buildExportHtmlForItems(exportableItems, state, title);
  const filename = `tabfolio-bookmarks-${scope === "visible" ? "current" : "all"}-${filenameTimestamp()}.html`;
  downloadTextFile(filename, html, "text/html;charset=utf-8");
  state.status = `已按分类导出 ${exportableItems.length} 条书签为浏览器导入文件`;
}

function createBackupSnapshot(state: State, reason: string) {
  const exportableItems = getCategorizedBookmarkItems(state).filter((item) => item.url);
  if (exportableItems.length === 0) return;

  const createdAt = new Date().toISOString();
  const filename = `tabfolio-backup-${filenameTimestamp()}.html`;
  state.lastBackup = {
    filename,
    html: buildExportHtmlForItems(exportableItems, state, `TabFolio 操作前备份 - ${reason}`),
    itemCount: exportableItems.length,
    reason,
    createdAt
  };
}

function exportLastBackup(state: State) {
  const snapshot = state.lastBackup;
  if (!snapshot) {
    state.status = "还没有可导出的操作前备份";
    return;
  }

  downloadTextFile(snapshot.filename, snapshot.html, "text/html;charset=utf-8");
  state.status = `已导出操作前备份：${snapshot.reason}`;
}

function buildExportHtmlForItems(items: BookmarkItem[], state: State, title: string) {
  return buildCategorizedBookmarksHtml(
    items.map((item) => ({
      id: item.id,
      title: item.title,
      url: item.url ?? "",
      categoryId: item.categoryId
    })),
    exportCategoriesForItems(items, state),
    { title }
  );
}

function formatBackupCreatedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { hour12: false });
}

function exportCategoriesForItems(items: BookmarkItem[], state: State): ExportCategory[] {
  const includedCategoryIds = new Set(items.map((item) => item.categoryId));
  const sourceCategories = state.displaySource === "native"
    ? getCurrentCategoryModel(state).categories.map((category) => ({ id: category.id, label: category.label }))
    : movableCategories().map((category) => ({ id: category.id, label: category.label }));
  const orderedCategories = sourceCategories.filter((category) => includedCategoryIds.has(category.id));
  const orderedCategoryIds = new Set(orderedCategories.map((category) => category.id));
  const missingCategories = [...includedCategoryIds]
    .filter((categoryId) => !orderedCategoryIds.has(categoryId))
    .map((categoryId) => ({ id: categoryId, label: getExportFallbackCategoryLabel(categoryId) }));

  return [...orderedCategories, ...missingCategories];
}

function getExportFallbackCategoryLabel(categoryId: CategoryId) {
  if (categoryId === "all" || categoryId === "unknown") return "未分类";
  return getCategoryLabel(categoryId);
}
function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function filenameTimestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}
function flatten(nodes: BookmarkNode[], path: string[] = []): FlatBookmark[] {
  return nodes.flatMap((node) => {
    const currentPath = [...path, node.title].filter(Boolean);
    const item: FlatBookmark = {
      id: node.id,
      title: node.title,
      url: node.url,
      path: currentPath,
      isFolder: !node.url
    };
    return [item, ...flatten(node.children ?? [], currentPath)];
  });
}

function getItemsForCategory(items: BookmarkItem[], categoryId: CategoryId) {
  if (categoryId === "all") return items;
  return items.filter((item) => item.categoryId === categoryId);
}

function getCategoryCount(category: CategoryDefinition, items: BookmarkItem[]) {
  if (category.id === "all") return items.length;
  return items.filter((item) => item.categoryId === category.id).length;
}

function getCategoryLabel(categoryId: CategoryId) {
  return getCategoryDefinition(categoryId)?.label ?? "全部";
}

function filterBookmarks(items: BookmarkItem[], query: string) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return items;

  return items.filter((item) => {
    const haystack = `${item.title} ${item.url ?? ""} ${item.path.join(" ")}`.toLowerCase();
    return haystack.includes(normalized);
  });
}

function detectCategory(item: FlatBookmark): CategoryId {
  const text = `${item.title} ${item.url ?? ""} ${item.path.join(" ")}`.toLowerCase();

  if (matches(text, ["github", "gitlab", "developer", "mdn", "react", "vue", "typescript", "javascript", "api", "docs/extensions", "开发", "代码", "编程"])) {
    return "dev";
  }
  if (matches(text, ["course", "learn", "study", "youtube", "bilibili", "latex", "学习", "课程", "教程", "资料"])) {
    return "study";
  }
  if (matches(text, ["figma", "dribbble", "behance", "icon", "font", "design", "设计", "图标", "素材", "字体"])) {
    return "design";
  }
  if (matches(text, ["product", "analytics", "growth", "运营", "产品", "数据看板", "广告"])) {
    return "product";
  }
  if (matches(text, ["tool", "processon", "translate", "notion", "工具", "平台", "转换", "在线"] )) {
    return "tools";
  }
  if (matches(text, ["wiki", "docs", "community", "stackoverflow", "文档", "社区", "手册"])) {
    return "docs";
  }
  if (matches(text, ["music", "movie", "game", "娱乐", "休闲", "视频", "电影", "游戏"])) {
    return "fun";
  }

  return "unknown";
}

function matches(text: string, keywords: string[]) {
  return keywords.some((keyword) => text.includes(keyword));
}

function domainLabel(value: string) {
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return value.replace(/^https?:\/\//, "");
  }
}

function colorFromString(value: string) {
  const palette = ["#2f80ed", "#0f766e", "#7c3aed", "#d9534f", "#c99021", "#44725d", "#475467"];
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash + value.charCodeAt(index) * (index + 1)) % palette.length;
  }
  return palette[hash];
}

function sendMessage<T = unknown>(message: unknown): Promise<RuntimeResponse<T>> {
  return runtimeMessageClient.send<RuntimeResponse<T>>(message);
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function escapeAttribute(value: string) {
  return escapeHtml(value).replace(/`/g, "&#096;");
}

function icon(name: string) {
  const attrs = 'width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  const paths: Record<string, string> = {
    archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8"/><path d="M10 12h4"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 0 20"/><path d="M12 2a15.3 15.3 0 0 0 0 20"/>',
    help: '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 1 1 5.8 1c0 2-3 2-3 4"/><path d="M12 17h.01"/>',
    code: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>',
    cap: '<path d="M22 10 12 5 2 10l10 5 10-5z"/><path d="M6 12v5c3 2 9 2 12 0v-5"/>',
    palette: '<circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><path d="M12 22a10 10 0 1 1 10-10c0 3.5-2.5 4.5-4.5 4.5H16a2 2 0 0 0-2 2c0 1.5-.8 3.5-2 3.5z"/>',
    megaphone: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8A3 3 0 0 1 6 15"/>',
    wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-3 3-3-3 3-3z"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M4 4v15.5A2.5 2.5 0 0 1 6.5 17H20V4H6.5A2.5 2.5 0 0 0 4 6.5"/>',
    smile: '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><path d="M9 9h.01"/><path d="M15 9h.01"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',

    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    minimize: '<path d="M5 12h14"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>',
    dedupe: '<path d="M16 3h5v5"/><path d="M21 3l-7 7"/><path d="M8 21H3v-5"/><path d="M3 21l7-7"/><path d="M21 14a8 8 0 0 1-13.9 5"/><path d="M3 10a8 8 0 0 1 13.9-5"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
    settings: '<path d="M12 15.5A3.5 3.5 0 1 0 12 8a3.5 3.5 0 0 0 0 7.5z"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.65 1.65 0 0 0 15 19.4a1.65 1.65 0 0 0-1 .6 1.65 1.65 0 0 0-.4 1v.1a2 2 0 1 1-4 0V21a1.65 1.65 0 0 0-.4-1 1.65 1.65 0 0 0-1-.6 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-.6-1 1.65 1.65 0 0 0-1-.4H3a2 2 0 1 1 0-4h.1a1.65 1.65 0 0 0 1-.4 1.65 1.65 0 0 0 .6-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-.6 1.65 1.65 0 0 0 .4-1V3a2 2 0 1 1 4 0v.1a1.65 1.65 0 0 0 .4 1 1.65 1.65 0 0 0 1 .6 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9c.4.3.6.7.6 1.1V10a2 2 0 1 1 0 4h-.1c-.4 0-.8.2-1 .5z"/>',
    "chevron-up": '<path d="m18 15-6-6-6 6"/>',
    "chevron-down": '<path d="m6 9 6 6 6-6"/>',
    grip: '<circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/>'
  };
  return `<svg ${attrs}>${paths[name] ?? paths.globe}</svg>`;
}

export {};
