import type { BookmarkNode, ImportPreviewItem, UndoAction } from "./types";

export const mockBookmarks: BookmarkNode[] = [
  {
    id: "root-bookmarks-bar",
    title: "书签栏",
    children: [
      {
        id: "folder-dev",
        parentId: "root-bookmarks-bar",
        title: "学习",
        children: [
          {
            id: "bookmark-mdn",
            parentId: "folder-dev",
            title: "MDN Web Docs",
            url: "https://developer.mozilla.org/"
          },
          {
            id: "bookmark-latex",
            parentId: "folder-dev",
            title: "在线 LaTeX 公式编辑器",
            url: "https://www.latexlive.com/"
          }
        ]
      },
      {
        id: "folder-tools",
        parentId: "root-bookmarks-bar",
        title: "工具",
        children: [
          {
            id: "bookmark-processon",
            parentId: "folder-tools",
            title: "ProcessOn - 我的流程图",
            url: "https://www.processon.com/"
          },
          {
            id: "bookmark-translate",
            parentId: "folder-tools",
            title: "在线翻译 有道",
            url: "https://fanyi.youdao.com/"
          }
        ]
      },
      {
        id: "bookmark-youtube",
        parentId: "root-bookmarks-bar",
        title: "YouTube",
        url: "https://www.youtube.com/"
      },
      {
        id: "bookmark-juhe",
        parentId: "root-bookmarks-bar",
        title: "聚合数据",
        url: "https://www.juhe.cn/"
      }
    ]
  },
  {
    id: "root-other",
    title: "其他书签",
    children: [
      {
        id: "folder-tabfolio",
        parentId: "root-other",
        title: "TabFolio",
        children: [
          {
            id: "folder-ai",
            parentId: "folder-tabfolio",
            title: "AI 工具",
            children: [
              {
                id: "bookmark-openai",
                parentId: "folder-ai",
                title: "OpenAI",
                url: "https://openai.com/"
              }
            ]
          },
          {
            id: "folder-inbox",
            parentId: "folder-tabfolio",
            title: "待整理",
            children: []
          }
        ]
      }
    ]
  }
];

export const mockPreviewItems: ImportPreviewItem[] = [
  {
    id: "preview-1",
    title: "Chrome Extensions API",
    url: "https://developer.chrome.com/docs/extensions/reference/",
    originalPath: ["Imported", "Dev"],
    categoryId: "dev-docs",
    categoryName: "开发文档",
    source: "ai",
    duplicate: false,
    skipped: false
  },
  {
    id: "preview-2",
    title: "OpenAI API Reference",
    url: "https://platform.openai.com/docs/api-reference",
    originalPath: ["Imported", "AI"],
    categoryId: "ai-tools",
    categoryName: "AI 工具",
    source: "ai",
    duplicate: false,
    skipped: false
  },
  {
    id: "preview-3",
    title: "MDN Web Docs",
    url: "https://developer.mozilla.org/",
    originalPath: ["Imported", "Docs"],
    categoryId: "dev-docs",
    categoryName: "开发文档",
    source: "local-rule",
    duplicate: true,
    skipped: true,
    reason: "URL 已存在于书签栏 / 学习"
  }
];

export const mockUndoAction: UndoAction = {
  type: "move",
  label: "已将 3 个书签移动到 TabFolio / 开发文档",
  nodeId: "bookmark-mdn",
  previousParentId: "folder-dev",
  previousIndex: 0
};
