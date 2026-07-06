import type { ImportedBookmark } from "../shared/types";

export function parseBookmarksHtml(html: string): ImportedBookmark[] {
  const parser = new DOMParser();
  const document = parser.parseFromString(html, "text/html");
  const root = document.querySelector("dl");
  if (!root) return [];

  const bookmarks: ImportedBookmark[] = [];
  walkDefinitionList(root, [], bookmarks);
  return bookmarks;
}

function walkDefinitionList(
  list: Element,
  path: string[],
  bookmarks: ImportedBookmark[]
): void {
  let currentFolder = path;
  for (const child of Array.from(list.children)) {
    if (child.tagName.toLowerCase() !== "dt") continue;

    const link = child.querySelector(":scope > a");
    if (link instanceof HTMLAnchorElement) {
      bookmarks.push({
        id: crypto.randomUUID(),
        title: link.textContent?.trim() || link.href,
        url: link.href,
        originalPath: path
      });
      continue;
    }

    const heading = child.querySelector(":scope > h3");
    const nestedList = child.querySelector(":scope > dl");
    if (heading && nestedList) {
      currentFolder = [...path, heading.textContent?.trim() || "Untitled"];
      walkDefinitionList(nestedList, currentFolder, bookmarks);
    }
  }
}
