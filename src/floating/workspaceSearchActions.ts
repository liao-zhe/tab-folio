import { projectCanonicalTree } from "../bookmarks/canonicalTree";
import type { FloatingBookmarkWorkspaceState } from "./floatingBookmarkWorkspace";
import type {
  ProviderBookmarkSearchResponse,
  ProviderWebSuggestion
} from "../provider/bookmarkSearchProvider";
import type {
  ProviderWebSuggestionSaveDestination,
  SaveProviderWebSuggestionOperation
} from "../bookmarks/providerWebSuggestionIntent";
import type { WorkspaceLocalSearchResult } from "./workspaceLocalSearch";
import { decodeBackgroundBookmarkUrl } from "../extension/backgroundBookmarkProtocol";

export type WorkspaceSearchResultGroups = Readonly<{
  savedBookmarks: Readonly<{
    kind: "saved-bookmark-results";
    label: "Bookmark Results";
    items: readonly WorkspaceLocalSearchResult[];
  }>;
  webSuggestions: Readonly<{
    kind: "unsaved-unverified-web-suggestions";
    label: "Web Suggestions";
    saved: false;
    verified: false;
    items: readonly ProviderWebSuggestion[];
  }>;
}>;

export type WorkspaceBookmarkResultOpenOutcome =
  | Readonly<{ status: "opened"; bookmarkId: string; url: string }>
  | Readonly<{
      status: "unavailable";
      code: "snapshot-not-current" | "result-stale" | "open-action-unavailable";
    }>;

export type WorkspaceWebSuggestionOpenOutcome =
  | Readonly<{ status: "opened"; url: string }>
  | Readonly<{
      status: "unavailable";
      code: "invalid-url" | "open-action-unavailable";
    }>;

export type WorkspaceWebSuggestionSaveOutcome<TOutcome = unknown> =
  | Readonly<{
      status: "submitted";
      operation: SaveProviderWebSuggestionOperation;
      outcome: TOutcome;
    }>
  | Readonly<{
      status: "unavailable";
      code: "invalid-url" | "missing-destination" | "save-action-unavailable";
    }>;

type WorkspaceLike = Readonly<{
  state(): FloatingBookmarkWorkspaceState;
}>;

type WorkspaceSearchActionDependencies<TSaveOutcome> = Readonly<{
  workspace: WorkspaceLike;
  openUrl?: (url: string) => Promise<void> | void;
  saveWebSuggestion?: (
    operation: SaveProviderWebSuggestionOperation
  ) => Promise<TSaveOutcome> | TSaveOutcome;
}>;

export function groupWorkspaceSearchResults(
  response: Extract<ProviderBookmarkSearchResponse, { status: "ready" }>
): WorkspaceSearchResultGroups {
  return {
    savedBookmarks: {
      kind: "saved-bookmark-results",
      label: "Bookmark Results",
      items: [...response.bookmarkResults]
    },
    webSuggestions: {
      kind: "unsaved-unverified-web-suggestions",
      label: "Web Suggestions",
      saved: false,
      verified: false,
      items: [...response.webSuggestions]
    }
  };
}

export function createWorkspaceSearchActions<TSaveOutcome = unknown>({
  workspace,
  openUrl,
  saveWebSuggestion
}: WorkspaceSearchActionDependencies<TSaveOutcome>): Readonly<{
  openBookmarkResult(bookmarkId: string): Promise<WorkspaceBookmarkResultOpenOutcome>;
  openWebSuggestion(suggestion: ProviderWebSuggestion): Promise<WorkspaceWebSuggestionOpenOutcome>;
  saveWebSuggestion(
    suggestion: ProviderWebSuggestion,
    destination?: ProviderWebSuggestionSaveDestination
  ): Promise<WorkspaceWebSuggestionSaveOutcome<TSaveOutcome>>;
}> {
  async function openBookmarkResult(bookmarkId: string): Promise<WorkspaceBookmarkResultOpenOutcome> {
    const state = workspace.state();
    if (state.status !== "current") {
      return { status: "unavailable", code: "snapshot-not-current" };
    }
    const node = projectCanonicalTree(state.snapshot).node(bookmarkId);
    if (node?.kind !== "bookmark" || !node.url) {
      return { status: "unavailable", code: "result-stale" };
    }
    if (!openUrl) return { status: "unavailable", code: "open-action-unavailable" };
    await openUrl(node.url);
    return { status: "opened", bookmarkId, url: node.url };
  }

  async function openWebSuggestion(
    suggestion: ProviderWebSuggestion
  ): Promise<WorkspaceWebSuggestionOpenOutcome> {
    const url = normalizeActionableWebSuggestionUrl(suggestion.url);
    if (!url) return { status: "unavailable", code: "invalid-url" };
    if (!openUrl) return { status: "unavailable", code: "open-action-unavailable" };
    await openUrl(url);
    return { status: "opened", url };
  }

  async function saveSuggestion(
    suggestion: ProviderWebSuggestion,
    destination?: ProviderWebSuggestionSaveDestination
  ): Promise<WorkspaceWebSuggestionSaveOutcome<TSaveOutcome>> {
    const url = normalizeActionableWebSuggestionUrl(suggestion.url);
    if (!url) return { status: "unavailable", code: "invalid-url" };
    if (!isCategoryDestination(destination)) {
      return { status: "unavailable", code: "missing-destination" };
    }
    if (!saveWebSuggestion) {
      return { status: "unavailable", code: "save-action-unavailable" };
    }
    const operation: SaveProviderWebSuggestionOperation = {
      type: "save-web-suggestion",
      title: suggestion.title,
      url,
      destination
    };
    const outcome = await saveWebSuggestion(operation);
    return { status: "submitted", operation, outcome };
  }

  return {
    openBookmarkResult,
    openWebSuggestion,
    saveWebSuggestion: saveSuggestion
  };
}

function normalizeActionableWebSuggestionUrl(value: string): string | undefined {
  const decoded = decodeBackgroundBookmarkUrl(value);
  if (!decoded.ok) return undefined;
  return new URL(decoded.value).toString();
}

function isCategoryDestination(
  input: ProviderWebSuggestionSaveDestination | undefined
): input is ProviderWebSuggestionSaveDestination {
  return input?.type === "category-folder" && typeof input.folderId === "string" && input.folderId.length > 0;
}
