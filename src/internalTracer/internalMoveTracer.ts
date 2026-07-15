import type { WriteThroughOutcome } from "../background/bookmarkOperationDispatcher";
import type { PortableBookmarkBackup, PortableBookmarkBackupResult } from "../bookmarks/portableBookmarkBackup";
import type { SupportBundlePrepareResult } from "../diagnostics/supportDiagnostics";
import type { OriginatingPageContextView } from "../background/originatingPageContext";
import type { SemanticBookmarkNode } from "../bookmarks/categoryHomeLocator";
import { projectCanonicalTree } from "../bookmarks/canonicalTree";
import type {
  FloatingBookmarkWorkspace,
  FloatingBookmarkWorkspaceState
} from "../floating/floatingBookmarkWorkspace";

export type InternalMoveTracerSelection = Readonly<{
  bookmarkId?: string;
  categoryId?: string;
}>;

export type InternalMoveTracerPhase =
  | "idle"
  | "hydrating"
  | "ready"
  | "moving"
  | "saving"
  | "exporting"
  | "preparing-diagnostics"
  | "settled"
  | "failed"
  | "disposed";

export type InternalMoveTracerState = Readonly<{
  workspaceState: FloatingBookmarkWorkspaceState;
  originatingPageContext: OriginatingPageContextView;
  selection: InternalMoveTracerSelection;
  phase: InternalMoveTracerPhase;
  lastOutcomeStatus?: WriteThroughOutcome["status"];
  lastPortableBackup?: Readonly<{ status: PortableBookmarkBackupResult["status"]; filename?: string; omittedNodes?: number }>;
  supportBundle?: SupportBundlePrepareResult;
  failure?: "hydrate-failed" | "refresh-failed" | "move-failed" | "save-failed" | "backup-failed" | "support-bundle-failed";
}>;

export type InternalMoveTracerChoice = Readonly<{
  id: string;
  label: string;
}>;

export type PortableBookmarkBackupDownloader = (backup: PortableBookmarkBackup) => void;
export type SupportBundleDownloader = (bundle: SupportBundlePrepareResult) => void;

export type InternalMoveTracerChoices = Readonly<{
  bookmarks: readonly InternalMoveTracerChoice[];
  categories: readonly InternalMoveTracerChoice[];
}>;

export type InternalMoveTracer = Readonly<{
  start(): Promise<void>;
  refresh(): Promise<void>;
  selectBookmark(bookmarkId: string | undefined): void;
  selectCategory(categoryId: string | undefined): void;
  move(): Promise<WriteThroughOutcome>;
  refreshOriginatingPageContext(): Promise<OriginatingPageContextView>;
  saveOriginatingPage(): Promise<WriteThroughOutcome>;
  exportPortableBookmarkBackup(download: PortableBookmarkBackupDownloader): Promise<PortableBookmarkBackupResult>;
  prepareSupportBundle(): Promise<SupportBundlePrepareResult>;
  downloadPreparedSupportBundle(download: SupportBundleDownloader): SupportBundlePrepareResult;
  subscribe(listener: (state: InternalMoveTracerState) => void): () => void;
  state(): InternalMoveTracerState;
  dispose(): void;
}>;

const EMPTY_INTERNAL_MOVE_TRACER_CHOICES: InternalMoveTracerChoices = Object.freeze({
  bookmarks: Object.freeze([]),
  categories: Object.freeze([])
});
const internalMoveTracerChoiceCache = new WeakMap<object, InternalMoveTracerChoices>();

export type InternalMoveTracerMoveBlockedCode =
  | "workspace-not-current"
  | "bookmark-not-selected"
  | "category-not-selected"
  | "originating-page-context-unavailable"
  | "move-in-progress"
  | "disposed";

export class InternalMoveTracerMoveBlocked extends Error {
  readonly kind = "internal-move-tracer-move-blocked";
  readonly name = "InternalMoveTracerMoveBlocked";

  constructor(readonly code: InternalMoveTracerMoveBlockedCode) {
    super(code);
  }
}

export function createInternalMoveTracer(input: Readonly<{
  workspace: FloatingBookmarkWorkspace;
}>): InternalMoveTracer {
  let workspaceState = input.workspace.state();
  let originatingPageContext: OriginatingPageContextView = {
    status: "unavailable",
    code: "source-context-required"
  };
  let bookmarkId: string | undefined;
  let categoryId: string | undefined;
  let phase: InternalMoveTracerPhase = "idle";
  let lastOutcomeStatus: WriteThroughOutcome["status"] | undefined;
  let lastPortableBackup: InternalMoveTracerState["lastPortableBackup"]
  let supportBundle: SupportBundlePrepareResult | undefined;
  let failure: InternalMoveTracerState["failure"];
  let disposed = false;
  const listeners = new Set<(state: InternalMoveTracerState) => void>();
  let originatingPageContextRefreshQueued = false;
  const unsubscribeWorkspace = input.workspace.subscribe((next) => {
    workspaceState = next;
    notify();
  });
  const unsubscribeOriginatingPageContextInvalidation = input.workspace.subscribeOriginatingPageContextInvalidation(() => {
    originatingPageContext = { status: "unavailable", code: "source-context-required" };
    notify();
    scheduleOriginatingPageContextRefresh();
  });

  function state(): InternalMoveTracerState {
    return {
      workspaceState,
      originatingPageContext,
      selection: {
        ...(bookmarkId === undefined ? {} : { bookmarkId }),
        ...(categoryId === undefined ? {} : { categoryId })
      },
      phase,
      ...(lastOutcomeStatus === undefined ? {} : { lastOutcomeStatus }),
      ...(lastPortableBackup === undefined ? {} : { lastPortableBackup }),
      ...(supportBundle === undefined ? {} : { supportBundle }),
      ...(failure === undefined ? {} : { failure })
    };
  }

  function notify(): void {
    const next = state();
    [...listeners].forEach((listener) => listener(next));
  }

  function requireActive(): void {
    if (disposed) throw new InternalMoveTracerMoveBlocked("disposed");
  }

  async function refreshOriginatingPageContext(): Promise<OriginatingPageContextView> {
    requireActive();
    originatingPageContext = await input.workspace.readOriginatingPageContext();
    notify();
    return originatingPageContext;
  }

  function scheduleOriginatingPageContextRefresh(): void {
    if (disposed || phase === "hydrating" || phase === "disposed") return;
    if (originatingPageContextRefreshQueued) return;
    originatingPageContextRefreshQueued = true;
    queueMicrotask(() => {
      originatingPageContextRefreshQueued = false;
      if (disposed || phase === "hydrating" || phase === "disposed") return;
      void refreshOriginatingPageContext().catch(() => undefined);
    });
  }

  async function synchronize(
    operation: "hydrate" | "refresh"
  ): Promise<void> {
    requireActive();
    phase = "hydrating";
    failure = undefined;
    notify();
    try {
      await input.workspace[operation]();
      workspaceState = input.workspace.state();
      await refreshOriginatingPageContext();
      phase = "ready";
      notify();
    } catch (error) {
      workspaceState = input.workspace.state();
      phase = "failed";
      failure = operation === "hydrate" ? "hydrate-failed" : "refresh-failed";
      notify();
      throw error;
    }
  }

  return {
    start: () => synchronize("hydrate"),
    refresh: () => synchronize("refresh"),
    refreshOriginatingPageContext,
    selectBookmark(nextBookmarkId) {
      requireActive();
      bookmarkId = nextBookmarkId || undefined;
      notify();
    },
    selectCategory(nextCategoryId) {
      requireActive();
      categoryId = nextCategoryId || undefined;
      notify();
    },
    async move() {
      requireActive();
      if (phase === "moving" || phase === "saving" || phase === "exporting" || phase === "preparing-diagnostics") throw new InternalMoveTracerMoveBlocked("move-in-progress");
      if (workspaceState.status !== "current") {
        throw new InternalMoveTracerMoveBlocked("workspace-not-current");
      }
      if (!bookmarkId) throw new InternalMoveTracerMoveBlocked("bookmark-not-selected");
      if (!categoryId) throw new InternalMoveTracerMoveBlocked("category-not-selected");

      phase = "moving";
      failure = undefined;
      lastOutcomeStatus = undefined;
      lastPortableBackup = undefined;
      supportBundle = undefined;
      notify();
      try {
        const outcome = await input.workspace.execute({
          type: "move-bookmark",
          bookmarkId,
          destination: { type: "category-folder", folderId: categoryId }
        });
        workspaceState = input.workspace.state();
        phase = "settled";
        lastOutcomeStatus = outcome.status;
        notify();
        return outcome;
      } catch (error) {
        workspaceState = input.workspace.state();
        phase = "failed";
        failure = "move-failed";
        notify();
        throw error;
      }
    },
    async saveOriginatingPage() {
      requireActive();
      if (phase === "moving" || phase === "saving" || phase === "exporting" || phase === "preparing-diagnostics") throw new InternalMoveTracerMoveBlocked("move-in-progress");
      if (workspaceState.status !== "current") {
        throw new InternalMoveTracerMoveBlocked("workspace-not-current");
      }
      if (!categoryId) throw new InternalMoveTracerMoveBlocked("category-not-selected");
      if (originatingPageContext.status !== "available") {
        throw new InternalMoveTracerMoveBlocked("originating-page-context-unavailable");
      }

      phase = "saving";
      failure = undefined;
      lastOutcomeStatus = undefined;
      lastPortableBackup = undefined;
      supportBundle = undefined;
      notify();
      try {
        const outcome = await input.workspace.saveOriginatingPage({
          contextId: originatingPageContext.contextId,
          destination: { type: "category-folder", folderId: categoryId }
        });
        workspaceState = input.workspace.state();
        await refreshOriginatingPageContext();
        phase = "settled";
        lastOutcomeStatus = outcome.status;
        notify();
        return outcome;
      } catch (error) {
        workspaceState = input.workspace.state();
        phase = "failed";
        failure = "save-failed";
        notify();
        throw error;
      }
    },
    async exportPortableBookmarkBackup(download) {
      requireActive();
      if (phase === "moving" || phase === "saving" || phase === "exporting" || phase === "preparing-diagnostics") throw new InternalMoveTracerMoveBlocked("move-in-progress");

      phase = "exporting";
      failure = undefined;
      lastOutcomeStatus = undefined;
      lastPortableBackup = undefined;
      supportBundle = undefined;
      notify();
      try {
        if (input.workspace.preparePortableBookmarkBackup === undefined) {
          throw new Error("portable-bookmark-backup-unavailable");
        }
        const backup = await input.workspace.preparePortableBookmarkBackup();
        workspaceState = input.workspace.state();
        if (backup.status === "available") {
          download(backup);
          lastPortableBackup = {
            status: backup.status,
            filename: backup.filename,
            omittedNodes: backup.counts.omittedNodes
          };
        } else {
          lastPortableBackup = { status: backup.status };
        }
        phase = "settled";
        notify();
        return backup;
      } catch (error) {
        workspaceState = input.workspace.state();
        phase = "failed";
        failure = "backup-failed";
        notify();
        throw error;
      }
    },
    async prepareSupportBundle() {
      requireActive();
      if (phase === "moving" || phase === "saving" || phase === "exporting" || phase === "preparing-diagnostics") throw new InternalMoveTracerMoveBlocked("move-in-progress");

      phase = "preparing-diagnostics";
      failure = undefined;
      lastOutcomeStatus = undefined;
      lastPortableBackup = undefined;
      supportBundle = undefined;
      notify();
      try {
        if (input.workspace.prepareSupportBundle === undefined) {
          throw new Error("support-bundle-unavailable");
        }
        const bundle = await input.workspace.prepareSupportBundle();
        workspaceState = input.workspace.state();
        supportBundle = bundle;
        phase = "settled";
        notify();
        return bundle;
      } catch (error) {
        workspaceState = input.workspace.state();
        phase = "failed";
        failure = "support-bundle-failed";
        notify();
        throw error;
      }
    },
    downloadPreparedSupportBundle(download) {
      requireActive();
      if (supportBundle === undefined) throw new InternalMoveTracerMoveBlocked("workspace-not-current");
      download(supportBundle);
      return supportBundle;
    },    subscribe(listener) {
      if (disposed) return () => undefined;
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    state,
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribeWorkspace();
      unsubscribeOriginatingPageContextInvalidation();
      input.workspace.dispose();
      workspaceState = input.workspace.state();
      phase = "disposed";
      notify();
      listeners.clear();
    }
  };
}

export function deriveInternalMoveTracerChoices(
  workspaceState: FloatingBookmarkWorkspaceState
): InternalMoveTracerChoices {
  const snapshot = workspaceState.snapshot;
  if (!snapshot) return EMPTY_INTERNAL_MOVE_TRACER_CHOICES;
  const cached = internalMoveTracerChoiceCache.get(snapshot);
  if (cached) return cached;

  const bookmarks: InternalMoveTracerChoice[] = [];
  collectBookmarks(snapshot.roots, [], bookmarks);
  const categories = projectCanonicalTree(snapshot).categoryFolders
    .map((folder) => ({ id: folder.id, label: folder.title || folder.id }));
  const choices: InternalMoveTracerChoices = Object.freeze({
    bookmarks: Object.freeze(bookmarks),
    categories: Object.freeze(categories)
  });
  internalMoveTracerChoiceCache.set(snapshot, choices);
  return choices;
}

function collectBookmarks(
  nodes: readonly SemanticBookmarkNode[],
  path: readonly string[],
  output: InternalMoveTracerChoice[]
): void {
  for (const node of nodes) {
    const title = node.title || node.id;
    const nextPath = node.rootRole === "root" ? path : [...path, title];
    if (node.kind === "bookmark") {
      output.push({ id: node.id, label: nextPath.join(" / ") });
    }
    collectBookmarks(node.children, nextPath, output);
  }
}
