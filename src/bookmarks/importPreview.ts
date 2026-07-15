import { type PlatformTreeProjection, type SemanticBookmarkNode } from "./categoryHomeLocator";
import { projectCanonicalTree, type BookmarkSaveDestination, type CategoryFolderFact } from "./canonicalTree";
import type { CategoryMetadataEnrichmentResult } from "../storage/categoryMetadata";
import type {
  ClassificationProvider,
  ClassificationProviderCategory,
  ClassificationProviderCommand,
  ClassificationProviderDestination,
  ClassificationProviderFallbackCode,
  ClassificationProviderItem,
  ClassificationProviderOverlay,
  ClassificationProviderProposal,
  ClassificationPreviewDestination
} from "../classification/classificationPreview";
import type {
  ApplyImportPreviewOperation,
  OperationItemResult,
  WriteThroughOutcome
} from "../background/bookmarkOperationDispatcher";

export const MAX_IMPORT_SOURCE_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_PREVIEW_ITEMS = 1_000;

const UNCATEGORIZED_TITLE = "\u672a\u5206\u7c7b";
const PROVIDER_BATCH_ITEM_LIMIT = 25;
const PROVIDER_BATCH_BYTES_LIMIT = 64 * 1024;

export type ImportSourceFormat = "netscape-bookmark-html" | "strict-url-lines";

export type ImportSourceRejectionCode =
  | "limit-exceeded"
  | "empty-source"
  | "unsupported-format"
  | "malformed-bookmark-html";

export type ImportItemRejectionCode =
  | "text-line-invalid"
  | "url-invalid"
  | "unsupported-scheme"
  | "url-credentials-not-allowed";

export type ImportSourcePosition =
  | Readonly<{ format: "netscape-bookmark-html"; offset: number }>
  | Readonly<{ format: "strict-url-lines"; lineNumber: number; offset: number }>;

export type ParsedImportSourceItem =
  | Readonly<{
      inputIndex: number;
      status: "accepted";
      title: string;
      url: string;
      canonicalUrl: string;
      sourcePath: readonly string[];
      sourcePosition: ImportSourcePosition;
    }>
  | Readonly<{
      inputIndex: number;
      status: "rejected";
      title: string;
      sourcePath: readonly string[];
      sourcePosition: ImportSourcePosition;
      rejection: Readonly<{ code: ImportItemRejectionCode }>;
    }>;

export type ImportSourceParseResult =
  | Readonly<{
      status: "parsed";
      format: ImportSourceFormat;
      items: readonly ParsedImportSourceItem[];
    }>
  | Readonly<{ status: "rejected"; code: ImportSourceRejectionCode }>;

export type ImportPreviewProposal = Readonly<{
  source: "local-rule" | "manual" | "provider";
  destination: ClassificationPreviewDestination;
  reason: string;
}>;

export type ImportPreviewSource = Readonly<{
  inputIndex: number;
  title: string;
  sourcePath: readonly string[];
  sourcePosition: ImportSourcePosition;
  url?: string;
  canonicalUrl?: string;
}>;

export type ImportPreviewItemStatus =
  | "candidate"
  | "duplicate-in-source"
  | "duplicate-existing"
  | "rejected"
  | "excluded"
  | "target-invalid"
  | "settled"
  | "failed"
  | "outcome-unknown";

export type ImportPreviewDuplicate =
  | Readonly<{ type: "source"; firstPreviewId: string; inputIndex: number }>
  | Readonly<{ type: "existing"; nativeIds: readonly string[] }>;

export type ImportPreviewItem = Readonly<{
  previewId: string;
  inputIndex: number;
  status: ImportPreviewItemStatus;
  source: ImportPreviewSource;
  proposal?: ImportPreviewProposal;
  duplicate?: ImportPreviewDuplicate;
  rejection?: Readonly<{ code: ImportItemRejectionCode }>;
  exclusion?: Readonly<{ code: "user-excluded" }>;
  provider?: ClassificationProviderOverlay;
}>;

export type ImportPreview = Readonly<{
  token: string;
  revision: number;
  phase: "ready";
  items: readonly ImportPreviewItem[];
}>;

export type ImportPreviewLoadRejectionCode = ImportSourceRejectionCode;

export type ImportPreviewLoadResult =
  | Readonly<{ status: "ready"; preview: ImportPreview }>
  | Readonly<{ status: "rejected"; code: ImportPreviewLoadRejectionCode; itemCount?: number }>;

export type ImportPreviewDispatcher = Readonly<{
  dispatch(operation: ApplyImportPreviewOperation): Promise<WriteThroughOutcome>;
}>;

export type ImportPreviewApplyItemStatus =
  | "created"
  | "duplicate-in-source"
  | "duplicate-existing"
  | "excluded"
  | "rejected"
  | "failed"
  | "outcome-unknown";

export type ImportPreviewApplyReportItem = Readonly<{
  previewId: string;
  inputIndex: number;
  status: ImportPreviewApplyItemStatus;
  code: string;
  nativeId?: string;
  diagnostic?: string;
}>;

export type ImportPreviewApplyReport = Readonly<{
  operation: "apply-import-preview";
  items: readonly ImportPreviewApplyReportItem[];
}>;

export type ImportPreviewApplyResult = Readonly<{
  status: WriteThroughOutcome["status"];
  code?: string;
  report: ImportPreviewApplyReport;
}>;

export type ImportPreviewState =
  | Readonly<{ status: "idle" }>
  | Readonly<{ status: "loading"; preview?: ImportPreview }>
  | Readonly<{ status: "ready"; preview: ImportPreview }>
  | Readonly<{ status: "rejected"; code: ImportPreviewLoadRejectionCode; itemCount?: number }>
  | Readonly<{ status: "disposed" }>;

export type ImportPreviewWorkspace = Readonly<{
  readSnapshot(): Promise<PlatformTreeProjection>;
}>;

export type ImportPreviewCategoryMetadataReader = Readonly<{
  readCategoryMetadataEnrichment(categoryFolders: readonly CategoryFolderFact[]): Promise<CategoryMetadataEnrichmentResult>;
}>;

export type ImportPreviewModule = Readonly<{
  load(source: string): Promise<ImportPreviewLoadResult>;
  revise(previewId: string, destination: ClassificationPreviewDestination): Promise<ImportPreview>;
  exclude(previewId: string, excluded?: boolean): Promise<ImportPreview>;
  apply(): Promise<ImportPreviewApplyResult>;
  clear(): void;
  subscribe(listener: (state: ImportPreviewState) => void): () => void;
  getState(): ImportPreviewState;
  dispose(): void;
}>;

export type ImportPreviewModuleInput = Readonly<{
  workspace: ImportPreviewWorkspace;
  provider?: ClassificationProvider;
  categoryMetadata?: ImportPreviewCategoryMetadataReader;
  dispatcher?: ImportPreviewDispatcher;
  nextToken?: () => string;
  providerBatchItemLimit?: number;
  providerBatchBytesLimit?: number;
}>;

type IndexedSnapshot = Readonly<{
  snapshot: PlatformTreeProjection;
  byId: ReadonlyMap<string, SemanticBookmarkNode>;
  categoryFolders: readonly CategoryFolderFact[];
}>;

type ProviderWorkItem = Readonly<{
  previewId: string;
  item: ClassificationProviderItem;
}>;

type ProviderOutcome =
  | Readonly<{ status: "fallback"; code: ClassificationProviderFallbackCode }>
  | Readonly<{
      status: "accepted";
      destination: ClassificationPreviewDestination;
      reason: string;
      confidence?: number;
    }>;

export function parseImportSource(source: string): ImportSourceParseResult {
  if (new TextEncoder().encode(source).length > MAX_IMPORT_SOURCE_BYTES) {
    return { status: "rejected", code: "limit-exceeded" };
  }
  const normalized = stripByteOrderMark(source);
  if (normalized.trim().length === 0) return { status: "rejected", code: "empty-source" };
  if (appearsToBeHtml(normalized)) return parseNetscapeBookmarkHtml(normalized);
  return parseStrictUrlLines(normalized);
}

export function canonicalImportBookmarkUrl(value: string): string | undefined {
  const decoded = decodeImportUrl(value);
  return decoded.ok ? decoded.canonicalUrl : undefined;
}

export function createImportPreviewModule({
  workspace,
  provider,
  categoryMetadata,
  dispatcher,
  nextToken = defaultToken,
  providerBatchItemLimit = PROVIDER_BATCH_ITEM_LIMIT,
  providerBatchBytesLimit = PROVIDER_BATCH_BYTES_LIMIT
}: ImportPreviewModuleInput): ImportPreviewModule {
  const listeners = new Set<(state: ImportPreviewState) => void>();
  let state: ImportPreviewState = { status: "idle" };
  let disposed = false;
  let activeLoad = 0;
  let activeAbort: AbortController | undefined;

  function publish(next: ImportPreviewState): void {
    state = disposed ? { status: "disposed" } : next;
    for (const listener of [...listeners]) listener(state);
  }

  function requireReadyPreview(): ImportPreview {
    if (state.status !== "ready") throw new Error("import-preview-unavailable");
    return state.preview;
  }

  async function load(source: string): Promise<ImportPreviewLoadResult> {
    if (disposed) throw new Error("import-preview-disposed");
    if (state.status === "loading") throw new Error("import-preview-busy");
    const run = ++activeLoad;
    const abort = new AbortController();
    activeAbort = abort;
    publish({ status: "loading" });
    try {
      const parsed = parseImportSource(source);
      if (parsed.status === "rejected") {
        const rejected = { status: "rejected" as const, code: parsed.code };
        publish(rejected);
        return rejected;
      }
      if (parsed.items.length > MAX_IMPORT_PREVIEW_ITEMS) {
        const rejected = { status: "rejected" as const, code: "limit-exceeded" as const, itemCount: parsed.items.length };
        publish(rejected);
        return rejected;
      }
      const snapshot = await workspace.readSnapshot();
      if (disposed || run !== activeLoad) throw new Error("import-preview-cancelled");
      let preview = buildImportPreview(parsed.items, snapshot, nextToken());
      if (provider !== undefined && preview.items.some((item) => item.status === "candidate")) {
        preview = await applyProviderOverlay(preview, snapshot, provider, abort.signal, providerBatchItemLimit, providerBatchBytesLimit, categoryMetadata);
        if (disposed || run !== activeLoad) throw new Error("import-preview-cancelled");
      }
      publish({ status: "ready", preview });
      return { status: "ready", preview };
    } finally {
      if (activeAbort === abort) activeAbort = undefined;
    }
  }

  async function revise(previewId: string, destination: ClassificationPreviewDestination): Promise<ImportPreview> {
    const preview = requireReadyPreview();
    const snapshot = await workspace.readSnapshot();
    const indexed = indexSnapshot(snapshot);
    const next = advanceRevision({
      ...preview,
      items: preview.items.map((item) => {
        if (item.previewId !== previewId || item.status === "rejected") return item;
        const proposal = manualProposal(destination, indexed);
        return restateWritableItem({ ...item, proposal, provider: undefined, exclusion: undefined }, indexed);
      })
    });
    publish({ status: "ready", preview: next });
    return next;
  }

  async function exclude(previewId: string, excluded = true): Promise<ImportPreview> {
    const preview = requireReadyPreview();
    const snapshot = await workspace.readSnapshot();
    const indexed = indexSnapshot(snapshot);
    const next = advanceRevision({
      ...preview,
      items: preview.items.map((item) => {
        if (item.previewId !== previewId || item.status === "rejected") return item;
        if (excluded) return { ...item, status: "excluded", exclusion: { code: "user-excluded" as const } };
        return restateWritableItem({ ...item, exclusion: undefined }, indexed);
      })
    });
    publish({ status: "ready", preview: next });
    return next;
  }

  async function apply(): Promise<ImportPreviewApplyResult> {
    const preview = requireReadyPreview();
    const snapshot = await workspace.readSnapshot();
    const reconciled = reconcilePreviewForApply(preview, snapshot);
    const items = reconciled.items
      .map(importPreviewItemToRecoveryInput)
      .filter(isImportPreviewApplyOperationItem);

    if (items.length === 0) {
      const next = advanceRevision(reconciled);
      publish({ status: "ready", preview: next });
      return {
        status: "rejected",
        code: "all-items-rejected",
        report: {
          operation: "apply-import-preview",
          items: next.items.map(applyReportItemForUnsubmitted)
        }
      };
    }

    if (dispatcher === undefined) throw new Error("import-preview-dispatcher-unavailable");
    const outcome = await dispatcher.dispatch({ type: "apply-import-preview", items });
    const merged = mergeImportPreviewApplyOutcome(reconciled, items, outcome);
    publish({ status: "ready", preview: merged.preview });
    return merged.result;
  }

  return {
    load,
    revise,
    exclude,
    apply,
    clear() {
      if (disposed) return;
      activeLoad += 1;
      activeAbort?.abort();
      activeAbort = undefined;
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
      activeLoad += 1;
      activeAbort?.abort();
      activeAbort = undefined;
      publish({ status: "disposed" });
      listeners.clear();
    }
  };
}

function isImportPreviewApplyOperationItem(
  item: ReturnType<typeof importPreviewItemToRecoveryInput>
): item is ApplyImportPreviewOperation["items"][number] {
  return item !== undefined;
}

function reconcilePreviewForApply(
  preview: ImportPreview,
  snapshot: PlatformTreeProjection
): ImportPreview {
  const indexed = indexSnapshot(snapshot);
  const canonical = projectCanonicalTree(snapshot);
  return {
    ...preview,
    items: preview.items.map((item) => reconcilePreviewItemForApply(item, indexed, canonical))
  };
}

function reconcilePreviewItemForApply(
  item: ImportPreviewItem,
  indexed: IndexedSnapshot,
  canonical: ReturnType<typeof projectCanonicalTree>
): ImportPreviewItem {
  if (item.status === "rejected" || item.status === "excluded" || item.status === "settled") return item;
  if (item.duplicate?.type === "source") {
    return { ...item, status: "duplicate-in-source", exclusion: undefined };
  }
  if (item.source.url !== undefined) {
    const existing = canonical.duplicatesFor(item.source.url).map((bookmark) => bookmark.id);
    if (existing.length > 0) {
      return {
        ...item,
        status: "duplicate-existing",
        duplicate: { type: "existing", nativeIds: existing },
        exclusion: undefined
      };
    }
  }
  return restateWritableItem({ ...item, duplicate: undefined, exclusion: undefined }, indexed);
}

function mergeImportPreviewApplyOutcome(
  preview: ImportPreview,
  operationItems: readonly ApplyImportPreviewOperation["items"][number][],
  outcome: WriteThroughOutcome
): Readonly<{ preview: ImportPreview; result: ImportPreviewApplyResult }> {
  const originalByPreviewId = new Map(preview.items.map((item) => [item.previewId, item]));
  const operationItemByInputIndex = new Map(operationItems.map((item, inputIndex) => [inputIndex, item]));
  const reportByPreviewId = new Map<string, ImportPreviewApplyReportItem>();
  const stateByPreviewId = new Map<string, ImportPreviewItem>();

  for (const result of outcome.report.items) {
    const operationItem = operationItemByInputIndex.get(result.inputIndex);
    if (operationItem === undefined) continue;
    const original = originalByPreviewId.get(operationItem.previewId);
    if (original === undefined) continue;
    reportByPreviewId.set(original.previewId, applyReportItemForOperationResult(original, result));
    stateByPreviewId.set(original.previewId, applyStateItemForOperationResult(original, result));
  }

  for (const operationItem of operationItems) {
    if (reportByPreviewId.has(operationItem.previewId)) continue;
    const original = originalByPreviewId.get(operationItem.previewId);
    if (original === undefined) continue;
    reportByPreviewId.set(original.previewId, missingOperationResultReportItem(original));
    stateByPreviewId.set(original.previewId, { ...original, status: "outcome-unknown", exclusion: undefined });
  }

  const items = preview.items.map((item) => stateByPreviewId.get(item.previewId) ?? item);
  const reportItems = preview.items.map((item) => reportByPreviewId.get(item.previewId) ?? applyReportItemForUnsubmitted(item));
  const result: ImportPreviewApplyResult = {
    status: outcome.status,
    ...("code" in outcome ? { code: outcome.code } : {}),
    report: { operation: "apply-import-preview", items: reportItems }
  };
  return {
    preview: advanceRevision({ ...preview, items }),
    result
  };
}

function applyReportItemForOperationResult(
  item: ImportPreviewItem,
  result: OperationItemResult
): ImportPreviewApplyReportItem {
  return applyReportItem({
    previewId: item.previewId,
    inputIndex: item.inputIndex,
    status: applyStatusForOperationResult(result),
    code: result.code,
    nativeId: result.nativeId,
    diagnostic: result.diagnostic
  });
}

function applyStateItemForOperationResult(
  item: ImportPreviewItem,
  result: OperationItemResult
): ImportPreviewItem {
  if (result.status === "applied" && result.code === "bookmark-created") {
    return { ...item, status: "settled", duplicate: undefined, exclusion: undefined };
  }
  if (result.status === "unchanged" && result.code === "bookmark-duplicate") {
    return {
      ...item,
      status: "duplicate-existing",
      duplicate: { type: "existing", nativeIds: [result.nativeId] },
      exclusion: undefined
    };
  }
  if (result.status === "indeterminate") {
    return { ...item, status: "outcome-unknown", exclusion: undefined };
  }
  if (
    result.status === "rejected"
    && (result.code === "category-folder-not-found" || result.code === "destination-not-category-folder")
  ) {
    return { ...item, status: "target-invalid", exclusion: undefined };
  }
  return { ...item, status: "failed", exclusion: undefined };
}

function applyStatusForOperationResult(result: OperationItemResult): ImportPreviewApplyItemStatus {
  if (result.status === "applied" && result.code === "bookmark-created") return "created";
  if (result.status === "unchanged" && result.code === "bookmark-duplicate") return "duplicate-existing";
  if (result.status === "rejected") return "rejected";
  if (result.status === "indeterminate") return "outcome-unknown";
  return "failed";
}

function missingOperationResultReportItem(item: ImportPreviewItem): ImportPreviewApplyReportItem {
  return applyReportItem({
    previewId: item.previewId,
    inputIndex: item.inputIndex,
    status: "outcome-unknown",
    code: "native-outcome-unknown",
    diagnostic: "The background import report did not include this candidate"
  });
}

function applyReportItemForUnsubmitted(item: ImportPreviewItem): ImportPreviewApplyReportItem {
  if (item.status === "duplicate-in-source") {
    return applyReportItem({
      previewId: item.previewId,
      inputIndex: item.inputIndex,
      status: "duplicate-in-source",
      code: "bookmark-duplicate"
    });
  }
  if (item.status === "duplicate-existing") {
    return applyReportItem({
      previewId: item.previewId,
      inputIndex: item.inputIndex,
      status: "duplicate-existing",
      code: "bookmark-duplicate",
      nativeId: item.duplicate?.type === "existing" ? item.duplicate.nativeIds[0] : undefined
    });
  }
  if (item.status === "excluded") {
    return applyReportItem({
      previewId: item.previewId,
      inputIndex: item.inputIndex,
      status: "excluded",
      code: item.exclusion?.code ?? "user-excluded"
    });
  }
  if (item.status === "rejected") {
    return applyReportItem({
      previewId: item.previewId,
      inputIndex: item.inputIndex,
      status: "rejected",
      code: item.rejection?.code ?? "invalid-input"
    });
  }
  if (item.status === "target-invalid") {
    return applyReportItem({
      previewId: item.previewId,
      inputIndex: item.inputIndex,
      status: "rejected",
      code: targetInvalidApplyCode(item)
    });
  }
  if (item.status === "outcome-unknown") {
    return applyReportItem({
      previewId: item.previewId,
      inputIndex: item.inputIndex,
      status: "outcome-unknown",
      code: "native-outcome-unknown"
    });
  }
  if (item.status === "failed") {
    return applyReportItem({
      previewId: item.previewId,
      inputIndex: item.inputIndex,
      status: "failed",
      code: "native-create-failed"
    });
  }
  if (item.status === "settled") {
    return applyReportItem({
      previewId: item.previewId,
      inputIndex: item.inputIndex,
      status: "created",
      code: "bookmark-created"
    });
  }
  return applyReportItem({
    previewId: item.previewId,
    inputIndex: item.inputIndex,
    status: "rejected",
    code: "not-dispatched"
  });
}

function targetInvalidApplyCode(item: ImportPreviewItem): string {
  return item.proposal?.destination.type === "category-folder"
    ? "category-folder-not-found"
    : "destination-not-category-folder";
}

function applyReportItem(input: Readonly<{
  previewId: string;
  inputIndex: number;
  status: ImportPreviewApplyItemStatus;
  code: string;
  nativeId?: string;
  diagnostic?: string;
}>): ImportPreviewApplyReportItem {
  return {
    previewId: input.previewId,
    inputIndex: input.inputIndex,
    status: input.status,
    code: input.code,
    ...(input.nativeId === undefined ? {} : { nativeId: input.nativeId }),
    ...(input.diagnostic === undefined ? {} : { diagnostic: input.diagnostic })
  };
}

function buildImportPreview(
  parsedItems: readonly ParsedImportSourceItem[],
  snapshot: PlatformTreeProjection,
  token: string
): ImportPreview {
  const indexed = indexSnapshot(snapshot);
  const canonical = projectCanonicalTree(snapshot);
  const sourceIdentities = new Map<string, Readonly<{ previewId: string; inputIndex: number }>>();
  const items = parsedItems.map<ImportPreviewItem>((parsed) => {
    const previewId = `import:${token}:${parsed.inputIndex}`;
    if (parsed.status === "rejected") {
      return {
        previewId,
        inputIndex: parsed.inputIndex,
        status: "rejected",
        source: {
          inputIndex: parsed.inputIndex,
          title: parsed.title,
          sourcePath: parsed.sourcePath,
          sourcePosition: parsed.sourcePosition
        },
        rejection: parsed.rejection
      };
    }
    const source: ImportPreviewSource = {
      inputIndex: parsed.inputIndex,
      title: parsed.title,
      url: parsed.url,
      canonicalUrl: parsed.canonicalUrl,
      sourcePath: parsed.sourcePath,
      sourcePosition: parsed.sourcePosition
    };
    const proposal = localProposal(source, indexed.categoryFolders);
    const sourceDuplicate = sourceIdentities.get(parsed.canonicalUrl);
    if (sourceDuplicate) {
      return {
        previewId,
        inputIndex: parsed.inputIndex,
        status: "duplicate-in-source",
        source,
        proposal,
        duplicate: {
          type: "source",
          firstPreviewId: sourceDuplicate.previewId,
          inputIndex: sourceDuplicate.inputIndex
        }
      };
    }
    sourceIdentities.set(parsed.canonicalUrl, { previewId, inputIndex: parsed.inputIndex });
    const existing = canonical.duplicatesFor(parsed.url).map((bookmark) => bookmark.id);
    if (existing.length > 0) {
      return {
        previewId,
        inputIndex: parsed.inputIndex,
        status: "duplicate-existing",
        source,
        proposal,
        duplicate: { type: "existing", nativeIds: existing }
      };
    }
    return restateWritableItem({
      previewId,
      inputIndex: parsed.inputIndex,
      status: "candidate",
      source,
      proposal
    }, indexed);
  });
  return { token, revision: 1, phase: "ready", items };
}

async function applyProviderOverlay(
  preview: ImportPreview,
  snapshot: PlatformTreeProjection,
  provider: ClassificationProvider,
  signal: AbortSignal,
  itemLimit: number,
  byteLimit: number,
  categoryMetadata?: ImportPreviewCategoryMetadataReader
): Promise<ImportPreview> {
  const indexed = indexSnapshot(snapshot);
  const categories = await providerCategories(indexed, categoryMetadata);
  const work = createProviderWorkItems(preview);
  const { batches, oversize } = batchProviderWork(work, categories, itemLimit, byteLimit);
  let current = oversize.length === 0
    ? preview
    : applyProviderFallback(preview, oversize.map((item) => item.previewId), "provider-batch-too-large");
  for (const batch of batches) {
    const result = await classifyProviderBatch(provider, {
      items: batch.map((item) => item.item),
      categories,
      allowedDestinations: providerAllowedDestinations(categories),
      signal
    });
    if (result.status === "unavailable") {
      current = applyProviderFallback(current, batch.map((item) => item.previewId), result.code);
      continue;
    }
    current = mergeProviderBatch(current, indexed, batch, result.proposals, categories);
  }
  return current;
}

async function classifyProviderBatch(
  provider: ClassificationProvider,
  command: ClassificationProviderCommand
): Promise<ReturnType<ClassificationProvider["classify"]> extends Promise<infer R> ? R : never> {
  try {
    return await provider.classify(command);
  } catch {
    return { status: "unavailable", code: command.signal.aborted ? "provider-cancelled" : "provider-request-failed" };
  }
}

function createProviderWorkItems(preview: ImportPreview): readonly ProviderWorkItem[] {
  return preview.items
    .filter((item) => item.status === "candidate")
    .map((item) => {
      const url = item.source.url === undefined ? undefined : providerUrl(item.source.url);
      return {
        previewId: item.previewId,
        item: {
          id: item.previewId,
          title: item.source.title,
          ...(url === undefined ? {} : { url }),
          ancestorPath: item.source.sourcePath
        }
      };
    });
}

function batchProviderWork(
  work: readonly ProviderWorkItem[],
  categories: readonly ClassificationProviderCategory[],
  itemLimit: number,
  byteLimit: number
): Readonly<{ batches: readonly (readonly ProviderWorkItem[])[]; oversize: readonly ProviderWorkItem[] }> {
  const batches: ProviderWorkItem[][] = [];
  const oversize: ProviderWorkItem[] = [];
  let current: ProviderWorkItem[] = [];
  const safeItemLimit = Math.max(1, itemLimit);
  const safeByteLimit = Math.max(1, byteLimit);
  for (const item of work) {
    if (providerBatchBytes([item], categories) > safeByteLimit) {
      oversize.push(item);
      continue;
    }
    const candidate = [...current, item];
    if (current.length > 0 && (candidate.length > safeItemLimit || providerBatchBytes(candidate, categories) > safeByteLimit)) {
      batches.push(current);
      current = [item];
    } else {
      current = candidate;
    }
  }
  if (current.length > 0) batches.push(current);
  return { batches, oversize };
}

function providerBatchBytes(batch: readonly ProviderWorkItem[], categories: readonly ClassificationProviderCategory[]): number {
  return new TextEncoder().encode(JSON.stringify({
    items: batch.map((item) => item.item),
    categories,
    allowedDestinations: providerAllowedDestinations(categories)
  })).length;
}

function mergeProviderBatch(
  preview: ImportPreview,
  indexed: IndexedSnapshot,
  batch: readonly ProviderWorkItem[],
  proposals: readonly ClassificationProviderProposal[],
  categories: readonly ClassificationProviderCategory[]
): ImportPreview {
  const workByProviderId = new Map(batch.map((item) => [item.item.id, item]));
  const categoryTitleById = new Map(categories.map((category) => [category.folderId, category.title]));
  const outcomes = new Map<string, ProviderOutcome>();
  for (const item of batch) outcomes.set(item.previewId, { status: "fallback", code: "provider-result-missing" });
  const seen = new Set<string>();
  for (const rawProposal of proposals) {
    const itemId = providerProposalItemId(rawProposal);
    if (itemId === undefined) continue;
    const work = workByProviderId.get(itemId);
    if (!work) continue;
    if (seen.has(itemId)) {
      outcomes.set(work.previewId, { status: "fallback", code: "provider-result-duplicate" });
      continue;
    }
    seen.add(itemId);
    if (!isValidProviderReview(rawProposal)) {
      outcomes.set(work.previewId, { status: "fallback", code: "provider-result-malformed" });
      continue;
    }
    const destination = resolveProviderDestination(rawProposal.destination, categoryTitleById);
    if (destination === undefined) {
      outcomes.set(work.previewId, { status: "fallback", code: "provider-destination-invalid" });
      continue;
    }
    outcomes.set(work.previewId, {
      status: "accepted",
      destination,
      reason: rawProposal.reason ?? "provider-overlay",
      ...(rawProposal.confidence === undefined ? {} : { confidence: rawProposal.confidence })
    });
  }
  return advanceRevision({
    ...preview,
    items: preview.items.map((item) => {
      const outcome = outcomes.get(item.previewId);
      if (!outcome) return item;
      if (outcome.status === "fallback") return { ...item, provider: outcome };
      return restateWritableItem({
        ...item,
        proposal: { source: "provider", destination: outcome.destination, reason: outcome.reason },
        provider: {
          status: "accepted",
          reason: outcome.reason,
          ...(outcome.confidence === undefined ? {} : { confidence: outcome.confidence })
        }
      }, indexed);
    })
  });
}

function applyProviderFallback(
  preview: ImportPreview,
  previewIds: readonly string[],
  code: ClassificationProviderFallbackCode
): ImportPreview {
  const ids = new Set(previewIds);
  return advanceRevision({
    ...preview,
    items: preview.items.map((item) => ids.has(item.previewId) ? { ...item, provider: { status: "fallback", code } } : item)
  });
}

function providerProposalItemId(proposal: unknown): string | undefined {
  return isRecord(proposal) && typeof proposal.itemId === "string" ? proposal.itemId : undefined;
}

function isValidProviderReview(proposal: unknown): proposal is ClassificationProviderProposal {
  if (!isRecord(proposal)) return false;
  if (typeof proposal.itemId !== "string") return false;
  if (!isProviderDestination(proposal.destination)) return false;
  return (proposal.reason === undefined || (typeof proposal.reason === "string" && isBoundedReviewText(proposal.reason)))
    && (proposal.confidence === undefined || (typeof proposal.confidence === "number" && Number.isFinite(proposal.confidence) && proposal.confidence >= 0 && proposal.confidence <= 1));
}

function isProviderDestination(input: unknown): input is ClassificationProviderDestination {
  if (!isRecord(input)) return false;
  if (input.type === "uncategorized") return true;
  return input.type === "category-folder" && typeof input.folderId === "string";
}

function resolveProviderDestination(
  destination: ClassificationProviderDestination,
  categoryTitleById: ReadonlyMap<string, string>
): ClassificationPreviewDestination | undefined {
  if (destination.type === "uncategorized") return { type: "uncategorized", title: UNCATEGORIZED_TITLE };
  const title = categoryTitleById.get(destination.folderId);
  return title === undefined ? undefined : { type: "category-folder", folderId: destination.folderId, title };
}

async function providerCategories(
  indexed: IndexedSnapshot,
  categoryMetadata?: ImportPreviewCategoryMetadataReader
): Promise<readonly ClassificationProviderCategory[]> {
  if (categoryMetadata === undefined) return indexed.categoryFolders.map(classificationProviderCategoryFromFolder);
  try {
    const enrichment = await categoryMetadata.readCategoryMetadataEnrichment(indexed.categoryFolders);
    return enrichment.categories.map(classificationProviderCategoryFromFolder);
  } catch {
    return indexed.categoryFolders.map(classificationProviderCategoryFromFolder);
  }
}

function classificationProviderCategoryFromFolder(
  folder: CategoryFolderFact & Readonly<{
    classificationProfile?: Readonly<{ description: string; keywords: readonly string[] }>;
  }>
): ClassificationProviderCategory {
  return {
    folderId: folder.id,
    title: folder.title,
    ...(folder.classificationProfile === undefined ? {} : {
      description: folder.classificationProfile.description,
      keywords: [...folder.classificationProfile.keywords]
    })
  };
}

function providerAllowedDestinations(categories: readonly ClassificationProviderCategory[]): readonly ClassificationProviderDestination[] {
  return [
    ...categories.map((category) => ({ type: "category-folder" as const, folderId: category.folderId })),
    { type: "uncategorized" as const }
  ];
}

function providerUrl(input: string): Readonly<{ origin: string; pathname: string }> | undefined {
  const decoded = decodeImportUrl(input);
  if (!decoded.ok) return undefined;
  const url = new URL(decoded.url);
  return { origin: url.origin, pathname: url.pathname };
}

function restateWritableItem(item: ImportPreviewItem, indexed: IndexedSnapshot): ImportPreviewItem {
  if (
    item.status === "rejected"
    || item.status === "settled"
    || item.proposal === undefined
    || item.source.url === undefined
  ) return item;
  if (item.duplicate?.type === "source") {
    return { ...item, status: "duplicate-in-source", exclusion: undefined };
  }
  if (item.duplicate?.type === "existing") {
    return { ...item, status: "duplicate-existing", exclusion: undefined };
  }
  if (item.proposal.destination.type === "category-folder") {
    const target = indexed.byId.get(item.proposal.destination.folderId);
    if (!target || target.kind !== "folder") {
      return { ...item, status: "target-invalid", exclusion: undefined };
    }
    const proposal = target.title === item.proposal.destination.title
      ? item.proposal
      : { ...item.proposal, destination: { ...item.proposal.destination, title: target.title } };
    return { ...item, proposal, status: "candidate", exclusion: undefined };
  }
  return { ...item, status: "candidate", exclusion: undefined };
}

function manualProposal(
  destination: ClassificationPreviewDestination,
  indexed: IndexedSnapshot
): ImportPreviewProposal {
  if (destination.type === "uncategorized") {
    return {
      source: "manual",
      destination: { type: "uncategorized", title: UNCATEGORIZED_TITLE },
      reason: "manual-destination"
    };
  }
  const target = indexed.byId.get(destination.folderId);
  return {
    source: "manual",
    destination: {
      type: "category-folder",
      folderId: destination.folderId,
      title: target?.kind === "folder" ? target.title : destination.title
    },
    reason: "manual-destination"
  };
}

function localProposal(
  source: ImportPreviewSource,
  categories: readonly CategoryFolderFact[]
): ImportPreviewProposal {
  const sourcePathMatch = sourcePathCategory(source.sourcePath, categories);
  if (sourcePathMatch) {
    return {
      source: "local-rule",
      destination: { type: "category-folder", folderId: sourcePathMatch.id, title: sourcePathMatch.title },
      reason: "source-path-category-match"
    };
  }
  const haystack = normalize(`${source.title} ${source.url ?? ""} ${source.sourcePath.join(" ")}`);
  const titleMatch = categories.find((category) => {
    const title = normalize(category.title);
    return title.length > 0 && haystack.includes(title);
  });
  if (titleMatch) {
    return {
      source: "local-rule",
      destination: { type: "category-folder", folderId: titleMatch.id, title: titleMatch.title },
      reason: "matched-category-title"
    };
  }
  return {
    source: "local-rule",
    destination: { type: "uncategorized", title: UNCATEGORIZED_TITLE },
    reason: "no-local-category-match"
  };
}

function sourcePathCategory(
  sourcePath: readonly string[],
  categories: readonly CategoryFolderFact[]
): CategoryFolderFact | undefined {
  const categoriesByTitle = new Map<string, CategoryFolderFact[]>();
  for (const category of categories) {
    const key = normalize(category.title);
    categoriesByTitle.set(key, [...(categoriesByTitle.get(key) ?? []), category]);
  }
  for (const segment of sourcePath) {
    const matches = categoriesByTitle.get(normalize(segment)) ?? [];
    if (matches.length === 1) return matches[0];
  }
  return undefined;
}

function indexSnapshot(snapshot: PlatformTreeProjection): IndexedSnapshot {
  const nodes = flattenNodes(snapshot.roots);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return { snapshot, byId, categoryFolders: projectCanonicalTree(snapshot).categoryFolders };
}

function flattenNodes(nodes: readonly SemanticBookmarkNode[]): SemanticBookmarkNode[] {
  return nodes.flatMap((node) => [node, ...flattenNodes(node.children)]);
}

function parseNetscapeBookmarkHtml(source: string): ImportSourceParseResult {
  if (!/<\s*dl\b/i.test(source) || !/<\s*a\b/i.test(source)) {
    return { status: "rejected", code: "malformed-bookmark-html" };
  }
  const tokens = tokenizeHtml(source);
  const items: ParsedImportSourceItem[] = [];
  const path: string[] = [];
  const dlStack: boolean[] = [];
  let pendingFolder: string | undefined;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!;
    if (!token.value.startsWith("<")) continue;
    const tag = tagInfo(token.value);
    if (!tag) continue;
    if (tag.closing && tag.name === "dl") {
      if (dlStack.pop()) path.pop();
      continue;
    }
    if (tag.closing) continue;
    if (tag.name === "dl") {
      const shouldPush = pendingFolder !== undefined;
      if (pendingFolder !== undefined) path.push(pendingFolder);
      pendingFolder = undefined;
      dlStack.push(shouldPush);
      continue;
    }
    if (tag.name === "h3") {
      const collected = collectTextUntil(tokens, index + 1, "h3");
      pendingFolder = normalizeTitle(decodeHtmlEntities(collected.text), "Untitled");
      index = collected.endIndex;
      continue;
    }
    if (tag.name === "a") {
      const href = hrefAttribute(token.value);
      const collected = collectTextUntil(tokens, index + 1, "a");
      items.push(parsedItemFromUrl({
        inputIndex: items.length,
        title: normalizeTitle(decodeHtmlEntities(collected.text), href ?? ""),
        rawUrl: href ?? "",
        sourcePath: [...path],
        sourcePosition: { format: "netscape-bookmark-html", offset: token.offset }
      }));
      index = collected.endIndex;
    }
  }
  if (items.length === 0) return { status: "rejected", code: "malformed-bookmark-html" };
  return { status: "parsed", format: "netscape-bookmark-html", items };
}

function parseStrictUrlLines(source: string): ImportSourceParseResult {
  const items: ParsedImportSourceItem[] = [];
  let offset = 0;
  const lines = source.split(/\r?\n/);
  for (const [lineIndex, rawLine] of lines.entries()) {
    const line = rawLine.trim();
    const lineOffset = offset + rawLine.search(/\S|$/);
    offset += rawLine.length + (lineIndex === lines.length - 1 ? 0 : 1);
    if (!line) continue;
    const parsed = parseStrictUrlLine(line);
    if (!parsed.ok) {
      items.push({
        inputIndex: items.length,
        status: "rejected",
        title: line,
        sourcePath: [],
        sourcePosition: { format: "strict-url-lines", lineNumber: lineIndex + 1, offset: lineOffset },
        rejection: { code: parsed.code }
      });
      continue;
    }
    items.push(parsedItemFromUrl({
      inputIndex: items.length,
      title: parsed.title,
      rawUrl: parsed.url,
      sourcePath: [],
      sourcePosition: { format: "strict-url-lines", lineNumber: lineIndex + 1, offset: lineOffset }
    }));
  }
  if (items.length === 0) return { status: "rejected", code: "empty-source" };
  return { status: "parsed", format: "strict-url-lines", items };
}

function parseStrictUrlLine(line: string): Readonly<{ ok: true; title: string; url: string }> | Readonly<{ ok: false; code: ImportItemRejectionCode }> {
  const parts = line.split("\t");
  if (parts.length === 1) {
    const url = parts[0]!;
    if (!looksLikeAbsoluteUrl(url) || containsWhitespace(url)) return { ok: false, code: "text-line-invalid" };
    return { ok: true, title: url, url };
  }
  if (parts.length === 2 && parts[0]!.trim().length > 0) {
    const url = parts[1]!.trim();
    if (url.length > 0 && looksLikeAbsoluteUrl(url) && !containsWhitespace(url)) {
      return { ok: true, title: parts[0]!.trim(), url };
    }
  }
  return { ok: false, code: "text-line-invalid" };
}

function looksLikeAbsoluteUrl(input: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(input);
}

function parsedItemFromUrl(input: Readonly<{
  inputIndex: number;
  title: string;
  rawUrl: string;
  sourcePath: readonly string[];
  sourcePosition: ImportSourcePosition;
}>): ParsedImportSourceItem {
  const decoded = decodeImportUrl(input.rawUrl);
  if (!decoded.ok) {
    return {
      inputIndex: input.inputIndex,
      status: "rejected",
      title: input.title,
      sourcePath: input.sourcePath,
      sourcePosition: input.sourcePosition,
      rejection: { code: decoded.code }
    };
  }
  return {
    inputIndex: input.inputIndex,
    status: "accepted",
    title: input.title || decoded.url,
    url: decoded.url,
    canonicalUrl: decoded.canonicalUrl,
    sourcePath: input.sourcePath,
    sourcePosition: input.sourcePosition
  };
}

function decodeImportUrl(input: string): Readonly<{ ok: true; url: string; canonicalUrl: string }> | Readonly<{ ok: false; code: ImportItemRejectionCode }> {
  const value = input.trim();
  if (!value || containsWhitespace(value) || /[\u0000-\u001f\u007f]/.test(value)) return { ok: false, code: "url-invalid" };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, code: "url-invalid" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false, code: "unsupported-scheme" };
  if (url.username || url.password) return { ok: false, code: "url-credentials-not-allowed" };
  const canonical = new URL(url.toString());
  canonical.hash = "";
  return { ok: true, url: url.toString(), canonicalUrl: canonical.toString() };
}

function tokenizeHtml(source: string): readonly Readonly<{ value: string; offset: number }>[] {
  return [...source.matchAll(/<[^>]+>|[^<]+/g)].map((match) => ({
    value: match[0],
    offset: match.index ?? 0
  }));
}

function tagInfo(value: string): Readonly<{ name: string; closing: boolean }> | undefined {
  const match = value.match(/^<\s*(\/?)\s*([a-z0-9]+)/i);
  if (!match) return undefined;
  return { closing: match[1] === "/", name: match[2]!.toLowerCase() };
}

function collectTextUntil(
  tokens: readonly Readonly<{ value: string; offset: number }>[],
  startIndex: number,
  tagName: string
): Readonly<{ text: string; endIndex: number }> {
  let text = "";
  let index = startIndex;
  for (; index < tokens.length; index += 1) {
    const token = tokens[index]!;
    if (token.value.startsWith("<")) {
      const tag = tagInfo(token.value);
      if (tag?.closing && tag.name === tagName) return { text, endIndex: index };
      continue;
    }
    text += token.value;
  }
  return { text, endIndex: tokens.length - 1 };
}

function hrefAttribute(tag: string): string | undefined {
  const match = tag.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  return match?.[1] ?? match?.[2] ?? match?.[3];
}

function appearsToBeHtml(source: string): boolean {
  return /<\s*(?:!doctype|html|body|dl|dt|a|h3)\b/i.test(source);
}

function stripByteOrderMark(source: string): string {
  return source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
}

function normalizeTitle(value: string, fallback: string): string {
  const normalized = value.trim().replace(/\s+/g, " ");
  return normalized || fallback;
}

function decodeHtmlEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower === "amp") return "&";
    if (lower === "lt") return "<";
    if (lower === "gt") return ">";
    if (lower === "quot") return "\"";
    if (lower === "apos") return "'";
    if (lower === "nbsp") return " ";
    if (lower.startsWith("#x")) return String.fromCodePoint(Number.parseInt(lower.slice(2), 16));
    if (lower.startsWith("#")) return String.fromCodePoint(Number.parseInt(lower.slice(1), 10));
    return _;
  });
}

function normalize(input: string): string {
  return input.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function containsWhitespace(input: string): boolean {
  return /\s/.test(input);
}

function isBoundedReviewText(input: string): boolean {
  return input.length <= 160 && !/[\u0000-\u001f\u007f]/.test(input);
}

function isRecord(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null;
}

function advanceRevision(preview: ImportPreview): ImportPreview {
  return { ...preview, revision: preview.revision + 1, phase: "ready" };
}

export function importPreviewItemToRecoveryInput(item: ImportPreviewItem): Readonly<{
  previewId: string;
  title: string;
  url: string;
  destination: BookmarkSaveDestination;
}> | undefined {
  if (item.status !== "candidate" || item.source.url === undefined || item.proposal === undefined) return undefined;
  return {
    previewId: item.previewId,
    title: item.source.title,
    url: item.source.url,
    destination: item.proposal.destination.type === "category-folder"
      ? { type: "category-folder", folderId: item.proposal.destination.folderId }
      : { type: "uncategorized" }
  };
}

function defaultToken(): string {
  return Math.random().toString(36).slice(2);
}
