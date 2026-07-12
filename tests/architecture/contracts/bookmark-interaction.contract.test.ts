import { describe, expect, it } from "vitest";
import {
  installAndSettleBookmarkTransportResponse,
  resolveBookmarkInteraction,
  settleBookmarkTransportResponse,
  type BookmarkTransportResponse
} from "../../../src/bookmarks/bookmarkInteraction";
import { projectCanonicalTree } from "../../../src/bookmarks/canonicalTree";

describe("visible Bookmark workflow", () => {
  it.each(["before", "after"] as const)(
    "preserves a %s placement when routing native drag",
    (placement) => {
      expect(
        resolveBookmarkInteraction({
          source: "native",
          view: { type: "category-folder", folderId: "development" },
          action: {
            type: "drag",
            sourceBookmarkId: "source",
            targetBookmarkId: "target",
            placement
          }
        })
      ).toEqual({
        status: "submit-native",
        intent: {
          type: "reorder-bookmark",
          sourceBookmarkId: "source",
          targetBookmarkId: "target",
          placement,
          scope: { type: "category-folder", folderId: "development" }
        }
      });
    }
  );

  it.each([
    { direction: "up", targetBookmarkId: "before", placement: "before" },
    { direction: "down", targetBookmarkId: "after", placement: "after" }
  ] as const)("routes a $direction button relative to native bookmark siblings", ({ direction, targetBookmarkId, placement }) => {
    expect(
      resolveBookmarkInteraction({
        source: "native",
        view: { type: "category-folder", folderId: "development" },
        installedTree: installedTree(),
        action: { type: "direction", bookmarkId: "middle", direction }
      })
    ).toEqual({
      status: "submit-native",
      intent: {
        type: "reorder-bookmark",
        sourceBookmarkId: "middle",
        targetBookmarkId,
        placement,
        scope: { type: "category-folder", folderId: "development" }
      }
    });
  });

  it("returns a typed no-op at a sibling-order edge", () => {
    expect(
      resolveBookmarkInteraction({
        source: "native",
        view: { type: "category-folder", folderId: "development" },
        installedTree: installedTree(),
        action: { type: "direction", bookmarkId: "before", direction: "up" }
      })
    ).toEqual({
      status: "no-op",
      code: "sibling-edge",
      bookmarkId: "before",
      direction: "up"
    });
  });

  it("does not derive a direction target for a malformed non-rendered bookmark", () => {
    expect(
      resolveBookmarkInteraction({
        source: "native",
        view: { type: "category-folder", folderId: "development" },
        installedTree: installedTree(),
        action: {
          type: "direction",
          bookmarkId: "malformed-bookmark",
          direction: "down"
        }
      })
    ).toEqual({
      status: "no-op",
      code: "sibling-edge",
      bookmarkId: "malformed-bookmark",
      direction: "down"
    });
  });

  it("routes an Unassigned Bookmark from All Bookmarks View to a Category Folder", () => {
    expect(
      resolveBookmarkInteraction({
        source: "native",
        view: { type: "all-bookmarks" },
        action: {
          type: "move-to-category",
          bookmarkId: "unassigned",
          destination: { type: "category-folder", folderId: "development" }
        }
      })
    ).toEqual({
      status: "submit-native",
      intent: {
        type: "move-bookmark",
        bookmarkId: "unassigned",
        destination: { type: "category-folder", folderId: "development" }
      }
    });
  });

  it("routes resolved interactions to the local preview without changing the intent", () => {
    expect(
      resolveBookmarkInteraction({
        source: "local",
        view: { type: "category-folder", folderId: "development" },
        action: {
          type: "drag",
          sourceBookmarkId: "source",
          targetBookmarkId: "target",
          placement: "after"
        }
      })
    ).toMatchObject({
      status: "apply-local",
      intent: { type: "reorder-bookmark", placement: "after" }
    });
  });

  it("fails ordering closed in All Bookmarks View", () => {
    expect(
      resolveBookmarkInteraction({
        source: "native",
        view: { type: "all-bookmarks" },
        action: {
          type: "drag",
          sourceBookmarkId: "source",
          targetBookmarkId: "target",
          placement: "before"
        }
      })
    ).toEqual({
      status: "rejected",
      code: "all-bookmarks-order-unsupported"
    });
  });

  it("fails a move to All Bookmarks View closed", () => {
    expect(
      resolveBookmarkInteraction({
        source: "native",
        view: { type: "category-folder", folderId: "development" },
        action: {
          type: "move-to-category",
          bookmarkId: "source",
          destination: { type: "all-bookmarks" }
        }
      })
    ).toEqual({
      status: "rejected",
      code: "all-bookmarks-not-destination"
    });
  });
});

describe("Bookmark transport settlement", () => {
  it.each([
    {
      dispatcherOutcome: "completed",
      revision: "completed",
      response: { ok: true, data: { status: "moved", tree: { revision: "completed" } } }
    },
    {
      dispatcherOutcome: "partial",
      revision: "partial",
      response: {
        ok: true,
        data: { status: "failed", code: "native-move-failed", tree: { revision: "partial" } }
      }
    },
    {
      dispatcherOutcome: "rejected",
      revision: "rejected",
      response: {
        ok: false,
        code: "bookmark-not-found",
        tree: { revision: "rejected" }
      }
    }
  ] as const)(
    "installs the known $dispatcherOutcome Snapshot before the initiating Promise settles",
    async ({ response, revision }) => {
      const events: string[] = [];
      const responsePromise = Promise.resolve(
        response as BookmarkTransportResponse<{ revision: string }>
      );

      const operation = installAndSettleBookmarkTransportResponse(
        responsePromise,
        (tree) => {
          events.push(`installed:${tree.revision}`);
        }
      );
      const observed = operation.then((settlement) => {
        events.push("settled");
        return settlement;
      });
      events.push("initiating-call-returned");

      await observed;

      expect(events).toEqual([
        "initiating-call-returned",
        `installed:${revision}`,
        "settled"
      ]);
    }
  );

  it.each([
    { nativeStatus: "moved", outcome: "moved" },
    { nativeStatus: "unchanged", outcome: "no-op" }
  ] as const)("installs the fresh projection for $nativeStatus", ({ nativeStatus, outcome }) => {
    const tree = { revision: nativeStatus } as const;
    expect(
      settleBookmarkTransportResponse({ ok: true, data: { status: nativeStatus, tree } })
    ).toEqual({ status: "install-projection", outcome, tree });
  });

  it("installs the post-fault projection from a failed native move", () => {
    const tree = { revision: "post-fault" } as const;
    expect(
      settleBookmarkTransportResponse({
        ok: true,
        data: { status: "failed", code: "native-move-failed", tree }
      })
    ).toEqual({
      status: "install-projection",
      outcome: "failed",
      code: "native-move-failed",
      tree
    });
  });

  it("requires a refresh when a stale-source rejection has no projection", () => {
    expect(
      settleBookmarkTransportResponse({ ok: false, code: "bookmark-not-found" })
    ).toEqual({
      status: "refresh-required",
      code: "bookmark-not-found"
    });
  });

  it("installs a known rejected-operation projection before surfacing the error", () => {
    const tree = { revision: "fresh-planning-rejection" } as const;

    expect(
      settleBookmarkTransportResponse({
        ok: false,
        code: "bookmark-not-found",
        tree
      })
    ).toEqual({
      status: "install-projection",
      outcome: "failed",
      code: "bookmark-not-found",
      tree
    });
  });
});

function installedTree() {
  return projectCanonicalTree({
    categoryHomeIdentity: {
      status: "supported",
      rootId: "root",
      expectedCategoryHomeId: "toolbar",
      categoryHomeRole: "category-home"
    },
    roots: [
      {
        id: "root",
        title: "",
        kind: "folder",
        rootRole: "root",
        children: [
          {
            id: "toolbar",
            parentId: "root",
            title: "Bookmarks Bar",
            kind: "folder",
            rootRole: "category-home",
            children: [
              {
                id: "development",
                parentId: "toolbar",
                title: "Development",
                kind: "folder",
                children: [
                  bookmark("before", 0),
                  { id: "malformed-bookmark", parentId: "development", index: 1, title: "Malformed", kind: "bookmark", children: [] },
                  { id: "separator", parentId: "development", index: 2, title: "", kind: "separator", children: [] },
                  bookmark("middle", 3),
                  bookmark("after", 4)
                ]
              }
            ]
          }
        ]
      }
    ]
  });
}

function bookmark(id: string, index: number) {
  return {
    id,
    parentId: "development",
    index,
    title: id,
    kind: "bookmark" as const,
    url: `https://${id}.example/`,
    children: []
  };
}
