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

export type ImportedBookmark = {
  id: string;
  title: string;
  url: string;
  originalPath: string[];
};