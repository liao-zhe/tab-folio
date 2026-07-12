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

export type ChromiumBookmarkChangeEvent = Readonly<{
  addListener(listener: () => void): void;
  removeListener(listener: () => void): void;
}>;

export type ChromiumBookmarksDependency = NativeBookmarkWriteApi & Readonly<{
  onCreated: ChromiumBookmarkChangeEvent;
  onRemoved: ChromiumBookmarkChangeEvent;
  onChanged: ChromiumBookmarkChangeEvent;
  onMoved: ChromiumBookmarkChangeEvent;
  onChildrenReordered: ChromiumBookmarkChangeEvent;
}>;

export function createChromiumNativeBookmarkAdapter(
  bookmarks: ChromiumBookmarksDependency = createChromiumBookmarksDependency()
): ChromiumNativeBookmarkAdapter {
  return {
    async getTree() {
      return (await bookmarks.getTree()).map(toBookmarkNode);
    },
    async create(input: NativeBookmarkCreateInput) {
      return toBookmarkNode(await bookmarks.create(input));
    },
    async update(id: string, changes: { title?: string; url?: string }) {
      return toBookmarkNode(await bookmarks.update(id, changes));
    },
    async move(id: string, destination: NativeBookmarkMoveDestination) {
      return toBookmarkNode(await bookmarks.move(id, destination));
    },
    async remove(id: string) {
      await bookmarks.remove(id);
    },
    subscribeToChanges(listener) {
      const onCreated = () => listener("created");
      const onRemoved = () => listener("removed");
      const onChanged = () => listener("changed");
      const onMoved = () => listener("moved");
      const onChildrenReordered = () => listener("children-reordered");

      bookmarks.onCreated.addListener(onCreated);
      bookmarks.onRemoved.addListener(onRemoved);
      bookmarks.onChanged.addListener(onChanged);
      bookmarks.onMoved.addListener(onMoved);
      bookmarks.onChildrenReordered.addListener(onChildrenReordered);

      return () => {
        bookmarks.onCreated.removeListener(onCreated);
        bookmarks.onRemoved.removeListener(onRemoved);
        bookmarks.onChanged.removeListener(onChanged);
        bookmarks.onMoved.removeListener(onMoved);
        bookmarks.onChildrenReordered.removeListener(onChildrenReordered);
      };
    }
  };
}

function createChromiumBookmarksDependency(): ChromiumBookmarksDependency {
  return {
    getTree: () => chrome.bookmarks.getTree(),
    create: (input) => chrome.bookmarks.create(input),
    update: (id, changes) => chrome.bookmarks.update(id, changes),
    move: (id, destination) => chrome.bookmarks.move(id, destination),
    remove: (id) => chrome.bookmarks.remove(id),
    onCreated: chromiumChangeEvent(
      (listener) => chrome.bookmarks.onCreated.addListener(listener),
      (listener) => chrome.bookmarks.onCreated.removeListener(listener)
    ),
    onRemoved: chromiumChangeEvent(
      (listener) => chrome.bookmarks.onRemoved.addListener(listener),
      (listener) => chrome.bookmarks.onRemoved.removeListener(listener)
    ),
    onChanged: chromiumChangeEvent(
      (listener) => chrome.bookmarks.onChanged.addListener(listener),
      (listener) => chrome.bookmarks.onChanged.removeListener(listener)
    ),
    onMoved: chromiumChangeEvent(
      (listener) => chrome.bookmarks.onMoved.addListener(listener),
      (listener) => chrome.bookmarks.onMoved.removeListener(listener)
    ),
    onChildrenReordered: chromiumChangeEvent(
      (listener) => chrome.bookmarks.onChildrenReordered.addListener(listener),
      (listener) => chrome.bookmarks.onChildrenReordered.removeListener(listener)
    )
  };
}

function chromiumChangeEvent(
  addListener: (listener: () => void) => void,
  removeListener: (listener: () => void) => void
): ChromiumBookmarkChangeEvent {
  return { addListener, removeListener };
}

function toBookmarkNode(node: ChromiumBookmarkNode): ChromiumBookmarkNode {
  const folderType = node.folderType;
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
