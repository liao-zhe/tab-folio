import { describe, expect, it } from "vitest";
import {
  resolveBookmarkInteraction,
  settleBookmarkTransportResponse
} from "../../../src/bookmarks/bookmarkInteraction";
import { projectCanonicalTree } from "../../../src/bookmarks/canonicalTree";

describe("visible Bookmark workflow", () => {
  it("routes a native drag placement to a canonical sibling reorder intent", () => {
    expect(
      resolveBookmarkInteraction({
        source: "native",
        view: { type: "category-folder", folderId: "development" },
        action: {
          type: "drag",
          sourceBookmarkId: "source",
          targetBookmarkId: "target",
          placement: "before"
        }
      })
    ).toEqual({
      status: "submit-native",
      intent: {
        type: "reorder-bookmark",
        sourceBookmarkId: "source",
        targetBookmarkId: "target",
        placement: "before",
        scope: { type: "category-folder", folderId: "development" }
      }
    });
  });

  it("preserves an after placement when routing a native drag", () => {
    expect(
      resolveBookmarkInteraction({
        source: "native",
        view: { type: "category-folder", folderId: "development" },
        action: {
          type: "drag",
          sourceBookmarkId: "source",
          targetBookmarkId: "target",
          placement: "after"
        }
      })
    ).toMatchObject({
      status: "submit-native",
      intent: {
        type: "reorder-bookmark",
        placement: "after"
      }
    });
  });

  it("routes an upward button action relative to the previous bookmark sibling", () => {
    expect(
      resolveBookmarkInteraction({
        source: "native",
        view: { type: "category-folder", folderId: "development" },
        installedTree: installedTree(),
        action: {
          type: "direction",
          bookmarkId: "middle",
          direction: "up"
        }
      })
    ).toEqual({
      status: "submit-native",
      intent: {
        type: "reorder-bookmark",
        sourceBookmarkId: "middle",
        targetBookmarkId: "before",
        placement: "before",
        scope: { type: "category-folder", folderId: "development" }
      }
    });
  });

  it("routes a downward button action relative to the next bookmark sibling", () => {
    expect(
      resolveBookmarkInteraction({
        source: "native",
        view: { type: "category-folder", folderId: "development" },
        installedTree: installedTree(),
        action: {
          type: "direction",
          bookmarkId: "middle",
          direction: "down"
        }
      })
    ).toEqual({
      status: "submit-native",
      intent: {
        type: "reorder-bookmark",
        sourceBookmarkId: "middle",
        targetBookmarkId: "after",
        placement: "after",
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
        action: {
          type: "direction",
          bookmarkId: "before",
          direction: "up"
        }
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

  it("routes a native move from All Bookmarks View to a Category Folder", () => {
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

  it("routes the same resolved drag intent to the local preview path", () => {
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
    ).toEqual({
      status: "apply-local",
      intent: {
        type: "reorder-bookmark",
        sourceBookmarkId: "source",
        targetBookmarkId: "target",
        placement: "after",
        scope: { type: "category-folder", folderId: "development" }
      }
    });
  });

  it("rejects drag ordering from All Bookmarks View", () => {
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

  it("rejects All Bookmarks View as a move destination", () => {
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
  it("installs the fresh projection from a completed move", () => {
    const tree = { revision: "fresh-after-move" } as const;

    expect(
      settleBookmarkTransportResponse({
        ok: true,
        data: { status: "moved", tree }
      })
    ).toEqual({
      status: "install-projection",
      outcome: "moved",
      tree
    });
  });

  it("installs the planning projection from a native no-op", () => {
    const tree = { revision: "fresh-no-op" } as const;

    expect(
      settleBookmarkTransportResponse({
        ok: true,
        data: { status: "unchanged", tree }
      })
    ).toEqual({
      status: "install-projection",
      outcome: "no-op",
      tree
    });
  });

  it("installs the fresh projection returned after a native move fault", () => {
    const tree = { revision: "fresh-after-failure" } as const;

    expect(
      settleBookmarkTransportResponse({
        ok: true,
        data: { status: "failed", error: "controlled move failure", tree }
      })
    ).toEqual({
      status: "install-projection",
      outcome: "failed",
      error: "controlled move failure",
      tree
    });
  });

  it("requires a refresh after a stale source or transport rejection", () => {
    expect(
      settleBookmarkTransportResponse({ ok: false, error: "Bookmark was not found" })
    ).toEqual({
      status: "refresh-required",
      error: "Bookmark was not found"
    });
  });

  it("installs a known rejected-operation projection before surfacing the error", () => {
    const tree = { revision: "fresh-planning-rejection" } as const;

    expect(
      settleBookmarkTransportResponse({
        ok: false,
        error: "Bookmark was not found",
        tree
      })
    ).toEqual({
      status: "install-projection",
      outcome: "failed",
      error: "Bookmark was not found",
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
