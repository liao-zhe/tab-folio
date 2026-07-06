import type { BookmarkNode, FlatBookmark } from "../shared/types";

export function flattenBookmarks(nodes: BookmarkNode[], path: string[] = []): FlatBookmark[] {
  return nodes.flatMap((node) => {
    const currentPath = [...path, node.title].filter(Boolean);
    const item: FlatBookmark = {
      id: node.id,
      title: node.title,
      url: node.url,
      path: currentPath,
      parentId: node.parentId,
      isFolder: !node.url
    };
    return [item, ...flattenBookmarks(node.children ?? [], currentPath)];
  });
}

export function countBookmarks(nodes: BookmarkNode[]): number {
  return flattenBookmarks(nodes).filter((node) => !node.isFolder).length;
}

export function countFolders(nodes: BookmarkNode[]): number {
  return flattenBookmarks(nodes).filter((node) => node.isFolder).length;
}

export function findBookmark(nodes: BookmarkNode[], id: string): BookmarkNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const child = findBookmark(node.children ?? [], id);
    if (child) return child;
  }
  return undefined;
}

export function findParent(nodes: BookmarkNode[], id: string): BookmarkNode | undefined {
  for (const node of nodes) {
    if (node.children?.some((child) => child.id === id)) return node;
    const childParent = findParent(node.children ?? [], id);
    if (childParent) return childParent;
  }
  return undefined;
}

export function searchBookmarks(nodes: BookmarkNode[], query: string): FlatBookmark[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return flattenBookmarks(nodes);

  return flattenBookmarks(nodes).filter((node) => {
    const haystack = `${node.title} ${node.url ?? ""} ${node.path.join(" ")}`.toLowerCase();
    return haystack.includes(normalizedQuery);
  });
}

export function collectUrls(nodes: BookmarkNode[]): Set<string> {
  return new Set(
    flattenBookmarks(nodes)
      .filter((node) => node.url)
      .map((node) => normalizeUrl(node.url ?? ""))
  );
}

export function normalizeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return url.trim();
  }
}
