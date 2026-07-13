import {
  projectCanonicalTree,
  type BookmarkMutationIntent
} from "../bookmarks/canonicalTree";
import type { PlatformTreeProjection } from "../bookmarks/categoryHomeLocator";
import type {
  ClassificationCompatibilityOperation,
  ImportCompatibilityOperation,
  MoveBookmarksOperation,
  OperationItemResult,
  SnapshotWriteThroughOutcome,
  WriteThroughOutcome
} from "./bookmarkOperationDispatcher";

type SuccessfulOperationItemResult = Extract<
  OperationItemResult,
  { status: "applied" | "unchanged" }
>;

type FailedOperationItemResult = Exclude<
  OperationItemResult,
  SuccessfulOperationItemResult
>;

type SnapshotLegacyOutcome = SnapshotWriteThroughOutcome &
  Pick<WriteThroughOutcome, "recovery">;

export type LegacyBookmarkFailureCode =
  | FailedOperationItemResult["code"]
  | Extract<WriteThroughOutcome, { status: "rejected" | "indeterminate" }>["code"]
  | "native-read-failed"
  | "invalid-legacy-outcome"
  | "unsupported-message"
  | "unexpected-background-failure";

export class LegacyOperationError extends Error {
  readonly code: LegacyBookmarkFailureCode;
  readonly tree?: PlatformTreeProjection;
  readonly diagnostic?: string;

  constructor(
    code: LegacyBookmarkFailureCode,
    tree?: PlatformTreeProjection,
    diagnostic?: string
  ) {
    super(code);
    this.name = "LegacyOperationError";
    this.code = code;
    this.tree = tree;
    this.diagnostic = diagnostic;
  }
}

export function toLegacyRuntimeFailureResponse(error: unknown): Readonly<{
  ok: false;
  code: LegacyBookmarkFailureCode;
  tree?: PlatformTreeProjection;
}> {
  if (error instanceof LegacyOperationError) {
    return {
      ok: false,
      code: error.code,
      ...(error.tree ? { tree: error.tree } : {})
    };
  }
  return {
    ok: false,
    code: "unexpected-background-failure"
  };
}

// Final consumers: legacy manual-write runtime messages. Delete with A08/A11.
export function toLegacyRemoveBookmarksResult(
  outcome: WriteThroughOutcome,
  bookmarkIds: readonly string[]
) {
  const known = requireKnownOutcome(outcome);
  return {
    removedIds: known.report.items.flatMap((item) => (
      item.status === "applied" && item.nativeId ? [item.nativeId] : []
    )),
    failed: known.report.items.flatMap((item) => (
      item.status === "applied" || item.status === "unchanged"
        ? []
        : [{
            id: item.nativeId ?? bookmarkIds[item.inputIndex] ?? "",
            code: item.code
          }]
    )),
    tree: known.snapshot,
    ...recoveryResponseMetadata(known)
  };
}

export function toLegacyCategoryCommandResult(outcome: WriteThroughOutcome) {
  const known = requireKnownOutcome(outcome);
  const item = requireSuccessfulItem(known);
  const folderId = requireNativeId(item);
  const status = item.code === "category-folder-created"
    ? "created" as const
    : item.code === "category-folder-reused"
      ? "reused" as const
      : item.code === "category-folder-renamed"
        ? "renamed" as const
        : "unchanged" as const;
  return {
    status,
    categoryId: folderId,
    folderId,
    tree: known.snapshot,
    ...recoveryResponseMetadata(known)
  };
}

export function toLegacySaveBookmarkResult(outcome: WriteThroughOutcome) {
  const known = requireKnownOutcome(outcome);
  const item = requireSuccessfulItem(known);
  const bookmarkId = requireNativeId(item);
  const assignment = projectCanonicalTree(known.snapshot).assignmentOf(bookmarkId);
  const categoryId = assignment?.id ?? "all";
  return {
    status: item.code === "bookmark-created" ? "created" as const : "duplicate" as const,
    bookmarkId,
    categoryId,
    folderId: categoryId,
    tree: known.snapshot,
    ...recoveryResponseMetadata(known)
  };
}

export function toLegacyBookmarkMutationResult(
  outcome: WriteThroughOutcome,
  operation: BookmarkMutationIntent
) {
  const known = requireKnownOutcome(outcome);
  const item = known.report.items[0];
  if (
    !item
    || item.status === "rejected"
    || item.status === "indeterminate"
    || item.status === "not-attempted"
  ) {
    throw operationError(known);
  }
  const bookmarkId = operation.type === "move-bookmark"
    ? operation.bookmarkId
    : operation.sourceBookmarkId;
  const parentId = operation.type === "move-bookmark"
    ? operation.destination.type === "category-folder" ? operation.destination.folderId : "all"
    : operation.scope.type === "category-folder" ? operation.scope.folderId : "all";
  if (item.status === "failed") {
    return {
      status: "failed" as const,
      operation: operation.type,
      bookmarkId,
      parentId,
      code: item.code,
      tree: known.snapshot,
      ...recoveryResponseMetadata(known)
    };
  }
  return {
    status: item.status === "applied" ? "moved" as const : "unchanged" as const,
    operation: operation.type,
    bookmarkId,
    parentId,
    tree: known.snapshot,
    ...recoveryResponseMetadata(known)
  };
}

export function toLegacyDeleteCategoryResult(
  outcome: WriteThroughOutcome,
  folderId: string
) {
  const known = requireKnownOutcome(outcome);
  if (known.status === "rejected") throw operationError(known);
  const details = known.report.details;
  if (!details || details.kind !== "category-folder-delete") {
    throw new Error("delete-category-folder: typed report details unavailable");
  }
  if (details.folderId !== folderId) {
    throw new Error(`delete-category-folder: expected ${folderId}, received ${details.folderId}`);
  }
  return {
    status: known.status === "partial" ? "partial" as const : "deleted" as const,
    categoryId: details.categoryId,
    folderId: details.folderId,
    transferFolderId: details.transferFolderId,
    movedIds: details.steps.flatMap((step) => (
      step.role === "transfer-bookmark" && step.status === "applied"
        ? [step.nativeId]
        : []
    )),
    failed: details.steps.flatMap((step) => (
      step.status === "failed"
        ? [{
            id: step.nativeId,
            title: step.title ?? "",
            code: step.code
          }]
        : []
    )),
    tree: known.snapshot,
    ...recoveryResponseMetadata(known)
  };
}

export function toLegacyReorderResult(
  outcome: WriteThroughOutcome,
  movedId: string
) {
  const known = requireKnownOutcome(outcome);
  const item = requireSuccessfulItem(known);
  const categoryHome = projectCanonicalTree(known.snapshot).categoryHome;
  return {
    status: item.status === "applied" ? "moved" as const : "unchanged" as const,
    movedId,
    parentId: categoryHome.status === "resolved" ? categoryHome.folderId : "",
    tree: known.snapshot,
    ...recoveryResponseMetadata(known)
  };
}

// Final consumer: legacy manual bulk-move caller. Delete with A11.
export function toLegacyMoveBookmarksResult(
  outcome: WriteThroughOutcome,
  operation: MoveBookmarksOperation
) {
  return toLegacyMoveBatchResult(outcome, operation);
}

// Final consumer: legacy Classification Preview caller. Delete with A14.
export function toLegacyClassificationResult(
  outcome: WriteThroughOutcome,
  operation: ClassificationCompatibilityOperation
) {
  return toLegacyMoveBatchResult(outcome, operation);
}

function toLegacyMoveBatchResult(
  outcome: WriteThroughOutcome,
  operation: MoveBookmarksOperation | ClassificationCompatibilityOperation
) {
  const known = requireKnownOutcome(outcome);
  return {
    status: known.status === "completed" ? "applied" as const : "partial" as const,
    movedIds: known.report.items.flatMap((item) => (
      item.status === "applied" && item.nativeId ? [item.nativeId] : []
    )),
    failed: known.report.items.flatMap((item) => (
      item.status === "applied" || item.status === "unchanged"
        ? []
        : [{
            id: operation.items[item.inputIndex]?.bookmarkId ?? item.nativeId ?? "",
            categoryId: legacyDestinationId(operation.items[item.inputIndex]?.destination),
            code: item.code
          }]
    )),
    tree: known.snapshot,
    ...recoveryResponseMetadata(known)
  };
}

// Final consumer: legacy Import Preview caller. Delete with A18.
export function toLegacyImportResult(
  outcome: WriteThroughOutcome,
  operation: ImportCompatibilityOperation
) {
  const known = requireKnownOutcome(outcome);
  return {
    status: known.status === "completed" ? "applied" as const : "partial" as const,
    createdIds: known.report.items.flatMap((item) => (
      item.code === "bookmark-created" && item.nativeId ? [item.nativeId] : []
    )),
    duplicateIds: known.report.items.flatMap((item) => (
      item.code === "bookmark-duplicate" && item.nativeId ? [item.nativeId] : []
    )),
    failed: known.report.items.flatMap((item) => {
      if (item.status === "applied" || item.status === "unchanged") return [];
      const source = operation.items[item.inputIndex];
      return [{
        previewId: source?.previewId,
        title: source?.title ?? "",
        url: source?.url ?? "",
        categoryId: legacyDestinationId(source?.destination),
        code: item.code
      }];
    }),
    tree: known.snapshot,
    ...recoveryResponseMetadata(known)
  };
}

function requireKnownOutcome(outcome: WriteThroughOutcome): SnapshotLegacyOutcome {
  if ("snapshot" in outcome) return outcome;
  throw new LegacyOperationError(
    outcome.code,
    undefined,
    outcome.report.items[0]?.diagnostic
  );
}

function recoveryResponseMetadata(
  outcome: SnapshotLegacyOutcome
): Pick<WriteThroughOutcome, "recovery"> {
  return outcome.recovery === undefined ? {} : { recovery: outcome.recovery };
}

function requireSuccessfulItem(
  outcome: SnapshotWriteThroughOutcome
): SuccessfulOperationItemResult {
  const item = outcome.report.items[0];
  if (!item || (item.status !== "applied" && item.status !== "unchanged")) {
    throw operationError(outcome);
  }
  return item;
}

function requireNativeId(item: SuccessfulOperationItemResult): string {
  return item.nativeId;
}

function operationError(outcome: SnapshotWriteThroughOutcome): Error {
  const item = outcome.report.items.find(
    (candidate) => candidate.status !== "applied" && candidate.status !== "unchanged"
  );
  return new LegacyOperationError(
    item?.code ?? "invalid-legacy-outcome",
    outcome.snapshot,
    item?.diagnostic
  );
}

function legacyDestinationId(
  destination: ClassificationCompatibilityOperation["items"][number]["destination"] | undefined
): string {
  return destination?.type === "category-folder" ? destination.folderId : "all";
}
