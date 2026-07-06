type TabFolioMessage =
  | { type: "tabfolio:get-bookmark-tree" }
  | { type: "tabfolio:get-current-page" }
  | { type: "tabfolio:remove-bookmarks"; ids: string[] };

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
      return chrome.bookmarks.getTree();
    case "tabfolio:get-current-page":
      return {
        title: sender.tab?.title,
        url: sender.tab?.url
      };
    case "tabfolio:remove-bookmarks":
      return removeBookmarks(message.ids);
    default:
      throw new Error("Unsupported TabFolio message");
  }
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
