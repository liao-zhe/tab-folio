import { describe, expect, it } from "vitest";
import {
  type OperationItemResult
} from "../../../src/background/bookmarkOperationDispatcher";
import { projectCanonicalTree } from "../../../src/bookmarks/canonicalTree";
import {
  adaptChromiumBookmarkTree,
  type ChromiumBookmarkNode
} from "../../../src/bookmarks/platformBookmarkAdapters";
import type { BookmarkNode } from "../../../src/shared/types";
import { createChromiumBookmarkTreeFixture } from "../fixtures/bookmark-trees";
import { InMemoryNativeBookmarkAdapter } from "../support/in-memory-native-bookmark-adapter";
import { createRecoveryBackedBookmarkDispatcher } from "../support/recovery-backed-bookmark-dispatcher";

function createBookmarkOperationDispatcher(input: Readonly<{
  adapter: Parameters<typeof createRecoveryBackedBookmarkDispatcher>[0];
  projectTree: Parameters<typeof createRecoveryBackedBookmarkDispatcher>[1];
}>) {
  return createRecoveryBackedBookmarkDispatcher(input.adapter, input.projectTree).dispatcher;
}

// @ts-expect-error Applied items cannot carry a planning-rejection code.
const invalidAppliedItem: OperationItemResult = { inputIndex: 0, status: "applied", code: "bookmark-not-found", nativeId: "bookmark-1" };
void invalidAppliedItem;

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

    if (!("snapshot" in outcome)) {
      throw new Error("The tracer move unexpectedly returned without a Snapshot");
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
    if (!("snapshot" in outcome)) {
      throw new Error("The planning rejection unexpectedly omitted its Snapshot");
    }
    expect(projectCanonicalTree(outcome.snapshot).categoryHome.status).toBe("resolved");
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
      recovery: outcome.recovery,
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
    if (!("snapshot" in outcome)) {
      throw new Error("The Category Folder create unexpectedly omitted its Snapshot");
    }
    expect(
      projectCanonicalTree(outcome.snapshot).categoryFolders.find(
        (folder) => folder.id === "native-1"
      )?.title
    ).toBe("Design");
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
    if (!("snapshot" in outcome)) {
      throw new Error("The bookmark save unexpectedly omitted its Snapshot");
    }
    expect(projectCanonicalTree(outcome.snapshot).node("native-1")?.url).toBe(
      "https://developer.mozilla.org/"
    );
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
    if (!("snapshot" in outcome)) {
      throw new Error("The Uncategorized save unexpectedly omitted its Snapshot");
    }
    expect(projectCanonicalTree(outcome.snapshot).node("native-2")?.parentId).toBe("native-1");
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
    if (!("snapshot" in outcome)) {
      throw new Error("The planning rejection unexpectedly omitted its Snapshot");
    }
    expect(projectCanonicalTree(outcome.snapshot).categoryHome.status).toBe("resolved");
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
      status: "rejected",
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

  it("preserves every batch input when the initial native read fails", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failAt(1, new Error("planning tree unavailable"));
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
      status: "rejected",
      code: "plan-snapshot-unavailable",
      report: {
        operation: "delete-bookmarks",
        items: [
          {
            inputIndex: 0,
            status: "not-attempted",
            code: "plan-snapshot-unavailable",
            nativeId: fixture.readableBookmarkId,
            diagnostic: "planning tree unavailable"
          },
          {
            inputIndex: 1,
            status: "not-attempted",
            code: "plan-snapshot-unavailable",
            nativeId: "second-bookmark",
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
    if (!("snapshot" in outcome)) {
      throw new Error("The delete batch unexpectedly omitted its Snapshot");
    }
    const tree = projectCanonicalTree(outcome.snapshot);
    expect(tree.node(fixture.readableBookmarkId)).toBeUndefined();
    expect(tree.node("second-bookmark")).toBeUndefined();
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

  it("rejects a delete batch when every input is rejected before native effects", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: ["missing-bookmark", "chromium-development"]
    });

    expect(outcome).toMatchObject({
      status: "rejected",
      code: "all-items-rejected",
      report: {
        operation: "delete-bookmarks",
        items: [
          {
            inputIndex: 0,
            status: "rejected",
            code: "bookmark-not-found",
            nativeId: "missing-bookmark"
          },
          {
            inputIndex: 1,
            status: "rejected",
            code: "source-not-bookmark",
            nativeId: "chromium-development"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([{ operation: "getTree" }]);
  });

  it("stops a delete batch before a later effect after an item rejection", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: ["missing-bookmark", fixture.readableBookmarkId]
    });

    expect(outcome).toMatchObject({
      status: "rejected",
      code: "batch-stopped",
      snapshot: adaptChromiumBookmarkTree(fixture.tree),
      report: {
        operation: "delete-bookmarks",
        items: [
          {
            inputIndex: 0,
            status: "rejected",
            code: "bookmark-not-found",
            nativeId: "missing-bookmark"
          },
          {
            inputIndex: 1,
            status: "not-attempted",
            code: "batch-stopped",
            nativeId: fixture.readableBookmarkId
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([{ operation: "getTree" }]);
  });

  it("keeps earlier success and refreshes after a later planning rejection stops the batch", async () => {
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
      bookmarkIds: [fixture.readableBookmarkId, "missing-bookmark", "second-bookmark"]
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
            status: "rejected",
            code: "bookmark-not-found",
            nativeId: "missing-bookmark"
          },
          {
            inputIndex: 2,
            status: "not-attempted",
            code: "batch-stopped",
            nativeId: "second-bookmark"
          }
        ]
      }
    });
    if (!("snapshot" in outcome)) throw new Error("Expected a known final Snapshot");
    const finalTree = projectCanonicalTree(outcome.snapshot);
    expect(finalTree.node(fixture.readableBookmarkId)).toBeUndefined();
    expect(finalTree.node("second-bookmark")).toBeDefined();
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      { operation: "remove", id: fixture.readableBookmarkId },
      { operation: "getTree" }
    ]);
  });

  it("stops a delete batch before a later effect after a native failure", async () => {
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
    adapter.failAt(2, new Error("controlled delete failure"));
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
      status: "partial",
      snapshot: adaptChromiumBookmarkTree(fixture.tree),
      report: {
        operation: "delete-bookmarks",
        items: [
          {
            inputIndex: 0,
            status: "failed",
            code: "native-remove-failed",
            nativeId: fixture.readableBookmarkId,
            diagnostic: "controlled delete failure"
          },
          {
            inputIndex: 1,
            status: "not-attempted",
            code: "batch-stopped",
            nativeId: "second-bookmark"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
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
      recovery: outcome.recovery,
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

  it("moves a manual batch as one full queued operation", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    const development = categoryHome?.children?.find(
      (node) => node.id === "chromium-development"
    );
    const reference = development?.children?.find(
      (node) => node.id === "chromium-reference"
    );
    reference?.children?.push({
      id: "second-bookmark",
      parentId: "chromium-reference",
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
      type: "move-bookmarks",
      items: [fixture.readableBookmarkId, "second-bookmark"].map((bookmarkId) => ({
        bookmarkId,
        destination: {
          type: "category-folder" as const,
          folderId: "chromium-development"
        }
      }))
    });

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        operation: "move-bookmarks",
        items: [
          {
            inputIndex: 0,
            status: "applied",
            code: "bookmark-moved",
            nativeId: fixture.readableBookmarkId
          },
          {
            inputIndex: 1,
            status: "applied",
            code: "bookmark-moved",
            nativeId: "second-bookmark"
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
      {
        operation: "move",
        id: "second-bookmark",
        destination: { parentId: "chromium-development" }
      },
      { operation: "getTree" }
    ]);
  });

  it("stops a manual move batch after the first rejected item", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "move-bookmarks",
      items: ["stale-bookmark", fixture.readableBookmarkId].map((bookmarkId) => ({
        bookmarkId,
        destination: {
          type: "category-folder" as const,
          folderId: "chromium-development"
        }
      }))
    });

    expect(outcome).toMatchObject({
      status: "rejected",
      code: "batch-stopped",
      report: {
        operation: "move-bookmarks",
        items: [
          {
            inputIndex: 0,
            status: "rejected",
            code: "bookmark-not-found",
            nativeId: "stale-bookmark"
          },
          {
            inputIndex: 1,
            status: "not-attempted",
            code: "batch-stopped",
            nativeId: fixture.readableBookmarkId
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([{ operation: "getTree" }]);
  });

  it("stops a manual move batch after the first native failure", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    const development = categoryHome?.children?.find(
      (node) => node.id === "chromium-development"
    );
    const reference = development?.children?.find(
      (node) => node.id === "chromium-reference"
    );
    reference?.children?.push({
      id: "second-bookmark",
      parentId: "chromium-reference",
      title: "Second",
      url: "https://second.example/"
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failAt(2, new Error("controlled manual move failure"));
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "move-bookmarks",
      items: [fixture.readableBookmarkId, "second-bookmark"].map((bookmarkId) => ({
        bookmarkId,
        destination: {
          type: "category-folder" as const,
          folderId: "chromium-development"
        }
      }))
    });

    expect(outcome).toMatchObject({
      status: "partial",
      report: {
        operation: "move-bookmarks",
        items: [
          {
            inputIndex: 0,
            status: "failed",
            code: "native-move-failed",
            nativeId: fixture.readableBookmarkId,
            diagnostic: "controlled manual move failure"
          },
          {
            inputIndex: 1,
            status: "not-attempted",
            code: "batch-stopped",
            nativeId: "second-bookmark"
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
      { operation: "getTree" }
    ]);
  });

  it("uses applied step outputs without maintaining a second mutable tree", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });
    const destination = {
      type: "category-folder" as const,
      folderId: "chromium-development"
    };

    const outcome = await dispatcher.dispatch({
      type: "apply-classification-preview-compatibility",
      items: [
        { bookmarkId: fixture.readableBookmarkId, destination },
        { bookmarkId: fixture.readableBookmarkId, destination }
      ]
    });

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        items: [
          {
            inputIndex: 0,
            status: "applied",
            code: "bookmark-moved",
            nativeId: fixture.readableBookmarkId
          },
          {
            inputIndex: 1,
            status: "unchanged",
            code: "bookmark-unchanged",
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
  });

  it("does not retry a failed shared Uncategorized Folder prerequisite", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failAt(2, new Error("controlled Uncategorized Folder create failure"));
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
          destination: { type: "uncategorized" }
        },
        {
          bookmarkId: fixture.readableBookmarkId,
          destination: { type: "uncategorized" }
        },
        {
          bookmarkId: fixture.readableBookmarkId,
          destination: { type: "category-folder", folderId: "chromium-development" }
        },
        {
          bookmarkId: "stale-bookmark",
          destination: { type: "uncategorized" }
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
            status: "failed",
            code: "native-create-failed",
            nativeId: fixture.readableBookmarkId,
            diagnostic: "controlled Uncategorized Folder create failure"
          },
          {
            inputIndex: 1,
            status: "not-attempted",
            code: "uncategorized-folder-unavailable",
            nativeId: fixture.readableBookmarkId
          },
          {
            inputIndex: 2,
            status: "applied",
            code: "bookmark-moved",
            nativeId: fixture.readableBookmarkId
          },
          {
            inputIndex: 3,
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
        operation: "create",
        input: { parentId: "chromium-bar", title: "\u672a\u5206\u7c7b" }
      },
      {
        operation: "move",
        id: fixture.readableBookmarkId,
        destination: { parentId: "chromium-development" }
      },
      { operation: "getTree" }
    ]);
  });

  it("rejects a stale Uncategorized classification before creating a folder", async () => {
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
          bookmarkId: "stale-bookmark",
          destination: { type: "uncategorized" }
        }
      ]
    });

    expect(outcome).toMatchObject({
      status: "rejected",
      code: "all-items-rejected",
      report: {
        operation: "apply-classification-preview-compatibility",
        items: [
          {
            inputIndex: 0,
            status: "rejected",
            code: "bookmark-not-found",
            nativeId: "stale-bookmark"
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([{ operation: "getTree" }]);
  });

  it("keeps every compatibility input indeterminate when the sole final read fails", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failAt(3, new Error("final compatibility tree unavailable"));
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
          destination: { type: "category-folder", folderId: "chromium-development" }
        },
        {
          bookmarkId: "stale-bookmark",
          destination: { type: "category-folder", folderId: "chromium-development" }
        }
      ]
    });

    expect(outcome).toEqual({
      status: "indeterminate",
      code: "final-snapshot-unavailable",
      recovery: outcome.recovery,
      report: {
        operation: "apply-classification-preview-compatibility",
        items: [
          {
            inputIndex: 0,
            status: "indeterminate",
            code: "native-outcome-unknown",
            nativeId: fixture.readableBookmarkId,
            diagnostic: "final compatibility tree unavailable"
          },
          {
            inputIndex: 1,
            status: "indeterminate",
            code: "native-outcome-unknown",
            nativeId: "stale-bookmark",
            diagnostic: "final compatibility tree unavailable"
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
      { operation: "getTree" }
    ]);
  });

  it("rejects an invalid Uncategorized import before creating a folder", async () => {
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
          title: "Invalid",
          url: "javascript:alert(1)",
          destination: { type: "uncategorized" }
        }
      ]
    });

    expect(outcome).toMatchObject({
      status: "rejected",
      code: "all-items-rejected",
      report: {
        operation: "apply-import-preview-compatibility",
        items: [
          {
            inputIndex: 0,
            status: "rejected",
            code: "bookmark-url-invalid"
          }
        ]
      }
    });
    expect(outcome.report.items[0]).toEqual({
      inputIndex: 0,
      status: "rejected",
      code: "bookmark-url-invalid"
    });
    expect(adapter.calls).toEqual([{ operation: "getTree" }]);
  });

  it("does not retry a failed Uncategorized Folder create during import", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failAt(2, new Error("controlled import folder create failure"));
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "apply-import-preview-compatibility",
      items: [
        {
          title: "First Uncategorized",
          url: "https://first.example/",
          destination: { type: "uncategorized" }
        },
        {
          title: "Second Uncategorized",
          url: "https://second.example/",
          destination: { type: "uncategorized" }
        },
        {
          title: "Independent",
          url: "https://independent.example/",
          destination: { type: "category-folder", folderId: "chromium-development" }
        }
      ]
    });

    expect(outcome).toMatchObject({
      status: "partial",
      report: {
        operation: "apply-import-preview-compatibility",
        items: [
          {
            inputIndex: 0,
            status: "failed",
            code: "native-create-failed",
            diagnostic: "controlled import folder create failure"
          },
          {
            inputIndex: 1,
            status: "not-attempted",
            code: "uncategorized-folder-unavailable"
          },
          {
            inputIndex: 2,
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
        input: { parentId: "chromium-bar", title: "\u672a\u5206\u7c7b" }
      },
      {
        operation: "create",
        input: {
          parentId: "chromium-development",
          title: "Independent",
          url: "https://independent.example/"
        }
      },
      { operation: "getTree" }
    ]);
  });

  it("continues an import batch after one create failure without overwriting prior results", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failAt(3, new Error("controlled import create failure"));
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    });

    const outcome = await dispatcher.dispatch({
      type: "apply-import-preview-compatibility",
      items: [
        {
          title: "MDN",
          url: "https://developer.mozilla.org/",
          destination: { type: "category-folder", folderId: "chromium-development" }
        },
        {
          title: "Fails",
          url: "https://failed.example/",
          destination: { type: "category-folder", folderId: "chromium-development" }
        },
        {
          title: "MDN duplicate",
          url: "https://developer.mozilla.org/#guide",
          destination: { type: "category-folder", folderId: "chromium-development" }
        },
        {
          title: "Continues",
          url: "https://continued.example/",
          destination: { type: "category-folder", folderId: "chromium-development" }
        }
      ]
    });

    expect(outcome).toMatchObject({
      status: "partial",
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
            status: "failed",
            code: "native-create-failed",
            diagnostic: "controlled import create failure"
          },
          {
            inputIndex: 2,
            status: "unchanged",
            code: "bookmark-duplicate",
            nativeId: "native-1"
          },
          {
            inputIndex: 3,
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
          parentId: "chromium-development",
          title: "MDN",
          url: "https://developer.mozilla.org/"
        }
      },
      {
        operation: "create",
        input: {
          parentId: "chromium-development",
          title: "Fails",
          url: "https://failed.example/"
        }
      },
      {
        operation: "create",
        input: {
          parentId: "chromium-development",
          title: "Continues",
          url: "https://continued.example/"
        }
      },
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
