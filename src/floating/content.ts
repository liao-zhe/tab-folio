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

declare global {
  interface Window {
    __TABFOLIO_FLOATING_TOGGLE__?: () => void;
  }
}

const rootId = "tabfolio-floating-root";

const mockBookmarks: BookmarkNode[] = [
  {
    id: "bar",
    title: "书签栏",
    children: [
      {
        id: "learn",
        title: "学习",
        children: [
          { id: "mdn", title: "MDN Web Docs", url: "https://developer.mozilla.org/" },
          { id: "latex", title: "在线 LaTeX 公式编辑器", url: "https://www.latexlive.com/" }
        ]
      },
      { id: "youtube", title: "YouTube", url: "https://www.youtube.com/" },
      { id: "processon", title: "ProcessOn - 我的流程图", url: "https://www.processon.com/" }
    ]
  }
];

const categories = ["开发文档", "AI 工具", "学习资料", "设计素材", "数据工具", "办公协作", "待整理"];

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

  const state = {
    tab: "bookmarks",
    query: "",
    source: "mock",
    currentTitle: document.title || "Untitled",
    currentUrl: location.href,
    bookmarks: mockBookmarks
  };

  window.__TABFOLIO_FLOATING_TOGGLE__ = () => {
    host.dataset.visible = host.dataset.visible === "false" ? "true" : "false";
  };

  bindHost(host, state);
  void hydrateFromExtension(host, state);
}

function bindHost(host: HTMLElement, state: typeof initialState) {
  render(host, state);

  host.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const action = target.closest<HTMLElement>("[data-tabfolio-action]")?.dataset.tabfolioAction;
    const tab = target.closest<HTMLElement>("[data-tabfolio-tab]")?.dataset.tabfolioTab;

    if (action === "close") {
      host.dataset.visible = "false";
      return;
    }

    if (action === "save-current") {
      setStatus(host, "当前页将进入 AI 分类预览");
      return;
    }

    if (tab) {
      state.tab = tab;
      render(host, state);
    }
  });

  host.addEventListener("input", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (target.name === "tabfolio-search") {
      state.query = target.value;
      render(host, state);
    }
  });
}

const initialState = {
  tab: "bookmarks",
  query: "",
  source: "mock",
  currentTitle: "",
  currentUrl: "",
  bookmarks: mockBookmarks
};

async function hydrateFromExtension(host: HTMLElement, state: typeof initialState) {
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

function render(host: HTMLElement, state: typeof initialState) {
  const flat = flatten(state.bookmarks);
  const visible = filter(flat, state.query).slice(0, 18);
  const bookmarkCount = flat.filter((item) => !item.isFolder).length;
  const folderCount = flat.filter((item) => item.isFolder).length;

  host.innerHTML = `
    <section class="tabfolio-window" aria-label="TabFolio floating bookmark organizer">
      <header class="tabfolio-titlebar">
        <div class="tabfolio-brand">
          <div class="tabfolio-mark" aria-hidden="true">TF</div>
          <div>
            <h1>TabFolio</h1>
            <p>${state.source === "native" ? "原生书签已连接" : "原型数据预览"}</p>
          </div>
        </div>
        <div class="tabfolio-window-actions">
          <button type="button" aria-label="最小化 TabFolio" title="最小化" data-tabfolio-action="close">${icon("minimize")}</button>
          <button type="button" aria-label="关闭 TabFolio" title="关闭" data-tabfolio-action="close">${icon("x")}</button>
        </div>
      </header>

      <nav class="tabfolio-tabs" aria-label="TabFolio sections">
        ${tabButton("bookmarks", "书签", "archive", state.tab)}
        ${tabButton("import", "导入", "upload", state.tab)}
        ${tabButton("ai", "AI", "spark", state.tab)}
        ${tabButton("settings", "设置", "settings", state.tab)}
      </nav>

      ${state.tab === "bookmarks" ? bookmarksPanel(state, visible, bookmarkCount, folderCount) : ""}
      ${state.tab === "import" ? importPanel() : ""}
      ${state.tab === "ai" ? aiPanel() : ""}
      ${state.tab === "settings" ? settingsPanel() : ""}
    </section>
  `;
}

function bookmarksPanel(
  state: typeof initialState,
  visible: FlatBookmark[],
  bookmarkCount: number,
  folderCount: number
) {
  return `
    <div class="tabfolio-panel">
      <div class="tabfolio-current-page">
        <div>
          <span>当前页面</span>
          <strong>${escapeHtml(state.currentTitle || "Untitled")}</strong>
        </div>
        <button type="button" data-tabfolio-action="save-current">${icon("spark")}归类保存</button>
      </div>

      <div class="tabfolio-search">
        ${icon("search")}
        <input name="tabfolio-search" value="${escapeAttribute(state.query)}" placeholder="搜索书签或 URL" aria-label="搜索书签或 URL" />
      </div>

      <div class="tabfolio-stat-grid" aria-label="Bookmark summary">
        ${metric("书签", bookmarkCount)}
        ${metric("文件夹", folderCount)}
        ${metric("重复", 1, true)}
      </div>

      <div class="tabfolio-list" aria-label="Bookmark list">
        ${visible.map(row).join("") || `<div class="tabfolio-loading">没有匹配的书签</div>`}
      </div>
    </div>
  `;
}

function importPanel() {
  return `
    <div class="tabfolio-panel">
      <div class="tabfolio-drop">
        ${icon("upload")}
        <strong>导入 bookmarks.html</strong>
        <span>AI 分类后先预览，确认后写入 TabFolio 根目录。</span>
        <button type="button">选择文件</button>
      </div>
      <div class="tabfolio-preview">
        ${previewRow("Chrome Extensions API", "开发文档", "AI 分类")}
        ${previewRow("OpenAI API Reference", "AI 工具", "AI 分类")}
        ${previewRow("MDN Web Docs", "开发文档", "重复，默认跳过", true)}
      </div>
    </div>
  `;
}

function aiPanel() {
  return `
    <div class="tabfolio-panel">
      <div class="tabfolio-ai-card">
        ${icon("spark")}
        <div>
          <strong>OpenAI-compatible</strong>
          <span>默认模型：mimo。只发送标题、URL、原始路径。</span>
        </div>
      </div>
      <label>Base URL<input placeholder="https://api.example.com/v1" /></label>
      <label>API Key<input type="password" placeholder="sk-..." /></label>
      <button class="tabfolio-primary" type="button">测试连接</button>
    </div>
  `;
}

function settingsPanel() {
  return `
    <div class="tabfolio-panel">
      <div class="tabfolio-categories">
        ${categories
          .map(
            (category, index) => `
              <div class="tabfolio-category">
                <span style="background-color:${categoryColor(index)}"></span>
                <strong>${escapeHtml(category)}</strong>
                ${icon("chevron")}
              </div>`
          )
          .join("")}
      </div>
      <div class="tabfolio-safety">
        ${icon("shield")}
        <span>拖拽、删除、批量移动都保留最近一次撤销。</span>
      </div>
    </div>
  `;
}

function tabButton(id: string, label: string, iconName: string, activeTab: string) {
  const active = id === activeTab ? "is-active" : "";
  return `<button class="${active}" type="button" data-tabfolio-tab="${id}">${icon(iconName)}${label}</button>`;
}

function metric(label: string, value: number, warning = false) {
  return `
    <div class="${warning ? "tabfolio-metric is-warning" : "tabfolio-metric"}">
      <strong>${value}</strong>
      <span>${escapeHtml(label)}</span>
    </div>
  `;
}

function row(item: FlatBookmark) {
  return `
    <button class="tabfolio-row" type="button">
      ${icon(item.isFolder ? "folder" : "external")}
      <span>
        <strong>${escapeHtml(item.title || "Untitled")}</strong>
        <small>${escapeHtml(item.url ? stripProtocol(item.url) : item.path.join(" / "))}</small>
      </span>
      ${icon("more")}
    </button>
  `;
}

function previewRow(title: string, category: string, status: string, warning = false) {
  return `
    <div class="${warning ? "tabfolio-preview-row is-warning" : "tabfolio-preview-row"}">
      <strong>${escapeHtml(title)}</strong>
      <span>${escapeHtml(category)}</span>
      <small>${escapeHtml(status)}</small>
    </div>
  `;
}

function flatten(nodes: BookmarkNode[], path: string[] = []): FlatBookmark[] {
  return nodes.flatMap((node) => {
    const currentPath = [...path, node.title].filter(Boolean);
    const item = {
      id: node.id,
      title: node.title,
      url: node.url,
      path: currentPath,
      isFolder: !node.url
    };
    return [item, ...flatten(node.children ?? [], currentPath)];
  });
}

function filter(items: FlatBookmark[], query: string) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return items;
  return items.filter((item) => {
    const haystack = `${item.title} ${item.url ?? ""} ${item.path.join(" ")}`.toLowerCase();
    return haystack.includes(normalized);
  });
}

function stripProtocol(url: string) {
  return url.replace(/^https?:\/\//, "");
}
function setStatus(host: HTMLElement, text: string) {
  const status = host.querySelector(".tabfolio-current-page span");
  if (status) status.textContent = text;
}

function categoryColor(index: number) {
  const colors = ["#2F80ED", "#7C3AED", "#436850", "#D97706", "#0F766E", "#2563EB", "#64748B"];
  return colors[index % colors.length];
}

function sendMessage<T>(message: unknown): Promise<RuntimeResponse<T>> {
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
  const attrs = 'width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  const paths: Record<string, string> = {
    archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8"/><path d="M10 12h4"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z"/>',
    settings: '<path d="M12 15.5A3.5 3.5 0 1 0 12 8a3.5 3.5 0 0 0 0 7.5z"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.65 1.65 0 0 0 15 19.4a1.65 1.65 0 0 0-1 .6 1.65 1.65 0 0 0-.4 1v.1a2 2 0 1 1-4 0V21a1.65 1.65 0 0 0-.4-1 1.65 1.65 0 0 0-1-.6 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-.6-1 1.65 1.65 0 0 0-1-.4H3a2 2 0 1 1 0-4h.1a1.65 1.65 0 0 0 1-.4 1.65 1.65 0 0 0 .6-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-.6 1.65 1.65 0 0 0 .4-1V3a2 2 0 1 1 4 0v.1a1.65 1.65 0 0 0 .4 1 1.65 1.65 0 0 0 1 .6 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9c.4.3.6.7.6 1.1V10a2 2 0 1 1 0 4h-.1c-.4 0-.8.2-1 .5z"/>',
    minimize: '<path d="M4 14h6v6"/><path d="M20 10h-6V4"/><path d="M14 10l7-7"/><path d="M3 21l7-7"/>',
    x: '<path d="M18 6L6 18"/><path d="M6 6l12 12"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    folder: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7l-2-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2z"/>',
    external: '<path d="M15 3h6v6"/><path d="M10 14L21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/>',
    more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-8 9-4.5-1.5-8-4-8-9V5l8-3 8 3v8z"/>'
  };
  return `<svg ${attrs}>${paths[name] ?? paths.archive}</svg>`;
}

export {};
