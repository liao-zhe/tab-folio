import { projectCanonicalTree, type CanonicalTree } from "./canonicalTree";
import type { CategoryHomeResolution, PlatformTreeProjection } from "./categoryHomeLocator";

export type NativeCategoryDefinition = {
  id: string;
  label: string;
  icon: string;
  accent: string;
  folderId: string;
};

export type NativeBookmarkItem = {
  id: string;
  title: string;
  url?: string;
  path: string[];
  parentId?: string;
  isFolder: false;
  categoryId: string;
};

export type NativeCategoryModel = {
  bookmarksBarId?: string;
  categoryHome: CategoryHomeResolution;
  categories: NativeCategoryDefinition[];
  items: NativeBookmarkItem[];
  canonicalTree: CanonicalTree;
};

const allBookmarksCategoryId = "all";
const categoryAccents = ["#2563eb", "#44725d", "#c99021", "#7c3aed", "#0f766e", "#be123c", "#b45309"];
const categoryIcons = ["archive", "code", "cap", "palette", "wrench", "book", "smile"];

export function buildNativeCategoryModel(input: PlatformTreeProjection): NativeCategoryModel {
  const canonicalTree = projectCanonicalTree(input);
  const categories = canonicalTree.categoryFolders.map<NativeCategoryDefinition>((folder, index) => ({
    id: folder.id,
    label: folder.title || "Untitled folder",
    icon: categoryIcons[index % categoryIcons.length],
    accent: categoryAccents[index % categoryAccents.length],
    folderId: folder.id
  }));
  const items = canonicalTree.allBookmarks.map<NativeBookmarkItem>((bookmark) => ({
    id: bookmark.id,
    title: bookmark.title,
    url: bookmark.url,
    path: [...bookmark.path],
    parentId: bookmark.parentId,
    isFolder: false,
    categoryId: bookmark.categoryFolderId ?? allBookmarksCategoryId
  }));

  return {
    bookmarksBarId: canonicalTree.categoryHome.status === "resolved"
      ? canonicalTree.categoryHome.folderId
      : undefined,
    categoryHome: canonicalTree.categoryHome,
    categories,
    items,
    canonicalTree
  };
}
