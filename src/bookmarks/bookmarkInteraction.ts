import type {
  BookmarkMoveDestination,
  BookmarkMutationIntent,
  BookmarkReorderScope,
  CanonicalTree
} from "./canonicalTree";

type NativeBookmarkDragInteraction = Readonly<{
  source: "native" | "local";
  view: BookmarkReorderScope;
  action: Readonly<{
    type: "drag";
    sourceBookmarkId: string;
    targetBookmarkId: string;
    placement: "before" | "after";
  }>;
}>;

type NativeBookmarkDirectionInteraction = Readonly<{
  source: "native" | "local";
  view: BookmarkReorderScope;
  installedTree: Pick<CanonicalTree, "node" | "childrenOf" | "allBookmarks">;
  action: Readonly<{
    type: "direction";
    bookmarkId: string;
    direction: "up" | "down";
  }>;
}>;

type NativeBookmarkMoveInteraction = Readonly<{
  source: "native" | "local";
  view: BookmarkReorderScope;
  action: Readonly<{
    type: "move-to-category";
    bookmarkId: string;
    destination: BookmarkMoveDestination;
  }>;
}>;

type BookmarkInteraction =
  | NativeBookmarkDragInteraction
  | NativeBookmarkDirectionInteraction
  | NativeBookmarkMoveInteraction;

export type BookmarkInteractionResolution =
  | Readonly<{
      status: "submit-native" | "apply-local";
      intent: BookmarkMutationIntent;
    }>
  | Readonly<{
      status: "no-op";
      code: "sibling-edge";
      bookmarkId: string;
      direction: "up" | "down";
    }>
  | Readonly<{
      status: "rejected";
      code: "all-bookmarks-order-unsupported" | "all-bookmarks-not-destination";
    }>;

export type BookmarkTransportResponse<TTree> =
  | Readonly<{
      ok: true;
      data:
        | Readonly<{ status: "moved" | "unchanged"; tree: TTree }>
        | Readonly<{ status: "failed"; error: string; tree: TTree }>;
    }>
  | Readonly<{ ok: false; error: string; tree?: TTree }>;

export type BookmarkTransportSettlement<TTree> =
  | Readonly<{
      status: "install-projection";
      outcome: "moved" | "no-op";
      tree: TTree;
    }>
  | Readonly<{
      status: "install-projection";
      outcome: "failed";
      error: string;
      tree: TTree;
    }>
  | Readonly<{
      status: "refresh-required";
      error: string;
    }>;

// Final consumer: legacy host-page floating Bookmark workflow. Delete with A11.
export function resolveBookmarkInteraction(
  input: BookmarkInteraction
): BookmarkInteractionResolution {
  if (input.action.type === "move-to-category") {
    if (input.action.destination.type === "all-bookmarks") {
      return { status: "rejected", code: "all-bookmarks-not-destination" };
    }
    return {
      status: routeFor(input.source),
      intent: {
        type: "move-bookmark",
        bookmarkId: input.action.bookmarkId,
        destination: input.action.destination
      }
    };
  }

  if (input.view.type === "all-bookmarks") {
    return { status: "rejected", code: "all-bookmarks-order-unsupported" };
  }

  if (isDirectionInteraction(input)) {
    const source = input.installedTree.node(input.action.bookmarkId);
    const renderedBookmarkIds = new Set(
      input.installedTree.allBookmarks.map((bookmark) => bookmark.id)
    );
    const bookmarkSiblings = source?.parentId
      ? input.installedTree.childrenOf(source.parentId).filter((node) => renderedBookmarkIds.has(node.id))
      : [];
    const sourceIndex = bookmarkSiblings.findIndex((node) => node.id === input.action.bookmarkId);
    if (sourceIndex < 0) {
      return {
        status: "no-op",
        code: "sibling-edge",
        bookmarkId: input.action.bookmarkId,
        direction: input.action.direction
      };
    }
    const movesUp = input.action.direction === "up";
    const target = bookmarkSiblings[sourceIndex + (movesUp ? -1 : 1)];
    if (!target) {
      return {
        status: "no-op",
        code: "sibling-edge",
        bookmarkId: input.action.bookmarkId,
        direction: input.action.direction
      };
    }

    return {
      status: routeFor(input.source),
      intent: {
        type: "reorder-bookmark",
        sourceBookmarkId: input.action.bookmarkId,
        targetBookmarkId: target.id,
        placement: movesUp ? "before" : "after",
        scope: input.view
      }
    };
  }

  return {
    status: routeFor(input.source),
    intent: {
      type: "reorder-bookmark",
      sourceBookmarkId: input.action.sourceBookmarkId,
      targetBookmarkId: input.action.targetBookmarkId,
      placement: input.action.placement,
      scope: input.view
    }
  };
}

export function settleBookmarkTransportResponse<TTree>(
  response: BookmarkTransportResponse<TTree>
): BookmarkTransportSettlement<TTree> {
  if (!response.ok) {
    if (response.tree !== undefined) {
      return {
        status: "install-projection",
        outcome: "failed",
        error: response.error,
        tree: response.tree
      };
    }
    return { status: "refresh-required", error: response.error };
  }
  if (response.data.status === "failed") {
    return {
      status: "install-projection",
      outcome: "failed",
      error: response.data.error,
      tree: response.data.tree
    };
  }
  return {
    status: "install-projection",
    outcome: response.data.status === "moved" ? "moved" : "no-op",
    tree: response.data.tree
  };
}

function routeFor(source: "native" | "local"): "submit-native" | "apply-local" {
  return source === "native" ? "submit-native" : "apply-local";
}

function isDirectionInteraction(
  input: BookmarkInteraction
): input is NativeBookmarkDirectionInteraction {
  return input.action.type === "direction";
}
