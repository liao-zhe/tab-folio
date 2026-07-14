import type { PlatformTreeProjection } from "../bookmarks/categoryHomeLocator";
import { projectCanonicalTree } from "../bookmarks/canonicalTree";
import type { FloatingBookmarkWorkspaceState } from "./floatingBookmarkWorkspace";
import type {
  ProviderBookmarkSearchCommand,
  ProviderBookmarkSearchResponse
} from "../provider/bookmarkSearchProvider";

export type WorkspaceSearchSessionSearch = (
  command: ProviderBookmarkSearchCommand
) => Promise<ProviderBookmarkSearchResponse>;

export type WorkspaceSearchSessionState =
  | Readonly<{ status: "empty" }>
  | Readonly<{
      status: "active";
      currentQuery: string;
      previousQuery?: string;
      candidateBookmarkIds: readonly string[];
    }>
  | Readonly<{ status: "disposed" }>;

export type WorkspaceSearchSessionResult =
  | ProviderBookmarkSearchResponse
  | Readonly<{
      status: "snapshot-not-current";
      workspaceStatus: Exclude<FloatingBookmarkWorkspaceState["status"], "current">;
    }>
  | Readonly<{ status: "disposed" }>;

export type WorkspaceSearchSessionMode = "fresh" | "refine-previous";

type WorkspaceSearchSessionDependencies = Readonly<{
  workspace: Readonly<{ state(): FloatingBookmarkWorkspaceState }>;
  searchProviderBookmarks: WorkspaceSearchSessionSearch;
}>;

type SearchRecord = Readonly<{
  query: string;
  previousQuery?: string;
  candidates: readonly CandidateReference[];
}>;

type CandidateReference = Readonly<{
  bookmarkId: string;
  title: string;
  url: string;
}>;

const maxFollowUpCandidates = 5;

export function createWorkspaceSearchSession({
  workspace,
  searchProviderBookmarks
}: WorkspaceSearchSessionDependencies): Readonly<{
  search(
    query: string,
    options?: Readonly<{ mode?: WorkspaceSearchSessionMode; signal?: AbortSignal }>
  ): Promise<WorkspaceSearchSessionResult>;
  clear(): void;
  dispose(): void;
  state(): WorkspaceSearchSessionState;
}> {
  let disposed = false;
  let current: SearchRecord | undefined;
  let generation = 0;

  async function search(
    query: string,
    options: Readonly<{ mode?: WorkspaceSearchSessionMode; signal?: AbortSignal }> = {}
  ): Promise<WorkspaceSearchSessionResult> {
    if (disposed) return { status: "disposed" };
    const workspaceState = workspace.state();
    if (workspaceState.status !== "current") {
      return { status: "snapshot-not-current", workspaceStatus: workspaceState.status };
    }

    const normalizedQuery = normalizeQuery(query);
    const token = ++generation;
    const command = buildCommand(
      normalizedQuery,
      options,
      workspaceState.snapshot,
      current
    );
    const result = await searchProviderBookmarks(command);
    if (!disposed && token === generation && result.status === "ready") {
      current = {
        query: result.query,
        ...(command.previousQuery === undefined ? {} : { previousQuery: command.previousQuery }),
        candidates: captureCandidates(workspaceState.snapshot, result)
      };
    }
    return result;
  }

  function clear(): void {
    if (disposed) return;
    current = undefined;
    generation += 1;
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    current = undefined;
    generation += 1;
  }

  function state(): WorkspaceSearchSessionState {
    if (disposed) return { status: "disposed" };
    if (!current) return { status: "empty" };
    return {
      status: "active",
      currentQuery: current.query,
      ...(current.previousQuery === undefined ? {} : { previousQuery: current.previousQuery }),
      candidateBookmarkIds: current.candidates.map((candidate) => candidate.bookmarkId)
    };
  }

  return { search, clear, dispose, state };
}

function buildCommand(
  query: string,
  options: Readonly<{ mode?: WorkspaceSearchSessionMode; signal?: AbortSignal }>,
  snapshot: PlatformTreeProjection,
  previous: SearchRecord | undefined
): ProviderBookmarkSearchCommand {
  if (options.mode !== "refine-previous" || previous === undefined) {
    return {
      query,
      ...(options.signal === undefined ? {} : { signal: options.signal })
    };
  }
  const candidateBookmarkIds = revalidateCandidates(snapshot, previous.candidates);
  if (candidateBookmarkIds.length === 0) {
    return {
      query,
      ...(options.signal === undefined ? {} : { signal: options.signal })
    };
  }
  return {
    query,
    previousQuery: previous.query,
    candidateBookmarkIds,
    ...(options.signal === undefined ? {} : { signal: options.signal })
  };
}

function captureCandidates(
  snapshot: PlatformTreeProjection,
  result: Extract<ProviderBookmarkSearchResponse, { status: "ready" }>
): readonly CandidateReference[] {
  const tree = projectCanonicalTree(snapshot);
  return result.bookmarkResults
    .slice(0, maxFollowUpCandidates)
    .flatMap((item) => {
      const node = tree.node(item.bookmarkId);
      return node?.kind === "bookmark" && node.url
        ? [{ bookmarkId: node.id, title: node.title, url: node.url }]
        : [];
    });
}

function revalidateCandidates(
  snapshot: PlatformTreeProjection,
  candidates: readonly CandidateReference[]
): readonly string[] {
  const tree = projectCanonicalTree(snapshot);
  return candidates.flatMap((candidate) => {
    const node = tree.node(candidate.bookmarkId);
    return node?.kind === "bookmark"
      && node.title === candidate.title
      && node.url === candidate.url
      ? [candidate.bookmarkId]
      : [];
  }).slice(0, maxFollowUpCandidates);
}

function normalizeQuery(query: string): string {
  return query.trim().replace(/\s+/g, " ");
}
