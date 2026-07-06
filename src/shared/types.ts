export type Locale = "zh-CN" | "en";

export type BookmarkNode = {
  id: string;
  parentId?: string;
  index?: number;
  title: string;
  url?: string;
  children?: BookmarkNode[];
  dateAdded?: number;
};

export type FlatBookmark = {
  id: string;
  title: string;
  url?: string;
  path: string[];
  parentId?: string;
  isFolder: boolean;
};

export type Category = {
  id: string;
  name: string;
  description: string;
  keywords: string[];
  color: string;
};

export type AIConfig = {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
  lastTestedAt?: string;
};

export type ImportedBookmark = {
  id: string;
  title: string;
  url: string;
  originalPath: string[];
};

export type ClassificationSource = "ai" | "local-rule" | "manual";

export type ImportPreviewItem = ImportedBookmark & {
  categoryId: string;
  categoryName: string;
  source: ClassificationSource;
  duplicate: boolean;
  skipped: boolean;
  reason?: string;
};

export type UndoAction =
  | {
      type: "move";
      label: string;
      nodeId: string;
      previousParentId: string;
      previousIndex?: number;
    }
  | {
      type: "delete";
      label: string;
      snapshot: BookmarkNode;
      parentId: string;
      index?: number;
    }
  | {
      type: "batch-move";
      label: string;
      moves: Array<{
        nodeId: string;
        previousParentId: string;
        previousIndex?: number;
      }>;
    };

export type AppSettings = {
  locale: Locale | "system";
  ai: AIConfig;
  categories: Category[];
};
