import { buildCategorizedBookmarksHtml, type ExportCategory } from "../bookmarks/exportHtml";
import type { PlatformTreeProjection, SemanticBookmarkNode } from "../bookmarks/categoryHomeLocator";
import type { BookmarkMutationIntent, CanonicalTree } from "../bookmarks/canonicalTree";
import { resolveCategoryRenameInteraction } from "../bookmarks/categoryFolderInteraction";
import {
  resolveBookmarkInteraction,
  settleBookmarkTransportResponse,
  type BookmarkInteractionResolution
} from "../bookmarks/bookmarkInteraction";
import { buildNativeCategoryModel, type NativeCategoryModel } from "../bookmarks/nativeCategoryModel";
import {
  buildAISearchSessionContext,
  runAISearchWorkflow,
  type AISearchBookmark,
  type AISearchCandidate,
  type AISearchResult
} from "../ai/search";

type RuntimeResponse<T> =
  | {
      ok: true;
      data: T;
    }
  | {
      ok: false;
      error: string;
      tree?: PlatformTreeProjection;
    };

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
  parentId?: string;
};

type CategoryId = string;

type ToolPanel = "none" | "import" | "export" | "ai-search" | "ai" | "settings";
type ExportScope = "visible" | "all";
type Locale = "zh-CN" | "en";

type RemoveBookmarksResult = {
  removedIds: string[];
  failed: Array<{ id: string; error: string }>;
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
type NativeDeleteCategoryCommandResponse = {
  status: "deleted" | "partial";
  categoryId?: string;
  folderId: string;
  transferFolderId?: string;
  movedIds: string[];
  failed: Array<{ id: string; title: string; error: string }>;
  tree: PlatformTreeProjection;
};
type NativeReorderCommandResponse = {
  status: "moved" | "unchanged";
  movedId: string;
  parentId: string;
  tree: PlatformTreeProjection;
};
type NativeBookmarkMutationResponse =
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
      error: string;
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

type AISearchPanelState = {
  query: string;
  followUpQuery: string;
  loading: boolean;
  result?: AISearchResult;
  saveCategoryIds: Record<string, CategoryId>;
  savingCandidateId?: string;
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

type WindowPosition = {
  x: number;
  y: number;
};

type WindowLayout = {
  x: number;
  y: number;
  width: number;
  height: number;
  miniX?: number;
  miniY?: number;
};

type ResizeEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

type ScrollSnapshot = Array<{
  selector: string;
  index: number;
  top: number;
  left: number;
}>;

type WindowInteraction = {
  type: "move" | "resize";
  edge?: ResizeEdge;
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
  failed?: Array<{ id: string; categoryId: string; error: string }>;
};

type NativeClassificationApplyResponse = {
  status: "applied" | "partial";
  movedIds: string[];
  failed: Array<{ id: string; categoryId: string; error: string }>;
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
  failed?: Array<{ previewId?: string; title: string; url: string; categoryId: string; error: string }>;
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
  failed: Array<{ previewId?: string; title: string; url: string; categoryId: string; error: string }>;
  tree: PlatformTreeProjection;
};
type State = {
  category: CategoryId;
  query: string;
  locale: Locale;
  activeTool: ToolPanel;
  activeToolAction?: string;
  aiProgress?: AIProgress;
  classificationPreview?: ClassificationPreview;
  migrationPreview?: ClassificationPreview;
  source: "mock" | "native";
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
  aiSearch: AISearchPanelState;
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
  suppressMiniChipClick?: boolean;
  dispose?: () => void;
};

declare global {
  interface Window {
    __TABFOLIO_FLOATING_TOGGLE__?: () => void;
  }
}

const rootId = "tabfolio-floating-root";
const localeStorageKey = "tabfolio.locale";
const aiSettingsStorageKey = "tabfolio.aiSettings";
const categorySettingsStorageKey = "tabfolio.categories";
const bookmarkCategoryStorageKey = "tabfolio.bookmarkCategories";
const windowLayoutStorageKey = "tabfolio.windowLayout";
const legacyCustomCategoriesStorageKey = "tabfolio.customCategories";
const categoryTransferType = "application/x-tabfolio-category";
const categoryTransferTextPrefix = "tabfolio-category:";
const aiClassificationBatchSize = 35;
const aiClassificationTimeoutMs = 90000;
const resizeHandleEdges: ResizeEdge[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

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
  locale: "zh-CN",
  activeTool: "none",
  activeToolAction: undefined,
  classificationPreview: undefined,
  migrationPreview: undefined,
  source: "mock",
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
  aiSearch: {
    query: "",
    followUpQuery: "",
    loading: false,
    result: undefined,
    saveCategoryIds: {}
  },
  aiSettings: {
    enabled: false,
    baseUrl: "",
    apiKey: "",
    model: ""
  },
  customCategories: createDefaultEditableCategories(),
  customCategoryName: "",
  windowLayout: getDefaultWindowLayout()
};


const translations: Record<Locale, Record<string, string>> = {
  "zh-CN": {
    languageShort: "中 / EN",
    languageToggleTitle: "切换界面语言",
    languageSwitched: "已切换为中文",
    languageSettingLabel: "界面语言",
    languageSettingHint: "默认中文，可切换英文界面。",
    languageButton: "切换到 English",
    toolStatusNone: "工具面板已收起",
    toolStatusImport: "导入面板已打开",
    toolStatusExport: "导出面板已打开",
    toolStatusAISearch: "AI 搜索面板已打开",
    toolStatusAIOrganize: "AI 整理面板已打开",
    toolStatusSettings: "设置面板已打开",
    footerHint: "导入、导出、AI 搜索、AI 整理和设置都在当前浮窗内完成。",
    dockImport: "导入",
    dockExport: "导出",
    dockAISearch: "AI 搜索",
    dockAIOrganize: "AI 整理",
    dockSettings: "设置",
    aiSearchTitle: "AI 搜索",
    aiSearchSubtitleConfigured: "使用 {model} 进行自然语言书签搜索",
    aiSearchSubtitleFallback: "AI 设置未完整配置，将使用本地搜索兜底",
    aiSearchQuestion: "问题",
    aiSearchPlaceholder: "例如：我想看抖音",
    aiSearchButton: "搜索书签",
    aiSearchOpenFirst: "打开第一个",
    aiSearchClear: "清空",
    aiSearchSavedBookmarks: "已保存书签",
    aiSearchSavedBookmarksHint: "只检索标题、URL、域名、分类和文件夹路径。",
    aiSearchCandidates: "候选结果",
    aiSearchCandidatesHint: "打开或保存都需要你明确点击。",
    aiSearchConfigured: "已配置",
    aiSearchFallback: "本地兜底",
    aiSearchNoConfig: "还没有完整的 AI 配置。",
    aiSearchLoadingTitle: "正在搜索...",
    aiSearchLoadingHint: "TabFolio 正在检查已保存书签的元数据，不会自动打开任何结果。",
    aiSearchEmptyTitle: "输入一个自然语言问题",
    aiSearchEmptyHint: "AI 搜索只查看已保存的浏览器书签；顶部搜索框仍然是本地即时筛选。",
    aiSearchFallbackNotice: "已使用本地兜底：{reason}",
    aiSearchNoMatchTitle: "没有匹配结果",
    aiSearchResultAI: "AI 结果",
    aiSearchResultFallback: "本地兜底结果",
    aiSearchResultLocal: "本地结果",
    aiSearchResultGeneric: "搜索结果",
    aiSearchWebSuggestions: "网页推荐 - 未保存且未验证",
    aiSearchFollowUp: "连续追问",
    aiSearchFollowUpPlaceholder: "例如：不是这个，只要创作者后台",
    aiSearchRefine: "继续筛选",
    aiSearchMetaUnsaved: "未保存 / 未验证",
    aiSearchSaveTo: "保存到",
    aiSearchSaving: "保存中...",
    aiSearchSave: "保存",
    aiSearchOpen: "打开",
    aiSearchStatusRefining: "AI 搜索正在根据上次结果继续筛选",
    aiSearchStatusRunning: "AI 搜索正在运行",
    aiSearchStatusNeedQuestion: "请输入问题后再搜索书签",
    aiSearchSettingsIncomplete: "AI 设置未完整配置",
    aiSearchStatusEmpty: "AI 搜索正在等待问题",
    aiSearchStatusNoMatch: "AI 搜索没有找到可用结果",
    aiSearchStatusFallback: "AI 搜索已使用本地兜底，找到 {count} 个候选结果",
    aiSearchStatusAI: "AI 搜索找到 {count} 个候选结果",
    aiSearchStatusLocal: "AI 搜索找到 {count} 个本地候选结果",
    aiSearchNoCandidateToOpen: "AI 搜索没有可打开的候选结果",
    aiSearchCandidateMissing: "没有找到这个 AI 搜索候选结果",
    aiSearchOpened: "已打开 {title}",
    aiSearchSelectSuggestion: "请选择一个网页推荐再保存",
    aiSearchDuplicateSaved: "这个网页推荐已存在于 {category}",
    aiSearchSavedTo: "已保存网页推荐到 {category}",
    aiSearchCleared: "AI 搜索已清空",
    aiSearchRequestTimeout: "AI 搜索请求超过 {seconds} 秒",
    aiSearchNoContent: "AI 搜索响应没有返回内容",
    aiSearchPromptLanguage: "Use Simplified Chinese for the answer and reasons.",
    aiSearchAnswerAI: "AI 找到了相关候选结果。",
    aiSearchAnswerNoAI: "AI 没有找到匹配的书签或推荐网页。",
    aiSearchAnswerFallbackFound: "AI 搜索已使用本地兜底，并找到相关书签。",
    aiSearchAnswerFallbackEmpty: "AI 搜索已使用本地兜底，但没有找到匹配书签。",
    aiSearchAnswerLocalFound: "本地搜索找到了相关书签。",
    aiSearchAnswerLocalEmpty: "没有找到匹配的已保存书签。",
    aiSearchReasonTitle: "匹配了已保存书签的标题。",
    aiSearchReasonDomain: "匹配了已保存书签的域名。",
    aiSearchReasonUrl: "匹配了已保存书签的 URL。",
    aiSearchReasonCategory: "匹配了分类或文件夹路径。",
    aiSearchReasonActiveCategory: "因为位于当前分类中，排序更靠前。",
    aiSearchReasonMetadata: "匹配了已保存书签的元数据。",
    aiSearchReasonExternal: "AI 推荐的外部网页。",
    aiSearchReasonPrevious: "已根据你的追问从上次结果中排除了前一个候选项。"
  },
  en: {
    languageShort: "EN / 中",
    languageToggleTitle: "Switch interface language",
    languageSwitched: "Switched to English",
    languageSettingLabel: "Interface language",
    languageSettingHint: "Chinese is the default; English is optional.",
    languageButton: "Switch to 中文",
    toolStatusNone: "Tool panel collapsed",
    toolStatusImport: "Import panel opened",
    toolStatusExport: "Export panel opened",
    toolStatusAISearch: "AI Search panel opened",
    toolStatusAIOrganize: "AI Organize panel opened",
    toolStatusSettings: "Settings panel opened",
    footerHint: "Import, export, AI Search, AI Organize, and settings run inside this floating window.",
    dockImport: "Import",
    dockExport: "Export",
    dockAISearch: "AI Search",
    dockAIOrganize: "AI Organize",
    dockSettings: "Settings",
    aiSearchTitle: "AI Search",
    aiSearchSubtitleConfigured: "Natural-language bookmark search with {model}",
    aiSearchSubtitleFallback: "AI settings are incomplete; local fallback will be used",
    aiSearchQuestion: "Question",
    aiSearchPlaceholder: "Example: I want to watch Douyin",
    aiSearchButton: "Search bookmarks",
    aiSearchOpenFirst: "Open first",
    aiSearchClear: "Clear",
    aiSearchSavedBookmarks: "Saved bookmarks",
    aiSearchSavedBookmarksHint: "Only title, URL, domain, category, and folder path are searched.",
    aiSearchCandidates: "Candidates",
    aiSearchCandidatesHint: "Opening or saving always requires an explicit click.",
    aiSearchConfigured: "Configured",
    aiSearchFallback: "Fallback",
    aiSearchNoConfig: "No complete AI config is available.",
    aiSearchLoadingTitle: "Searching...",
    aiSearchLoadingHint: "TabFolio is checking saved bookmark metadata. No result will open automatically.",
    aiSearchEmptyTitle: "Ask a natural-language question",
    aiSearchEmptyHint: "AI Search looks at saved browser bookmarks. The top keyword box remains a local filter.",
    aiSearchFallbackNotice: "Local fallback used: {reason}",
    aiSearchNoMatchTitle: "No match",
    aiSearchResultAI: "AI results",
    aiSearchResultFallback: "Local fallback results",
    aiSearchResultLocal: "Local results",
    aiSearchResultGeneric: "Search result",
    aiSearchWebSuggestions: "Web suggestions - unsaved and unverified",
    aiSearchFollowUp: "Follow-up",
    aiSearchFollowUpPlaceholder: "Example: not that one, only the creator dashboard",
    aiSearchRefine: "Refine",
    aiSearchMetaUnsaved: "unsaved / unverified",
    aiSearchSaveTo: "Save to",
    aiSearchSaving: "Saving...",
    aiSearchSave: "Save",
    aiSearchOpen: "Open",
    aiSearchStatusRefining: "AI Search refining previous results",
    aiSearchStatusRunning: "AI Search running",
    aiSearchStatusNeedQuestion: "Enter a question to search bookmarks",
    aiSearchSettingsIncomplete: "AI settings incomplete",
    aiSearchStatusEmpty: "AI Search is waiting for a question",
    aiSearchStatusNoMatch: "AI Search found no usable candidates",
    aiSearchStatusFallback: "AI Search used local fallback and found {count} candidates",
    aiSearchStatusAI: "AI Search found {count} AI candidates",
    aiSearchStatusLocal: "AI Search found {count} local candidates",
    aiSearchNoCandidateToOpen: "AI Search has no candidate to open",
    aiSearchCandidateMissing: "AI Search candidate was not found",
    aiSearchOpened: "Opened {title}",
    aiSearchSelectSuggestion: "Select a Web Suggestion to save",
    aiSearchDuplicateSaved: "Web Suggestion already existed in {category}",
    aiSearchSavedTo: "Saved Web Suggestion to {category}",
    aiSearchCleared: "AI Search cleared",
    aiSearchRequestTimeout: "AI Search request exceeded {seconds} seconds",
    aiSearchNoContent: "AI Search response did not include message content",
    aiSearchPromptLanguage: "Use English for the answer and reasons.",
    aiSearchAnswerAI: "AI found matching candidates.",
    aiSearchAnswerNoAI: "AI did not find a matching bookmark or suggestion.",
    aiSearchAnswerFallbackFound: "AI Search used local fallback and found saved bookmarks.",
    aiSearchAnswerFallbackEmpty: "AI Search used local fallback but found no matching bookmarks.",
    aiSearchAnswerLocalFound: "Local search found saved bookmarks.",
    aiSearchAnswerLocalEmpty: "No matching saved bookmarks were found.",
    aiSearchReasonTitle: "Matched the saved bookmark title.",
    aiSearchReasonDomain: "Matched the saved bookmark domain.",
    aiSearchReasonUrl: "Matched the saved bookmark URL.",
    aiSearchReasonCategory: "Matched the category or folder path.",
    aiSearchReasonActiveCategory: "Ranked higher because it is in the active category.",
    aiSearchReasonMetadata: "Matched saved bookmark metadata.",
    aiSearchReasonExternal: "AI recommended this external page.",
    aiSearchReasonPrevious: "Kept from the previous results after excluding the earlier candidate."
  }
};

function tr(state: Pick<State, "locale">, key: string, values: Record<string, string | number> = {}) {
  const template = translations[state.locale]?.[key] ?? translations["zh-CN"][key] ?? key;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ""));
}

function trByLocale(locale: Locale, key: string, values: Record<string, string | number> = {}) {
  return tr({ locale }, key, values);
}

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
    locale: initialState.locale,
    categoryOverrides: {},
    selectedBookmarkIds: new Set<string>(),
    bulkMoveCategoryId: undefined,
    aiSearch: { ...initialState.aiSearch, saveCategoryIds: {} },
    customCategories: initialState.customCategories.map(cloneCategory),
    windowLayout: getDefaultWindowLayout(),
    windowInteraction: undefined
  };

  applyWindowLayout(host, state.windowLayout);

  window.__TABFOLIO_FLOATING_TOGGLE__ = () => {
    void handleAction("restore", host, state);
  };

  bindHost(host, state);
  void hydrateFromExtension(host, state);
}

function bindHost(host: HTMLElement, state: State) {
  render(host, state);
  bindRuntimeBookmarkSync(host, state);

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

    if (target instanceof HTMLInputElement && target.name === "tabfolio-ai-search-query") {
      state.aiSearch.query = target.value;
      return;
    }

    if (target instanceof HTMLInputElement && target.name === "tabfolio-ai-search-followup") {
      state.aiSearch.followUpQuery = target.value;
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

    if (target instanceof HTMLInputElement && target.name === "tabfolio-select-active") {
      const items = getSelectableBookmarkItems(state);
      if (target.checked) items.forEach((item) => state.selectedBookmarkIds.add(item.id));
      else items.forEach((item) => state.selectedBookmarkIds.delete(item.id));
      state.status = target.checked ? "\u5df2\u9009\u62e9\u5f53\u524d\u8303\u56f4 " + items.length + " \u9879" : "\u5df2\u53d6\u6d88\u5f53\u524d\u8303\u56f4\u9009\u62e9";
      renderPreservingScroll(host, state);
      return;
    }

    if (target instanceof HTMLInputElement && target.name === "tabfolio-import-file") {
      void readImportFile(host, state, target);
      return;
    }

    if (target instanceof HTMLInputElement && target.name === "tabfolio-bookmark-select") {
      const bookmarkId = target.dataset.tabfolioBookmarkId;
      if (bookmarkId) {
        if (target.checked) state.selectedBookmarkIds.add(bookmarkId);
        else state.selectedBookmarkIds.delete(bookmarkId);
        state.status = state.selectedBookmarkIds.size > 0 ? `已选择 ${state.selectedBookmarkIds.size} 项` : "已清除选择";
        renderPreservingScroll(host, state);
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
    if (target instanceof HTMLSelectElement && target.name === "tabfolio-ai-search-save-category") {
      const candidateId = target.dataset.tabfolioAiSearchCandidateId;
      const categoryId = target.value as CategoryId;
      if (candidateId && isMovableCategory(categoryId)) {
        state.aiSearch.saveCategoryIds[candidateId] = categoryId;
        state.status = `AI Search save target: ${getCategoryLabel(categoryId)}`;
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
    if (target instanceof HTMLInputElement && target.name === "tabfolio-ai-enabled") {
      state.aiSettings.enabled = target.checked;
      state.status = target.checked ? "AI 整理已启用" : "AI 整理已关闭，保留本地规则";
      render(host, state);
    }
  });

  host.addEventListener("keydown", (event) => {
    const target = event.target;
    if (event.key !== "Enter" || !(target instanceof HTMLInputElement)) return;

    if (target.name === "tabfolio-custom-category-name") {
      event.preventDefault();
      void handleAction("custom-category-create", host, state);
      return;
    }

    if (target.name === "tabfolio-ai-search-query") {
      event.preventDefault();
      void handleAction("ai-search-run", host, state);
      return;
    }

    if (target.name === "tabfolio-ai-search-followup") {
      event.preventDefault();
      void handleAction("ai-search-followup", host, state);
    }
  });

  host.addEventListener("pointerdown", (event) => {
    const target = event.target;
    if (!(target instanceof Element) || event.button !== 0) return;

    const resizeHandle = target.closest<HTMLElement>("[data-tabfolio-resize-handle]");
    if (resizeHandle) {
      startWindowInteraction(host, state, event, "resize", normalizeResizeEdge(resizeHandle.dataset.tabfolioResizeEdge));
      return;
    }

    const miniChip = target.closest<HTMLElement>("[data-tabfolio-mini-drag]");
    if (miniChip) {
      startWindowInteraction(host, state, event, "move");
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
    if (state.dragTargetBookmarkId === targetId && state.dragTargetBookmarkPlacement === placement) return;
    clearBookmarkDropTargets(host);
    row.dataset.dropTarget = placement;
    state.dragTargetBookmarkId = targetId;
    state.dragTargetBookmarkPlacement = placement;
  });

  document.addEventListener("pointerup", (event) => {
    if (state.windowInteraction) {
      finishWindowInteraction(host, state, event);
      return;
    }

    const sourceId = state.draggedBookmarkId;
    const targetId = state.dragTargetBookmarkId;
    const placement = state.dragTargetBookmarkPlacement ?? "after";
    if (!sourceId) return;

    if (targetId && sourceId !== targetId) {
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
    const normalized = normalizeWindowLayoutForHost(host, state.windowLayout);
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

function bindRuntimeBookmarkSync(host: HTMLElement, state: State) {
  if (!globalThis.chrome?.runtime?.onMessage) return;

  const listener = (message: unknown) => {
    if (!isRecord(message) || message.type !== "tabfolio:bookmark-tree-changed") return;
    if (!host.isConnected || state.source !== "native") return;
    if (state.windowInteraction || state.draggedBookmarkId || state.draggedCategoryId) return;

    void refreshNativeBookmarkTree(state)
      .then(() => {
        state.status = "\u5df2\u540c\u6b65\u6d4f\u89c8\u5668\u4e66\u7b7e\u53d8\u5316";
        render(host, state);
      })
      .catch((error) => {
        state.status = "\u540c\u6b65\u6d4f\u89c8\u5668\u4e66\u7b7e\u53d8\u5316\u5931\u8d25\uff1a" + formatError(error);
        render(host, state);
      });
  };

  chrome.runtime.onMessage.addListener(listener);
  state.dispose = () => chrome.runtime.onMessage.removeListener(listener);
}

function closeFloatingWindow(host: HTMLElement, state: State) {
  state.dispose?.();
  state.dispose = undefined;
  delete window.__TABFOLIO_FLOATING_TOGGLE__;
  host.remove();
}

function canStartWindowDrag(target: Element) {
  return !target.closest(
    "button, input, select, textarea, a, label, [data-tabfolio-action], [data-tabfolio-category], [data-tabfolio-open-url], [draggable='true'], .tabfolio-search, .tabfolio-drag-handle"
  );
}

function startWindowInteraction(host: HTMLElement, state: State, event: PointerEvent, type: WindowInteraction["type"], edge?: ResizeEdge) {
  event.preventDefault();
  state.windowInteraction = {
    type,
    edge: type === "resize" ? edge ?? "se" : undefined,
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

function normalizeResizeEdge(value: string | undefined): ResizeEdge {
  return resizeHandleEdges.includes(value as ResizeEdge) ? value as ResizeEdge : "se";
}

function resizeWindowLayout(layout: WindowLayout, deltaX: number, deltaY: number, edge: ResizeEdge): WindowLayout {
  const next = { ...layout };

  if (edge.includes("e")) next.width = layout.width + deltaX;
  if (edge.includes("s")) next.height = layout.height + deltaY;
  if (edge.includes("w")) {
    next.x = layout.x + deltaX;
    next.width = layout.width - deltaX;
  }
  if (edge.includes("n")) {
    next.y = layout.y + deltaY;
    next.height = layout.height - deltaY;
  }

  return next;
}

function updateWindowInteraction(host: HTMLElement, state: State, event: PointerEvent) {
  const interaction = state.windowInteraction;
  if (!interaction || event.pointerId !== interaction.pointerId) return;

  const deltaX = event.clientX - interaction.startClientX;
  const deltaY = event.clientY - interaction.startClientY;
  const nextLayout = interaction.type === "move"
    ? host.dataset.minimized === "true"
      ? moveMinimizedWindowLayout(interaction.startLayout, deltaX, deltaY)
      : {
          ...interaction.startLayout,
          x: interaction.startLayout.x + deltaX,
          y: interaction.startLayout.y + deltaY
        }
    : resizeWindowLayout(interaction.startLayout, deltaX, deltaY, interaction.edge ?? "se");

  state.windowLayout = normalizeWindowLayoutForHost(host, nextLayout);
  applyWindowLayout(host, state.windowLayout);
}

function finishWindowInteraction(host: HTMLElement, state: State, event?: PointerEvent) {
  const interaction = state.windowInteraction;
  if (interaction && event && host.dataset.minimized === "true" && interaction.type === "move") {
    const deltaX = event.clientX - interaction.startClientX;
    const deltaY = event.clientY - interaction.startClientY;
    if (Math.hypot(deltaX, deltaY) > 4) {
      state.suppressMiniChipClick = true;
      window.setTimeout(() => {
        state.suppressMiniChipClick = false;
      }, 180);
    }
  }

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

  if (state.source === "native") {
    const movedCategory = getCategoryDefinition(sourceId);
    createBackupSnapshot(state, `调整分类顺序：${movedCategory?.label ?? sourceId}`);
    const result = await reorderNativeCategory(state, sourceId, targetId, placement);
    installNativeBookmarkProjection(state, result.tree);
    state.status = result.status === "moved" ? `已调整分类顺序：${movedCategory?.label ?? sourceId}` : "分类顺序未变化";
    return result.status === "moved";
  }

  const sourceIndex = state.customCategories.findIndex((category) => category.id === sourceId);
  const targetIndex = state.customCategories.findIndex((category) => category.id === targetId);
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return false;

  const nextCategories = state.customCategories.map(cloneCategory);
  const [movedCategory] = nextCategories.splice(sourceIndex, 1);
  let nextTargetIndex = nextCategories.findIndex((category) => category.id === targetId);
  if (nextTargetIndex < 0) return false;
  if (placement === "after") nextTargetIndex += 1;
  nextCategories.splice(nextTargetIndex, 0, movedCategory);

  const changed = nextCategories.some((category, index) => category.id !== state.customCategories[index]?.id);
  if (!changed) return false;

  await replaceEditableCategories(state, nextCategories);
  state.status = `已调整分类顺序：${movedCategory.label}`;
  return true;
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
  const response = await sendMessage<NativeReorderCommandResponse>({
    type: "tabfolio:reorder-category-folder",
    sourceFolderId,
    targetFolderId,
    placement
  });
  return runtimeDataOrThrow(state, response);
}

function getBookmarkDropPlacement(row: HTMLElement, event: PointerEvent): "before" | "after" {
  const rect = row.getBoundingClientRect();
  return event.clientY < rect.top + rect.height / 2 ? "before" : "after";
}

async function reorderBookmarkFromDrop(host: HTMLElement, state: State, sourceId: string, targetId: string, placement: "before" | "after") {
  try {
    const resolution = resolveBookmarkInteraction({
      source: state.source === "native" ? "native" : "local",
      view: bookmarkReorderView(state),
      action: { type: "drag", sourceBookmarkId: sourceId, targetBookmarkId: targetId, placement }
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
  if (!bookmarkId) {
    state.status = "没有找到要调整顺序的书签";
    return;
  }

  const resolution = resolveBookmarkInteraction({
    source: state.source === "native" ? "native" : "local",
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
    state.status = bookmarkInteractionRejectionMessage(resolution.code);
    return;
  }
  if (resolution.status === "no-op") {
    state.status = resolution.direction === "up" ? "已经是同级书签第一项" : "已经是同级书签最后一项";
    return;
  }
  if (resolution.intent.type !== "reorder-bookmark") return;

  if (resolution.status === "apply-local") {
    const moved = reorderBookmarkNodes(
      state.bookmarks,
      resolution.intent.sourceBookmarkId,
      resolution.intent.targetBookmarkId,
      resolution.intent.placement
    );
    state.status = moved ? "已调整排序（预览）" : "当前原型仅支持同一文件夹内排序";
    return;
  }

  createBackupSnapshot(state, "调整书签顺序");
  const settlement = await submitNativeBookmarkMutation(state, resolution.intent);
  if (settlement.outcome === "failed") {
    state.status = `调整书签顺序失败：${settlement.error}`;
  } else {
    state.status = settlement.outcome === "moved" ? "已调整原生书签顺序" : "书签顺序未变化";
  }
}

function bookmarkReorderView(state: State) {
  return state.category === "all"
    ? { type: "all-bookmarks" as const }
    : { type: "category-folder" as const, folderId: state.category };
}

async function submitNativeBookmarkMutation(state: State, intent: BookmarkMutationIntent) {
  let response: RuntimeResponse<NativeBookmarkMutationResponse>;
  if (intent.type === "move-bookmark") {
    if (intent.destination.type === "all-bookmarks") {
      throw new Error("全部书签视图不能作为移动目标");
    }
    response = await sendMessage<NativeBookmarkMutationResponse>({
      type: "tabfolio:move-bookmark-to-category",
      bookmarkId: intent.bookmarkId,
      categoryId: intent.destination.folderId
    });
  } else {
    if (intent.scope.type === "all-bookmarks") {
      throw new Error("全部书签视图没有原生同级顺序");
    }
    response = await sendMessage<NativeBookmarkMutationResponse>({
      type: "tabfolio:reorder-bookmark",
      sourceBookmarkId: intent.sourceBookmarkId,
      targetBookmarkId: intent.targetBookmarkId,
      placement: intent.placement,
      scopeFolderId: intent.scope.folderId
    });
  }

  const settlement = settleBookmarkTransportResponse(response);
  if (settlement.status === "refresh-required") {
    await refreshNativeBookmarkTree(state);
    throw new Error(settlement.error);
  }
  installNativeBookmarkProjection(state, settlement.tree);
  return settlement;
}

function bookmarkInteractionRejectionMessage(
  code: Extract<BookmarkInteractionResolution, { status: "rejected" }>["code"]
) {
  return code === "all-bookmarks-not-destination"
    ? "全部书签视图不能作为移动目标"
    : "全部书签视图没有原生同级顺序";
}

async function refreshNativeBookmarkTree(state: State) {
  const response = await sendMessage<PlatformTreeProjection>({ type: "tabfolio:get-bookmark-tree" });
  if (response.ok) installNativeBookmarkProjection(state, response.data);
}

function installNativeBookmarkProjection(state: State, projection: PlatformTreeProjection) {
  state.nativeCategoryModel = buildNativeCategoryModel(projection);
  state.bookmarks = projection.roots.map(toLegacyWorkspaceBookmarkNode);
  state.source = "native";
}

function runtimeDataOrThrow<T>(state: State, response: RuntimeResponse<T>): T {
  if (response.ok) return response.data;
  if (response.tree) installNativeBookmarkProjection(state, response.tree);
  throw new Error(response.error);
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
function reorderBookmarkNodes(nodes: BookmarkNode[], sourceId: string, targetId: string, placement?: "before" | "after"): boolean {
  if (sourceId === targetId) return false;

  for (const node of nodes) {
    const children = node.children;
    if (!children) continue;

    const sourceIndex = children.findIndex((child) => child.id === sourceId);
    const targetIndex = children.findIndex((child) => child.id === targetId);
    if (sourceIndex >= 0 && targetIndex >= 0) {
      const resolvedPlacement = placement ?? (sourceIndex < targetIndex ? "after" : "before");
      const [moved] = children.splice(sourceIndex, 1);
      const nextTargetIndex = children.findIndex((child) => child.id === targetId);
      if (nextTargetIndex < 0) return false;

      children.splice(resolvedPlacement === "after" ? nextTargetIndex + 1 : nextTargetIndex, 0, moved);
      return true;
    }

    if (reorderBookmarkNodes(children, sourceId, targetId, placement)) return true;
  }

  return false;
}
function restoreSearchFocus(host: HTMLElement, selectionStart: number, selectionEnd: number) {
  const input = host.querySelector<HTMLInputElement>('input[name="tabfolio-search"]');
  if (!input) return;

  input.focus({ preventScroll: true });
  input.setSelectionRange(selectionStart, selectionEnd);
}

async function handleAction(action: string, host: HTMLElement, state: State, source?: HTMLElement) {
  if (action === "restore") {
    if (state.suppressMiniChipClick) {
      state.suppressMiniChipClick = false;
      return;
    }

    host.dataset.visible = "true";
    delete host.dataset.minimized;
    state.windowLayout = normalizeWindowLayout(state.windowLayout);
    applyWindowLayout(host, state.windowLayout);
    void saveWindowLayout(state.windowLayout).catch(() => undefined);
    return;
  }

  if (action === "minimize") {
    host.dataset.visible = "true";
    host.dataset.minimized = "true";
    state.windowLayout = normalizeMinimizedWindowLayoutForHost(host, state.windowLayout);
    applyWindowLayout(host, state.windowLayout);
    void saveWindowLayout(state.windowLayout).catch(() => undefined);
    return;
  }

  if (action === "close") {
    closeFloatingWindow(host, state);
    return;
  }


  switch (action) {
    case "import":
    case "export":
    case "ai-search":
    case "ai":
    case "settings": {
      const nextTool = state.activeTool === action ? "none" : action as ToolPanel;
      if (state.activeTool === "ai-search" && nextTool !== "ai-search") resetAISearchTransient(state);
      state.activeTool = nextTool;
      state.activeToolAction = undefined;
      state.status = getToolStatus(state, state.activeTool);
      break;
    }
    case "toggle-locale":
      state.locale = state.locale === "zh-CN" ? "en" : "zh-CN";
      state.status = tr(state, "languageSwitched");
      await saveLocale(state.locale);
      break;
    case "tool-close":
      if (state.activeTool === "ai-search") resetAISearchTransient(state);
      state.activeTool = "none";
      state.activeToolAction = undefined;
      state.status = "Tool panel collapsed";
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
    case "bookmark-delete":
      try {
        await deleteBookmarkFromControl(state, source);
      } catch (error) {
        state.status = `删除书签失败：${formatError(error)}`;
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
    case "ai-search-run":
      state.activeToolAction = "ai-search-run";
      await runAISearchFromPanel(host, state, false);
      break;
    case "ai-search-followup":
      state.activeToolAction = "ai-search-followup";
      await runAISearchFromPanel(host, state, true);
      break;
    case "ai-search-open":
      openAISearchCandidate(state, source);
      break;
    case "ai-search-open-first":
      openAISearchFirstCandidate(state);
      break;
    case "ai-search-save-suggestion":
      state.activeToolAction = "ai-search-save-suggestion";
      await saveAISearchWebSuggestion(host, state, source);
      break;
    case "ai-search-clear":
      resetAISearchTransient(state);
      state.status = tr(state, "aiSearchCleared");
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
        state.status = state.aiSettings.model ? `已保存 AI 设置：${state.aiSettings.model}` : "已保存 AI 设置，模型未填写时会使用本地规则";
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

  render(host, state);
}

function getToolStatus(state: State, tool: ToolPanel) {
  const messages: Record<ToolPanel, string> = {
    none: tr(state, "toolStatusNone"),
    import: tr(state, "toolStatusImport"),
    export: tr(state, "toolStatusExport"),
    "ai-search": tr(state, "toolStatusAISearch"),
    ai: tr(state, "toolStatusAIOrganize"),
    settings: tr(state, "toolStatusSettings")
  };
  return messages[tool];
}

async function saveCurrentPage(state: State) {
  if (!state.currentUrl) {
    state.status = "当前页面没有可保存 URL";
    return;
  }

  if (state.source === "native") {
    const result = await saveNativeCurrentPage(state);
    applyNativeBookmarkCommandResult(state, result, true);
    state.status = result.status === "duplicate"
      ? "当前页面已在浏览器书签中，未重复保存"
      : `已保存当前页到 ${getCategoryLabel(result.categoryId)}`;
    return;
  }

  const existing = flatten(state.bookmarks).find((item) => item.url === state.currentUrl);
  if (existing) {
    state.category = resolveItemCategory(state.categoryOverrides[existing.id] ?? detectCategory(existing));
    state.status = "当前页面已在书签中，已定位到建议分类";
    return;
  }

  const bookmark: BookmarkNode = {
    id: createBookmarkId("current", state.currentUrl, 0),
    title: state.currentTitle || domainLabel(state.currentUrl),
    url: state.currentUrl
  };
  appendToFolder(state, "tabfolio-saved", "TabFolio 保存的页面", [bookmark]);
  const categoryId = resolveItemCategory(detectCategory({ ...bookmark, path: ["TabFolio 保存的页面", bookmark.title], isFolder: false }));
  state.categoryOverrides[bookmark.id] = categoryId;
  await saveCategoryOverrides(state);
  state.category = categoryId;
  state.status = `已保存当前页面到 ${getCategoryLabel(categoryId)}（预览）`;
}

async function moveBookmarkToCategory(state: State, bookmarkId: string, categoryId: CategoryId, options: { backup?: boolean } = {}) {
  const title = findBookmarkTitle(state.bookmarks, bookmarkId) ?? "选中书签";
  const resolution = resolveBookmarkInteraction({
    source: state.source === "native" && !isSyntheticBookmarkId(bookmarkId) ? "native" : "local",
    view: bookmarkReorderView(state),
    action: {
      type: "move-to-category",
      bookmarkId,
      destination: { type: "category-folder", folderId: categoryId }
    }
  });

  if (resolution.status === "rejected") {
    state.status = bookmarkInteractionRejectionMessage(resolution.code);
    return;
  }
  if (resolution.status === "no-op" || resolution.intent.type !== "move-bookmark") return;

  if (resolution.status === "submit-native") {
    if (options.backup !== false) createBackupSnapshot(state, `移动书签：${title}`);
    const settlement = await submitNativeBookmarkMutation(state, resolution.intent);
    if (settlement.outcome === "failed") {
      state.status = `移动「${title}」失败：${settlement.error}`;
      throw new Error(settlement.error);
    } else {
      state.status = settlement.outcome === "no-op"
        ? `「${title}」已经在 ${getCategoryLabel(categoryId)}`
        : `已将「${title}」移动到 ${getCategoryLabel(categoryId)}`;
    }
    return;
  }

  state.categoryOverrides[bookmarkId] = categoryId;
  await saveCategoryOverrides(state);
  state.status = `已将「${title}」移动到 ${getCategoryLabel(categoryId)}`;
}

async function saveNativeCurrentPage(state: State) {
  const response = await sendMessage<NativeBookmarkCommandResponse>({
    type: "tabfolio:save-bookmark-to-category",
    categoryId: state.category,
    title: state.currentTitle || domainLabel(state.currentUrl),
    url: state.currentUrl
  });
  return runtimeDataOrThrow(state, response);
}

function applyNativeBookmarkCommandResult(state: State, result: NativeBookmarkCommandResponse, activateCategory: boolean) {
  installNativeBookmarkProjection(state, result.tree);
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
  if (state.source === "native") createBackupSnapshot(state, `删除书签：${title}`);
  const result = await deleteBookmarkIds(state, [bookmarkId]);
  state.status = result.removedCount > 0
    ? `已删除「${title}」${result.failed.length ? `，${result.failed.length} 条浏览器书签删除失败` : ""}`
    : `未能删除「${title}」${result.failed.length ? `：${result.failed[0]?.error ?? "浏览器书签删除失败"}` : ""}`;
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

  if (state.source === "native") createBackupSnapshot(state, `批量移动 ${items.length} 项到 ${getCategoryLabel(categoryId)}`);

  const failed: Array<{ id: string; error: string }> = [];
  for (const item of items) {
    try {
      await moveBookmarkToCategory(state, item.id, categoryId, { backup: false });
      state.selectedBookmarkIds.delete(item.id);
    } catch (error) {
      failed.push({ id: item.id, error: formatError(error) });
    }
  }

  state.status = failed.length > 0
    ? `已移动 ${items.length - failed.length} 项到 ${getCategoryLabel(categoryId)}，${failed.length} 项失败`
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

  if (state.source === "native") createBackupSnapshot(state, `批量删除 ${items.length} 项`);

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
  const nativeIds = uniqueIds.filter((id) => shouldDeleteFromNativeBookmarks(state, id));
  const nativeResult = await deleteNativeBookmarks(state, nativeIds);
  const failedIds = new Set(nativeResult.failed.map((item) => item.id));
  const removableIds = uniqueIds.filter((id) => !failedIds.has(id));
  const removedCount = removeBookmarkNodes(state.bookmarks, removableIds);

  removableIds.forEach((id) => delete state.categoryOverrides[id]);
  await saveCategoryOverrides(state);
  if (nativeResult.tree) installNativeBookmarkProjection(state, nativeResult.tree);

  return {
    removedCount,
    failed: nativeResult.failed
  };
}

async function deleteNativeBookmarks(state: State, bookmarkIds: string[]): Promise<RemoveBookmarksResult> {
  if (bookmarkIds.length === 0) return { removedIds: [], failed: [] };

  const response = await sendMessage<RemoveBookmarksResult>({ type: "tabfolio:remove-bookmarks", ids: bookmarkIds });
  return runtimeDataOrThrow(state, response);
}

function shouldDeleteFromNativeBookmarks(state: State, bookmarkId: string) {
  return state.source === "native" && !isSyntheticBookmarkId(bookmarkId);
}

function isSyntheticBookmarkId(bookmarkId: string) {
  return /^(current|import)-/.test(bookmarkId);
}

function removeBookmarkNodes(nodes: BookmarkNode[], bookmarkIds: string[]) {
  const idSet = new Set(bookmarkIds);
  let removed = 0;

  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const node = nodes[index];
    if (idSet.has(node.id)) {
      nodes.splice(index, 1);
      removed += 1;
      continue;
    }

    if (node.children) removed += removeBookmarkNodes(node.children, bookmarkIds);
  }

  return removed;
}

async function readImportFile(host: HTMLElement, state: State, input: HTMLInputElement) {
  const file = input.files?.[0];
  if (!file) return;

  try {
    state.importText = await file.text();
    state.importPreview = undefined;
    state.importProgress = undefined;
    previewImport(state);
    state.status = "\u5df2\u8bfb\u53d6\u5bfc\u5165\u6587\u4ef6\uff1a" + file.name;
  } catch (error) {
    state.status = "\u8bfb\u53d6\u5bfc\u5165\u6587\u4ef6\u5931\u8d25\uff1a" + formatError(error);
  } finally {
    input.value = "";
    render(host, state);
  }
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

  if (state.source !== "native") {
    const imported = writableItems.map((item) => ({ id: item.previewId, title: item.title, url: item.url }));
    appendToFolder(state, "tabfolio-imports", "TabFolio 导入", imported);
    writableItems.forEach((item) => {
      state.categoryOverrides[item.previewId] = item.categoryId;
    });
    await saveCategoryOverrides(state);
    state.importProgress = createImportProgress(false, preview.items.length, preview.items.length, writableItems.length, preview.items.length - writableItems.length, 0, "已加入当前预览数据");
    state.category = "all";
    state.status = `已加入 ${writableItems.length} 条导入书签到当前预览，跳过 ${preview.items.length - writableItems.length} 条重复 URL`;
    return;
  }

  createBackupSnapshot(state, `导入写入 ${writableItems.length} 项`);
  state.importProgress = createImportProgress(true, 0, writableItems.length, 0, preview.items.length - writableItems.length, 0, "正在写入浏览器书签");
  render(host, state);

  const response = await sendMessage<NativeImportApplyResponse>({
    type: "tabfolio:apply-import-preview",
    items: writableItems.map((item) => ({
      previewId: item.previewId,
      title: item.title,
      url: item.url,
      categoryId: item.categoryId
    }))
  });
  const result = runtimeDataOrThrow(state, response);

  installNativeBookmarkProjection(state, result.tree);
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
function resetAISearchTransient(state: State) {
  state.aiSearch = {
    query: "",
    followUpQuery: "",
    loading: false,
    result: undefined,
    saveCategoryIds: {}
  };
}

async function runAISearchFromPanel(host: HTMLElement, state: State, followUp: boolean) {
  const query = (followUp ? state.aiSearch.followUpQuery : state.aiSearch.query).trim();
  const previousSession = followUp ? state.aiSearch.result?.session : undefined;
  const bookmarks = buildAISearchBookmarks(state);

  state.aiSearch.loading = true;
  state.status = followUp ? tr(state, "aiSearchStatusRefining") : tr(state, "aiSearchStatusRunning");
  render(host, state);

  try {
    if (!query) {
      state.aiSearch.result = runAISearchWorkflow({ query, bookmarks, activeCategoryId: state.category });
      state.status = tr(state, "aiSearchStatusNeedQuestion");
      return;
    }

    let aiResponse: unknown;
    let aiError: unknown;
    if (hasAIConfig(state.aiSettings)) {
      try {
        aiResponse = await requestAISearchResponse(query, bookmarks, state.aiSettings, previousSession, state.locale);
      } catch (error) {
        aiError = error;
      }
    } else {
      aiError = new Error(tr(state, "aiSearchSettingsIncomplete"));
    }

    const result = runAISearchWorkflow({
      query,
      bookmarks,
      activeCategoryId: state.category,
      previousSession,
      preferAI: true,
      aiResponse,
      aiError
    });
    state.aiSearch.result = result;
    if (!followUp) state.aiSearch.query = query;
    state.aiSearch.followUpQuery = "";
    seedAISearchSaveCategories(state, result);
    state.status = getAISearchResultStatus(state, result);
  } finally {
    state.aiSearch.loading = false;
  }
}

function buildAISearchBookmarks(state: State): AISearchBookmark[] {
  return getCategorizedBookmarkItems(state)
    .filter((item) => Boolean(item.url))
    .map((item, index) => ({
      id: item.id,
      title: item.title || domainLabel(item.url ?? ""),
      url: item.url ?? "",
      domain: domainLabel(item.url ?? ""),
      categoryId: item.categoryId,
      categoryLabel: getCategoryLabel(item.categoryId),
      path: item.path,
      nativeOrder: index
    }));
}

async function requestAISearchResponse(
  query: string,
  bookmarks: AISearchBookmark[],
  settings: AISettings,
  previousSession: AISearchResult["session"] | undefined,
  locale: Locale
) {
  const endpoint = new URL("chat/completions", ensureTrailingSlash(settings.baseUrl.trim()));
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => {
    controller.abort(new Error(trByLocale(locale, "aiSearchRequestTimeout", { seconds: Math.round(aiClassificationTimeoutMs / 1000) })));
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
        model: settings.model.trim(),
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: aiSearchSystemPrompt(locale)
          },
          {
            role: "user",
            content: JSON.stringify({
              task: "tabfolio-ai-search",
              mode: previousSession ? "refine_previous" : "search_all",
              query,
              session: buildAISearchSessionContext(previousSession),
              bookmarks: bookmarks.map((bookmark) => ({
                id: bookmark.id,
                title: bookmark.title,
                url: bookmark.url,
                domain: bookmark.domain,
                categoryId: bookmark.categoryId,
                category: bookmark.categoryLabel,
                path: bookmark.path,
                nativeOrder: bookmark.nativeOrder
              }))
            })
          }
        ]
      })
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) throw new Error(trByLocale(locale, "aiSearchNoContent"));
    return content;
  } catch (error) {
    if (controller.signal.aborted) throw new Error(trByLocale(locale, "aiSearchRequestTimeout", { seconds: Math.round(aiClassificationTimeoutMs / 1000) }));
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function aiSearchSystemPrompt(locale: Locale) {
  return [
    "You are TabFolio AI Search for browser bookmarks.",
    trByLocale(locale, "aiSearchPromptLanguage"),
    "Search only the bookmark metadata provided by the user message.",
    "Never invent bookmark ids. Bookmark Results must use an id from the provided bookmarks array.",
    "You may return Web Suggestions only when saved bookmarks are weak or absent.",
    "Web Suggestions are external pages and must be returned separately from Bookmark Results.",
    "Do not claim that Web Suggestions are saved or verified.",
    "Return strict JSON only. Do not return Markdown.",
    "Schema: {\"mode\":\"search_all|refine_previous\",\"answer\":\"short answer\",\"bookmarkResults\":[{\"bookmarkId\":\"id\",\"confidence\":0.0,\"reason\":\"why\"}],\"webSuggestions\":[{\"title\":\"title\",\"url\":\"https://...\",\"domain\":\"domain\",\"confidence\":0.0,\"reason\":\"why\"}]}",
    "Return at most 5 total candidates. Prefer saved Bookmark Results over Web Suggestions when confidence is comparable."
  ].join("\n");
}

function seedAISearchSaveCategories(state: State, result: AISearchResult) {
  for (const candidate of result.candidates) {
    if (candidate.kind !== "web") continue;
    if (!state.aiSearch.saveCategoryIds[candidate.id]) {
      state.aiSearch.saveCategoryIds[candidate.id] = getDefaultAISearchSaveCategoryId(state);
    }
  }
}

function getAISearchResultStatus(state: State, result: AISearchResult) {
  if (result.status === "empty") return tr(state, "aiSearchStatusEmpty");
  if (result.status === "no-match") return tr(state, "aiSearchStatusNoMatch");
  if (result.status === "fallback") return tr(state, "aiSearchStatusFallback", { count: result.candidates.length });
  if (result.status === "ai") return tr(state, "aiSearchStatusAI", { count: result.candidates.length });
  return tr(state, "aiSearchStatusLocal", { count: result.candidates.length });
}

function openAISearchFirstCandidate(state: State) {
  const candidate = state.aiSearch.result?.candidates[0];
  if (!candidate) {
    state.status = tr(state, "aiSearchNoCandidateToOpen");
    return;
  }
  window.open(candidate.url, "_blank", "noopener,noreferrer");
  state.status = tr(state, "aiSearchOpened", { title: candidate.title });
}

function openAISearchCandidate(state: State, source?: HTMLElement) {
  const candidate = findAISearchCandidate(state, source);
  if (!candidate) {
    state.status = tr(state, "aiSearchCandidateMissing");
    return;
  }
  window.open(candidate.url, "_blank", "noopener,noreferrer");
  state.status = tr(state, "aiSearchOpened", { title: candidate.title });
}

async function saveAISearchWebSuggestion(host: HTMLElement, state: State, source?: HTMLElement) {
  const candidate = findAISearchCandidate(state, source);
  if (!candidate || candidate.kind !== "web") {
    state.status = tr(state, "aiSearchSelectSuggestion");
    return;
  }

  const categoryId = getAISearchSaveCategoryId(state, candidate.id);
  state.aiSearch.savingCandidateId = candidate.id;
  render(host, state);
  try {
    if (state.source === "native") {
      createBackupSnapshot(state, `Save AI Web Suggestion: ${candidate.title}`);
      const response = await sendMessage<NativeBookmarkCommandResponse>({
        type: "tabfolio:save-bookmark-to-category",
        categoryId,
        title: candidate.title,
        url: candidate.url
      });
      const result = runtimeDataOrThrow(state, response);
      applyNativeBookmarkCommandResult(state, result, true);
      state.status = result.status === "duplicate"
        ? tr(state, "aiSearchDuplicateSaved", { category: getCategoryLabel(result.categoryId) })
        : tr(state, "aiSearchSavedTo", { category: getCategoryLabel(result.categoryId) });
      return;
    }

    await saveMockAISearchWebSuggestion(state, candidate, categoryId);
  } finally {
    state.aiSearch.savingCandidateId = undefined;
  }
}

async function saveMockAISearchWebSuggestion(state: State, candidate: Extract<AISearchCandidate, { kind: "web" }>, categoryId: CategoryId) {
  const existing = getCategorizedBookmarkItems(state).find((item) => normalizeBookmarkUrlKey(item.url) === normalizeBookmarkUrlKey(candidate.url));
  if (existing) {
    state.category = existing.categoryId;
    state.status = tr(state, "aiSearchDuplicateSaved", { category: getCategoryLabel(existing.categoryId) });
    return;
  }

  const bookmark: BookmarkNode = {
    id: createBookmarkId("ai-search", candidate.url, Date.now()),
    title: candidate.title,
    url: candidate.url
  };
  appendToFolder(state, "tabfolio-ai-search", "TabFolio AI Search", [bookmark]);
  state.categoryOverrides[bookmark.id] = categoryId;
  await saveCategoryOverrides(state);
  state.category = categoryId;
  state.status = tr(state, "aiSearchSavedTo", { category: getCategoryLabel(categoryId) });
}

function findAISearchCandidate(state: State, source?: HTMLElement) {
  const candidateId = source?.dataset.tabfolioAiSearchCandidateId ?? source?.closest<HTMLElement>("[data-tabfolio-ai-search-candidate-id]")?.dataset.tabfolioAiSearchCandidateId;
  if (!candidateId) return undefined;
  return state.aiSearch.result?.candidates.find((candidate) => candidate.id === candidateId);
}

function getAISearchSaveCategoryId(state: State, candidateId: string) {
  const selected = state.aiSearch.saveCategoryIds[candidateId];
  return isMovableCategory(selected ?? "") ? selected : getDefaultAISearchSaveCategoryId(state);
}

function getDefaultAISearchSaveCategoryId(state: State) {
  return isMovableCategory(state.category) ? state.category : getFallbackCategoryId();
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
  return Boolean(settings.enabled && settings.baseUrl.trim() && settings.apiKey.trim() && settings.model.trim());
}

function normalizeAISettings(value: unknown): AISettings {
  const candidate = isRecord(value) ? value : {};
  const baseUrl = typeof candidate.baseUrl === "string" ? candidate.baseUrl.trim() : "";
  const apiKey = typeof candidate.apiKey === "string" ? candidate.apiKey.trim() : "";
  const rawModel = typeof candidate.model === "string" ? candidate.model.trim() : "";
  const model = rawModel === "mimo" && !baseUrl && !apiKey ? "" : rawModel;

  return {
    enabled: typeof candidate.enabled === "boolean" ? candidate.enabled : false,
    baseUrl,
    apiKey,
    model
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

async function loadLocale(): Promise<Locale> {
  const stored = await readFromExtensionStorage(localeStorageKey);
  if (stored !== undefined) return normalizeLocale(stored);

  try {
    const raw = localStorage.getItem(localeStorageKey);
    return normalizeLocale(raw);
  } catch {
    return "zh-CN";
  }
}

async function saveLocale(locale: Locale): Promise<Locale> {
  const normalized = normalizeLocale(locale);
  if (hasExtensionStorage()) {
    await new Promise<void>((resolve, reject) => {
      chrome.storage.local.set({ [localeStorageKey]: normalized }, () => {
        const error = chrome.runtime?.lastError;
        if (error) reject(new Error(error.message));
        else resolve();
      });
    });
  }

  localStorage.setItem(localeStorageKey, normalized);
  return normalized;
}

function normalizeLocale(value: unknown): Locale {
  return value === "en" ? "en" : "zh-CN";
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
        if (error) reject(new Error(error.message));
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
        if (error) reject(new Error(error.message));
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
  const normalized: WindowLayout = { x, y, width, height };
  const miniX = readFiniteNumber(candidate.miniX, Number.NaN);
  const miniY = readFiniteNumber(candidate.miniY, Number.NaN);

  if (Number.isFinite(miniX) && Number.isFinite(miniY)) {
    normalized.miniX = miniX;
    normalized.miniY = miniY;
  }

  return normalized;
}

function normalizeWindowLayoutForHost(host: HTMLElement, value: unknown): WindowLayout {
  const normalized = normalizeWindowLayout(value);
  if (host.dataset.minimized !== "true") return normalized;

  return clampLayoutToMiniChip(host, normalized, getStoredMiniPosition(normalized) ?? { x: normalized.x, y: normalized.y });
}

function normalizeMinimizedWindowLayoutForHost(host: HTMLElement, value: unknown): WindowLayout {
  const normalized = normalizeWindowLayout(value);
  const miniPosition = getStoredMiniPosition(normalized) ?? deriveMiniPositionFromWindow(host, normalized);
  return clampLayoutToMiniChip(host, normalized, miniPosition);
}

function moveMinimizedWindowLayout(layout: WindowLayout, deltaX: number, deltaY: number): WindowLayout {
  const startMiniPosition = getStoredMiniPosition(layout);
  const startX = startMiniPosition?.x ?? layout.x;
  const startY = startMiniPosition?.y ?? layout.y;

  return {
    ...layout,
    miniX: startX + deltaX,
    miniY: startY + deltaY
  };
}

function getStoredMiniPosition(layout: WindowLayout): WindowPosition | undefined {
  return Number.isFinite(layout.miniX) && Number.isFinite(layout.miniY)
    ? { x: layout.miniX as number, y: layout.miniY as number }
    : undefined;
}

function deriveMiniPositionFromWindow(host: HTMLElement, layout: WindowLayout): WindowPosition {
  const viewport = getViewportSize();
  const margin = viewport.width <= 760 ? 8 : 12;
  const edgeTolerance = 2;
  const rightGap = viewport.width - (layout.x + layout.width);
  const bottomGap = viewport.height - (layout.y + layout.height);
  const miniSize = getMiniChipSize(host);

  return {
    x: rightGap <= margin + edgeTolerance ? viewport.width - miniSize.width - margin : layout.x,
    y: bottomGap <= margin + edgeTolerance ? viewport.height - miniSize.height - margin : layout.y
  };
}

function clampLayoutToMiniChip(host: HTMLElement, layout: WindowLayout, position: WindowPosition): WindowLayout {
  const viewport = getViewportSize();
  const margin = viewport.width <= 760 ? 8 : 12;
  const miniSize = getMiniChipSize(host);
  const maxX = Math.max(margin, viewport.width - miniSize.width - margin);
  const maxY = Math.max(margin, viewport.height - miniSize.height - margin);

  return {
    ...layout,
    miniX: clampNumber(position.x, margin, maxX),
    miniY: clampNumber(position.y, margin, maxY)
  };
}

function getMiniChipSize(host: HTMLElement) {
  const chip = host.querySelector<HTMLElement>(".tabfolio-mini-chip");
  const chipRect = chip?.getBoundingClientRect();
  return {
    width: Math.max(120, chipRect?.width && chipRect.width > 0 ? chipRect.width : 132),
    height: Math.max(42, chipRect?.height && chipRect.height > 0 ? chipRect.height : 42)
  };
}

function applyWindowLayout(host: HTMLElement, layout: WindowLayout) {
  const position = host.dataset.minimized === "true"
    ? getStoredMiniPosition(layout) ?? { x: layout.x, y: layout.y }
    : { x: layout.x, y: layout.y };

  host.style.left = `${Math.round(position.x)}px`;
  host.style.top = `${Math.round(position.y)}px`;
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
        if (error) reject(new Error(error.message));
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

  if (state.source === "native") {
    const result = await createNativeCategory(state, label);
    state.customCategoryName = "";
    state.category = result.categoryId;
    state.status = result.status === "reused" ? `分类已存在，已切换到：${label}` : `已创建原生分类：${label}`;
    return;
  }

  if (hasCategoryLabel(label)) {
    state.status = `分类已存在：${label}`;
    return;
  }

  if (state.customCategories.length >= 40) {
    state.status = "分类最多 40 个";
    return;
  }

  const category: CategoryDefinition = {
    id: createCustomCategoryId(label, state.customCategories),
    label,
    icon: "archive",
    accent: getCustomCategoryAccent(state.customCategories.filter((item) => item.custom).length),
    custom: true
  };

  await replaceEditableCategories(state, [...state.customCategories, category]);
  state.customCategoryName = "";
  state.category = category.id;
  state.status = `已创建分类：${label}`;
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
    source: state.source === "native" ? "native" : "local",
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

  if (interaction.status === "submit-native") {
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
    return;
  }

  await replaceEditableCategories(
    state,
    state.customCategories.map((item) => (
      item.id === interaction.categoryId ? { ...item, label: interaction.label } : item
    ))
  );
  state.status = `已更新分类：${interaction.label}`;
}

async function createNativeCategory(state: State, label: string) {
  const response = await sendMessage<NativeCategoryCommandResponse>({ type: "tabfolio:create-category-folder", title: label });
  const result = runtimeDataOrThrow(state, response);
  applyNativeCategoryCommandResult(state, result);
  return result;
}

async function renameNativeCategory(state: State, folderId: string, label: string) {
  const response = await sendMessage<NativeCategoryCommandResponse>({
    type: "tabfolio:rename-category-folder",
    folderId,
    title: label
  });
  const result = runtimeDataOrThrow(state, response);
  applyNativeCategoryCommandResult(state, result);
  return result;
}

function applyNativeCategoryCommandResult(state: State, result: NativeCategoryCommandResponse) {
  installNativeBookmarkProjection(state, result.tree);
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

  if (state.source === "native" && category.native) {
    const confirmed = window.confirm(`删除分类「${category.label}」？非空分类会先把内容转移到“未分类”。`);
    if (!confirmed) {
      state.status = "已取消删除分类";
      return;
    }

    createBackupSnapshot(state, `删除分类：${category.label}`);
    const result = await deleteNativeCategory(state, category.folderId ?? category.id);
    installNativeBookmarkProjection(state, result.tree);
    if (result.categoryId) state.category = result.categoryId;
    if (result.status === "partial") {
      state.status = `部分转移失败，未删除「${category.label}」：${result.failed.length} 项需要处理`;
    } else {
      state.status = result.movedIds.length > 0
        ? `已删除「${category.label}」，并转移 ${result.movedIds.length} 项到未分类`
        : `已删除空分类：${category.label}`;
    }
    return;
  }

  const nextCategories = state.customCategories.filter((item) => item.id !== categoryId);
  await replaceEditableCategories(state, nextCategories);
  cleanCategoryOverrides(state, categoryId);
  if (state.category === categoryId) state.category = getFallbackCategoryId();
  await saveCategoryOverrides(state);

  state.status = `已删除分类：${category.label}`;
}

async function deleteNativeCategory(state: State, folderId: string) {
  const response = await sendMessage<NativeDeleteCategoryCommandResponse>({
    type: "tabfolio:delete-category-folder",
    folderId
  });
  return runtimeDataOrThrow(state, response);
}
async function replaceEditableCategories(state: State, categories: CategoryDefinition[]) {
  const previousCategories = state.customCategories;
  const normalized = normalizeEditableCategories(categories);

  state.customCategories = normalized;
  syncCategoryDefinitions(normalized);

  try {
    state.customCategories = await saveCustomCategories(normalized);
    syncCategoryDefinitions(state.customCategories);
  } catch (error) {
    state.customCategories = previousCategories;
    syncCategoryDefinitions(previousCategories);
    throw error;
  }
}

function cleanCategoryOverrides(state: State, removedCategoryId: CategoryId) {
  const fallbackCategoryId = getFallbackCategoryId();
  Object.entries(state.categoryOverrides).forEach(([bookmarkId, categoryId]) => {
    if (categoryId !== removedCategoryId) return;
    if (isMovableCategory(fallbackCategoryId)) state.categoryOverrides[bookmarkId] = fallbackCategoryId;
    else delete state.categoryOverrides[bookmarkId];
  });
}

function normalizeCategoryLabel(value: string) {
  return value.trim().replace(/\s+/g, " ").slice(0, 24);
}

function hasCategoryLabel(label: string) {
  return categoryDefinitions.some((category) => category.label.toLowerCase() === label.toLowerCase());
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

async function saveCustomCategories(categories: CategoryDefinition[]): Promise<CategoryDefinition[]> {
  const normalized = normalizeEditableCategories(categories);

  if (hasExtensionStorage()) {
    await new Promise<void>((resolve, reject) => {
      chrome.storage.local.set({ [categorySettingsStorageKey]: normalized }, () => {
        const error = chrome.runtime.lastError;
        if (error) reject(new Error(error.message));
        else resolve();
      });
    });
    return normalized;
  }

  localStorage.setItem(categorySettingsStorageKey, JSON.stringify(normalized));
  return normalized;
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

  if (state.source !== "native") {
    state.status = "迁移预览需要连接浏览器原生书签树";
    return;
  }

  createBackupSnapshot(state, `迁移旧分类 ${preview.items.length} 项`);
  state.aiProgress = createAIProgress("all", "local-rule", preview.items.length, 1, true, "正在迁移旧分类数据", 0, 1, preview.items.length);
  render(host, state);
  const response = await sendMessage<NativeClassificationApplyResponse>({
    type: "tabfolio:apply-classification-preview",
    items: preview.items.map((item) => ({ bookmarkId: item.bookmarkId, categoryId: item.categoryId }))
  });
  const result = runtimeDataOrThrow(state, response);

  installNativeBookmarkProjection(state, result.tree);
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

  if (state.source !== "native") {
    validItems.forEach((item) => {
      state.categoryOverrides[item.bookmarkId] = item.categoryId;
    });
    await saveCategoryOverrides(state);
    state.status = `已应用 ${validItems.length} 条分类预览到当前预览数据`;
    return;
  }

  createBackupSnapshot(state, `应用分类预览 ${validItems.length} 项`);
  state.aiProgress = createAIProgress(preview.scope, "local-rule", validItems.length, 1, true, "正在写回浏览器书签", 0, 1, validItems.length);
  render(host, state);

  const response = await sendMessage<NativeClassificationApplyResponse>({
    type: "tabfolio:apply-classification-preview",
    items: validItems.map((item) => ({ bookmarkId: item.bookmarkId, categoryId: item.categoryId }))
  });
  const result = runtimeDataOrThrow(state, response);

  installNativeBookmarkProjection(state, result.tree);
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
        model: settings.model.trim(),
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

function ensureTrailingSlash(value: string) {
  return value.endsWith("/") ? value : `${value}/`;
}

function appendToFolder(state: State, folderId: string, folderTitle: string, items: BookmarkNode[]) {
  const rootChildren = getRootChildren(state.bookmarks);
  let folder = rootChildren.find((node) => node.id === folderId);
  if (!folder) {
    folder = { id: folderId, title: folderTitle, children: [] };
    rootChildren.push(folder);
  }
  folder.children ??= [];
  folder.children.push(...items);
}

function getRootChildren(nodes: BookmarkNode[]) {
  if (nodes.length === 0) {
    nodes.push({ id: "tabfolio-root", title: "TabFolio", children: [] });
  }

  const root = nodes[0];
  root.children ??= [];
  return root.children;
}

function parseImportedBookmarks(input: string): BookmarkNode[] {
  const imported = new Map<string, BookmarkNode>();
  let index = 0;

  const addBookmark = (rawUrl: string, rawTitle?: string) => {
    const url = normalizeImportUrl(decodeBasicEntities(rawUrl));
    if (!url || imported.has(url)) return;
    const title = stripHtml(decodeBasicEntities(rawTitle ?? "")).trim() || domainLabel(url);
    imported.set(url, { id: createBookmarkId("import", url, index), title, url });
    index += 1;
  };

  if (typeof DOMParser !== "undefined" && /<a[\s>]/i.test(input)) {
    const document = new DOMParser().parseFromString(input, "text/html");
    document.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((anchor) => {
      addBookmark(anchor.getAttribute("href") ?? "", anchor.textContent ?? "");
    });
  }

  const anchorPattern = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorPattern.exec(input))) {
    addBookmark(match[1] ?? match[2] ?? match[3] ?? "", match[4] ?? "");
  }

  const urlPattern = /https?:\/\/[^\s<>"']+/gi;
  for (const matchUrl of input.match(urlPattern) ?? []) {
    addBookmark(matchUrl);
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
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#039;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)));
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

async function hydrateFromExtension(host: HTMLElement, state: State) {
  const [treeResponse, pageResponse, settingsResponse, categoriesResponse, overridesResponse, layoutResponse, localeResponse] = await Promise.allSettled([
    sendMessage<PlatformTreeProjection>({ type: "tabfolio:get-bookmark-tree" }),
    sendMessage<{ title?: string; url?: string }>({ type: "tabfolio:get-current-page" }),
    loadAISettings(),
    loadCustomCategories(),
    loadStoredCategoryOverrides(),
    loadWindowLayout(),
    loadLocale()
  ]);

  if (treeResponse.status === "fulfilled" && treeResponse.value.ok) {
    installNativeBookmarkProjection(state, treeResponse.value.data);
  }

  if (pageResponse.status === "fulfilled" && pageResponse.value.ok) {
    state.currentTitle = pageResponse.value.data.title || state.currentTitle;
    state.currentUrl = pageResponse.value.data.url || state.currentUrl;
  }

  if (settingsResponse.status === "fulfilled" && settingsResponse.value) {
    state.aiSettings = settingsResponse.value;
  }

  if (localeResponse.status === "fulfilled") {
    state.locale = localeResponse.value;
  }

  if (categoriesResponse.status === "fulfilled") {
    state.customCategories = categoriesResponse.value;
    syncCategoryDefinitions(state.customCategories);
  }

  if (overridesResponse.status === "fulfilled" && overridesResponse.value !== undefined) {
    const legacyOverrides = normalizeCategoryOverrides(overridesResponse.value);
    if (state.source === "native") {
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

function captureScrollSnapshot(host: HTMLElement): ScrollSnapshot {
  const selectors = [
    ".tabfolio-main-scroll",
    ".tabfolio-bookmark-list",
    ".tabfolio-tool-panel",
    ".tabfolio-preview-list"
  ];

  return selectors.flatMap((selector) =>
    Array.from(host.querySelectorAll<HTMLElement>(selector)).map((element, index) => ({
      selector,
      index,
      top: element.scrollTop,
      left: element.scrollLeft
    }))
  );
}

function restoreScrollSnapshot(host: HTMLElement, snapshot: ScrollSnapshot) {
  for (const item of snapshot) {
    const element = host.querySelectorAll<HTMLElement>(item.selector).item(item.index);
    if (!element) continue;
    element.scrollTop = item.top;
    element.scrollLeft = item.left;
  }
}

function renderPreservingScroll(host: HTMLElement, state: State) {
  const snapshot = captureScrollSnapshot(host);
  render(host, state);
  restoreScrollSnapshot(host, snapshot);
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
  const selectableItems = filteredActiveItems;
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


          <button class="tabfolio-language-toggle" type="button" title="${escapeAttribute(tr(state, "languageToggleTitle"))}" aria-label="${escapeAttribute(tr(state, "languageToggleTitle"))}" data-tabfolio-action="toggle-locale">${escapeHtml(tr(state, "languageShort"))}</button>
          <button type="button" title="收起" aria-label="收起 TabFolio" data-tabfolio-action="minimize">${icon("minimize")}</button>
          <button type="button" title="关闭" aria-label="关闭 TabFolio" data-tabfolio-action="close">${icon("x")}</button>
        </div>
      </header>

      <div class="tabfolio-main-scroll">
        <div class="tabfolio-console-head">
        <div class="tabfolio-page-card">
          <span>${state.source === "native" ? "原生书签已连接" : "原型数据预览"}</span>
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

      ${migrationPreviewPanel(state)}

      <section class="tabfolio-workspace">
        <main class="tabfolio-list-panel">
          <div class="tabfolio-panel-title">
            <div>
              <h2>当前分类：${escapeHtml(activeCategory.label)}</h2>
              <span>${state.status}</span>
            </div>
            <span class="tabfolio-panel-meta">
              ${selectActiveBookmarksControl(selectableItems, state.selectedBookmarkIds)}
              <small>${activeItems.length} \u9879</small>
            </span>
          </div>
          ${bulkActionsBar(state)}
          <div class="tabfolio-bookmark-list" aria-label="${escapeAttribute(activeCategory.label)}">
            ${bookmarkList(
              visibleItems,
              state.query,
              state.category !== "all",
              state.selectedBookmarkIds,
              nativeCategoryModel.canonicalTree,
              state.source === "native" ? "native" : "local",
              state.category
            )}
          </div>
        </main>
      </section>

      </div>

      ${state.activeTool === "none" ? "" : toolPanel(state, filteredActiveItems, allItems)}

      <footer class="tabfolio-action-dock" aria-label="鏁寸悊鎿嶄綔">
        <span>${escapeHtml(tr(state, "footerHint"))}</span>
        <div>
          <button class="${state.activeTool === "import" ? "is-active" : ""}" type="button" data-tabfolio-action="import">${icon("upload")}${escapeHtml(tr(state, "dockImport"))}</button>
          <button class="${state.activeTool === "export" ? "is-active" : ""}" type="button" data-tabfolio-action="export">${icon("download")}${escapeHtml(tr(state, "dockExport"))}</button>
          <button class="${state.activeTool === "ai-search" ? "is-active" : ""}" type="button" data-tabfolio-action="ai-search">${icon("search")}${escapeHtml(tr(state, "dockAISearch"))}</button>
          <button class="${state.activeTool === "ai" ? "is-active" : ""}" type="button" data-tabfolio-action="ai">${icon("spark")}${escapeHtml(tr(state, "dockAIOrganize"))}</button>
          <button class="${state.activeTool === "settings" ? "is-active" : ""}" type="button" data-tabfolio-action="settings">${icon("settings")}${escapeHtml(tr(state, "dockSettings"))}</button>
        </div>
      </footer>
      ${resizeHandles()}
    </section>
    <button class="tabfolio-mini-chip" type="button" data-tabfolio-action="restore" data-tabfolio-mini-drag="true" aria-label="\u5c55\u5f00 TabFolio" title="\u70b9\u51fb\u5c55\u5f00\uff0c\u62d6\u62fd\u79fb\u52a8">${icon("archive")}<span>TabFolio</span></button>
  `;
  syncSelectActiveCheckbox(host, selectableItems, state.selectedBookmarkIds);
}

function resizeHandles() {
  return resizeHandleEdges
    .map((edge) => '<span class="tabfolio-resize-handle tabfolio-resize-handle-' + edge + '" data-tabfolio-resize-handle="true" data-tabfolio-resize-edge="' + edge + '" title="\u62d6\u62fd\u8fb9\u7f18\u8c03\u6574\u7a97\u53e3\u5927\u5c0f" aria-hidden="true"></span>')
    .join("");
}

function selectActiveBookmarksControl(items: BookmarkItem[], selectedBookmarkIds: Set<string>) {
  if (items.length === 0) return "";
  const selectedCount = items.filter((item) => selectedBookmarkIds.has(item.id)).length;
  const checked = selectedCount > 0 && selectedCount === items.length ? "checked" : "";
  return [
    '<label class="tabfolio-select-active" title="\u9009\u62e9\u5f53\u524d\u5206\u7c7b\u548c\u641c\u7d22\u7ed3\u679c\u4e2d\u7684\u5168\u90e8\u4e66\u7b7e">',
    '<input name="tabfolio-select-active" type="checkbox" ' + checked + ' aria-label="\u5168\u9009\u5f53\u524d\u8303\u56f4" />',
    '<span>\u5168\u9009</span>',
    '</label>'
  ].join("");
}

function syncSelectActiveCheckbox(host: HTMLElement, items: BookmarkItem[], selectedBookmarkIds: Set<string>) {
  const input = host.querySelector<HTMLInputElement>('input[name="tabfolio-select-active"]');
  if (!input || items.length === 0) return;
  const selectedCount = items.filter((item) => selectedBookmarkIds.has(item.id)).length;
  input.indeterminate = selectedCount > 0 && selectedCount < items.length;
}

function getSelectableBookmarkItems(state: State) {
  const allItems = getCategorizedBookmarkItems(state);
  return filterBookmarks(getItemsForCategory(allItems, state.category), state.query);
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
  if (state.activeTool === "ai-search") return aiSearchToolPanel(state);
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
        <label class="tabfolio-import-file">
          <input name="tabfolio-import-file" type="file" accept=".html,.htm,text/html" />
          <span>${icon("upload")}\u9009\u62e9 bookmarks.html \u6587\u4ef6</span>
        </label>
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
    <div class="tabfolio-classification-preview tabfolio-import-preview">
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
  const configured = hasAIConfig(state.aiSettings);
  return toolPanelShell(
    "AI 整理",
    configured ? `使用 ${state.aiSettings.model} 进行智能分析` : "未配置完整 API 时先用本地规则生成分类预览",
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
function aiSearchToolPanel(state: State) {
  const search = state.aiSearch;
  const result = search.result;
  const configured = hasAIConfig(state.aiSettings);
  const subtitle = configured
    ? tr(state, "aiSearchSubtitleConfigured", { model: state.aiSettings.model })
    : tr(state, "aiSearchSubtitleFallback");
  const firstCandidate = result?.candidates[0];

  return toolPanelShell(
    tr(state, "aiSearchTitle"),
    subtitle,
    `
      <div class="tabfolio-ai-search-form">
        <label class="tabfolio-field tabfolio-field-wide">
          <span>${escapeHtml(tr(state, "aiSearchQuestion"))}</span>
          <input name="tabfolio-ai-search-query" value="${escapeAttribute(search.query)}" placeholder="${escapeAttribute(tr(state, "aiSearchPlaceholder"))}" spellcheck="false" autocomplete="off" />
        </label>
        <div class="tabfolio-tool-actions tabfolio-ai-search-actions">
          <button class="${toolActionClass(state, "ai-search-run", "primary")}" type="button" data-tabfolio-action="ai-search-run" ${search.loading ? "disabled" : ""}>${escapeHtml(tr(state, "aiSearchButton"))}</button>
          ${firstCandidate ? `<button class="${toolActionClass(state, "ai-search-open-first", "secondary")}" type="button" data-tabfolio-action="ai-search-open-first">${escapeHtml(tr(state, "aiSearchOpenFirst"))}</button>` : ""}
          <button class="${toolActionClass(state, "ai-search-clear", "secondary")}" type="button" data-tabfolio-action="ai-search-clear">${escapeHtml(tr(state, "aiSearchClear"))}</button>
        </div>
      </div>
      <div class="tabfolio-tool-grid">
        <div class="tabfolio-tool-summary">
          <strong>${getCategorizedBookmarkItems(state).length}</strong>
          <span>${escapeHtml(tr(state, "aiSearchSavedBookmarks"))}</span>
          <small>${escapeHtml(tr(state, "aiSearchSavedBookmarksHint"))}</small>
        </div>
        <div class="tabfolio-tool-summary">
          <strong>${result?.candidates.length ?? 0}</strong>
          <span>${escapeHtml(tr(state, "aiSearchCandidates"))}</span>
          <small>${escapeHtml(tr(state, "aiSearchCandidatesHint"))}</small>
        </div>
        <div class="tabfolio-tool-summary">
          <strong>${configured ? "AI" : "Local"}</strong>
          <span>${escapeHtml(configured ? tr(state, "aiSearchConfigured") : tr(state, "aiSearchFallback"))}</span>
          <small>${configured ? escapeHtml(state.aiSettings.baseUrl) : escapeHtml(tr(state, "aiSearchNoConfig"))}</small>
        </div>
      </div>
      ${aiSearchResultPanel(state)}
    `
  );
}

function aiSearchResultPanel(state: State) {
  const search = state.aiSearch;
  const result = search.result;
  if (search.loading) {
    return `
      <div class="tabfolio-ai-search-state is-loading">
        <strong>${escapeHtml(tr(state, "aiSearchLoadingTitle"))}</strong>
        <span>${escapeHtml(tr(state, "aiSearchLoadingHint"))}</span>
      </div>
    `;
  }

  if (!result) {
    return `
      <div class="tabfolio-ai-search-state">
        <strong>${escapeHtml(tr(state, "aiSearchEmptyTitle"))}</strong>
        <span>${escapeHtml(tr(state, "aiSearchEmptyHint"))}</span>
      </div>
    `;
  }

  const bookmarkCandidates = result.candidates.filter((candidate) => candidate.kind === "bookmark");
  const webSuggestions = result.candidates.filter((candidate) => candidate.kind === "web");
  const fallback = result.fallbackReason
    ? `<div class="tabfolio-ai-search-notice">${escapeHtml(tr(state, "aiSearchFallbackNotice", { reason: result.fallbackReason }))}</div>`
    : "";
  const empty = result.candidates.length === 0
    ? `<div class="tabfolio-ai-search-state"><strong>${escapeHtml(tr(state, "aiSearchNoMatchTitle"))}</strong><span>${escapeHtml(localizeAISearchAnswer(state, result))}</span></div>`
    : "";
  const followUp = result.session
    ? `
      <div class="tabfolio-ai-search-followup">
        <label class="tabfolio-field tabfolio-field-wide">
          <span>${escapeHtml(tr(state, "aiSearchFollowUp"))}</span>
          <input name="tabfolio-ai-search-followup" value="${escapeAttribute(search.followUpQuery)}" placeholder="${escapeAttribute(tr(state, "aiSearchFollowUpPlaceholder"))}" spellcheck="false" autocomplete="off" />
        </label>
        <button class="${toolActionClass(state, "ai-search-followup", "secondary")}" type="button" data-tabfolio-action="ai-search-followup">${escapeHtml(tr(state, "aiSearchRefine"))}</button>
      </div>
    `
    : "";

  return `
    <div class="tabfolio-ai-search-results">
      <div class="tabfolio-ai-search-answer">
        <strong>${escapeHtml(getAISearchResultHeading(state, result))}</strong>
        <span>${escapeHtml(localizeAISearchAnswer(state, result))}</span>
      </div>
      ${fallback}
      ${empty}
      ${bookmarkCandidates.length ? aiSearchCandidateSection(tr(state, "aiSearchSavedBookmarks"), bookmarkCandidates, state) : ""}
      ${webSuggestions.length ? aiSearchCandidateSection(tr(state, "aiSearchWebSuggestions"), webSuggestions, state) : ""}
      ${followUp}
    </div>
  `;
}

function aiSearchCandidateSection(title: string, candidates: AISearchCandidate[], state: State) {
  return `
    <section class="tabfolio-ai-search-section">
      <h3>${escapeHtml(title)}</h3>
      <div class="tabfolio-ai-search-candidates">
        ${candidates.map((candidate) => aiSearchCandidateRow(candidate, state)).join("")}
      </div>
    </section>
  `;
}

function aiSearchCandidateRow(candidate: AISearchCandidate, state: State) {
  const meta = candidate.kind === "bookmark"
    ? `${candidate.categoryLabel} / ${candidate.domain}`
    : `${candidate.domain} / ${tr(state, "aiSearchMetaUnsaved")}`;
  const saveControls = candidate.kind === "web"
    ? `
      <label class="tabfolio-ai-search-save-target">
        <span>${escapeHtml(tr(state, "aiSearchSaveTo"))}</span>
        <select name="tabfolio-ai-search-save-category" data-tabfolio-ai-search-candidate-id="${escapeAttribute(candidate.id)}">
          ${categoryOptions(getAISearchSaveCategoryId(state, candidate.id))}
        </select>
      </label>
      <button class="${toolActionClass(state, "ai-search-save-suggestion", "secondary")}" type="button" data-tabfolio-action="ai-search-save-suggestion" data-tabfolio-ai-search-candidate-id="${escapeAttribute(candidate.id)}">${escapeHtml(state.aiSearch.savingCandidateId === candidate.id ? tr(state, "aiSearchSaving") : tr(state, "aiSearchSave"))}</button>
    `
    : "";

  return `
    <div class="tabfolio-ai-search-row" data-ai-kind="${candidate.kind}">
      ${faviconBadge({ id: candidate.id, title: candidate.title, url: candidate.url, path: [], isFolder: false, categoryId: candidate.kind === "bookmark" ? candidate.categoryId : getAISearchSaveCategoryId(state, candidate.id) })}
      <span class="tabfolio-ai-search-main">
        <strong title="${escapeAttribute(candidate.title)}">${escapeHtml(candidate.title)}</strong>
        <small>${escapeHtml(meta)}</small>
        <em>${escapeHtml(localizeAISearchReason(state, candidate.reason))}</em>
      </span>
      <span class="tabfolio-ai-search-score">${Math.round(candidate.confidence * 100)}%</span>
      <div class="tabfolio-ai-search-row-actions">
        ${saveControls}
        <button class="${toolActionClass(state, "ai-search-open", "primary")}" type="button" data-tabfolio-action="ai-search-open" data-tabfolio-ai-search-candidate-id="${escapeAttribute(candidate.id)}">${escapeHtml(tr(state, "aiSearchOpen"))}</button>
      </div>
    </div>
  `;
}


function getAISearchResultHeading(state: State, result: AISearchResult) {
  if (result.status === "ai") return tr(state, "aiSearchResultAI");
  if (result.status === "fallback") return tr(state, "aiSearchResultFallback");
  if (result.status === "local") return tr(state, "aiSearchResultLocal");
  return tr(state, "aiSearchResultGeneric");
}

function localizeAISearchAnswer(state: State, result: AISearchResult) {
  if (state.locale === "en") return result.answer;
  if (result.status === "ai") return result.candidates.length > 0 ? tr(state, "aiSearchAnswerAI") : tr(state, "aiSearchAnswerNoAI");
  if (result.status === "fallback") return result.candidates.length > 0 ? tr(state, "aiSearchAnswerFallbackFound") : tr(state, "aiSearchAnswerFallbackEmpty");
  if (result.status === "local") return result.candidates.length > 0 ? tr(state, "aiSearchAnswerLocalFound") : tr(state, "aiSearchAnswerLocalEmpty");
  if (result.status === "no-match") return tr(state, "aiSearchAnswerLocalEmpty");
  return result.answer;
}

function localizeAISearchReason(state: State, reason: string) {
  if (state.locale === "en") return reason;
  const reasonMap: Record<string, string> = {
    "Matched the saved bookmark title.": tr(state, "aiSearchReasonTitle"),
    "Matched the saved bookmark domain.": tr(state, "aiSearchReasonDomain"),
    "Matched the saved bookmark URL.": tr(state, "aiSearchReasonUrl"),
    "Matched the category or folder path.": tr(state, "aiSearchReasonCategory"),
    "Ranked higher because it is in the active category.": tr(state, "aiSearchReasonActiveCategory"),
    "Matched saved bookmark metadata.": tr(state, "aiSearchReasonMetadata"),
    "AI recommended this external page.": tr(state, "aiSearchReasonExternal"),
    "Kept from the previous results after excluding the earlier candidate.": tr(state, "aiSearchReasonPrevious")
  };
  return reasonMap[reason] ?? reason;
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
    "默认 OpenAI-compatible，模型按服务商配置填写",
    `
      <div class="tabfolio-tool-grid tabfolio-settings-grid">
        <div class="tabfolio-locale-field">
          <span>
            <strong>${escapeHtml(tr(state, "languageSettingLabel"))}</strong>
            <small>${escapeHtml(tr(state, "languageSettingHint"))}</small>
          </span>
          <button type="button" data-tabfolio-action="toggle-locale">${escapeHtml(tr(state, "languageButton"))}</button>
        </div>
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
          <input name="tabfolio-ai-model" value="${escapeAttribute(state.aiSettings.model)}" placeholder="请输入模型 ID" spellcheck="false" autocomplete="off" />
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
  installedTree: CanonicalTree,
  source: "native" | "local",
  categoryId: string
) {
  if (items.length === 0) {
    const emptyText = query ? "没有匹配的书签" : "这个分类暂时为空";
    return `<div class="tabfolio-empty">${escapeHtml(emptyText)}</div>`;
  }

  return items.map((item) => bookmarkRow(
    item,
    allowSorting,
    selectedBookmarkIds.has(item.id),
    allowSorting ? bookmarkOrderControls(item.id, source, categoryId, installedTree) : undefined
  )).join("");
}

function bookmarkRow(
  item: BookmarkItem,
  allowSorting: boolean,
  selected: boolean,
  orderControls?: { up: boolean; down: boolean }
) {
  const url = item.url ?? "";
  const domain = url ? domainLabel(url) : item.path.join(" / ");
  const selectedAttribute = selected ? 'data-selected="true"' : "";
  const checkedAttribute = selected ? "checked" : "";
  const sortControls = allowSorting
    ? `<div class="tabfolio-order-controls" role="group" aria-label="调整 ${escapeAttribute(item.title || "Untitled")} 的顺序">
        <button class="tabfolio-order-button" type="button" data-tabfolio-action="bookmark-reorder-up" data-tabfolio-bookmark-id="${escapeAttribute(item.id)}" title="上移书签" aria-label="上移 ${escapeAttribute(item.title || "Untitled")}" ${orderControls?.up ? "" : "disabled"}>${icon("chevron-up")}</button>
        <button class="tabfolio-order-button" type="button" data-tabfolio-action="bookmark-reorder-down" data-tabfolio-bookmark-id="${escapeAttribute(item.id)}" title="下移书签" aria-label="下移 ${escapeAttribute(item.title || "Untitled")}" ${orderControls?.down ? "" : "disabled"}>${icon("chevron-down")}</button>
        <button class="tabfolio-drag-handle" type="button" title="拖拽排序" aria-label="拖拽 ${escapeAttribute(item.title || "Untitled")} 排序">${icon("grip")}</button>
      </div>`
    : "";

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
      <div class="tabfolio-row-actions" aria-label="排序、移动到分类和删除">
        <label class="tabfolio-move-select">
          <span>移动到</span>
          <select name="tabfolio-move-category" data-tabfolio-bookmark-id="${escapeAttribute(item.id)}" aria-label="移动 ${escapeAttribute(item.title || "Untitled")} 到分类">
            ${categoryOptions(item.categoryId)}
          </select>
        </label>
        <button class="tabfolio-bookmark-delete" type="button" data-tabfolio-action="bookmark-delete" data-tabfolio-bookmark-id="${escapeAttribute(item.id)}" title="删除书签" aria-label="删除 ${escapeAttribute(item.title || "Untitled")}">${icon("trash")}</button>
        ${sortControls}
      </div>
    </div>
  `;
}

function bookmarkOrderControls(
  bookmarkId: string,
  source: "native" | "local",
  categoryId: string,
  installedTree: CanonicalTree
) {
  const canMove = (direction: "up" | "down") => {
    const resolution = resolveBookmarkInteraction({
      source,
      view: { type: "category-folder", folderId: categoryId },
      installedTree,
      action: { type: "direction", bookmarkId, direction }
    });
    return resolution.status === "submit-native" || resolution.status === "apply-local";
  };
  return { up: canMove("up"), down: canMove("down") };
}


function faviconBadge(item: BookmarkItem) {
  const initial = (domainLabel(item.url ?? item.title).replace(/^www\./, "").charAt(0) || "T").toUpperCase();
  return `<span class="tabfolio-favicon" style="--favicon-bg:${colorFromString(item.url || item.title)}">${escapeHtml(initial)}</span>`;
}

function getCategorizedBookmarkItems(state: State, model = getCurrentCategoryModel(state)): BookmarkItem[] {
  return model.items.map((item) => ({
    id: item.id,
    parentId: item.parentId,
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
  const sourceCategories = state.source === "native"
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
  if (!globalThis.chrome?.runtime?.sendMessage) {
    return Promise.resolve({ ok: false, error: "Extension runtime is unavailable" });
  }

  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response: RuntimeResponse<T> | undefined) => {
      const error = chrome.runtime.lastError;
      if (error) {
        resolve({ ok: false, error: error.message ?? "Unknown extension runtime error" });
        return;
      }
      resolve(response ?? { ok: false, error: "Empty extension response" });
    });
  });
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

    minimize: '<path d="M5 12h14"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>',
    dedupe: '<path d="M16 3h5v5"/><path d="M21 3l-7 7"/><path d="M8 21H3v-5"/><path d="M3 21l7-7"/><path d="M21 14a8 8 0 0 1-13.9 5"/><path d="M3 10a8 8 0 0 1 13.9-5"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
    "chevron-up": '<path d="m18 15-6-6-6 6"/>',
    "chevron-down": '<path d="m6 9 6 6 6-6"/>',
    settings: '<path d="M12 15.5A3.5 3.5 0 1 0 12 8a3.5 3.5 0 0 0 0 7.5z"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.65 1.65 0 0 0 15 19.4a1.65 1.65 0 0 0-1 .6 1.65 1.65 0 0 0-.4 1v.1a2 2 0 1 1-4 0V21a1.65 1.65 0 0 0-.4-1 1.65 1.65 0 0 0-1-.6 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-.6-1 1.65 1.65 0 0 0-1-.4H3a2 2 0 1 1 0-4h.1a1.65 1.65 0 0 0 1-.4 1.65 1.65 0 0 0 .6-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-.6 1.65 1.65 0 0 0 .4-1V3a2 2 0 1 1 4 0v.1a1.65 1.65 0 0 0 .4 1 1.65 1.65 0 0 0 1 .6 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9c.4.3.6.7.6 1.1V10a2 2 0 1 1 0 4h-.1c-.4 0-.8.2-1 .5z"/>',
    grip: '<circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/>'
  };
  return `<svg ${attrs}>${paths[name] ?? paths.globe}</svg>`;
}

export {};
