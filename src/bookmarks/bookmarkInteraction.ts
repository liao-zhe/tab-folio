import type {
  BookmarkMoveDestination,
  BookmarkMutationIntent,
  BookmarkReorderScope,
  CanonicalTree
} from "./canonicalTree";

type BookmarkInteractionSource = "native" | "local";

type BookmarkDragInteraction = Readonly<{
  source: BookmarkInteractionSource;
  view: BookmarkReorderScope;
  action: Readonly<{
    type: "drag";
    sourceBookmarkId: string;
    targetBookmarkId: string;
    placement: "before" | "after";
  }>;
}>;

type BookmarkDirectionInteraction = Readonly<{
  source: BookmarkInteractionSource;
  view: BookmarkReorderScope;
  installedTree: Pick<CanonicalTree, "node" | "childrenOf" | "allBookmarks">;
  action: Readonly<{
    type: "direction";
    bookmarkId: string;
    direction: "up" | "down";
  }>;
}>;

type BookmarkCategoryMoveInteraction = Readonly<{
  source: BookmarkInteractionSource;
  view: BookmarkReorderScope;
  action: Readonly<{
    type: "move-to-category";
    bookmarkId: string;
    destination: BookmarkMoveDestination;
  }>;
}>;

export type BookmarkInteraction =
  | BookmarkDragInteraction
  | BookmarkDirectionInteraction
  | BookmarkCategoryMoveInteraction;

export type BookmarkInteractionResolution =
  | Readonly<{
      status: "submit-native" | "apply-local";
      intent: BookmarkMutationIntent;
    }>
  | Readonly<{
      status: "no-op";
      code: "same-bookmark";
      bookmarkId: string;
    }>
  | Readonly<{
      status: "no-op";
      code: "sibling-edge";
      bookmarkId: string;
      direction: "up" | "down";
    }>
  | Readonly<{
      status: "rejected";
      code:
        | "all-bookmarks-order-unsupported"
        | "all-bookmarks-not-destination";
    }>;

export type BookmarkTransportResponse<TTree, TCode extends string = string> =
  | Readonly<{
      ok: true;
      data:
        | Readonly<{ status: "moved" | "unchanged"; tree: TTree }>
        | Readonly<{ status: "failed"; code: TCode; tree: TTree }>;
    }>
  | Readonly<{ ok: false; code: TCode; tree?: TTree }>;

export type BookmarkTransportSettlement<TTree, TCode extends string = string> =
  | Readonly<{
      status: "install-projection";
      outcome: "moved" | "no-op";
      tree: TTree;
    }>
  | Readonly<{
      status: "install-projection";
      outcome: "failed";
      code: TCode;
      tree: TTree;
    }>
  | Readonly<{
      status: "refresh-required";
      code: TCode;
    }>;

// Final consumer: legacy host-page floating Bookmark workflow. Delete with A11.
export function resolveBookmarkInteraction(
  input: BookmarkInteraction
): BookmarkInteractionResolution {
  if (isCategoryMoveInteraction(input)) {
    if (input.action.destination.type === "all-bookmarks") {
      return {
        status: "rejected",
        code: "all-bookmarks-not-destination"
      };
    }
    return routeIntent(input.source, {
      type: "move-bookmark",
      bookmarkId: input.action.bookmarkId,
      destination: input.action.destination
    });
  }

  if (input.view.type === "all-bookmarks") {
    return {
      status: "rejected",
      code: "all-bookmarks-order-unsupported"
    };
  }

  if (isDirectionInteraction(input)) return resolveDirectionInteraction(input);
  if (input.action.sourceBookmarkId === input.action.targetBookmarkId) {
    return {
      status: "no-op",
      code: "same-bookmark",
      bookmarkId: input.action.sourceBookmarkId
    };
  }
  return routeIntent(input.source, {
    type: "reorder-bookmark",
    sourceBookmarkId: input.action.sourceBookmarkId,
    targetBookmarkId: input.action.targetBookmarkId,
    placement: input.action.placement,
    scope: input.view
  });
}

export function settleBookmarkTransportResponse<TTree, TCode extends string>(
  response: BookmarkTransportResponse<TTree, TCode>
): BookmarkTransportSettlement<TTree, TCode> {
  if (!response.ok) {
    if (response.tree !== undefined) {
      return {
        status: "install-projection",
        outcome: "failed",
        code: response.code,
        tree: response.tree
      };
    }
    return {
      status: "refresh-required",
      code: response.code
    };
  }
  if (response.data.status === "failed") {
    return {
      status: "install-projection",
      outcome: "failed",
      code: response.data.code,
      tree: response.data.tree
    };
  }
  return {
    status: "install-projection",
    outcome: response.data.status === "moved" ? "moved" : "no-op",
    tree: response.data.tree
  };
}

export async function installAndSettleBookmarkTransportResponse<TTree, TCode extends string>(
  response:
    | BookmarkTransportResponse<TTree, TCode>
    | PromiseLike<BookmarkTransportResponse<TTree, TCode>>,
  installProjection: (tree: TTree) => void | Promise<void>
): Promise<BookmarkTransportSettlement<TTree, TCode>> {
  const settlement = settleBookmarkTransportResponse(await response);
  if (settlement.status === "install-projection") {
    await installProjection(settlement.tree);
  }
  return settlement;
}

function resolveDirectionInteraction(
  input: BookmarkDirectionInteraction
): BookmarkInteractionResolution {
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

  return routeIntent(input.source, {
    type: "reorder-bookmark",
    sourceBookmarkId: input.action.bookmarkId,
    targetBookmarkId: target.id,
    placement: movesUp ? "before" : "after",
    scope: input.view
  });
}

function routeIntent(
  source: BookmarkInteractionSource,
  intent: BookmarkMutationIntent
): Extract<BookmarkInteractionResolution, { status: "submit-native" | "apply-local" }> {
  return {
    status: source === "native" ? "submit-native" : "apply-local",
    intent
  };
}

function isDirectionInteraction(
  input: BookmarkInteraction
): input is BookmarkDirectionInteraction {
  return input.action.type === "direction";
}

function isCategoryMoveInteraction(
  input: BookmarkInteraction
): input is BookmarkCategoryMoveInteraction {
  return input.action.type === "move-to-category";
}
