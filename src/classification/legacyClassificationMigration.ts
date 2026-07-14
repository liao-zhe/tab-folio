import { locateCategoryHome, type PlatformTreeProjection, type SemanticBookmarkNode } from "../bookmarks/categoryHomeLocator";
import type { BookmarkSaveDestination } from "../bookmarks/canonicalTree";
import type {
  ApplyClassificationPreviewOperation,
  OperationItemResult,
  WriteThroughOutcome
} from "../background/bookmarkOperationDispatcher";
import {
  DEFAULT_MIGRATION_LEDGER,
  type MigrationLedger,
  type MigrationLedgerEntry,
  type RepositoryReadResult,
  type TabFolioLocalStorageArea,
  type VersionedStorageRepository
} from "../storage/tabFolioStorageCoordinator";
import type { ClassificationBasis, ClassificationPreviewDestination } from "./classificationPreview";

/**
 * Temporary direct-upgrade reader for prototype bookmark-category overrides.
 * Retire it when TabFolio no longer supports direct upgrades from versions
 * that could have written `tabfolio.bookmarkCategories`.
 */
export const LEGACY_BOOKMARK_CATEGORIES_KEY = "tabfolio.bookmarkCategories";

const MAX_LEGACY_CLASSIFICATION_MIGRATION_ITEMS = 1_000;
const UNCATEGORIZED_TITLE = "\u672a\u5206\u7c7b";

type LegacyClassificationMigrationSyntheticResultStatus = "excluded" | "stale" | "unavailable" | "target-invalid" | "outcome-unknown";

type LegacyClassificationMigrationSyntheticResult = Readonly<{
  status: LegacyClassificationMigrationSyntheticResultStatus;
  code: string;
}>;

const MIGRATION_RESULTS = {
  excluded: { status: "excluded", code: "user-excluded" },
  stale: { status: "stale", code: "classification-basis-stale" },
  unavailable: { status: "unavailable", code: "bookmark-unavailable" },
  targetInvalid: { status: "target-invalid", code: "classification-target-invalid" },
  outcomeUnknown: { status: "outcome-unknown", code: "native-outcome-unknown" }
} as const satisfies Readonly<Record<string, LegacyClassificationMigrationSyntheticResult>>;

export type LegacyClassificationMigrationItemStatus =
  | "applicable"
  | "unchanged"
  | "excluded"
  | "stale"
  | "unavailable"
  | "target-invalid"
  | "settled"
  | "failed"
  | "outcome-unknown";

export type LegacyClassificationMigrationProposal = Readonly<{
  source: "legacy-override" | "manual";
  destination: ClassificationPreviewDestination;
  reason: string;
}>;

export type LegacyClassificationMigrationPreviewItem = Readonly<{
  previewId: string;
  inputIndex: number;
  bookmarkId: string;
  legacyCategoryId: string;
  basis?: ClassificationBasis;
  proposal: LegacyClassificationMigrationProposal;
  status: LegacyClassificationMigrationItemStatus;
  result?: OperationItemResult | LegacyClassificationMigrationSyntheticResult;
}>;

export type LegacyClassificationMigrationPreview = Readonly<{
  token: string;
  revision: number;
  phase: "ready" | "applying";
  items: readonly LegacyClassificationMigrationPreviewItem[];
  lastApply?: Readonly<{ status: WriteThroughOutcome["status"]; code?: string }>;
}>;

export type LegacyClassificationMigrationGenerateResult =
  | Readonly<{ status: "ready"; preview: LegacyClassificationMigrationPreview }>
  | Readonly<{ status: "terminal"; entry: MigrationLedgerEntry }>
  | Readonly<{ status: "unavailable"; code: "migration-ledger-unavailable" | "legacy-storage-unavailable" | "native-read-failed" }>;

export type LegacyClassificationMigrationApplyResult = Readonly<{
  status: "applied" | "partial" | "rejected" | "indeterminate";
  preview: LegacyClassificationMigrationPreview;
  report: LegacyClassificationMigrationApplyReport;
  terminal?: MigrationLedgerEntry;
}>;

export type LegacyClassificationMigrationApplyReport = Readonly<{
  operation: "apply-classification-preview";
  items: readonly Readonly<{
    previewId: string;
    bookmarkId: string;
    status: LegacyClassificationMigrationItemStatus;
    result?: LegacyClassificationMigrationPreviewItem["result"];
  }>[];
}>;

export type LegacyClassificationMigrationWorkspace = Readonly<{
  readSnapshot(): Promise<PlatformTreeProjection>;
}>;

export type LegacyClassificationMigrationDispatcher = Readonly<{
  dispatch(operation: ApplyClassificationPreviewOperation): Promise<WriteThroughOutcome>;
}>;

export type LegacyClassificationMigrationPreviewModule = Readonly<{
  generate(): Promise<LegacyClassificationMigrationGenerateResult>;
  revise(previewId: string, destination: ClassificationPreviewDestination): Promise<LegacyClassificationMigrationPreview>;
  exclude(previewId: string, excluded?: boolean): Promise<LegacyClassificationMigrationPreview>;
  reconcile(): Promise<LegacyClassificationMigrationPreview>;
  apply(): Promise<LegacyClassificationMigrationApplyResult>;
  dismiss(): Promise<MigrationLedgerEntry>;
  getState(): LegacyClassificationMigrationState;
}>;

export type LegacyClassificationMigrationState =
  | Readonly<{ status: "idle" }>
  | Readonly<{ status: "ready"; preview: LegacyClassificationMigrationPreview }>
  | Readonly<{ status: "applying"; preview: LegacyClassificationMigrationPreview }>
  | Readonly<{ status: "terminal"; entry: MigrationLedgerEntry }>
  | Readonly<{ status: "unavailable"; code: string }>;

export type LegacyClassificationMigrationPreviewInput = Readonly<{
  localStorage: TabFolioLocalStorageArea;
  migrationLedger: VersionedStorageRepository<MigrationLedger>;
  workspace: LegacyClassificationMigrationWorkspace;
  dispatcher: LegacyClassificationMigrationDispatcher;
  nextToken?: () => string;
}>;

export function createLegacyClassificationMigrationPreview({
  localStorage,
  migrationLedger,
  workspace,
  dispatcher,
  nextToken = defaultToken
}: LegacyClassificationMigrationPreviewInput): LegacyClassificationMigrationPreviewModule {
  let state: LegacyClassificationMigrationState = { status: "idle" };

  function publish(next: LegacyClassificationMigrationState): void {
    state = next;
  }

  async function generate(): Promise<LegacyClassificationMigrationGenerateResult> {
    const ledger = await ensureLedger();
    if (ledger.status !== "available") {
      publish({ status: "unavailable", code: "migration-ledger-unavailable" });
      return { status: "unavailable", code: "migration-ledger-unavailable" };
    }
    const terminal = ledger.value.entries[LEGACY_BOOKMARK_CATEGORIES_KEY];
    if (terminal !== undefined) {
      await cleanupLegacyKey();
      publish({ status: "terminal", entry: terminal });
      return { status: "terminal", entry: terminal };
    }

    const legacy = await readLegacyOverrideValue();
    if (legacy.status === "unavailable") {
      publish({ status: "unavailable", code: "legacy-storage-unavailable" });
      return { status: "unavailable", code: "legacy-storage-unavailable" };
    }
    if (legacy.status === "missing") return terminalConclusion({ disposition: "discarded", sourceSchema: "legacy-extension-storage", reason: "empty" });
    const decoded = decodeLegacyBookmarkCategories(legacy.value);
    if (!decoded.ok) return terminalConclusion({ disposition: "invalid", sourceSchema: "legacy-extension-storage", reason: decoded.diagnostic });
    if (decoded.entries.length === 0) return terminalConclusion({ disposition: "discarded", sourceSchema: "legacy-extension-storage", reason: "empty" });

    let snapshot: PlatformTreeProjection;
    try {
      snapshot = await workspace.readSnapshot();
    } catch {
      publish({ status: "unavailable", code: "native-read-failed" });
      return { status: "unavailable", code: "native-read-failed" };
    }
    const preview = buildLegacyMigrationPreview(snapshot, decoded.entries, nextToken());
    publish({ status: "ready", preview });
    return { status: "ready", preview };
  }

  async function terminalConclusion(entry: MigrationLedgerEntry): Promise<LegacyClassificationMigrationGenerateResult & { status: "terminal" }> {
    const committed = await commitTerminal(entry);
    publish({ status: "terminal", entry: committed });
    return { status: "terminal", entry: committed };
  }

  function requireReadyPreview(): LegacyClassificationMigrationPreview {
    if (state.status !== "ready") throw new Error("legacy-classification-migration-preview-unavailable");
    return state.preview;
  }

  async function revise(previewId: string, destination: ClassificationPreviewDestination): Promise<LegacyClassificationMigrationPreview> {
    const preview = requireReadyPreview();
    const snapshot = await workspace.readSnapshot();
    const revised = updateItem(preview, previewId, (item) => reconfirmManualRevision(item, destination, snapshot));
    const next = advanceReadyRevision(revised);
    publish({ status: "ready", preview: next });
    return next;
  }

  async function exclude(previewId: string, excluded = true): Promise<LegacyClassificationMigrationPreview> {
    const preview = requireReadyPreview();
    const snapshot = await workspace.readSnapshot();
    const revised = updateItem(preview, previewId, (item) => {
      const reconfirmed = reconcileItem(item, snapshot);
      return excluded
        ? { ...reconfirmed, status: "excluded", result: MIGRATION_RESULTS.excluded }
        : { ...reconfirmed, result: undefined };
    });
    const next = advanceReadyRevision(revised);
    publish({ status: "ready", preview: next });
    return next;
  }

  async function reconcile(): Promise<LegacyClassificationMigrationPreview> {
    const preview = requireReadyPreview();
    const snapshot = await workspace.readSnapshot();
    const next = reconcilePreview(preview, snapshot);
    publish({ status: "ready", preview: next });
    return next;
  }

  async function apply(): Promise<LegacyClassificationMigrationApplyResult> {
    const base = requireReadyPreview();
    publish({ status: "applying", preview: { ...base, phase: "applying" } });
    const snapshot = await workspace.readSnapshot();
    const current = reconcilePreview(base, snapshot);
    const applicable = current.items.filter((item) => item.status === "applicable");
    if (applicable.length === 0) {
      const ready = advanceReadyRevision({ ...current, lastApply: { status: "rejected", code: "all-items-rejected" } });
      publish({ status: "ready", preview: ready });
      return { status: "rejected", preview: ready, report: previewReport(ready) };
    }
    const outcome = await dispatcher.dispatch({
      type: "apply-classification-preview",
      items: applicable.map((item) => ({ bookmarkId: item.bookmarkId, destination: toBookmarkSaveDestination(item.proposal.destination) }))
    });
    const merged = mergeApplyOutcome(current, applicable, outcome);
    if (outcome.status === "completed") {
      const terminal = await commitTerminal({
        disposition: "migrated",
        sourceSchema: "legacy-extension-storage",
        reason: "applied",
        migratedCount: applicable.length,
        skippedCount: current.items.length - applicable.length
      });
      publish({ status: "terminal", entry: terminal });
      return { status: "applied", preview: merged, report: previewReport(merged), terminal };
    }
    publish({ status: "ready", preview: merged });
    return {
      status: outcome.status,
      preview: merged,
      report: previewReport(merged)
    };
  }

  async function dismiss(): Promise<MigrationLedgerEntry> {
    const entry = await commitTerminal({ disposition: "discarded", sourceSchema: "legacy-extension-storage", reason: "dismissed" });
    publish({ status: "terminal", entry });
    return entry;
  }

  async function ensureLedger(): Promise<RepositoryReadResult<MigrationLedger>> {
    const read = await migrationLedger.read();
    if (read.status !== "missing") return read;
    return migrationLedger.write(DEFAULT_MIGRATION_LEDGER);
  }

  async function commitTerminal(entry: MigrationLedgerEntry): Promise<MigrationLedgerEntry> {
    const ledger = await ensureLedger();
    if (ledger.status !== "available") throw new Error("migration-ledger-unavailable");
    const next: MigrationLedger = {
      entries: {
        ...ledger.value.entries,
        [LEGACY_BOOKMARK_CATEGORIES_KEY]: entry
      }
    };
    const written = await migrationLedger.write(next);
    if (written.status !== "available") throw new Error("migration-ledger-unavailable");
    const verified = await migrationLedger.read();
    const committed = verified.status === "available" ? verified.value.entries[LEGACY_BOOKMARK_CATEGORIES_KEY] : undefined;
    if (committed === undefined) throw new Error("migration-ledger-unavailable");
    await cleanupLegacyKey();
    return committed;
  }

  async function cleanupLegacyKey(): Promise<void> {
    try {
      await localStorage.remove(LEGACY_BOOKMARK_CATEGORIES_KEY);
    } catch {
      // Cleanup retries after restart because the terminal ledger entry wins over leftover legacy values.
    }
  }

  async function readLegacyOverrideValue(): Promise<Readonly<{ status: "missing" }> | Readonly<{ status: "available"; value: unknown }> | Readonly<{ status: "unavailable" }>> {
    try {
      const values = await localStorage.get(LEGACY_BOOKMARK_CATEGORIES_KEY);
      return Object.prototype.hasOwnProperty.call(values, LEGACY_BOOKMARK_CATEGORIES_KEY)
        ? { status: "available", value: values[LEGACY_BOOKMARK_CATEGORIES_KEY] }
        : { status: "missing" };
    } catch {
      return { status: "unavailable" };
    }
  }

  return {
    generate,
    revise,
    exclude,
    reconcile,
    apply,
    dismiss,
    getState() { return state; }
  };
}

type LegacyOverrideEntry = Readonly<{ bookmarkId: string; categoryId: string }>;

type LegacyBookmarkCategoriesDecodeResult =
  | Readonly<{ ok: true; entries: readonly LegacyOverrideEntry[] }>
  | Readonly<{ ok: false; diagnostic: string }>;

function decodeLegacyBookmarkCategories(input: unknown): LegacyBookmarkCategoriesDecodeResult {
  if (!isRecord(input) || Array.isArray(input)) return { ok: false, diagnostic: "decode-failed" };
  const entries = Object.entries(input);
  if (entries.length > MAX_LEGACY_CLASSIFICATION_MIGRATION_ITEMS) return { ok: false, diagnostic: "limit-exceeded" };
  const decoded: LegacyOverrideEntry[] = [];
  for (const [bookmarkId, categoryId] of entries) {
    if (!isNativeId(bookmarkId) || typeof categoryId !== "string" || !isNativeId(categoryId)) {
      return { ok: false, diagnostic: "decode-failed" };
    }
    decoded.push({ bookmarkId, categoryId });
  }
  return { ok: true, entries: decoded };
}

function buildLegacyMigrationPreview(
  snapshot: PlatformTreeProjection,
  entries: readonly LegacyOverrideEntry[],
  token: string
): LegacyClassificationMigrationPreview {
  const { byId } = indexSnapshot(snapshot);
  const categoryTitleById = categoryFolderTitles(snapshot);
  const items = uniqueByBookmark(entries).map((entry, index): LegacyClassificationMigrationPreviewItem => {
    const destination = destinationForLegacyCategory(entry.categoryId, categoryTitleById);
    const bookmark = byId.get(entry.bookmarkId);
    if (!bookmark || bookmark.kind !== "bookmark" || !bookmark.url) {
      return {
        previewId: `legacy-classification:${token}:${index}`,
        inputIndex: index,
        bookmarkId: entry.bookmarkId,
        legacyCategoryId: entry.categoryId,
        proposal: { source: "legacy-override", destination, reason: "legacy-override" },
        status: "unavailable",
        result: MIGRATION_RESULTS.unavailable
      };
    }
    const basis = basisFor(bookmark, byId);
    return {
      previewId: `legacy-classification:${token}:${index}`,
      inputIndex: index,
      bookmarkId: entry.bookmarkId,
      legacyCategoryId: entry.categoryId,
      basis,
      proposal: { source: "legacy-override", destination, reason: "legacy-override" },
      status: statusForDestination(bookmark, destination, byId),
      ...(isTargetInvalid(destination, byId) ? { result: MIGRATION_RESULTS.targetInvalid } : {})
    };
  });
  return { token, revision: 1, phase: "ready", items };
}

function reconcilePreview(preview: LegacyClassificationMigrationPreview, snapshot: PlatformTreeProjection): LegacyClassificationMigrationPreview {
  return advanceReadyRevision({ ...preview, items: preview.items.map((item) => reconcileItem(item, snapshot)) });
}

function reconcileItem(item: LegacyClassificationMigrationPreviewItem, snapshot: PlatformTreeProjection): LegacyClassificationMigrationPreviewItem {
  if (item.status === "settled" || item.status === "failed" || item.status === "outcome-unknown") return item;
  const { byId } = indexSnapshot(snapshot);
  const bookmark = byId.get(item.bookmarkId);
  if (!bookmark || bookmark.kind !== "bookmark" || !bookmark.url) {
    return { ...item, basis: undefined, status: "unavailable", result: MIGRATION_RESULTS.unavailable };
  }
  const basis = basisFor(bookmark, byId);
  if (item.basis !== undefined && !sameBasis(item.basis, basis)) {
    return { ...item, status: "stale", result: MIGRATION_RESULTS.stale };
  }
  const basisItem = { ...item, basis };
  if (basisItem.proposal.destination.type === "category-folder") {
    const target = byId.get(basisItem.proposal.destination.folderId);
    if (!target || target.kind !== "folder") {
      return { ...basisItem, status: "target-invalid", result: MIGRATION_RESULTS.targetInvalid };
    }
    const proposal = target.title === basisItem.proposal.destination.title
      ? basisItem.proposal
      : { ...basisItem.proposal, destination: { ...basisItem.proposal.destination, title: target.title } };
    if (basisItem.status === "excluded") return { ...basisItem, proposal, status: "excluded", result: MIGRATION_RESULTS.excluded };
    return { ...basisItem, proposal, status: statusForDestination(bookmark, proposal.destination, byId), result: undefined };
  }
  if (basisItem.status === "excluded") return { ...basisItem, status: "excluded", result: MIGRATION_RESULTS.excluded };
  return { ...basisItem, status: statusForDestination(bookmark, basisItem.proposal.destination, byId), result: undefined };
}

function reconfirmManualRevision(
  item: LegacyClassificationMigrationPreviewItem,
  destination: ClassificationPreviewDestination,
  snapshot: PlatformTreeProjection
): LegacyClassificationMigrationPreviewItem {
  const { byId } = indexSnapshot(snapshot);
  const bookmark = byId.get(item.bookmarkId);
  if (!bookmark || bookmark.kind !== "bookmark" || !bookmark.url) return { ...item, status: "unavailable", result: MIGRATION_RESULTS.unavailable };
  let confirmed = destination;
  if (destination.type === "category-folder") {
    const target = byId.get(destination.folderId);
    if (!target || target.kind !== "folder") {
      return {
        ...item,
        basis: basisFor(bookmark, byId),
        proposal: { source: "manual", destination, reason: "manual-destination" },
        status: "target-invalid",
        result: MIGRATION_RESULTS.targetInvalid
      };
    }
    confirmed = { ...destination, title: target.title };
  }
  return {
    ...item,
    basis: basisFor(bookmark, byId),
    proposal: { source: "manual", destination: confirmed, reason: "manual-destination" },
    status: statusForDestination(bookmark, confirmed, byId),
    result: undefined
  };
}

function mergeApplyOutcome(
  preview: LegacyClassificationMigrationPreview,
  submitted: readonly LegacyClassificationMigrationPreviewItem[],
  outcome: WriteThroughOutcome
): LegacyClassificationMigrationPreview {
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
      if (indeterminate || result.status === "indeterminate") return { ...item, status: "outcome-unknown", result: MIGRATION_RESULTS.outcomeUnknown };
      if (result.status === "applied" || result.status === "unchanged") return { ...item, status: "settled", result };
      if (result.status === "failed" || result.status === "rejected" || result.status === "not-attempted") return { ...item, status: "failed", result };
      return item;
    })
  });
}

function previewReport(preview: LegacyClassificationMigrationPreview): LegacyClassificationMigrationApplyReport {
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

function destinationForLegacyCategory(categoryId: string, categoryTitleById: ReadonlyMap<string, string>): ClassificationPreviewDestination {
  if (categoryId === "uncategorized") return { type: "uncategorized", title: UNCATEGORIZED_TITLE };
  return { type: "category-folder", folderId: categoryId, title: categoryTitleById.get(categoryId) ?? categoryId };
}

function categoryFolderTitles(snapshot: PlatformTreeProjection): ReadonlyMap<string, string> {
  const { byId } = indexSnapshot(snapshot);
  const categoryHome = locateCategoryHome(snapshot);
  if (categoryHome.status !== "resolved") return new Map();
  return new Map((byId.get(categoryHome.folderId)?.children ?? [])
    .filter((node) => node.kind === "folder")
    .map((node) => [node.id, node.title]));
}

function statusForDestination(
  bookmark: SemanticBookmarkNode,
  destination: ClassificationPreviewDestination,
  byId: ReadonlyMap<string, SemanticBookmarkNode>
): LegacyClassificationMigrationItemStatus {
  if (destination.type === "category-folder" && isTargetInvalid(destination, byId)) return "target-invalid";
  return destination.type === "category-folder" && bookmark.parentId === destination.folderId ? "unchanged" : "applicable";
}

function isTargetInvalid(destination: ClassificationPreviewDestination, byId: ReadonlyMap<string, SemanticBookmarkNode>): boolean {
  if (destination.type !== "category-folder") return false;
  return byId.get(destination.folderId)?.kind !== "folder";
}

function toBookmarkSaveDestination(destination: ClassificationPreviewDestination): BookmarkSaveDestination {
  return destination.type === "category-folder" ? { type: "category-folder", folderId: destination.folderId } : { type: "uncategorized" };
}

function indexSnapshot(snapshot: PlatformTreeProjection): Readonly<{ byId: ReadonlyMap<string, SemanticBookmarkNode> }> {
  const nodes = flattenNodes(snapshot.roots);
  return { byId: new Map(nodes.map((node) => [node.id, node])) };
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
  preview: LegacyClassificationMigrationPreview,
  previewId: string,
  update: (item: LegacyClassificationMigrationPreviewItem) => LegacyClassificationMigrationPreviewItem
): LegacyClassificationMigrationPreview {
  return { ...preview, items: preview.items.map((item) => item.previewId === previewId ? update(item) : item) };
}

function advanceReadyRevision(preview: LegacyClassificationMigrationPreview): LegacyClassificationMigrationPreview {
  return { ...preview, revision: preview.revision + 1, phase: "ready" };
}

function uniqueByBookmark(entries: readonly LegacyOverrideEntry[]): readonly LegacyOverrideEntry[] {
  const seen = new Set<string>();
  const output: LegacyOverrideEntry[] = [];
  for (const entry of entries) {
    if (seen.has(entry.bookmarkId)) continue;
    seen.add(entry.bookmarkId);
    output.push(entry);
  }
  return output;
}

function flattenNodes(nodes: readonly SemanticBookmarkNode[]): SemanticBookmarkNode[] {
  return nodes.flatMap((node) => [node, ...flattenNodes(node.children)]);
}

function isRecord(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null;
}

function isNativeId(input: string): boolean {
  return input.length > 0 && !/[\u0000-\u001f\u007f]/.test(input);
}

function defaultToken(): string {
  return Math.random().toString(36).slice(2);
}
