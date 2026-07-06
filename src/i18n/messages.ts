import type { Locale } from "../shared/types";

type MessageKey =
  | "appName"
  | "manager"
  | "openManager"
  | "importBookmarks"
  | "analyzeBookmarks"
  | "settings"
  | "search"
  | "nativeBookmarks"
  | "aiReady"
  | "aiMissing"
  | "duplicates"
  | "backup"
  | "undo"
  | "preview"
  | "categories";

const messages: Record<Locale, Record<MessageKey, string>> = {
  "zh-CN": {
    appName: "TabFolio 标签页收纳册",
    manager: "管理页",
    openManager: "打开管理页",
    importBookmarks: "导入书签",
    analyzeBookmarks: "分析已有书签",
    settings: "设置",
    search: "搜索书签、文件夹或 URL",
    nativeBookmarks: "原生书签",
    aiReady: "AI 分类已启用",
    aiMissing: "未配置 AI，使用本地规则",
    duplicates: "重复项",
    backup: "备份",
    undo: "撤销",
    preview: "分类预览",
    categories: "分类体系"
  },
  en: {
    appName: "TabFolio",
    manager: "Manager",
    openManager: "Open manager",
    importBookmarks: "Import bookmarks",
    analyzeBookmarks: "Analyze bookmarks",
    settings: "Settings",
    search: "Search bookmarks, folders, or URLs",
    nativeBookmarks: "Native bookmarks",
    aiReady: "AI classification enabled",
    aiMissing: "AI not configured, local rules active",
    duplicates: "Duplicates",
    backup: "Backup",
    undo: "Undo",
    preview: "Classification preview",
    categories: "Categories"
  }
};

export function getLocale(): Locale {
  const language = navigator.language.toLowerCase();
  return language.startsWith("zh") ? "zh-CN" : "en";
}

export function t(key: MessageKey, locale: Locale = getLocale()): string {
  return messages[locale][key];
}
