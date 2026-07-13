import { describe, expect, it } from "vitest";
import type { WriteThroughOutcome } from "../../../src/background/bookmarkOperationDispatcher";
import { projectCanonicalTree } from "../../../src/bookmarks/canonicalTree";
import type { PlatformTreeProjection } from "../../../src/bookmarks/categoryHomeLocator";
import {
  adaptChromiumBookmarkTree,
  adaptFirefoxBookmarkTree,
  type ChromiumBookmarkNode,
  type FirefoxBookmarkNode
} from "../../../src/bookmarks/platformBookmarkAdapters";
import type { BookmarkNode } from "../../../src/shared/types";
import {
  createChromiumLegacyBookmarkTreeFixture,
  createFirefoxBookmarkTreeFixture,
  type PlatformBookmarkNode
} from "../fixtures/bookmark-trees";
import { InMemoryNativeBookmarkAdapter } from "../support/in-memory-native-bookmark-adapter";
import { createRecoveryBackedBookmarkDispatcher } from "../support/recovery-backed-bookmark-dispatcher";

describe("Native Bookmark golden path through the Dispatcher", () => {
  it("hydrates, creates a Category Folder, and refreshes the Firefox projection", async () => {
    const fixture = createFirefoxBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      (tree: BookmarkNode[]) =>
        adaptFirefoxBookmarkTree(tree as unknown as FirefoxBookmarkNode[])
    );

    const hydrated = await dispatcher.readSnapshot();
    expect(hydrated.status).toBe("available");
    if (hydrated.status !== "available") throw new Error("Firefox hydration failed");
    const hydratedTree = projectCanonicalTree(hydrated.snapshot);
    expect(hydratedTree.node("firefox-separator")?.kind).toBe("separator");
    expect(hydratedTree.node(fixture.readableBookmarkId)).toBeDefined();

    const outcome = await dispatcher.dispatch({
      type: "create-category-folder",
      title: "Design"
    });
    const refreshed = projectCanonicalTree(requireSnapshot(outcome));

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
      },
      recovery: { recordId: "contract-recovery-1" }
    });
    expect(refreshed.categoryFolders).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "native-1", title: "Design" })])
    );
    expect(refreshed.node(fixture.readableBookmarkId)).toBeDefined();
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      { operation: "getTree" },
      { operation: "create", input: { parentId: fixture.categoryHomeId, title: "Design" } },
      { operation: "getTree" }
    ]);
  });

  it("hydrates, moves a deep Unassigned Chromium bookmark, and preserves its duplicate group", async () => {
    const fixture = createChromiumLegacyBookmarkTreeFixture();
    const otherBookmarks = findPlatformNode(fixture.tree, "2");
    const destination = findPlatformNode(fixture.tree, "chromium-development");
    if (!otherBookmarks || !destination) throw new Error("Chromium golden-path fixture is incomplete");

    const canonicalUrl = "https://duplicate.example/path";
    otherBookmarks.children = [
      {
        id: "chromium-outside-folder",
        parentId: otherBookmarks.id,
        index: 0,
        title: "Outside",
        children: [
          {
            id: "chromium-unassigned-bookmark",
            parentId: "chromium-outside-folder",
            index: 0,
            title: "Unassigned source",
            url: `${canonicalUrl}#source`
          }
        ]
      }
    ];
    destination.children?.push({
      id: "chromium-duplicate-copy",
      parentId: destination.id,
      index: destination.children.length,
      title: "Intentional copy",
      url: `${canonicalUrl}#copy`
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      (tree: BookmarkNode[]) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    );

    const hydrated = await dispatcher.readSnapshot();
    expect(hydrated.status).toBe("available");
    if (hydrated.status !== "available") throw new Error("Chromium hydration failed");
    const initial = projectCanonicalTree(hydrated.snapshot);
    expect(initial.unassignedBookmarks.map(({ id }) => id)).toContain(
      "chromium-unassigned-bookmark"
    );
    expect(initial.potentialDuplicateGroups).toEqual([
      {
        canonicalUrl,
        bookmarkIds: ["chromium-unassigned-bookmark", "chromium-duplicate-copy"]
      }
    ]);

    const outcome = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: "chromium-unassigned-bookmark",
      destination: { type: "category-folder", folderId: destination.id }
    });
    const refreshed = projectCanonicalTree(requireSnapshot(outcome));

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        operation: "move-bookmark",
        items: [
          {
            inputIndex: 0,
            status: "applied",
            code: "bookmark-moved",
            nativeId: "chromium-unassigned-bookmark"
          }
        ]
      }
    });
    expect(refreshed.assignmentOf("chromium-unassigned-bookmark")?.id).toBe(destination.id);
    expect(refreshed.node("chromium-unassigned-bookmark")?.parentId).toBe(destination.id);
    expect(refreshed.unassignedBookmarks.map(({ id }) => id)).not.toContain(
      "chromium-unassigned-bookmark"
    );
    expect(refreshed.potentialDuplicateGroups).toEqual([
      {
        canonicalUrl,
        bookmarkIds: ["chromium-duplicate-copy", "chromium-unassigned-bookmark"]
      }
    ]);
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      { operation: "getTree" },
      {
        operation: "move",
        id: "chromium-unassigned-bookmark",
        destination: { parentId: destination.id }
      },
      { operation: "getTree" }
    ]);
    expect(adapter.calls.some((call) => call.operation === "remove")).toBe(false);
  });
});

function requireSnapshot(outcome: WriteThroughOutcome): PlatformTreeProjection {
  if (!("snapshot" in outcome)) throw new Error("Expected a fresh final Snapshot");
  return outcome.snapshot;
}

function findPlatformNode(
  nodes: PlatformBookmarkNode[],
  id: string
): PlatformBookmarkNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const child = findPlatformNode(node.children ?? [], id);
    if (child) return child;
  }
  return undefined;
}
