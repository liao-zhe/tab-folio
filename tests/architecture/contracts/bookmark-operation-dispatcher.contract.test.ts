import { describe, expect, it } from "vitest";
import { createBookmarkOperationDispatcher } from "../../../src/background/bookmarkOperationDispatcher";
import { projectCanonicalTree } from "../../../src/bookmarks/canonicalTree";
import {
  adaptChromiumBookmarkTree,
  type ChromiumBookmarkNode
} from "../../../src/bookmarks/platformBookmarkAdapters";
import type { BookmarkNode } from "../../../src/shared/types";
import { createChromiumBookmarkTreeFixture } from "../fixtures/bookmark-trees";
import { InMemoryNativeBookmarkAdapter } from "../support/in-memory-native-bookmark-adapter";

describe("Background Bookmark Operation Dispatcher", () => {
  it("moves one bookmark through a fresh Plan and returns the fresh final Snapshot", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: {
        type: "category-folder",
        folderId: "chromium-development"
      }
    });

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        operation: "move-bookmark",
        items: [
          {
            inputIndex: 0,
            status: "applied",
            code: "bookmark-moved",
            nativeId: fixture.readableBookmarkId
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "move",
        id: fixture.readableBookmarkId,
        destination: { parentId: "chromium-development" }
      },
      { operation: "getTree" }
    ]);

    if (outcome.status === "indeterminate") {
      throw new Error("The tracer move unexpectedly became indeterminate");
    }
    expect(
      projectCanonicalTree(outcome.snapshot).node(fixture.readableBookmarkId)?.parentId
    ).toBe("chromium-development");
  });

  it("keeps a second write from starting until the first full operation settles", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });
    const heldMove = adapter.holdNext("move");
    const operation = {
      type: "move-bookmark" as const,
      bookmarkId: fixture.readableBookmarkId,
      destination: {
        type: "category-folder" as const,
        folderId: "chromium-development"
      }
    };

    const first = dispatcher.dispatch(operation);
    await heldMove.entered;
    const second = dispatcher.dispatch(operation);

    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "move",
        id: fixture.readableBookmarkId,
        destination: { parentId: "chromium-development" }
      }
    ]);

    heldMove.release();
    await expect(first).resolves.toMatchObject({ status: "completed" });
    await expect(second).resolves.toMatchObject({
      status: "completed",
      report: {
        items: [{ status: "unchanged", code: "bookmark-unchanged" }]
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "move",
        id: fixture.readableBookmarkId,
        destination: { parentId: "chromium-development" }
      },
      { operation: "getTree" },
      { operation: "getTree" }
    ]);
  });

  it("keeps a current-facts read behind an active write", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });
    const heldMove = adapter.holdNext("move");
    const write = dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: {
        type: "category-folder",
        folderId: "chromium-development"
      }
    });
    await heldMove.entered;

    let readSettled = false;
    const read = dispatcher.readSnapshot().then((result) => {
      readSettled = true;
      return result;
    });
    await Promise.resolve();

    expect(readSettled).toBe(false);
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "move"]);

    heldMove.release();
    await write;
    const readResult = await read;

    expect(readResult.status).toBe("available");
    if (readResult.status === "available") {
      expect(
        projectCanonicalTree(readResult.snapshot).node(fixture.readableBookmarkId)?.parentId
      ).toBe("chromium-development");
    }
    expect(adapter.calls.map((call) => call.operation)).toEqual([
      "getTree",
      "move",
      "getTree",
      "getTree"
    ]);
  });

  it("gives an accepted write priority over a read waiting behind another write", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    if (!categoryHome) throw new Error("Chromium Category Home fixture is missing");
    categoryHome.children?.push({
      id: "chromium-design",
      parentId: categoryHome.id,
      index: categoryHome.children.length,
      title: "Design",
      children: []
    });

    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });
    const firstMove = adapter.holdNext("move");
    const firstWrite = dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: {
        type: "category-folder",
        folderId: "chromium-development"
      }
    });
    await firstMove.entered;

    let readSettled = false;
    const read = dispatcher.readSnapshot().then((result) => {
      readSettled = true;
      return result;
    });
    const secondMove = adapter.holdNext("move");
    const secondWrite = dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: {
        type: "category-folder",
        folderId: "chromium-design"
      }
    });

    firstMove.release();
    await firstWrite;
    await secondMove.entered;

    expect(readSettled).toBe(false);
    expect(adapter.calls.map((call) => call.operation)).toEqual([
      "getTree",
      "move",
      "getTree",
      "getTree",
      "move"
    ]);

    secondMove.release();
    await secondWrite;
    const readResult = await read;
    expect(readResult.status).toBe("available");
    expect(adapter.calls.map((call) => call.operation)).toEqual([
      "getTree",
      "move",
      "getTree",
      "getTree",
      "move",
      "getTree",
      "getTree"
    ]);
  });

  it("returns a stale bookmark as a rejected outcome with the fresh planning Snapshot", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: "missing-bookmark",
      destination: {
        type: "category-folder",
        folderId: "chromium-development"
      }
    });

    expect(outcome).toMatchObject({
      status: "rejected",
      code: "bookmark-not-found",
      report: {
        operation: "move-bookmark",
        items: [
          {
            inputIndex: 0,
            status: "rejected",
            code: "bookmark-not-found",
            nativeId: "missing-bookmark"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([{ operation: "getTree" }]);
    if (outcome.status === "rejected") {
      expect(projectCanonicalTree(outcome.snapshot).categoryHome.status).toBe("resolved");
    }
  });

  it("returns indeterminate without retry when the final Snapshot read fails after a write", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failAt(3, new Error("final tree unavailable"));
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: {
        type: "category-folder",
        folderId: "chromium-development"
      }
    });

    expect(outcome).toEqual({
      status: "indeterminate",
      code: "final-snapshot-unavailable",
      report: {
        operation: "move-bookmark",
        items: [
          {
            inputIndex: 0,
            status: "indeterminate",
            code: "native-outcome-unknown",
            nativeId: fixture.readableBookmarkId,
            diagnostic: "final tree unavailable"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "move",
        id: fixture.readableBookmarkId,
        destination: { parentId: "chromium-development" }
      },
      { operation: "getTree" }
    ]);
  });

  it("creates a Category Folder through the same operation union and queue", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "create-category-folder",
      title: "Design"
    });

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        operation: "create-category-folder",
        items: [
          {
            inputIndex: 0,
            status: "applied",
            code: "category-folder-created",
            nativeId: "native-1"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "create",
        input: { parentId: "chromium-bar", title: "Design" }
      },
      { operation: "getTree" }
    ]);
    if (outcome.status !== "indeterminate") {
      expect(
        projectCanonicalTree(outcome.snapshot).categoryFolders.find(
          (folder) => folder.id === "native-1"
        )?.title
      ).toBe("Design");
    }
  });

  it("saves one bookmark through the same operation union and queue", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "save-bookmark",
      title: "MDN",
      url: "https://developer.mozilla.org/",
      destination: {
        type: "category-folder",
        folderId: "chromium-development"
      }
    });

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        operation: "save-bookmark",
        items: [
          {
            inputIndex: 0,
            status: "applied",
            code: "bookmark-created",
            nativeId: "native-1"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "create",
        input: {
          parentId: "chromium-development",
          title: "MDN",
          url: "https://developer.mozilla.org/"
        }
      },
      { operation: "getTree" }
    ]);
    if (outcome.status !== "indeterminate") {
      expect(projectCanonicalTree(outcome.snapshot).node("native-1")?.url).toBe(
        "https://developer.mozilla.org/"
      );
    }
  });

  it("treats a canonical URL duplicate as unchanged without a native write", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "save-bookmark",
      title: "Duplicate TypeScript",
      url: "https://www.typescriptlang.org/docs/#overview",
      destination: {
        type: "category-folder",
        folderId: "chromium-development"
      }
    });

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        operation: "save-bookmark",
        items: [
          {
            inputIndex: 0,
            status: "unchanged",
            code: "bookmark-duplicate",
            nativeId: fixture.readableBookmarkId
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([{ operation: "getTree" }]);
  });

  it("creates the logical Uncategorized Folder before saving into it", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "save-bookmark",
      title: "MDN",
      url: "https://developer.mozilla.org/",
      destination: { type: "uncategorized" }
    });

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        operation: "save-bookmark",
        items: [
          {
            inputIndex: 0,
            status: "applied",
            code: "bookmark-created",
            nativeId: "native-2"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "create",
        input: {
          parentId: "chromium-bar",
          title: "\u672a\u5206\u7c7b"
        }
      },
      {
        operation: "create",
        input: {
          parentId: "native-1",
          title: "MDN",
          url: "https://developer.mozilla.org/"
        }
      },
      { operation: "getTree" }
    ]);
    if (outcome.status !== "indeterminate") {
      expect(projectCanonicalTree(outcome.snapshot).node("native-2")?.parentId).toBe("native-1");
    }
  });

  it("rejects a missing save destination with the planning Snapshot and zero effects", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "save-bookmark",
      title: "MDN",
      url: "https://developer.mozilla.org/",
      destination: {
        type: "category-folder",
        folderId: "stale-folder"
      }
    });

    expect(outcome).toMatchObject({
      status: "rejected",
      code: "category-folder-not-found",
      report: {
        operation: "save-bookmark",
        items: [
          {
            inputIndex: 0,
            status: "rejected",
            code: "category-folder-not-found"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([{ operation: "getTree" }]);
    if (outcome.status === "rejected") {
      expect(projectCanonicalTree(outcome.snapshot).categoryHome.status).toBe("resolved");
    }
  });

  it("returns partial with a fresh Snapshot when a native save effect fails", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failAt(2, new Error("controlled create failure"));
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "save-bookmark",
      title: "MDN",
      url: "https://developer.mozilla.org/",
      destination: {
        type: "category-folder",
        folderId: "chromium-development"
      }
    });

    expect(outcome).toMatchObject({
      status: "partial",
      report: {
        operation: "save-bookmark",
        items: [
          {
            inputIndex: 0,
            status: "failed",
            code: "native-create-failed",
            diagnostic: "controlled create failure"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "create",
        input: {
          parentId: "chromium-development",
          title: "MDN",
          url: "https://developer.mozilla.org/"
        }
      },
      { operation: "getTree" }
    ]);
    if (outcome.status === "partial") {
      expect(projectCanonicalTree(outcome.snapshot).node("native-1")).toBeUndefined();
    }
  });

  it("returns plan-snapshot-unavailable when the initial native read fails", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failAt(1, new Error("planning tree unavailable"));
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "save-bookmark",
      title: "MDN",
      url: "https://developer.mozilla.org/",
      destination: {
        type: "category-folder",
        folderId: "chromium-development"
      }
    });

    expect(outcome).toEqual({
      status: "indeterminate",
      code: "plan-snapshot-unavailable",
      report: {
        operation: "save-bookmark",
        items: [
          {
            inputIndex: 0,
            status: "not-attempted",
            code: "plan-snapshot-unavailable",
            diagnostic: "planning tree unavailable"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([{ operation: "getTree" }]);
  });

  it("deletes a bookmark batch in input order with one result per input", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    const development = categoryHome?.children?.find(
      (node) => node.id === "chromium-development"
    );
    development?.children?.push({
      id: "second-bookmark",
      parentId: "chromium-development",
      title: "Second",
      url: "https://second.example/"
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId, "second-bookmark"]
    });

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        operation: "delete-bookmarks",
        items: [
          {
            inputIndex: 0,
            status: "applied",
            code: "bookmark-deleted",
            nativeId: fixture.readableBookmarkId
          },
          {
            inputIndex: 1,
            status: "applied",
            code: "bookmark-deleted",
            nativeId: "second-bookmark"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      { operation: "remove", id: fixture.readableBookmarkId },
      { operation: "remove", id: "second-bookmark" },
      { operation: "getTree" }
    ]);
    if (outcome.status !== "indeterminate") {
      const tree = projectCanonicalTree(outcome.snapshot);
      expect(tree.node(fixture.readableBookmarkId)).toBeUndefined();
      expect(tree.node("second-bookmark")).toBeUndefined();
    }
  });

  it("does not deduplicate repeated bookmark deletion inputs", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId, fixture.readableBookmarkId]
    });

    expect(outcome).toMatchObject({
      status: "partial",
      report: {
        operation: "delete-bookmarks",
        items: [
          {
            inputIndex: 0,
            status: "applied",
            code: "bookmark-deleted",
            nativeId: fixture.readableBookmarkId
          },
          {
            inputIndex: 1,
            status: "failed",
            code: "native-remove-failed",
            nativeId: fixture.readableBookmarkId
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      { operation: "remove", id: fixture.readableBookmarkId },
      { operation: "remove", id: fixture.readableBookmarkId },
      { operation: "getTree" }
    ]);
  });

  it("preserves every batch input when the final Snapshot is unavailable", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    const development = categoryHome?.children?.find(
      (node) => node.id === "chromium-development"
    );
    development?.children?.push({
      id: "second-bookmark",
      parentId: "chromium-development",
      title: "Second",
      url: "https://second.example/"
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failAt(4, new Error("final batch tree unavailable"));
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId, "second-bookmark"]
    });

    expect(outcome).toEqual({
      status: "indeterminate",
      code: "final-snapshot-unavailable",
      report: {
        operation: "delete-bookmarks",
        items: [
          {
            inputIndex: 0,
            status: "indeterminate",
            code: "native-outcome-unknown",
            nativeId: fixture.readableBookmarkId,
            diagnostic: "final batch tree unavailable"
          },
          {
            inputIndex: 1,
            status: "indeterminate",
            code: "native-outcome-unknown",
            nativeId: "second-bookmark",
            diagnostic: "final batch tree unavailable"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      { operation: "remove", id: fixture.readableBookmarkId },
      { operation: "remove", id: "second-bookmark" },
      { operation: "getTree" }
    ]);
  });

  it("keeps a later write behind every effect and the final read of a batch", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    const development = categoryHome?.children?.find(
      (node) => node.id === "chromium-development"
    );
    development?.children?.push({
      id: "second-bookmark",
      parentId: "chromium-development",
      title: "Second",
      url: "https://second.example/"
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const firstRemove = adapter.holdNext("remove");
    const secondRemove = adapter.holdNext("remove");
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const batch = dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId, "second-bookmark"]
    });
    await firstRemove.entered;
    firstRemove.release();
    await secondRemove.entered;

    const laterWrite = dispatcher.dispatch({
      type: "create-category-folder",
      title: "Queued"
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      { operation: "remove", id: fixture.readableBookmarkId },
      { operation: "remove", id: "second-bookmark" }
    ]);

    secondRemove.release();
    await Promise.all([batch, laterWrite]);

    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      { operation: "remove", id: fixture.readableBookmarkId },
      { operation: "remove", id: "second-bookmark" },
      { operation: "getTree" },
      { operation: "getTree" },
      {
        operation: "create",
        input: { parentId: "chromium-bar", title: "Queued" }
      },
      { operation: "getTree" }
    ]);
  });

  it("queues classification compatibility inputs with one ordered result per item", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "apply-classification-preview-compatibility",
      items: [
        {
          bookmarkId: fixture.readableBookmarkId,
          destination: {
            type: "category-folder",
            folderId: "chromium-development"
          }
        },
        {
          bookmarkId: "stale-bookmark",
          destination: {
            type: "category-folder",
            folderId: "chromium-development"
          }
        }
      ]
    });

    expect(outcome).toMatchObject({
      status: "partial",
      report: {
        operation: "apply-classification-preview-compatibility",
        items: [
          {
            inputIndex: 0,
            status: "applied",
            code: "bookmark-moved",
            nativeId: fixture.readableBookmarkId
          },
          {
            inputIndex: 1,
            status: "rejected",
            code: "bookmark-not-found",
            nativeId: "stale-bookmark"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "move",
        id: fixture.readableBookmarkId,
        destination: { parentId: "chromium-development" }
      },
      { operation: "getTree" },
      { operation: "getTree" }
    ]);
  });

  it("queues import compatibility inputs without collapsing duplicate results", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "apply-import-preview-compatibility",
      items: [
        {
          previewId: "preview-1",
          title: "MDN",
          url: "https://developer.mozilla.org/",
          destination: {
            type: "category-folder",
            folderId: "chromium-development"
          }
        },
        {
          previewId: "preview-2",
          title: "MDN duplicate",
          url: "https://developer.mozilla.org/#guide",
          destination: {
            type: "category-folder",
            folderId: "chromium-development"
          }
        }
      ]
    });

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        operation: "apply-import-preview-compatibility",
        items: [
          {
            inputIndex: 0,
            status: "applied",
            code: "bookmark-created",
            nativeId: "native-1"
          },
          {
            inputIndex: 1,
            status: "unchanged",
            code: "bookmark-duplicate",
            nativeId: "native-1"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "create",
        input: {
          parentId: "chromium-development",
          title: "MDN",
          url: "https://developer.mozilla.org/"
        }
      },
      { operation: "getTree" },
      { operation: "getTree" }
    ]);
  });

  it("captures an immutable batch intent when the operation enters the queue", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    const development = categoryHome?.children?.find(
      (node) => node.id === "chromium-development"
    );
    development?.children?.push({
      id: "second-bookmark",
      parentId: "chromium-development",
      title: "Second",
      url: "https://second.example/"
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const firstRead = adapter.holdNext("getTree");
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const first = dispatcher.dispatch({ type: "create-category-folder", title: "First" });
    await firstRead.entered;
    const bookmarkIds = [fixture.readableBookmarkId];
    const queued = dispatcher.dispatch({ type: "delete-bookmarks", bookmarkIds });
    bookmarkIds.push("second-bookmark");
    firstRead.release();

    const [, outcome] = await Promise.all([first, queued]);

    expect(outcome.report.items).toHaveLength(1);
    expect(outcome.report.items[0]).toMatchObject({
      inputIndex: 0,
      nativeId: fixture.readableBookmarkId
    });
    expect(adapter.calls).not.toContainEqual({ operation: "remove", id: "second-bookmark" });
  });
});
