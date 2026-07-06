import type browser from "webextension-polyfill";
import type { BookmarkNode } from "../shared/types";

type BookmarkTreeNode = browser.Bookmarks.BookmarkTreeNode;

async function getBrowser() {
  const module = await import("webextension-polyfill");
  return module.default;
}

function toBookmarkNode(node: BookmarkTreeNode): BookmarkNode {
  return {
    id: node.id,
    parentId: node.parentId,
    index: node.index,
    title: node.title,
    url: node.url,
    dateAdded: node.dateAdded,
    children: node.children?.map(toBookmarkNode)
  };
}

export async function getBookmarkTree(): Promise<BookmarkNode[]> {
  const browserApi = await getBrowser();
  const tree = await browserApi.bookmarks.getTree();
  return tree.map(toBookmarkNode);
}

export async function openBookmark(url: string): Promise<void> {
  const browserApi = await getBrowser();
  await browserApi.tabs.create({ url });
}

export async function openManagerPage(): Promise<void> {
  const browserApi = await getBrowser();
  const url = browserApi.runtime.getURL("manager.html");
  await browserApi.tabs.create({ url });
}

export async function moveBookmark(
  id: string,
  parentId: string,
  index?: number
): Promise<BookmarkNode> {
  const browserApi = await getBrowser();
  const node = await browserApi.bookmarks.move(id, { parentId, index });
  return toBookmarkNode(node);
}

export async function createFolder(parentId: string, title: string): Promise<BookmarkNode> {
  const browserApi = await getBrowser();
  const node = await browserApi.bookmarks.create({ parentId, title });
  return toBookmarkNode(node);
}

export async function createBookmark(
  parentId: string,
  title: string,
  url: string
): Promise<BookmarkNode> {
  const browserApi = await getBrowser();
  const node = await browserApi.bookmarks.create({ parentId, title, url });
  return toBookmarkNode(node);
}

export async function updateBookmark(
  id: string,
  changes: { title?: string; url?: string }
): Promise<BookmarkNode> {
  const browserApi = await getBrowser();
  const node = await browserApi.bookmarks.update(id, changes);
  return toBookmarkNode(node);
}

export async function removeBookmarkTree(id: string): Promise<void> {
  const browserApi = await getBrowser();
  await browserApi.bookmarks.removeTree(id);
}

export async function requestHostPermission(originPattern: string): Promise<boolean> {
  const browserApi = await getBrowser();
  return browserApi.permissions.request({ origins: [originPattern] });
}
