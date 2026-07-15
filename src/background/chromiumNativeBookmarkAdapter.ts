import type {
  NativeBookmarkCreateInput,
  NativeBookmarkMoveDestination,
  NativeBookmarkWriteApi
} from "../bookmarks/nativeBookmarkCommands";
import type { ChromiumBookmarkNode } from "../bookmarks/platformBookmarkAdapters";

export type NativeBookmarkChangeReason =
  | "created"
  | "removed"
  | "changed"
  | "moved"
  | "children-reordered";

export type ChromiumNativeBookmarkAdapter = NativeBookmarkWriteApi & Readonly<{
  subscribeToChanges(listener: (reason: NativeBookmarkChangeReason) => void): () => void;
}>;

export function createChromiumNativeBookmarkAdapter(): ChromiumNativeBookmarkAdapter {
  return {
    async getTree() {
      return (await chrome.bookmarks.getTree()).map(toBookmarkNode);
    },
    async create(input: NativeBookmarkCreateInput) {
      return toBookmarkNode(await chrome.bookmarks.create(input));
    },
    async update(id: string, changes: { title?: string; url?: string }) {
      return toBookmarkNode(await chrome.bookmarks.update(id, changes));
    },
    async move(id: string, destination: NativeBookmarkMoveDestination) {
      return toBookmarkNode(await chrome.bookmarks.move(id, destination));
    },
    async remove(id: string) {
      await chrome.bookmarks.remove(id);
    },
    subscribeToChanges(listener) {
      const onCreated = () => listener("created");
      const onRemoved = () => listener("removed");
      const onChanged = () => listener("changed");
      const onMoved = () => listener("moved");
      const onChildrenReordered = () => listener("children-reordered");

      chrome.bookmarks.onCreated.addListener(onCreated);
      chrome.bookmarks.onRemoved.addListener(onRemoved);
      chrome.bookmarks.onChanged.addListener(onChanged);
      chrome.bookmarks.onMoved.addListener(onMoved);
      chrome.bookmarks.onChildrenReordered.addListener(onChildrenReordered);

      return () => {
        chrome.bookmarks.onCreated.removeListener(onCreated);
        chrome.bookmarks.onRemoved.removeListener(onRemoved);
        chrome.bookmarks.onChanged.removeListener(onChanged);
        chrome.bookmarks.onMoved.removeListener(onMoved);
        chrome.bookmarks.onChildrenReordered.removeListener(onChildrenReordered);
      };
    }
  };
}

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
