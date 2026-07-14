import type { PlatformTreeProjection } from "../bookmarks/categoryHomeLocator";
import {
  projectCanonicalTree,
  type BookmarkSearchDocument,
  type CanonicalTree
} from "../bookmarks/canonicalTree";
import type { FloatingBookmarkWorkspaceState } from "./floatingBookmarkWorkspace";

export type WorkspaceLocalSearchMatchReason = "title" | "url" | "location" | "provider";
type LocalWorkspaceSearchMatchReason = Exclude<WorkspaceLocalSearchMatchReason, "provider">;

export type WorkspaceLocalSearchResult = Readonly<{
  bookmarkId: string;
  title: string;
  domain: string;
  location: readonly string[];
  matchReasons: readonly WorkspaceLocalSearchMatchReason[];
}>;

export type WorkspaceLocalSearchReady = Readonly<{
  status: "ready";
  query: string;
  total: number;
  window: Readonly<{
    offset: number;
    limit: number;
  }>;
  results: readonly WorkspaceLocalSearchResult[];
}>;

export type WorkspaceLocalSearchResultSet =
  | WorkspaceLocalSearchReady
  | Readonly<{ status: "empty-query"; query: "" }>
  | Readonly<{
      status: "snapshot-not-current";
      workspaceStatus: Exclude<FloatingBookmarkWorkspaceState["status"], "current">;
    }>;

export type WorkspaceLocalSearchOpenResult =
  | Readonly<{ status: "opened"; bookmarkId: string; url: string }>
  | Readonly<{
      status: "unavailable";
      code: "snapshot-not-current" | "result-stale" | "open-action-unavailable";
    }>;

export type WorkspaceLocalSearch = Readonly<{
  search(
    query: string,
    window?: Readonly<{ offset?: number; limit?: number }>
  ): WorkspaceLocalSearchResultSet;
  open(bookmarkId: string): Promise<WorkspaceLocalSearchOpenResult>;
}>;

type WorkspaceLike = Readonly<{
  state(): FloatingBookmarkWorkspaceState;
}>;

type WorkspaceLocalSearchDependencies = Readonly<{
  workspace: WorkspaceLike;
  projectTree?: (snapshot: PlatformTreeProjection) => CanonicalTree;
  openUrl?: (url: string) => Promise<void> | void;
}>;

type CachedSnapshotProjection = {
  readonly snapshot: PlatformTreeProjection;
  readonly tree: CanonicalTree;
};

type RankedDocument = Readonly<{
  index: number;
  score: number;
  result: WorkspaceLocalSearchResult;
}>;

const defaultWindowLimit = 20;
const maxWindowLimit = 100;

export function createWorkspaceLocalSearch(
  dependencies: WorkspaceLocalSearchDependencies
): WorkspaceLocalSearch {
  const projectTree = dependencies.projectTree ?? projectCanonicalTree;
  let cached: CachedSnapshotProjection | undefined;

  function currentProjection(): { status: "current"; tree: CanonicalTree } | Exclude<WorkspaceLocalSearchResultSet, WorkspaceLocalSearchReady | { status: "empty-query" }> {
    const state = dependencies.workspace.state();
    if (state.status !== "current") {
      return { status: "snapshot-not-current", workspaceStatus: state.status };
    }
    if (cached?.snapshot !== state.snapshot) {
      cached = {
        snapshot: state.snapshot,
        tree: projectTree(state.snapshot)
      };
    }
    return { status: "current", tree: cached.tree };
  }

  function search(
    query: string,
    window: Readonly<{ offset?: number; limit?: number }> = {}
  ): WorkspaceLocalSearchResultSet {
    const normalizedQuery = normalizeQuery(query);
    if (!normalizedQuery) return { status: "empty-query", query: "" };

    const projection = currentProjection();
    if (projection.status !== "current") return projection;

    const queryTokens = tokenize(normalizedQuery);
    const matches = projection.tree.searchDocuments
      .map<RankedDocument | undefined>((document, index) => rankDocument(projection.tree, document, queryTokens, index))
      .filter((match): match is RankedDocument => match !== undefined)
      .sort((left, right) => right.score - left.score || left.index - right.index);
    const offset = normalizeWindowOffset(window.offset);
    const limit = normalizeWindowLimit(window.limit);
    return {
      status: "ready",
      query: normalizedQuery,
      total: matches.length,
      window: { offset, limit },
      results: matches.slice(offset, offset + limit).map((match) => match.result)
    };
  }

  async function open(bookmarkId: string): Promise<WorkspaceLocalSearchOpenResult> {
    const projection = currentProjection();
    if (projection.status !== "current") {
      return { status: "unavailable", code: "snapshot-not-current" };
    }

    const node = projection.tree.node(bookmarkId);
    if (node?.kind !== "bookmark" || !node.url) {
      return { status: "unavailable", code: "result-stale" };
    }
    if (!dependencies.openUrl) {
      return { status: "unavailable", code: "open-action-unavailable" };
    }
    await dependencies.openUrl(node.url);
    return { status: "opened", bookmarkId, url: node.url };
  }

  return { search, open };
}

function rankDocument(
  tree: CanonicalTree,
  document: BookmarkSearchDocument,
  queryTokens: readonly string[],
  index: number
): RankedDocument | undefined {
  const titleTokens = tokenize(document.title);
  const urlTokens = tokenize(urlSearchText(document.url));
  const locationTokens = tokenize([
    ...document.ancestorTitles,
    tree.assignmentOf(document.bookmarkId)?.title
  ].filter((part): part is string => Boolean(part)).join(" "));

  const fields = {
    title: titleTokens,
    url: urlTokens,
    location: locationTokens
  } satisfies Record<LocalWorkspaceSearchMatchReason, readonly string[]>;
  if (!queryTokens.every((token) => tokenMatchesField(token, fields.title)
    || tokenMatchesField(token, fields.url)
    || tokenMatchesField(token, fields.location))) {
    return undefined;
  }

  const matchReasons = (["title", "url", "location"] as const).filter((reason) =>
    queryTokens.some((token) => tokenMatchesField(token, fields[reason]))
  );
  const node = tree.node(document.bookmarkId);
  const url = node?.kind === "bookmark" && node.url ? node.url : document.url;
  const title = node?.title ?? document.title;
  return {
    index,
    score: scoreDocument(queryTokens, fields),
    result: {
      bookmarkId: document.bookmarkId,
      title,
      domain: bookmarkDomain(url),
      location: document.ancestorTitles,
      matchReasons
    }
  };
}

function scoreDocument(
  queryTokens: readonly string[],
  fields: Record<LocalWorkspaceSearchMatchReason, readonly string[]>
): number {
  return queryTokens.reduce((score, token) => {
    if (tokenMatchesField(token, fields.title)) return score + 100;
    if (tokenMatchesField(token, fields.url)) return score + 60;
    if (tokenMatchesField(token, fields.location)) return score + 30;
    return score;
  }, 0);
}

function tokenMatchesField(queryToken: string, fieldTokens: readonly string[]): boolean {
  return fieldTokens.some((fieldToken) => fieldToken.includes(queryToken));
}

function normalizeQuery(query: string): string {
  return query.trim().replace(/\s+/g, " ");
}

function tokenize(value: string): readonly string[] {
  return value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function urlSearchText(value: string): string {
  try {
    const url = new URL(value);
    return [url.hostname.replace(/^www\./, ""), url.pathname, url.href].join(" ");
  } catch {
    return value;
  }
}

function bookmarkDomain(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function normalizeWindowOffset(value: number | undefined): number {
  return Number.isFinite(value) && value !== undefined && value > 0 ? Math.floor(value) : 0;
}

function normalizeWindowLimit(value: number | undefined): number {
  if (!Number.isFinite(value) || value === undefined || value <= 0) return defaultWindowLimit;
  return Math.min(Math.floor(value), maxWindowLimit);
}
