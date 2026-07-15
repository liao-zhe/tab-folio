import { projectCanonicalTree, canonicalBookmarkUrl, type BookmarkDeleteBatchIntent, type CanonicalBookmarkFact } from "./canonicalTree";
import type { PlatformTreeProjection } from "./categoryHomeLocator";
import type { OperationItemResult, WriteThroughOutcome } from "../background/bookmarkOperationDispatcher";

export type DuplicateReviewMember = Readonly<{
  nativeId: string;
  title: string;
  url: string;
  canonicalUrl: string;
  parentId?: string;
  siblingIndex: number;
  siblingIds: readonly string[];
  ancestorPath: readonly string[];
  dateAdded?: number;
}>;

export type DuplicateReviewDeletionCandidate = Readonly<{
  groupId: string;
  nativeId: string;
  title: string;
  url: string;
  canonicalUrl: string;
  parentId?: string;
  siblingIndex: number;
  siblingIds: readonly string[];
  ancestorPath: readonly string[];
}>;

export type DuplicateReviewSelection = Readonly<{
  deletionCount: number;
  deleteBookmarkIds: readonly string[];
  deleteBookmarks: readonly DuplicateReviewDeletionCandidate[];
}>;

export type DuplicateReviewGroupStatus =
  | "included"
  | "excluded"
  | "stale"
  | "settled"
  | "failed"
  | "outcome-unknown";

export type DuplicateReviewSyntheticResult = Readonly<{
  status: "excluded" | "stale" | "keeper-required" | "confirmation-required" | "no-deletions-selected" | "outcome-unknown";
  code: string;
}>;

export type DuplicateReviewGroup = Readonly<{
  groupId: string;
  canonicalUrl: string;
  status: DuplicateReviewGroupStatus;
  members: readonly DuplicateReviewMember[];
  recommendedKeeperId: string;
  keeperId?: string;
  staleMemberIds?: readonly string[];
  result?: OperationItemResult | DuplicateReviewSyntheticResult;
}>;

export type DuplicateReviewConfirmation = Readonly<{
  confirmed: true;
  deletionCount: number;
  deleteBookmarkIds: readonly string[];
  deleteBookmarks: readonly DuplicateReviewDeletionCandidate[];
}>;

export type DuplicateReview = Readonly<{
  token: string;
  revision: number;
  phase: "ready" | "applying";
  groups: readonly DuplicateReviewGroup[];
  selection: DuplicateReviewSelection;
  confirmation?: DuplicateReviewConfirmation;
  lastApply?: Readonly<{ status: WriteThroughOutcome["status"]; code?: string }>;
}>;

export type DuplicateReviewState =
  | Readonly<{ status: "idle" }>
  | Readonly<{ status: "generating"; review?: DuplicateReview }>
  | Readonly<{ status: "ready"; review: DuplicateReview }>
  | Readonly<{ status: "applying"; review: DuplicateReview }>
  | Readonly<{ status: "disposed" }>;

export type DuplicateReviewApplyReportGroup = Readonly<{
  groupId: string;
  canonicalUrl: string;
  keeperId?: string;
  status: DuplicateReviewGroupStatus;
  deleteBookmarkIds: readonly string[];
  result?: DuplicateReviewGroup["result"];
}>;

export type DuplicateReviewApplyReport = Readonly<{
  operation: "duplicate-review";
  deletionCount: number;
  groups: readonly DuplicateReviewApplyReportGroup[];
}>;

export type DuplicateReviewApplyResult = Readonly<{
  status: "applied" | "partial" | "rejected" | "indeterminate";
  review: DuplicateReview;
  report: DuplicateReviewApplyReport;
}>;

export type DuplicateReviewWorkspace = Readonly<{
  readSnapshot(): Promise<PlatformTreeProjection>;
  installSnapshot?(snapshot: PlatformTreeProjection): void | Promise<void>;
}>;

export type DuplicateReviewDispatcher = Readonly<{
  dispatch(operation: BookmarkDeleteBatchIntent): Promise<WriteThroughOutcome>;
}>;

export type DuplicateReviewModule = Readonly<{
  generate(): Promise<DuplicateReview>;
  chooseKeeper(groupId: string, keeperId: string): Promise<DuplicateReview>;
  exclude(groupId: string, excluded?: boolean): Promise<DuplicateReview>;
  reconcile(): Promise<DuplicateReview>;
  confirm(): Promise<DuplicateReview>;
  apply(): Promise<DuplicateReviewApplyResult>;
  clear(): void;
  subscribe(listener: (state: DuplicateReviewState) => void): () => void;
  getState(): DuplicateReviewState;
  dispose(): void;
}>;

export type DuplicateReviewModuleInput = Readonly<{
  workspace: DuplicateReviewWorkspace;
  dispatcher: DuplicateReviewDispatcher;
  nextToken?: () => string;
}>;

const SYNTHETIC_RESULTS = {
  excluded: { status: "excluded", code: "user-excluded" },
  stale: { status: "stale", code: "duplicate-review-member-stale" },
  keeperRequired: { status: "keeper-required", code: "duplicate-review-keeper-required" },
  confirmationRequired: { status: "confirmation-required", code: "duplicate-review-confirmation-required" },
  noDeletionsSelected: { status: "no-deletions-selected", code: "duplicate-review-no-deletions-selected" },
  outcomeUnknown: { status: "outcome-unknown", code: "native-outcome-unknown" }
} as const satisfies Readonly<Record<string, DuplicateReviewSyntheticResult>>;

export function createDuplicateReviewModule({
  workspace,
  dispatcher,
  nextToken = defaultToken
}: DuplicateReviewModuleInput): DuplicateReviewModule {
  const listeners = new Set<(state: DuplicateReviewState) => void>();
  let state: DuplicateReviewState = { status: "idle" };
  let disposed = false;
  let activeGeneration = 0;
  let activeApply = 0;

  function publish(next: DuplicateReviewState): void {
    state = disposed ? { status: "disposed" } : next;
    for (const listener of [...listeners]) listener(state);
  }

  function requireReadyReview(): DuplicateReview {
    if (state.status !== "ready") throw new Error("duplicate-review-unavailable");
    return state.review;
  }

  async function generate(): Promise<DuplicateReview> {
    if (disposed) throw new Error("duplicate-review-disposed");
    const run = ++activeGeneration;
    publish({ status: "generating" });
    const snapshot = await workspace.readSnapshot();
    if (disposed || run !== activeGeneration) throw new Error("duplicate-review-cancelled");
    const review = buildDuplicateReview(snapshot, nextToken());
    publish({ status: "ready", review });
    return review;
  }

  async function chooseKeeper(groupId: string, keeperId: string): Promise<DuplicateReview> {
    const review = requireReadyReview();
    const next = advanceRevision({
      ...review,
      confirmation: undefined,
      groups: review.groups.map((group) => {
        if (group.groupId !== groupId) return group;
        if (!group.members.some((member) => member.nativeId === keeperId)) {
          throw new Error("duplicate-review-keeper-invalid");
        }
        return { ...group, status: "included", keeperId, result: undefined, staleMemberIds: undefined };
      })
    });
    publish({ status: "ready", review: next });
    return next;
  }

  async function exclude(groupId: string, excluded = true): Promise<DuplicateReview> {
    const review = requireReadyReview();
    const next = advanceRevision({
      ...review,
      confirmation: undefined,
      groups: review.groups.map((group) => {
        if (group.groupId !== groupId) return group;
        return excluded
          ? { ...group, status: "excluded", result: SYNTHETIC_RESULTS.excluded }
          : { ...group, status: "included", result: undefined, staleMemberIds: undefined };
      })
    });
    publish({ status: "ready", review: next });
    return next;
  }

  async function reconcile(): Promise<DuplicateReview> {
    const review = requireReadyReview();
    const snapshot = await workspace.readSnapshot();
    const next = advanceRevision({ ...reconcileReview(review, snapshot), confirmation: undefined });
    publish({ status: "ready", review: next });
    return next;
  }

  async function confirm(): Promise<DuplicateReview> {
    const review = requireReadyReview();
    const snapshot = await workspace.readSnapshot();
    const reconciled = reconcileReview(review, snapshot);
    if (reconciled.groups.some(groupNeedsKeeper)) {
      const blocked = advanceRevision({
        ...reconciled,
        confirmation: undefined,
        groups: reconciled.groups.map((group) => groupNeedsKeeper(group)
          ? { ...group, result: SYNTHETIC_RESULTS.keeperRequired }
          : group)
      });
      publish({ status: "ready", review: blocked });
      return blocked;
    }
    const selection = selectionForReview(reconciled);
    const next = advanceRevision({
      ...reconciled,
      confirmation: {
        confirmed: true,
        deletionCount: selection.deletionCount,
        deleteBookmarkIds: selection.deleteBookmarkIds,
        deleteBookmarks: selection.deleteBookmarks
      }
    });
    publish({ status: "ready", review: next });
    return next;
  }

  async function apply(): Promise<DuplicateReviewApplyResult> {
    const review = requireReadyReview();
    if (review.confirmation === undefined) {
      const rejected = advanceRevision({
        ...review,
        lastApply: { status: "rejected", code: SYNTHETIC_RESULTS.confirmationRequired.code }
      });
      publish({ status: "ready", review: rejected });
      return applyResult("rejected", rejected);
    }

    const run = ++activeApply;
    const applying = { ...review, phase: "applying" as const };
    publish({ status: "applying", review: applying });
    const snapshot = await workspace.readSnapshot();
    if (disposed || run !== activeApply) throw new Error("duplicate-review-cancelled");
    const reconciled = reconcileReview(review, snapshot);
    const deleteBookmarkIds = deleteIdsForReview(reconciled);
    if (!sameOrderedIds(deleteBookmarkIds, review.confirmation.deleteBookmarkIds)) {
      const stale = advanceRevision({
        ...reconciled,
        confirmation: undefined,
        lastApply: { status: "rejected", code: SYNTHETIC_RESULTS.stale.code }
      });
      publish({ status: "ready", review: stale });
      return applyResult("rejected", stale);
    }
    if (deleteBookmarkIds.length === 0) {
      const empty = advanceRevision({
        ...reconciled,
        confirmation: undefined,
        lastApply: { status: "rejected", code: SYNTHETIC_RESULTS.noDeletionsSelected.code }
      });
      publish({ status: "ready", review: empty });
      return applyResult("rejected", empty);
    }

    const outcome = await dispatcher.dispatch({ type: "delete-bookmarks", bookmarkIds: deleteBookmarkIds });
    if (disposed || run !== activeApply) throw new Error("duplicate-review-cancelled");
    if ("snapshot" in outcome) await workspace.installSnapshot?.(outcome.snapshot);
    if (disposed || run !== activeApply) throw new Error("duplicate-review-cancelled");
    const merged = mergeApplyOutcome(reconciled, deleteBookmarkIds, outcome);
    publish({ status: "ready", review: merged.review });
    return merged.result;
  }

  return {
    generate,
    chooseKeeper,
    exclude,
    reconcile,
    confirm,
    apply,
    clear() {
      if (disposed) return;
      activeGeneration += 1;
      activeApply += 1;
      publish({ status: "idle" });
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

function buildDuplicateReview(snapshot: PlatformTreeProjection, token: string): DuplicateReview {
  const canonical = projectCanonicalTree(snapshot);
  const bookmarksById = new Map(canonical.allBookmarks.map((bookmark) => [bookmark.id, bookmark]));
  const groups = canonical.potentialDuplicateGroups.flatMap((group, index): DuplicateReviewGroup[] => {
    const members = group.bookmarkIds.flatMap((bookmarkId) => {
      const bookmark = bookmarksById.get(bookmarkId);
      return bookmark === undefined ? [] : [memberFromBookmark(bookmark, canonical.childrenOf(bookmark.parentId ?? ""))];
    });
    if (members.length < 2) return [];
    const keeperId = recommendKeeper(members);
    return [{
      groupId: `duplicate:${token}:${index}`,
      canonicalUrl: group.canonicalUrl,
      status: "included",
      members,
      recommendedKeeperId: keeperId
    }];
  });
  return withSelection({ token, revision: 1, phase: "ready", groups });
}

function memberFromBookmark(
  bookmark: CanonicalBookmarkFact,
  siblings: readonly { id: string }[]
): DuplicateReviewMember {
  const canonicalUrl = canonicalBookmarkUrl(bookmark.url);
  if (canonicalUrl === undefined) throw new Error("Duplicate Review member must have a canonical URL");
  const siblingIds = siblings.map((sibling) => sibling.id);
  return {
    nativeId: bookmark.id,
    title: bookmark.title,
    url: bookmark.url,
    canonicalUrl,
    parentId: bookmark.parentId,
    siblingIndex: siblingIds.indexOf(bookmark.id),
    siblingIds,
    ancestorPath: bookmark.path.slice(0, -1),
    ...(bookmark.dateAdded === undefined ? {} : { dateAdded: bookmark.dateAdded })
  };
}

function recommendKeeper(members: readonly DuplicateReviewMember[]): string {
  let best = members[0]!;
  for (const member of members.slice(1)) {
    if (member.dateAdded === undefined) continue;
    if (best.dateAdded === undefined || member.dateAdded < best.dateAdded) best = member;
  }
  return best.nativeId;
}

function reconcileReview(review: DuplicateReview, snapshot: PlatformTreeProjection): DuplicateReview {
  const canonical = projectCanonicalTree(snapshot);
  const bookmarksById = new Map(canonical.allBookmarks.map((bookmark) => [bookmark.id, bookmark]));
  return withSelection({
    ...review,
    phase: "ready",
    groups: review.groups.map((group) => reconcileGroup(group, bookmarksById, canonical))
  });
}

function reconcileGroup(
  group: DuplicateReviewGroup,
  bookmarksById: ReadonlyMap<string, CanonicalBookmarkFact>,
  canonical: ReturnType<typeof projectCanonicalTree>
): DuplicateReviewGroup {
  if (group.status === "settled" || group.status === "failed" || group.status === "outcome-unknown") return group;
  const staleMemberIds: string[] = [];
  const members = group.members.map((member) => {
    const current = bookmarksById.get(member.nativeId);
    if (current === undefined) {
      staleMemberIds.push(member.nativeId);
      return member;
    }
    const currentMember = memberFromBookmark(current, canonical.childrenOf(current.parentId ?? ""));
    if (!sameMemberBasis(member, currentMember)) staleMemberIds.push(member.nativeId);
    return currentMember;
  });
  if (staleMemberIds.length > 0) {
    return {
      ...group,
      status: "stale",
      members,
      staleMemberIds,
      result: SYNTHETIC_RESULTS.stale
    };
  }
  if (group.status === "excluded") return { ...group, members };
  return { ...group, status: "included", members, result: undefined, staleMemberIds: undefined };
}

function sameMemberBasis(left: DuplicateReviewMember, right: DuplicateReviewMember): boolean {
  return left.nativeId === right.nativeId
    && left.title === right.title
    && left.canonicalUrl === right.canonicalUrl
    && left.parentId === right.parentId
    && sameOrderedIds(left.siblingIds, right.siblingIds);
}

function deleteIdsForReview(review: DuplicateReview): readonly string[] {
  return review.groups.flatMap((group) => deleteIdsForGroup(group));
}

function deleteIdsForGroup(group: DuplicateReviewGroup): readonly string[] {
  return deleteCandidatesForGroup(group).map((candidate) => candidate.nativeId);
}

function deleteCandidatesForGroup(group: DuplicateReviewGroup): readonly DuplicateReviewDeletionCandidate[] {
  if (group.status !== "included" || group.keeperId === undefined) return [];
  return group.members
    .filter((member) => member.nativeId !== group.keeperId)
    .map((member) => ({
      groupId: group.groupId,
      nativeId: member.nativeId,
      title: member.title,
      url: member.url,
      canonicalUrl: member.canonicalUrl,
      parentId: member.parentId,
      siblingIndex: member.siblingIndex,
      siblingIds: member.siblingIds,
      ancestorPath: member.ancestorPath
    }));
}

function groupNeedsKeeper(group: DuplicateReviewGroup): boolean {
  return group.status === "included" && group.keeperId === undefined;
}

function selectionForReview(review: Pick<DuplicateReview, "groups">): DuplicateReviewSelection {
  const deleteBookmarks = review.groups.flatMap((group) => deleteCandidatesForGroup(group));
  return {
    deletionCount: deleteBookmarks.length,
    deleteBookmarkIds: deleteBookmarks.map((candidate) => candidate.nativeId),
    deleteBookmarks
  };
}

function withSelection(review: Omit<DuplicateReview, "selection"> & Partial<Pick<DuplicateReview, "selection">>): DuplicateReview {
  return { ...review, selection: selectionForReview(review) };
}

function mergeApplyOutcome(
  review: DuplicateReview,
  deleteBookmarkIds: readonly string[],
  outcome: WriteThroughOutcome
): Readonly<{ review: DuplicateReview; result: DuplicateReviewApplyResult }> {
  const resultByDeletedId = new Map<string, OperationItemResult>();
  for (const item of outcome.report.items) {
    const bookmarkId = deleteBookmarkIds[item.inputIndex];
    if (bookmarkId !== undefined) resultByDeletedId.set(bookmarkId, item);
  }
  const groups = review.groups.map((group) => mergeGroupApplyOutcome(group, resultByDeletedId));
  const next = advanceRevision({
    ...review,
    phase: "ready",
    confirmation: undefined,
    groups,
    lastApply: {
      status: outcome.status,
      ...("code" in outcome ? { code: outcome.code } : {})
    }
  });
  return { review: next, result: applyResult(statusFromOutcome(outcome), next, deleteBookmarkIds) };
}

function mergeGroupApplyOutcome(
  group: DuplicateReviewGroup,
  resultByDeletedId: ReadonlyMap<string, OperationItemResult>
): DuplicateReviewGroup {
  const deleteIds = deleteIdsForGroup(group);
  if (deleteIds.length === 0) return group;
  const results = deleteIds.map((id) => resultByDeletedId.get(id) ?? missingDeleteResult(id));
  if (results.every((result) => result.status === "applied" && result.code === "bookmark-deleted")) {
    return { ...group, status: "settled", result: results[0] };
  }
  if (results.some((result) => result.status === "indeterminate")) {
    return { ...group, status: "outcome-unknown", result: SYNTHETIC_RESULTS.outcomeUnknown };
  }
  return { ...group, status: "failed", result: results.find((result) => result.status !== "applied") ?? results[0] };
}

function missingDeleteResult(bookmarkId: string): OperationItemResult {
  return {
    inputIndex: -1,
    status: "indeterminate",
    code: "native-outcome-unknown",
    nativeId: bookmarkId,
    diagnostic: "The delete report did not include this bookmark"
  };
}

function applyResult(
  status: DuplicateReviewApplyResult["status"],
  review: DuplicateReview,
  submittedDeleteBookmarkIds?: readonly string[]
): DuplicateReviewApplyResult {
  const reportDeleteBookmarkIds = submittedDeleteBookmarkIds ?? deleteIdsForReview(review);
  return {
    status,
    review,
    report: {
      operation: "duplicate-review",
      deletionCount: reportDeleteBookmarkIds.length,
      groups: review.groups.map((group) => {
        const deleteBookmarkIds = reportDeleteIdsForGroup(group, submittedDeleteBookmarkIds);
        return {
          groupId: group.groupId,
          canonicalUrl: group.canonicalUrl,
          keeperId: group.keeperId,
          status: group.status,
          deleteBookmarkIds,
          ...(group.result === undefined ? {} : { result: group.result })
        };
      })
    }
  };
}

function reportDeleteIdsForGroup(
  group: DuplicateReviewGroup,
  submittedDeleteBookmarkIds?: readonly string[]
): readonly string[] {
  if (submittedDeleteBookmarkIds === undefined) return deleteIdsForGroup(group);
  const memberIds = new Set(group.members.map((member) => member.nativeId));
  return submittedDeleteBookmarkIds.filter((bookmarkId) => memberIds.has(bookmarkId));
}

function statusFromOutcome(outcome: WriteThroughOutcome): DuplicateReviewApplyResult["status"] {
  if (outcome.status === "completed") return "applied";
  if (outcome.status === "indeterminate") return "indeterminate";
  if (outcome.status === "partial") return "partial";
  return "rejected";
}

function sameOrderedIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function advanceRevision(review: DuplicateReview): DuplicateReview {
  return withSelection({ ...review, revision: review.revision + 1, phase: "ready" });
}

function defaultToken(): string {
  return Math.random().toString(36).slice(2);
}
