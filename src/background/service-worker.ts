import { adaptChromiumBookmarkTree } from "../bookmarks/platformBookmarkAdapters";
import {
  createBookmarkOperationDispatcher,
  type ClassificationCompatibilityOperation,
  type ImportCompatibilityOperation
} from "./bookmarkOperationDispatcher";
import { createChromiumNativeBookmarkAdapter } from "./chromiumNativeBookmarkAdapter";
import {
  LegacyOperationError,
  toLegacyBookmarkMutationResult,
  toLegacyCategoryCommandResult,
  toLegacyClassificationResult,
  toLegacyDeleteCategoryResult,
  toLegacyImportResult,
  toLegacyRemoveBookmarksResult,
  toLegacyReorderResult,
  toLegacySaveBookmarkResult
} from "./legacyBookmarkOperationResponses";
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

const bookmarkChangeMessageType = "tabfolio:bookmark-tree-changed";
let bookmarkChangeBroadcastTimer: ReturnType<typeof setTimeout> | undefined;
const nativeBookmarkApi = createChromiumNativeBookmarkAdapter();
const bookmarkOperationDispatcher = createBookmarkOperationDispatcher({
  adapter: nativeBookmarkApi,
  projectTree: adaptChromiumBookmarkTree
});

nativeBookmarkApi.subscribeToChanges(scheduleBookmarkTreeChanged);

function scheduleBookmarkTreeChanged(reason: string) {
  if (bookmarkChangeBroadcastTimer !== undefined) clearTimeout(bookmarkChangeBroadcastTimer);
  bookmarkChangeBroadcastTimer = setTimeout(() => {
    bookmarkChangeBroadcastTimer = undefined;
    void broadcastBookmarkTreeChanged(reason);
  }, 120);
}

async function broadcastBookmarkTreeChanged(reason: string) {
  const tabs = await chrome.tabs.query({});
  await Promise.allSettled(
    tabs.map((tab) => {
      if (!tab.id) return Promise.resolve();
      return chrome.tabs.sendMessage(tab.id, { type: bookmarkChangeMessageType, reason }).catch(() => undefined);
    })
  );
}

chrome.runtime.onMessage.addListener((message: TabFolioMessage, sender, sendResponse) => {
  void handleMessage(message, sender)
    .then((data) => sendResponse({ ok: true, data }))
    .catch((error: unknown) => {
      const errorMessage = error instanceof Error ? error.message : "Unknown TabFolio error";
      sendResponse(error instanceof LegacyOperationError
        ? { ok: false, error: errorMessage, tree: error.tree }
        : { ok: false, error: errorMessage });
    });

  return true;
});

async function handleMessage(message: TabFolioMessage, sender: chrome.runtime.MessageSender) {
  switch (message.type) {
    case "tabfolio:get-bookmark-tree": {
      const result = await bookmarkOperationDispatcher.readSnapshot();
      if (result.status === "unavailable") throw new Error(result.diagnostic);
      return result.snapshot;
    }
    case "tabfolio:get-current-page":
      return {
        title: sender.tab?.title,
        url: sender.tab?.url
      };
    case "tabfolio:remove-bookmarks": {
      const outcome = await bookmarkOperationDispatcher.dispatch({
        type: "delete-bookmarks",
        bookmarkIds: message.ids
      });
      return toLegacyRemoveBookmarksResult(outcome, message.ids);
    }
    case "tabfolio:create-category-folder": {
      const outcome = await bookmarkOperationDispatcher.dispatch({
        type: "create-category-folder",
        title: message.title
      });
      return toLegacyCategoryCommandResult(outcome);
    }
    case "tabfolio:rename-category-folder": {
      const outcome = await bookmarkOperationDispatcher.dispatch({
        type: "rename-category-folder",
        folderId: message.folderId,
        title: message.title
      });
      return toLegacyCategoryCommandResult(outcome);
    }
    case "tabfolio:save-bookmark-to-category": {
      const outcome = await bookmarkOperationDispatcher.dispatch({
        type: "save-bookmark",
        title: message.title,
        url: message.url,
        destination: compatibilityDestination(message.categoryId)
      });
      return toLegacySaveBookmarkResult(outcome);
    }
    case "tabfolio:move-bookmark-to-category": {
      const operation = {
        type: "move-bookmark",
        bookmarkId: message.bookmarkId,
        destination: { type: "category-folder", folderId: message.categoryId }
      } as const;
      const outcome = await bookmarkOperationDispatcher.dispatch(operation);
      return toLegacyBookmarkMutationResult(outcome, operation);
    }
    case "tabfolio:delete-category-folder": {
      const outcome = await bookmarkOperationDispatcher.dispatch({
        type: "delete-category-folder",
        folderId: message.folderId
      });
      return toLegacyDeleteCategoryResult(outcome, message.folderId);
    }
    case "tabfolio:reorder-category-folder": {
      const outcome = await bookmarkOperationDispatcher.dispatch({
        type: "reorder-category-folder",
        sourceFolderId: message.sourceFolderId,
        targetFolderId: message.targetFolderId,
        placement: message.placement
      });
      return toLegacyReorderResult(outcome, message.sourceFolderId);
    }
    case "tabfolio:reorder-bookmark": {
      const operation = {
        type: "reorder-bookmark",
        sourceBookmarkId: message.sourceBookmarkId,
        targetBookmarkId: message.targetBookmarkId,
        placement: message.placement,
        scope: { type: "category-folder", folderId: message.scopeFolderId }
      } as const;
      const outcome = await bookmarkOperationDispatcher.dispatch(operation);
      return toLegacyBookmarkMutationResult(outcome, operation);
    }
    case "tabfolio:apply-classification-preview": {
      const operation: ClassificationCompatibilityOperation = {
        type: "apply-classification-preview-compatibility",
        items: message.items.map((item) => ({
          bookmarkId: item.bookmarkId,
          destination: compatibilityDestination(item.categoryId)
        }))
      };
      const outcome = await bookmarkOperationDispatcher.dispatch(operation);
      return toLegacyClassificationResult(outcome, operation);
    }
    case "tabfolio:apply-import-preview": {
      const operation: ImportCompatibilityOperation = {
        type: "apply-import-preview-compatibility",
        items: message.items.map((item) => ({
          previewId: item.previewId,
          title: item.title,
          url: item.url,
          destination: compatibilityDestination(item.categoryId)
        }))
      };
      const outcome = await bookmarkOperationDispatcher.dispatch(operation);
      return toLegacyImportResult(outcome, operation);
    }
    default:
      throw new Error("Unsupported TabFolio message");
  }
}

function compatibilityDestination(categoryId: string) {
  return categoryId === "all"
    ? { type: "uncategorized" as const }
    : { type: "category-folder" as const, folderId: categoryId };
}

function canInjectIntoUrl(url: string): boolean {
  return url.startsWith("http://") || url.startsWith("https://") || url.startsWith("file://");
}
