type RuntimeResponse<T> =
  | {
      ok: true;
      data: T;
    }
  | {
      ok: false;
      error: string;
    };

type BookmarkNode = {
  id: string;
  title: string;
  url?: string;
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

type CategoryId =
  | "all"
  | "unknown"
  | "dev"
  | "study"
  | "design"
  | "product"
  | "tools"
  | "docs"
  | "fun"
  | "recent";

type ScopeMode = "current" | "all";

type CategoryDefinition = {
  id: CategoryId;
  label: string;
  icon: string;
  accent: string;
};

type RecentClosedItem = {
  id: string;
  title: string;
  url: string;
};

type State = {
  category: CategoryId;
  query: string;
  scope: ScopeMode;
  source: "mock" | "native";
  status: string;
  currentTitle: string;
  currentUrl: string;
  bookmarks: BookmarkNode[];
  recentClosed: RecentClosedItem[];
  draggedBookmarkId?: string;
  dragTargetBookmarkId?: string;
};

declare global {
  interface Window {
    __TABFOLIO_FLOATING_TOGGLE__?: () => void;
  }
}

const rootId = "tabfolio-floating-root";

const categoryDefinitions: CategoryDefinition[] = [
  { id: "all", label: "全部", icon: "globe", accent: "#2f80ed" },
  { id: "unknown", label: "未知网站", icon: "help", accent: "#667085" },
  { id: "dev", label: "开发相关", icon: "code", accent: "#2563eb" },
  { id: "study", label: "学习资料", icon: "cap", accent: "#44725d" },
  { id: "design", label: "设计资源", icon: "palette", accent: "#c99021" },
  { id: "product", label: "产品运营", icon: "megaphone", accent: "#d9534f" },
  { id: "tools", label: "工具平台", icon: "wrench", accent: "#7c3aed" },
  { id: "docs", label: "文档社区", icon: "book", accent: "#0f766e" },
  { id: "fun", label: "娱乐休闲", icon: "smile", accent: "#ca8a04" },
  { id: "recent", label: "最近关闭", icon: "clock", accent: "#475467" }
];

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

const mockRecentClosed: RecentClosedItem[] = [
  {
    id: "gmail-auth",
    title: "[Bybit] Email authentication - leiwen200112...",
    url: "https://mail.google.com/"
  },
  {
    id: "zhihu-card",
    title: "驻私信 Bybit 虚拟卡 Mastercard 申请保...",
    url: "https://zhuanlan.zhihu.com/"
  }
];

const initialState: State = {
  category: "dev",
  query: "",
  scope: "current",
  source: "mock",
  status: "悬浮整理台已就绪",
  currentTitle: "",
  currentUrl: "",
  bookmarks: mockBookmarks,
  recentClosed: mockRecentClosed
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
    currentUrl: location.href
  };

  window.__TABFOLIO_FLOATING_TOGGLE__ = () => {
    host.dataset.visible = host.dataset.visible === "false" ? "true" : "false";
  };

  bindHost(host, state);
  void hydrateFromExtension(host, state);
}

function bindHost(host: HTMLElement, state: State) {
  render(host, state);

  host.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const action = target.closest<HTMLElement>("[data-tabfolio-action]")?.dataset.tabfolioAction;
    const category = target.closest<HTMLElement>("[data-tabfolio-category]")?.dataset.tabfolioCategory as
      | CategoryId
      | undefined;
    const scope = target.closest<HTMLElement>("[data-tabfolio-scope]")?.dataset.tabfolioScope as
      | ScopeMode
      | undefined;
    const openUrl = target.closest<HTMLElement>("[data-tabfolio-open-url]")?.dataset.tabfolioOpenUrl;

    if (action) {
      handleAction(action, host, state);
      return;
    }

    if (category) {
      state.category = category;
      state.status = `正在查看${getCategoryLabel(category)}`;
      render(host, state);
      return;
    }

    if (scope) {
      state.scope = scope;
      state.status = scope === "current" ? "已切换到当前窗口" : "已切换到全部窗口";
      render(host, state);
      return;
    }

    if (openUrl) {
      window.open(openUrl, "_blank", "noopener,noreferrer");
    }
  });

  host.addEventListener("input", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;

    if (target.name === "tabfolio-search") {
      const selectionStart = target.selectionStart ?? target.value.length;
      const selectionEnd = target.selectionEnd ?? target.value.length;
      state.query = target.value;
      render(host, state);
      restoreSearchFocus(host, selectionStart, selectionEnd);
    }
  });

  host.addEventListener("pointerdown", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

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
    if (!state.draggedBookmarkId) return;

    const target = document.elementFromPoint(event.clientX, event.clientY);
    if (!(target instanceof Element)) return;

    const row = target.closest<HTMLElement>("[data-tabfolio-bookmark-id]");
    const targetId = row?.dataset.tabfolioBookmarkId;
    if (!row || !targetId || targetId === state.draggedBookmarkId) return;

    clearDropTargets(host);
    row.dataset.dropTarget = "true";
    state.dragTargetBookmarkId = targetId;
  });

  document.addEventListener("pointerup", () => {
    const sourceId = state.draggedBookmarkId;
    const targetId = state.dragTargetBookmarkId;
    if (!sourceId) return;

    if (targetId && sourceId !== targetId) {
      const moved = reorderBookmarkNodes(state.bookmarks, sourceId, targetId);
      state.status = moved ? "已调整排序（预览）" : "当前原型仅支持同一文件夹内拖拽排序";
    }

    state.draggedBookmarkId = undefined;
    state.dragTargetBookmarkId = undefined;
    clearDropTargets(host);
    render(host, state);
  });
  host.addEventListener("dragstart", (event) => {
    const target = event.target;
    if (!(target instanceof Element) || !event.dataTransfer) return;

    const row = target.closest<HTMLElement>("[data-tabfolio-bookmark-id]");
    const bookmarkId = row?.dataset.tabfolioBookmarkId;
    if (!row || !bookmarkId) return;

    state.draggedBookmarkId = bookmarkId;
    row.dataset.dragging = "true";
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", bookmarkId);
  });

  host.addEventListener("dragover", (event) => {
    if (!state.draggedBookmarkId) return;

    const target = event.target;
    if (!(target instanceof Element)) return;

    const row = target.closest<HTMLElement>("[data-tabfolio-bookmark-id]");
    const targetId = row?.dataset.tabfolioBookmarkId;
    if (!row || !targetId || targetId === state.draggedBookmarkId) return;

    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    clearDropTargets(host);
    row.dataset.dropTarget = "true";
  });

  host.addEventListener("drop", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const row = target.closest<HTMLElement>("[data-tabfolio-bookmark-id]");
    const sourceId = state.draggedBookmarkId ?? event.dataTransfer?.getData("text/plain");
    const targetId = row?.dataset.tabfolioBookmarkId;
    if (!sourceId || !targetId || sourceId === targetId) {
      state.draggedBookmarkId = undefined;
      state.dragTargetBookmarkId = undefined;
      clearDropTargets(host);
      return;
    }

    event.preventDefault();
    const moved = reorderBookmarkNodes(state.bookmarks, sourceId, targetId);
    state.status = moved ? "已调整排序（预览）" : "当前原型仅支持同一文件夹内拖拽排序";
    state.draggedBookmarkId = undefined;
    state.dragTargetBookmarkId = undefined;
    clearDropTargets(host);
    render(host, state);
  });

  host.addEventListener("dragend", () => {
    state.draggedBookmarkId = undefined;
    state.dragTargetBookmarkId = undefined;
    clearDropTargets(host);
  });
}

function clearDropTargets(host: HTMLElement) {
  host.querySelectorAll<HTMLElement>("[data-drop-target], [data-dragging]").forEach((row) => {
    delete row.dataset.dropTarget;
    delete row.dataset.dragging;
  });
}

function reorderBookmarkNodes(nodes: BookmarkNode[], sourceId: string, targetId: string): boolean {
  for (const node of nodes) {
    const children = node.children;
    if (!children) continue;

    const sourceIndex = children.findIndex((child) => child.id === sourceId);
    const targetIndex = children.findIndex((child) => child.id === targetId);
    if (sourceIndex >= 0 && targetIndex >= 0) {
      const [moved] = children.splice(sourceIndex, 1);
      const nextTargetIndex = children.findIndex((child) => child.id === targetId);
      children.splice(nextTargetIndex, 0, moved);
      return true;
    }

    if (reorderBookmarkNodes(children, sourceId, targetId)) return true;
  }

  return false;
}
function restoreSearchFocus(host: HTMLElement, selectionStart: number, selectionEnd: number) {
  const input = host.querySelector<HTMLInputElement>('input[name="tabfolio-search"]');
  if (!input) return;

  input.focus({ preventScroll: true });
  input.setSelectionRange(selectionStart, selectionEnd);
}

function handleAction(action: string, host: HTMLElement, state: State) {
  const messages: Record<string, string> = {
    "save-current": "当前页面已加入待分类预览",
    import: "导入入口已准备，下一步接入 bookmarks.html 解析",
    ai: "AI 分类将使用 OpenAI-compatible 配置",
    settings: "设置入口将保留 API 与备份选项",
    move: "已加入移动分类预览",
    restore: "正在恢复最近关闭页面"
  };

  if (action === "close" || action === "minimize") {
    host.dataset.visible = "false";
    return;
  }

  if (action === "open-manager") {
    void sendMessage({ type: "tabfolio:open-manager" });
    state.status = "已请求打开管理页";
    render(host, state);
    return;
  }

  state.status = messages[action] ?? "操作已记录";
  render(host, state);
}

async function hydrateFromExtension(host: HTMLElement, state: State) {
  const [treeResponse, pageResponse] = await Promise.allSettled([
    sendMessage<BookmarkNode[]>({ type: "tabfolio:get-bookmark-tree" }),
    sendMessage<{ title?: string; url?: string }>({ type: "tabfolio:get-current-page" })
  ]);

  if (treeResponse.status === "fulfilled" && treeResponse.value.ok) {
    state.bookmarks = treeResponse.value.data;
    state.source = "native";
  }

  if (pageResponse.status === "fulfilled" && pageResponse.value.ok) {
    state.currentTitle = pageResponse.value.data.title || state.currentTitle;
    state.currentUrl = pageResponse.value.data.url || state.currentUrl;
  }

  render(host, state);
}

function render(host: HTMLElement, state: State) {
  const allItems = flatten(state.bookmarks)
    .filter((item) => !item.isFolder)
    .map<BookmarkItem>((item) => ({
      ...item,
      categoryId: detectCategory(item)
    }));
  const activeCategory = categoryDefinitions.find((category) => category.id === state.category) ?? categoryDefinitions[0];
  const activeItems = getItemsForCategory(allItems, state.category);
  const visibleItems = filterBookmarks(activeItems, state.query).slice(0, 24);
  const currentDomain = domainLabel(state.currentUrl || state.currentTitle || "当前页面");

  host.innerHTML = `
    <section class="tabfolio-window" aria-label="TabFolio floating bookmark organizer">
      <header class="tabfolio-topbar">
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

        <div class="tabfolio-scope" aria-label="窗口范围">
          ${scopeButton("current", "当前", state.scope)}
          ${scopeButton("all", "全部", state.scope)}
        </div>

        <div class="tabfolio-window-actions">
          <button type="button" title="打开管理页" aria-label="打开管理页" data-tabfolio-action="open-manager">${icon("panel")}</button>
          <button type="button" title="收起" aria-label="收起 TabFolio" data-tabfolio-action="minimize">${icon("minimize")}</button>
          <button type="button" title="关闭" aria-label="关闭 TabFolio" data-tabfolio-action="close">${icon("x")}</button>
        </div>
      </header>

      <div class="tabfolio-console-head">
        <div class="tabfolio-page-card">
          <span>${state.source === "native" ? "原生书签已连接" : "原型数据预览"}</span>
          <strong title="${escapeAttribute(state.currentTitle || "Untitled")}">${escapeHtml(state.currentTitle || "Untitled")}</strong>
          <small>${escapeHtml(currentDomain)}</small>
        </div>

        <div class="tabfolio-summary-strip" aria-label="整理概览">
          ${summaryMetric("书签", allItems.length)}
          ${summaryMetric(activeCategory.label, state.category === "recent" ? state.recentClosed.length : activeItems.length)}
          ${summaryMetric("待整理", getCategoryCount(categoryDefinitions[1], allItems, state.recentClosed))}
        </div>

        <button class="tabfolio-primary" type="button" data-tabfolio-action="save-current">${icon("spark")}归类保存</button>
      </div>

      <section class="tabfolio-category-section" aria-label="分类">
        <div class="tabfolio-section-heading">
          <h2>分类</h2>
          <span>AI 预分类后可手动调整</span>
        </div>
        <div class="tabfolio-category-grid">
          ${categoryDefinitions.map((category) => categoryTile(category, getCategoryCount(category, allItems, state.recentClosed), state.category)).join("")}
        </div>
      </section>

      <section class="tabfolio-workspace">
        <main class="tabfolio-list-panel">
          <div class="tabfolio-panel-title">
            <div>
              <h2>${state.category === "recent" ? "最近关闭" : `当前分类：${escapeHtml(activeCategory.label)}`}</h2>
              <span>${state.status}</span>
            </div>
            <small>${state.category === "recent" ? state.recentClosed.length : activeItems.length} 项</small>
          </div>
          <div class="tabfolio-bookmark-list" aria-label="${escapeAttribute(activeCategory.label)}">
            ${state.category === "recent" ? recentList(state.recentClosed) : bookmarkList(visibleItems, state.query)}
          </div>
        </main>

        <aside class="tabfolio-recent-panel" aria-label="最近关闭">
          <div class="tabfolio-panel-title">
            <div>
              <h2>最近关闭</h2>
              <span>快速恢复刚关闭的页面</span>
            </div>
            <button type="button" data-tabfolio-category="recent">查看</button>
          </div>
          <div class="tabfolio-recent-list">
            ${state.recentClosed.map(recentRow).join("")}
          </div>
        </aside>
      </section>

      <footer class="tabfolio-action-dock" aria-label="整理操作">
        <span>下一步：接入真实写回、拖拽排序和撤销</span>
        <div>
          <button type="button" data-tabfolio-action="import">${icon("upload")}导入</button>
          <button type="button" data-tabfolio-action="ai">${icon("spark")}AI 整理</button>
          <button type="button" data-tabfolio-action="settings">${icon("settings")}设置</button>
        </div>
      </footer>
    </section>
  `;
}

function scopeButton(scope: ScopeMode, label: string, activeScope: ScopeMode) {
  return `<button class="${scope === activeScope ? "is-active" : ""}" type="button" data-tabfolio-scope="${scope}">${escapeHtml(label)}</button>`;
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
  return `
    <button class="${category.id === activeCategory ? "tabfolio-category-tile is-active" : "tabfolio-category-tile"}" type="button" data-tabfolio-category="${category.id}" style="--tile-accent:${category.accent}">
      <span class="tabfolio-category-icon">${icon(category.icon)}</span>
      <span>
        <strong>${escapeHtml(category.label)}</strong>
        <small>${count} 项</small>
      </span>
    </button>
  `;
}

function bookmarkList(items: BookmarkItem[], query: string) {
  if (items.length === 0) {
    const emptyText = query ? "没有匹配的书签" : "这个分类暂时为空";
    return `<div class="tabfolio-empty">${escapeHtml(emptyText)}</div>`;
  }

  return items.map(bookmarkRow).join("");
}

function bookmarkRow(item: BookmarkItem) {
  const url = item.url ?? "";
  const domain = url ? domainLabel(url) : item.path.join(" / ");

  return `
    <div class="tabfolio-bookmark-row" data-tabfolio-bookmark-id="${escapeAttribute(item.id)}">
      <input type="checkbox" aria-label="选择 ${escapeAttribute(item.title || "Untitled")}" />
      <button class="tabfolio-bookmark-main" type="button" data-tabfolio-open-url="${escapeAttribute(url)}" title="${escapeAttribute(item.title || "Untitled")}">
        ${faviconBadge(item)}
        <span>
          <strong>${escapeHtml(item.title || "Untitled")}</strong>
          <small>${escapeHtml(domain)}</small>
        </span>
      </button>
      <div class="tabfolio-row-actions" aria-label="拖拽和移动">
        <button class="tabfolio-move-button" type="button" data-tabfolio-action="move">移动</button>
        <span class="tabfolio-drag-handle" title="拖拽排序" aria-label="拖拽排序" role="button" tabindex="0">${icon("grip")}</span>
      </div>
    </div>
  `;
}

function recentList(items: RecentClosedItem[]) {
  if (items.length === 0) return `<div class="tabfolio-empty">暂无最近关闭记录</div>`;
  return items.map(recentRow).join("");
}

function recentRow(item: RecentClosedItem) {
  return `
    <button class="tabfolio-recent-row" type="button" data-tabfolio-open-url="${escapeAttribute(item.url)}" title="${escapeAttribute(item.title)}">
      ${faviconBadge({ id: item.id, title: item.title, url: item.url, path: [], isFolder: false, categoryId: "recent" })}
      <span>
        <strong>${escapeHtml(item.title)}</strong>
        <small>${escapeHtml(domainLabel(item.url))}</small>
      </span>
    </button>
  `;
}

function faviconBadge(item: BookmarkItem) {
  const initial = (domainLabel(item.url ?? item.title).replace(/^www\./, "").charAt(0) || "T").toUpperCase();
  return `<span class="tabfolio-favicon" style="--favicon-bg:${colorFromString(item.url || item.title)}">${escapeHtml(initial)}</span>`;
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
  if (categoryId === "recent") return [];
  return items.filter((item) => item.categoryId === categoryId);
}

function getCategoryCount(category: CategoryDefinition, items: BookmarkItem[], recentClosed: RecentClosedItem[]) {
  if (category.id === "all") return items.length;
  if (category.id === "recent") return recentClosed.length;
  return items.filter((item) => item.categoryId === category.id).length;
}

function getCategoryLabel(categoryId: CategoryId) {
  return categoryDefinitions.find((category) => category.id === categoryId)?.label ?? "全部";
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
    panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path d="M3 10h18"/>',
    minimize: '<path d="M5 12h14"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/>',
    settings: '<path d="M12 15.5A3.5 3.5 0 1 0 12 8a3.5 3.5 0 0 0 0 7.5z"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.65 1.65 0 0 0 15 19.4a1.65 1.65 0 0 0-1 .6 1.65 1.65 0 0 0-.4 1v.1a2 2 0 1 1-4 0V21a1.65 1.65 0 0 0-.4-1 1.65 1.65 0 0 0-1-.6 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-.6-1 1.65 1.65 0 0 0-1-.4H3a2 2 0 1 1 0-4h.1a1.65 1.65 0 0 0 1-.4 1.65 1.65 0 0 0 .6-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-.6 1.65 1.65 0 0 0 .4-1V3a2 2 0 1 1 4 0v.1a1.65 1.65 0 0 0 .4 1 1.65 1.65 0 0 0 1 .6 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9c.4.3.6.7.6 1.1V10a2 2 0 1 1 0 4h-.1c-.4 0-.8.2-1 .5z"/>',
    grip: '<circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/>'
  };
  return `<svg ${attrs}>${paths[name] ?? paths.globe}</svg>`;
}

export {};