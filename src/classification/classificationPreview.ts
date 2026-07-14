import { locateCategoryHome, type PlatformTreeProjection, type SemanticBookmarkNode } from "../bookmarks/categoryHomeLocator";
import type {
  ApplyClassificationPreviewOperation,
  OperationItemResult,
  WriteThroughOutcome
} from "../background/bookmarkOperationDispatcher";
import type { BookmarkSaveDestination } from "../bookmarks/canonicalTree";

const MAX_CLASSIFICATION_PREVIEW_ITEMS = 1_000;
const UNCATEGORIZED_TITLE = "\u672a\u5206\u7c7b";

export type ClassificationPreviewDestination =
  | Readonly<{ type: "category-folder"; folderId: string; title: string }>
  | Readonly<{ type: "uncategorized"; title: typeof UNCATEGORIZED_TITLE }>;

export type ClassificationBasis = Readonly<{
  bookmarkId: string;
  title: string;
  url: string;
  parentId?: string;
  ancestorPath: readonly string[];
}>;

export type ClassificationProposal = Readonly<{
  source: "local-rule" | "manual";
  destination: ClassificationPreviewDestination;
  reason: string;
}>;

export type ClassificationPreviewItemStatus =
  | "applicable"
  | "unchanged"
  | "excluded"
  | "stale"
  | "unavailable"
  | "target-invalid"
  | "settled"
  | "failed"
  | "outcome-unknown";

export type ClassificationPreviewSyntheticResultStatus = "excluded" | "stale" | "unavailable" | "target-invalid" | "outcome-unknown";

export type ClassificationPreviewSyntheticResult = Readonly<{
  status: ClassificationPreviewSyntheticResultStatus;
  code: string;
}>;

export type ClassificationPreviewItem = Readonly<{
  previewId: string;
  inputIndex: number;
  bookmarkId: string;
  basis: ClassificationBasis;
  proposal: ClassificationProposal;
  status: ClassificationPreviewItemStatus;
  result?: OperationItemResult | ClassificationPreviewSyntheticResult;
}>;

const PREVIEW_RESULTS = {
  excluded: { status: "excluded", code: "user-excluded" },
  stale: { status: "stale", code: "classification-basis-stale" },
  unavailable: { status: "unavailable", code: "bookmark-unavailable" },
  targetInvalid: { status: "target-invalid", code: "classification-target-invalid" },
  outcomeUnknown: { status: "outcome-unknown", code: "native-outcome-unknown" }
} as const satisfies Readonly<Record<string, ClassificationPreviewSyntheticResult>>;

export type ClassificationPreview = Readonly<{
  token: string;
  revision: number;
  phase: "ready" | "applying";
  items: readonly ClassificationPreviewItem[];
  lastApply?: Readonly<{ status: WriteThroughOutcome["status"]; code?: string }>;
}>;

export type ClassificationPreviewState =
  | Readonly<{ status: "idle" }>
  | Readonly<{ status: "generating" }>
  | Readonly<{ status: "ready"; preview: ClassificationPreview }>
  | Readonly<{ status: "applying"; preview: ClassificationPreview }>
  | Readonly<{ status: "disposed" }>;

export type ClassificationPreviewGenerateCommand = Readonly<{
  bookmarkIds: readonly string[];
}>;

export type ClassificationPreviewApplyReport = Readonly<{
  operation: "apply-classification-preview";
  items: readonly Readonly<{
    previewId: string;
    bookmarkId: string;
    status: ClassificationPreviewItemStatus;
    result?: ClassificationPreviewItem["result"];
  }>[];
}>;

export type ClassificationPreviewApplyResult = Readonly<{
  status: "applied" | "partial" | "rejected" | "indeterminate";
  preview: ClassificationPreview;
  report: ClassificationPreviewApplyReport;
}>;

export type ClassificationPreviewDispatcher = Readonly<{
  dispatch(operation: ApplyClassificationPreviewOperation): Promise<WriteThroughOutcome>;
}>;

export type ClassificationPreviewWorkspace = Readonly<{
  readSnapshot(): Promise<PlatformTreeProjection>;
}>;

export type ClassificationPreviewModule = Readonly<{
  generate(command: ClassificationPreviewGenerateCommand): Promise<ClassificationPreview>;
  revise(previewId: string, destination: ClassificationPreviewDestination): Promise<ClassificationPreview>;
  exclude(previewId: string, excluded?: boolean): Promise<ClassificationPreview>;
  reconcile(): Promise<ClassificationPreview>;
  apply(): Promise<ClassificationPreviewApplyResult>;
  clear(): void;
  cancel(): void;
  subscribe(listener: (state: ClassificationPreviewState) => void): () => void;
  getState(): ClassificationPreviewState;
  dispose(): void;
}>;

export type ClassificationPreviewModuleInput = Readonly<{
  workspace: ClassificationPreviewWorkspace;
  dispatcher: ClassificationPreviewDispatcher;
  nextToken?: () => string;
}>;

export function createClassificationPreviewModule({
  workspace,
  dispatcher,
  nextToken = defaultToken
}: ClassificationPreviewModuleInput): ClassificationPreviewModule {
  const listeners = new Set<(state: ClassificationPreviewState) => void>();
  let state: ClassificationPreviewState = { status: "idle" };
  let activeGeneration = 0;
  let activeApply = 0;
  let disposed = false;

  function publish(next: ClassificationPreviewState): void {
    state = disposed ? { status: "disposed" } : next;
    for (const listener of [...listeners]) listener(state);
  }

  function requireReadyPreview(): ClassificationPreview {
    if (state.status !== "ready") throw new Error("classification-preview-unavailable");
    return state.preview;
  }

  async function generate(command: ClassificationPreviewGenerateCommand): Promise<ClassificationPreview> {
    if (disposed) throw new Error("classification-preview-disposed");
    if (state.status === "generating" || state.status === "applying") throw new Error("classification-preview-busy");
    const generation = ++activeGeneration;
    publish({ status: "generating" });
    const snapshot = await workspace.readSnapshot();
    if (disposed || generation !== activeGeneration) throw new Error("classification-preview-cancelled");
    const preview = buildPreview(snapshot, command.bookmarkIds, nextToken());
    publish({ status: "ready", preview });
    return preview;
  }

  async function revise(previewId: string, destination: ClassificationPreviewDestination): Promise<ClassificationPreview> {
    const preview = requireReadyPreview();
    const snapshot = await workspace.readSnapshot();
    const revised = updateItem(preview, previewId, (item) => reconfirmManualRevision(item, destination, snapshot));
    publish({ status: "ready", preview: advanceReadyRevision(revised) });
    return requireReadyPreview();
  }

  async function exclude(previewId: string, excluded = true): Promise<ClassificationPreview> {
    const preview = requireReadyPreview();
    const snapshot = await workspace.readSnapshot();
    const revised = updateItem(preview, previewId, (item) => {
      const reconfirmed = reconcileItem(item, snapshot);
      return excluded
        ? { ...reconfirmed, status: "excluded", result: PREVIEW_RESULTS.excluded }
        : { ...reconfirmed, result: undefined };
    });
    publish({ status: "ready", preview: advanceReadyRevision(revised) });
    return requireReadyPreview();
  }

  async function reconcile(): Promise<ClassificationPreview> {
    const preview = requireReadyPreview();
    const snapshot = await workspace.readSnapshot();
    const next = reconcilePreview(preview, snapshot);
    publish({ status: "ready", preview: next });
    return next;
  }

  async function apply(): Promise<ClassificationPreviewApplyResult> {
    if (disposed) throw new Error("classification-preview-disposed");
    const base = requireReadyPreview();
    const applyRun = ++activeApply;
    publish({ status: "applying", preview: { ...base, phase: "applying" } });
    const snapshot = await workspace.readSnapshot();
    if (disposed || applyRun !== activeApply) throw new Error("classification-preview-cancelled");
    const current = reconcilePreview(base, snapshot);
    if (disposed) throw new Error("classification-preview-disposed");
    const applicable = current.items.filter((item) => item.status === "applicable");
    const applying = { ...current, phase: "applying" as const };
    publish({ status: "applying", preview: applying });
    if (applicable.length === 0) {
      const ready = advanceReadyRevision({ ...current, lastApply: { status: "rejected", code: "all-items-rejected" } });
      publish({ status: "ready", preview: ready });
      return { status: "rejected", preview: ready, report: previewReport(ready) };
    }
    const operation: ApplyClassificationPreviewOperation = {
      type: "apply-classification-preview",
      items: applicable.map((item) => ({
        bookmarkId: item.bookmarkId,
        destination: toBookmarkSaveDestination(item.proposal.destination)
      }))
    };
    const outcome = await dispatcher.dispatch(operation);
    const merged = mergeApplyOutcome(current, applicable, outcome);
    if (!disposed && applyRun === activeApply) publish({ status: "ready", preview: merged });
    return {
      status: outcome.status === "completed" ? "applied" : outcome.status,
      preview: merged,
      report: previewReport(merged)
    };
  }
  return {
    generate,
    revise,
    exclude,
    reconcile,
    apply,
    clear() {
      if (disposed) return;
      activeGeneration += 1;
      activeApply += 1;
      publish({ status: "idle" });
    },
    cancel() {
      activeGeneration += 1;
      if (state.status === "generating") publish({ status: "idle" });
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    },
    getState() {
      return state;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      activeGeneration += 1;
      activeApply += 1;
      publish({ status: "disposed" });
      listeners.clear();
    }
  };
}

function indexSnapshot(snapshot: PlatformTreeProjection): Readonly<{ byId: ReadonlyMap<string, SemanticBookmarkNode> }> {
  const nodes = flattenNodes(snapshot.roots);
  return { byId: new Map(nodes.map((node) => [node.id, node])) };
}

export function buildPreview(
  snapshot: PlatformTreeProjection,
  bookmarkIds: readonly string[],
  token: string
): ClassificationPreview {
  const { byId } = indexSnapshot(snapshot);
  const categoryHome = locateCategoryHome(snapshot);
  const categoryFolders = categoryHome.status === "resolved"
    ? (byId.get(categoryHome.folderId)?.children.filter((node) => node.kind === "folder") ?? [])
    : [];
  const selected = uniqueOrdered(bookmarkIds).slice(0, MAX_CLASSIFICATION_PREVIEW_ITEMS);
  const items = selected.flatMap((bookmarkId, index): ClassificationPreviewItem[] => {
    const bookmark = byId.get(bookmarkId);
    if (!bookmark || bookmark.kind !== "bookmark" || !bookmark.url) return [];
    const basis = basisFor(bookmark, byId);
    const proposal = localProposal(basis, categoryFolders);
    return [{
      previewId: `classification:${token}:${index}`,
      inputIndex: index,
      bookmarkId,
      basis,
      proposal,
      status: itemStatusForDestination(bookmark, proposal.destination)
    }];
  });
  return { token, revision: 1, phase: "ready", items };
}

function reconcilePreview(preview: ClassificationPreview, snapshot: PlatformTreeProjection): ClassificationPreview {
  return advanceReadyRevision({
    ...preview,
    items: preview.items.map((item) => reconcileItem(item, snapshot))
  });
}

function localProposal(
  basis: ClassificationBasis,
  categoryFolders: readonly SemanticBookmarkNode[]
): ClassificationProposal {
  const haystack = normalize(`${basis.title} ${basis.url} ${basis.ancestorPath.join(" ")}`);
  const match = categoryFolders.find((folder) => {
    const title = normalize(folder.title);
    return title.length > 0 && haystack.includes(title);
  });
  if (!match) {
    return {
      source: "local-rule",
      destination: { type: "uncategorized", title: UNCATEGORIZED_TITLE },
      reason: "no-local-category-match"
    };
  }
  return {
    source: "local-rule",
    destination: { type: "category-folder", folderId: match.id, title: match.title },
    reason: "matched-category-title"
  };
}

function reconcileItem(item: ClassificationPreviewItem, snapshot: PlatformTreeProjection): ClassificationPreviewItem {
  if (item.status === "settled" || item.status === "failed" || item.status === "outcome-unknown") return item;
  const { byId } = indexSnapshot(snapshot);
  const bookmark = byId.get(item.bookmarkId);
  if (!bookmark || bookmark.kind !== "bookmark" || !bookmark.url) {
    return { ...item, status: "unavailable", result: PREVIEW_RESULTS.unavailable };
  }
  const basis = basisFor(bookmark, byId);
  const stableSatisfiedTargetRename = isStableSatisfiedTargetRename(item, basis, bookmark, byId);
  if (!sameBasis(item.basis, basis) && !stableSatisfiedTargetRename) {
    return { ...item, status: "stale", result: PREVIEW_RESULTS.stale };
  }
  const basisItem = stableSatisfiedTargetRename ? { ...item, basis } : item;
  if (basisItem.proposal.destination.type === "category-folder") {
    const target = byId.get(basisItem.proposal.destination.folderId);
    if (!target || target.kind !== "folder") {
      return { ...basisItem, status: "target-invalid", result: PREVIEW_RESULTS.targetInvalid };
    }
    const proposal = target.title === basisItem.proposal.destination.title
      ? basisItem.proposal
      : { ...basisItem.proposal, destination: { ...basisItem.proposal.destination, title: target.title } };
    if (basisItem.status === "excluded") {
      return { ...basisItem, proposal, status: "excluded", result: PREVIEW_RESULTS.excluded };
    }
    return { ...basisItem, proposal, status: itemStatusForDestination(bookmark, proposal.destination), result: undefined };
  }
  if (basisItem.status === "excluded") {
    return { ...basisItem, status: "excluded", result: PREVIEW_RESULTS.excluded };
  }
  return { ...basisItem, status: itemStatusForDestination(bookmark, basisItem.proposal.destination), result: undefined };
}

function isStableSatisfiedTargetRename(
  item: ClassificationPreviewItem,
  basis: ClassificationBasis,
  bookmark: SemanticBookmarkNode,
  byId: ReadonlyMap<string, SemanticBookmarkNode>
): boolean {
  if (item.proposal.destination.type !== "category-folder") return false;
  const target = byId.get(item.proposal.destination.folderId);
  if (target?.kind !== "folder") return false;
  if (bookmark.parentId !== item.proposal.destination.folderId) return false;
  if (
    item.basis.bookmarkId !== basis.bookmarkId
    || item.basis.title !== basis.title
    || item.basis.url !== basis.url
    || item.basis.parentId !== basis.parentId
  ) return false;
  return sameAncestorPathExceptFinalTitle(
    item.basis.ancestorPath,
    basis.ancestorPath,
    item.proposal.destination.title,
    target.title
  );
}

function sameAncestorPathExceptFinalTitle(
  previous: readonly string[],
  current: readonly string[],
  previousTitle: string,
  currentTitle: string
): boolean {
  if (previous.length === 0 || previous.length !== current.length) return false;
  const lastIndex = previous.length - 1;
  return previous[lastIndex] === previousTitle
    && current[lastIndex] === currentTitle
    && previous.slice(0, lastIndex).every((value, index) => value === current[index]);
}
function reconfirmManualRevision(
  item: ClassificationPreviewItem,
  destination: ClassificationPreviewDestination,
  snapshot: PlatformTreeProjection
): ClassificationPreviewItem {
  const { byId } = indexSnapshot(snapshot);
  const bookmark = byId.get(item.bookmarkId);
  if (!bookmark || bookmark.kind !== "bookmark" || !bookmark.url) {
    return { ...item, status: "unavailable", result: PREVIEW_RESULTS.unavailable };
  }
  if (destination.type === "category-folder") {
    const target = byId.get(destination.folderId);
    if (!target || target.kind !== "folder") {
      return {
        ...item,
        basis: basisFor(bookmark, byId),
        proposal: { source: "manual", destination, reason: "manual-destination" },
        status: "target-invalid",
        result: PREVIEW_RESULTS.targetInvalid
      };
    }
    destination = { ...destination, title: target.title };
  }
  const basis = basisFor(bookmark, byId);
  const proposal = { source: "manual" as const, destination, reason: "manual-destination" };
  return {
    ...item,
    basis,
    proposal,
    status: itemStatusForDestination(bookmark, destination),
    result: undefined
  };
}

function mergeApplyOutcome(
  preview: ClassificationPreview,
  submitted: readonly ClassificationPreviewItem[],
  outcome: WriteThroughOutcome
): ClassificationPreview {
  const submittedByIndex = new Map(submitted.map((item, index) => [index, item]));
  const resultByPreviewId = new Map<string, OperationItemResult>();
  for (const result of outcome.report.items) {
    const item = submittedByIndex.get(result.inputIndex);
    if (item) resultByPreviewId.set(item.previewId, result);
  }
  const indeterminate = outcome.status === "indeterminate";
  return advanceReadyRevision({
    ...preview,
    lastApply: { status: outcome.status, ...("code" in outcome ? { code: outcome.code } : {}) },
    items: preview.items.map((item) => {
      const result = resultByPreviewId.get(item.previewId);
      if (!result) return item;
      if (indeterminate || result.status === "indeterminate") {
        return { ...item, status: "outcome-unknown", result: PREVIEW_RESULTS.outcomeUnknown };
      }
      if (result.status === "applied" || result.status === "unchanged") return { ...item, status: "settled", result };
      if (result.status === "failed" || result.status === "rejected" || result.status === "not-attempted") {
        return { ...item, status: "failed", result };
      }
      return item;
    })
  });
}

function itemStatusForDestination(
  bookmark: SemanticBookmarkNode,
  destination: ClassificationPreviewDestination
): ClassificationPreviewItemStatus {
  return destination.type === "category-folder" && bookmark.parentId === destination.folderId
    ? "unchanged"
    : "applicable";
}
function basisFor(bookmark: SemanticBookmarkNode, byId: ReadonlyMap<string, SemanticBookmarkNode>): ClassificationBasis {
  return {
    bookmarkId: bookmark.id,
    title: bookmark.title,
    url: bookmark.url ?? "",
    ...(bookmark.parentId === undefined ? {} : { parentId: bookmark.parentId }),
    ancestorPath: ancestorPath(bookmark, byId)
  };
}

function ancestorPath(bookmark: SemanticBookmarkNode, byId: ReadonlyMap<string, SemanticBookmarkNode>): readonly string[] {
  const path: string[] = [];
  let parentId = bookmark.parentId;
  while (parentId) {
    const parent = byId.get(parentId);
    if (!parent) break;
    path.unshift(parent.title);
    parentId = parent.parentId;
  }
  return path;
}

function sameBasis(left: ClassificationBasis, right: ClassificationBasis): boolean {
  return left.bookmarkId === right.bookmarkId
    && left.title === right.title
    && left.url === right.url
    && left.parentId === right.parentId
    && left.ancestorPath.length === right.ancestorPath.length
    && left.ancestorPath.every((value, index) => value === right.ancestorPath[index]);
}

function updateItem(
  preview: ClassificationPreview,
  previewId: string,
  update: (item: ClassificationPreviewItem) => ClassificationPreviewItem
): ClassificationPreview {
  return { ...preview, items: preview.items.map((item) => item.previewId === previewId ? update(item) : item) };
}

function advanceReadyRevision(preview: ClassificationPreview): ClassificationPreview {
  return { ...preview, revision: preview.revision + 1, phase: "ready" };
}

function previewReport(preview: ClassificationPreview): ClassificationPreviewApplyReport {
  return {
    operation: "apply-classification-preview",
    items: preview.items.map((item) => ({
      previewId: item.previewId,
      bookmarkId: item.bookmarkId,
      status: item.status,
      ...(item.result === undefined ? {} : { result: item.result })
    }))
  };
}

function toBookmarkSaveDestination(destination: ClassificationPreviewDestination): BookmarkSaveDestination {
  return destination.type === "category-folder"
    ? { type: "category-folder", folderId: destination.folderId }
    : { type: "uncategorized" };
}

function uniqueOrdered(input: readonly string[]): string[] {
  const seen = new Set<string>();
  const output: string[] = [];
  for (const value of input) {
    if (seen.has(value)) continue;
    seen.add(value);
    output.push(value);
  }
  return output;
}

function flattenNodes(nodes: readonly SemanticBookmarkNode[]): SemanticBookmarkNode[] {
  return nodes.flatMap((node) => [node, ...flattenNodes(node.children)]);
}

function normalize(input: string): string {
  return input.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function defaultToken(): string {
  return Math.random().toString(36).slice(2);
}
