type TabFolioMessage =
  | { type: "tabfolio:get-bookmark-tree" }
  | { type: "tabfolio:get-current-page" };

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
    default:
      throw new Error("Unsupported TabFolio message");
  }
}

function canInjectIntoUrl(url: string): boolean {
  return url.startsWith("http://") || url.startsWith("https://") || url.startsWith("file://");
}