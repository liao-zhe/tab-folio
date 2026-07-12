import {
  executeNativeTreeMutation,
  saveBookmarkToCategory,
  applyClassificationPreview,
  applyImportPreview,
  type NativeBookmarkCreateInput,
  type NativeBookmarkMoveDestination,
  type NativeBookmarkWriteApi
} from "../bookmarks/nativeBookmarkCommands";
import {
  adaptChromiumBookmarkTree,
  type ChromiumBookmarkNode
} from "../bookmarks/platformBookmarkAdapters";
import type { BookmarkNode } from "../shared/types";
type TabFolioMessage =
  | { type: "tabfolio:get-bookmark-tree" }
  | { type: "tabfolio:get-current-page" }
  | { type: "tabfolio:remove-bookmarks"; ids: string[] }
  | { type: "tabfolio:create-category-folder"; title: string }
  | { type: "tabfolio:rename-category-folder"; folderId: string; title: string }
  | { type: "tabfolio:save-bookmark-to-category"; categoryId: string; title: string; url: string }
  | { type: "tabfolio:move-bookmark-to-category"; bookmarkId: string; categoryId: string }
  | { type: "tabfolio:delete-category-folder"; folderId: string }
  | { type: "tabfolio:reorder-category-folder"; sourceFolderId: string; targetFolderId: string; placement: "before" | "after" }
  | { type: "tabfolio:reorder-bookmark"; sourceBookmarkId: string; targetBookmarkId: string; placement: "before" | "after"; scopeFolderId: string }
  | { type: "tabfolio:apply-classification-preview"; items: Array<{ bookmarkId: string; categoryId: string }> }
  | { type: "tabfolio:apply-import-preview"; items: Array<{ previewId?: string; title: string; url: string; categoryId: string }> };

chrome.runtime.onInstalled.addListener(() => {
  chrome.runtime.setUninstallURL("https://github.com/liao-zhe/tab-folio");
});

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id || !tab.url || !canInjectIntoUrl(tab.url)) return;

  try {
    await chrome.scripting.insertCSS({
      target: { tabId: tab.id },
      files: ["assets/content.css"]
    });
  } catch {
    // CSS may already be present after the first injection.
  }

  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: ["assets/content.js"]
  });
});

chrome.runtime.onMessage.addListener((message: TabFolioMessage, sender, sendResponse) => {
  void handleMessage(message, sender)
    .then((data) => sendResponse({ ok: true, data }))
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "Unknown TabFolio error";
      sendResponse({ ok: false, error: message });
    });

  return true;
});

async function handleMessage(message: TabFolioMessage, sender: chrome.runtime.MessageSender) {
  switch (message.type) {
    case "tabfolio:get-bookmark-tree":
      return adaptChromiumBookmarkTree(await chrome.bookmarks.getTree());
    case "tabfolio:get-current-page":
      return {
        title: sender.tab?.title,
        url: sender.tab?.url
      };
    case "tabfolio:remove-bookmarks":
      return removeBookmarks(message.ids);
    case "tabfolio:create-category-folder":
      return executeNativeTreeMutation(nativeBookmarkApi, adaptChromiumBookmarkTree, {
        type: "create-category-folder",
        title: message.title
      });
    case "tabfolio:rename-category-folder":
      return executeNativeTreeMutation(nativeBookmarkApi, adaptChromiumBookmarkTree, {
        type: "rename-category-folder",
        folderId: message.folderId,
        title: message.title
      });
    case "tabfolio:save-bookmark-to-category":
      return withAdaptedTree(await saveBookmarkToCategory(nativeBookmarkApi, {
        categoryId: message.categoryId,
        title: message.title,
        url: message.url
      }));
    case "tabfolio:move-bookmark-to-category":
      return executeNativeTreeMutation(nativeBookmarkApi, adaptChromiumBookmarkTree, {
        type: "move-bookmark",
        bookmarkId: message.bookmarkId,
        destination: { type: "category-folder", folderId: message.categoryId }
      });
    case "tabfolio:delete-category-folder":
      return executeNativeTreeMutation(nativeBookmarkApi, adaptChromiumBookmarkTree, {
        type: "delete-category-folder",
        folderId: message.folderId
      });
    case "tabfolio:reorder-category-folder":
      return executeNativeTreeMutation(nativeBookmarkApi, adaptChromiumBookmarkTree, {
        type: "reorder-category-folder",
        sourceFolderId: message.sourceFolderId,
        targetFolderId: message.targetFolderId,
        placement: message.placement
      });
    case "tabfolio:reorder-bookmark":
      return executeNativeTreeMutation(nativeBookmarkApi, adaptChromiumBookmarkTree, {
        type: "reorder-bookmark",
        sourceBookmarkId: message.sourceBookmarkId,
        targetBookmarkId: message.targetBookmarkId,
        placement: message.placement,
        scope: { type: "category-folder", folderId: message.scopeFolderId }
      });
    case "tabfolio:apply-classification-preview":
      return withAdaptedTree(await applyClassificationPreview(nativeBookmarkApi, { items: message.items }));
    case "tabfolio:apply-import-preview":
      return withAdaptedTree(await applyImportPreview(nativeBookmarkApi, { items: message.items }));
    default:
      throw new Error("Unsupported TabFolio message");
  }
}

function withAdaptedTree<T extends { tree: BookmarkNode[] }>(result: T): Omit<T, "tree"> & {
  tree: ReturnType<typeof adaptChromiumBookmarkTree>;
} {
  return { ...result, tree: adaptChromiumBookmarkTree(result.tree) };
}

const nativeBookmarkApi: NativeBookmarkWriteApi = {
  async getTree() {
    const tree = await chrome.bookmarks.getTree();
    return tree.map(toBookmarkNode);
  },
  async create(input: NativeBookmarkCreateInput) {
    const node = await chrome.bookmarks.create(input);
    return toBookmarkNode(node);
  },
  async update(id: string, changes: { title?: string; url?: string }) {
    const node = await chrome.bookmarks.update(id, changes);
    return toBookmarkNode(node);
  },
  async move(id: string, destination: NativeBookmarkMoveDestination) {
    const node = await chrome.bookmarks.move(id, destination);
    return toBookmarkNode(node);
  },
  async remove(id: string) {
    await chrome.bookmarks.remove(id);
  }
};

function toBookmarkNode(node: chrome.bookmarks.BookmarkTreeNode): ChromiumBookmarkNode {
  const folderType = (node as chrome.bookmarks.BookmarkTreeNode & { folderType?: unknown }).folderType;
  return {
    id: node.id,
    parentId: node.parentId,
    index: node.index,
    title: node.title,
    url: node.url,
    dateAdded: node.dateAdded,
    children: node.children?.map(toBookmarkNode),
    ...(typeof folderType === "string" ? { folderType } : {})
  };
}
async function removeBookmarks(ids: string[]) {
  const uniqueIds = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  const removedIds: string[] = [];
  const failed: Array<{ id: string; error: string }> = [];

  for (const id of uniqueIds) {
    try {
      await chrome.bookmarks.remove(id);
      removedIds.push(id);
    } catch (error) {
      failed.push({ id, error: error instanceof Error ? error.message : "Unknown bookmark delete error" });
    }
  }

  return { removedIds, failed };
}

function canInjectIntoUrl(url: string): boolean {
  return url.startsWith("http://") || url.startsWith("https://") || url.startsWith("file://");
}
