import {
  locateCategoryHome,
  type CategoryHomeResolution,
  type PlatformTreeProjection,
  type SemanticBookmarkNode
} from "./categoryHomeLocator";

export type CategoryFolderFact = Readonly<{
  id: string;
  title: string;
  parentId: string;
  index?: number;
}>;

export type CanonicalBookmarkFact = Readonly<{
  id: string;
  title: string;
  url: string;
  parentId?: string;
  index?: number;
  dateAdded?: number;
  path: readonly string[];
  categoryFolderId?: string;
}>;

export type PotentialDuplicateGroup = Readonly<{
  canonicalUrl: string;
  bookmarkIds: readonly string[];
}>;

export type BookmarkSearchDocument = Readonly<{
  bookmarkId: string;
  title: string;
  url: string;
  ancestorTitles: readonly string[];
  categoryFolderId?: string;
  normalizedText: string;
}>;

export type CanonicalTree = Readonly<{
  categoryHome: CategoryHomeResolution;
  categoryFolders: readonly CategoryFolderFact[];
  allBookmarks: readonly CanonicalBookmarkFact[];
  unassignedBookmarks: readonly CanonicalBookmarkFact[];
  potentialDuplicateGroups: readonly PotentialDuplicateGroup[];
  searchDocuments: readonly BookmarkSearchDocument[];
  node(id: string): SemanticBookmarkNode | undefined;
  childrenOf(parentId: string): readonly SemanticBookmarkNode[];
  ancestorsOf(id: string): readonly SemanticBookmarkNode[];
  assignmentOf(bookmarkId: string): CategoryFolderFact | undefined;
  duplicatesFor(url: string): readonly CanonicalBookmarkFact[];
}>;

export function projectCanonicalTree(input: PlatformTreeProjection): CanonicalTree {
  const categoryHome = locateCategoryHome(input);
  const nodesById = new Map<string, SemanticBookmarkNode>();
  const childrenByParentId = new Map<string, readonly SemanticBookmarkNode[]>();

  visitNodes(input.roots, (node) => {
    if (!nodesById.has(node.id)) nodesById.set(node.id, node);
    childrenByParentId.set(node.id, node.children);
  });

  const categoryHomeNode = categoryHome.status === "resolved" ? nodesById.get(categoryHome.folderId) : undefined;
  const categoryFolders = categoryHomeNode
    ? categoryHomeNode.children
        .filter((node) => node.kind === "folder" && node.rootRole === undefined)
        .map<CategoryFolderFact>((node) => ({
          id: node.id,
          title: node.title,
          parentId: categoryHomeNode.id,
          index: node.index
        }))
    : [];
  const categoryById = new Map(categoryFolders.map((folder) => [folder.id, folder]));
  const allBookmarks: CanonicalBookmarkFact[] = [];

  const collect = (
    nodes: readonly SemanticBookmarkNode[],
    ancestorTitles: readonly string[],
    inheritedCategoryFolderId?: string
  ) => {
    for (const node of nodes) {
      const path = [...ancestorTitles, node.title].filter(Boolean);
      const categoryFolderId = categoryById.has(node.id) ? node.id : inheritedCategoryFolderId;
      if (node.kind === "bookmark" && node.url !== undefined) {
        allBookmarks.push({
          id: node.id,
          title: node.title,
          url: node.url,
          parentId: node.parentId,
          index: node.index,
          dateAdded: node.dateAdded,
          path,
          categoryFolderId
        });
      }
      collect(node.children, path, categoryFolderId);
    }
  };
  collect(input.roots, []);
  const bookmarkIdsByCanonicalUrl = new Map<string, string[]>();
  for (const bookmark of allBookmarks) {
    const canonicalUrl = canonicalBookmarkUrl(bookmark.url);
    if (!canonicalUrl) continue;
    const bookmarkIds = bookmarkIdsByCanonicalUrl.get(canonicalUrl) ?? [];
    bookmarkIds.push(bookmark.id);
    bookmarkIdsByCanonicalUrl.set(canonicalUrl, bookmarkIds);
  }
  const potentialDuplicateGroups = [...bookmarkIdsByCanonicalUrl]
    .filter(([, bookmarkIds]) => bookmarkIds.length > 1)
    .map<PotentialDuplicateGroup>(([canonicalUrl, bookmarkIds]) => ({ canonicalUrl, bookmarkIds }));
  const bookmarkById = new Map(allBookmarks.map((bookmark) => [bookmark.id, bookmark]));
  const searchDocuments = allBookmarks.map<BookmarkSearchDocument>((bookmark) => ({
    bookmarkId: bookmark.id,
    title: bookmark.title,
    url: bookmark.url,
    ancestorTitles: bookmark.path.slice(0, -1),
    categoryFolderId: bookmark.categoryFolderId,
    normalizedText: [bookmark.title, bookmark.url, ...bookmark.path.slice(0, -1)].join(" ").toLowerCase()
  }));

  return {
    categoryHome,
    categoryFolders,
    allBookmarks,
    unassignedBookmarks: allBookmarks.filter((bookmark) => bookmark.categoryFolderId === undefined),
    potentialDuplicateGroups,
    searchDocuments,
    node: (id) => nodesById.get(id),
    childrenOf: (parentId) => childrenByParentId.get(parentId) ?? [],
    ancestorsOf: (id) => {
      const ancestors: SemanticBookmarkNode[] = [];
      const visited = new Set<string>();
      let node = nodesById.get(id);
      while (node?.parentId && !visited.has(node.parentId)) {
        visited.add(node.parentId);
        const parent = nodesById.get(node.parentId);
        if (!parent) break;
        ancestors.unshift(parent);
        node = parent;
      }
      return ancestors;
    },
    assignmentOf: (bookmarkId) => {
      const categoryFolderId = bookmarkById.get(bookmarkId)?.categoryFolderId;
      return categoryFolderId ? categoryById.get(categoryFolderId) : undefined;
    },
    duplicatesFor: (url) => {
      const canonicalUrl = canonicalBookmarkUrl(url);
      if (!canonicalUrl) return [];
      return (bookmarkIdsByCanonicalUrl.get(canonicalUrl) ?? []).flatMap((bookmarkId) => {
        const bookmark = bookmarkById.get(bookmarkId);
        return bookmark ? [bookmark] : [];
      });
    }
  };
}

export function canonicalBookmarkUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    url.hash = "";
    return url.toString();
  } catch {
    return undefined;
  }
}

function visitNodes(
  nodes: readonly SemanticBookmarkNode[],
  visit: (node: SemanticBookmarkNode) => void
): void {
  for (const node of nodes) {
    visit(node);
    visitNodes(node.children, visit);
  }
}
