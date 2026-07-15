import {
  projectCanonicalTree,
  type BookmarkMutationIntent
} from "../bookmarks/canonicalTree";
import type { PlatformTreeProjection } from "../bookmarks/categoryHomeLocator";
import type {
  ClassificationCompatibilityOperation,
  ImportCompatibilityOperation,
  OperationItemResult,
  WriteThroughOutcome
} from "./bookmarkOperationDispatcher";

type KnownWriteThroughOutcome = Exclude<WriteThroughOutcome, { status: "indeterminate" }>;

export class LegacyOperationError extends Error {
  readonly tree: PlatformTreeProjection;

  constructor(message: string, tree: PlatformTreeProjection) {
    super(message);
    this.name = "LegacyOperationError";
    this.tree = tree;
  }
}

// Final consumer: legacy floating runtime messages. Delete with A08/A11.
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
            error: item.diagnostic ?? item.code
          }]
    )),
    tree: known.snapshot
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
  return { status, categoryId: folderId, folderId, tree: known.snapshot };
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
    tree: known.snapshot
  };
}

export function toLegacyBookmarkMutationResult(
  outcome: WriteThroughOutcome,
  operation: BookmarkMutationIntent
) {
  const known = requireKnownOutcome(outcome);
  const item = known.report.items[0];
  if (!item || item.status === "rejected") throw operationError(known);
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
      error: item.diagnostic ?? item.code,
      tree: known.snapshot
    };
  }
  return {
    status: item.status === "applied" ? "moved" as const : "unchanged" as const,
    operation: operation.type,
    bookmarkId,
    parentId,
    tree: known.snapshot
  };
}

export function toLegacyDeleteCategoryResult(
  outcome: WriteThroughOutcome,
  folderId: string
) {
  const known = requireKnownOutcome(outcome);
  if (known.status === "rejected") throw operationError(known);
  const canonical = projectCanonicalTree(known.snapshot);
  const item = known.report.items[0];
  const transferFolder = canonical.categoryFolders.find(
    (folder) => normalizedTitle(folder.title) === normalizedTitle("\u672a\u5206\u7c7b")
  );
  const failed = item?.status === "failed"
    ? [{ id: folderId, title: "", error: item.diagnostic ?? item.code }]
    : [];
  return {
    status: failed.length > 0 ? "partial" as const : "deleted" as const,
    categoryId: failed.length > 0 ? folderId : canonical.categoryFolders[0]?.id,
    folderId,
    transferFolderId: transferFolder?.id,
    movedIds: [] as string[],
    failed,
    tree: known.snapshot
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
    tree: known.snapshot
  };
}

export function toLegacyClassificationResult(
  outcome: WriteThroughOutcome,
  operation: ClassificationCompatibilityOperation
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
            error: item.diagnostic ?? item.code
          }]
    )),
    tree: known.snapshot
  };
}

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
        error: item.diagnostic ?? item.code
      }];
    }),
    tree: known.snapshot
  };
}

function requireKnownOutcome(outcome: WriteThroughOutcome): KnownWriteThroughOutcome {
  if (outcome.status !== "indeterminate") return outcome;
  throw new Error(`${outcome.code}: ${outcome.report.items[0]?.diagnostic ?? "native state unavailable"}`);
}

function requireSuccessfulItem(outcome: KnownWriteThroughOutcome): OperationItemResult {
  const item = outcome.report.items[0];
  if (!item || (item.status !== "applied" && item.status !== "unchanged")) {
    throw operationError(outcome);
  }
  return item;
}

function requireNativeId(item: OperationItemResult): string {
  if (item.nativeId) return item.nativeId;
  throw new Error(`${item.code}: native id unavailable`);
}

function operationError(outcome: KnownWriteThroughOutcome): Error {
  const item = outcome.report.items.find(
    (candidate) => candidate.status !== "applied" && candidate.status !== "unchanged"
  );
  return new LegacyOperationError(
    item?.diagnostic ?? item?.code ?? outcome.status,
    outcome.snapshot
  );
}

function legacyDestinationId(
  destination: ClassificationCompatibilityOperation["items"][number]["destination"] | undefined
): string {
  return destination?.type === "category-folder" ? destination.folderId : "all";
}

function normalizedTitle(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}
