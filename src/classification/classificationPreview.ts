import { type PlatformTreeProjection, type SemanticBookmarkNode } from "../bookmarks/categoryHomeLocator";
import type {
  ApplyClassificationPreviewOperation,
  OperationItemResult,
  WriteThroughOutcome
} from "../background/bookmarkOperationDispatcher";
import { projectCanonicalTree, type BookmarkSaveDestination, type CategoryFolderFact } from "../bookmarks/canonicalTree";
import type { CategoryMetadataEnrichmentResult } from "../storage/categoryMetadata";

const MAX_CLASSIFICATION_PREVIEW_ITEMS = 1_000;
const UNCATEGORIZED_TITLE = "\u672a\u5206\u7c7b";
const PROVIDER_BATCH_ITEM_LIMIT = 25;
const PROVIDER_BATCH_BYTES_LIMIT = 64 * 1024;
const PROVIDER_GENERATION_DEADLINE_MS = 120_000;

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
  source: "local-rule" | "manual" | "provider";
  destination: ClassificationPreviewDestination;
  reason: string;
}>;

export type ClassificationProviderFallbackCode =
  | "provider-result-missing"
  | "provider-result-duplicate"
  | "provider-result-unknown"
  | "provider-result-malformed"
  | "provider-result-out-of-batch"
  | "provider-destination-invalid"
  | "provider-request-timeout"
  | "provider-cancelled"
  | "provider-permission-required"
  | "provider-unavailable"
  | "provider-request-failed"
  | "provider-response-invalid"
  | "provider-not-configured"
  | "provider-generation-deadline"
  | "provider-batch-too-large";

export type ClassificationProviderOverlay =
  | Readonly<{ status: "accepted"; reason?: string; confidence?: number }>
  | Readonly<{ status: "fallback"; code: ClassificationProviderFallbackCode }>;

export type ClassificationProviderDestination =
  | Readonly<{ type: "category-folder"; folderId: string }>
  | Readonly<{ type: "uncategorized" }>;

export type ClassificationProviderItem = Readonly<{
  id: string;
  title: string;
  url?: Readonly<{ origin: string; pathname: string }>;
  ancestorPath: readonly string[];
}>;

export type ClassificationProviderCategory = Readonly<{
  folderId: string;
  title: string;
  description?: string;
  keywords?: readonly string[];
}>;

export type ClassificationProviderCommand = Readonly<{
  items: readonly ClassificationProviderItem[];
  categories: readonly ClassificationProviderCategory[];
  allowedDestinations: readonly ClassificationProviderDestination[];
  signal: AbortSignal;
}>;

export type ClassificationProviderProposal = Readonly<{
  itemId: string;
  destination: ClassificationProviderDestination;
  reason?: string;
  confidence?: number;
}>;

export type ClassificationProviderBatchResult =
  | Readonly<{ status: "available"; proposals: readonly ClassificationProviderProposal[] }>
  | Readonly<{ status: "unavailable"; code: ClassificationProviderFallbackCode }>;

export type ClassificationProvider = Readonly<{
  classify(command: ClassificationProviderCommand): Promise<ClassificationProviderBatchResult>;
}>;

export type ClassificationPreviewProgress = Readonly<{
  phase: "local-baseline" | "provider-overlay";
  total: number;
  completed: number;
  failed: number;
  batchesCompleted: number;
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
  provider?: ClassificationProviderOverlay;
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
  | Readonly<{ status: "generating"; preview?: ClassificationPreview; progress?: ClassificationPreviewProgress }>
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

export type ClassificationPreviewCategoryMetadataReader = Readonly<{
  readCategoryMetadataEnrichment(categoryFolders: readonly CategoryFolderFact[]): Promise<CategoryMetadataEnrichmentResult>;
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
  provider?: ClassificationProvider;
  categoryMetadata?: ClassificationPreviewCategoryMetadataReader;
  nextToken?: () => string;
  now?: () => number;
  providerBatchItemLimit?: number;
  providerBatchBytesLimit?: number;
  providerGenerationDeadlineMs?: number;
}>;

export function createClassificationPreviewModule({
  workspace,
  dispatcher,
  provider,
  categoryMetadata,
  nextToken = defaultToken,
  now = Date.now,
  providerBatchItemLimit = PROVIDER_BATCH_ITEM_LIMIT,
  providerBatchBytesLimit = PROVIDER_BATCH_BYTES_LIMIT,
  providerGenerationDeadlineMs = PROVIDER_GENERATION_DEADLINE_MS
}: ClassificationPreviewModuleInput): ClassificationPreviewModule {
  const listeners = new Set<(state: ClassificationPreviewState) => void>();
  let state: ClassificationPreviewState = { status: "idle" };
  let activeGeneration = 0;
  let activeApply = 0;
  let activeGenerationAbort: AbortController | undefined;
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
    const generationStartedAt = now();
    const abort = new AbortController();
    activeGenerationAbort = abort;
    publish({
      status: "generating",
      progress: { phase: "local-baseline", total: 0, completed: 0, failed: 0, batchesCompleted: 0 }
    });
    try {
      const snapshot = await workspace.readSnapshot();
      if (disposed || generation !== activeGeneration) throw new Error("classification-preview-cancelled");
      const localPreview = buildPreview(snapshot, command.bookmarkIds, nextToken());
      if (provider === undefined || localPreview.items.length === 0) {
        publish({ status: "ready", preview: localPreview });
        return localPreview;
      }
      publish({
        status: "generating",
        preview: localPreview,
        progress: {
          phase: "provider-overlay",
          total: localPreview.items.length,
          completed: 0,
          failed: 0,
          batchesCompleted: 0
        }
      });
      const preview = await applyProviderOverlay(localPreview, snapshot, provider, abort.signal, generation, generationStartedAt, categoryMetadata);
      const cancelledPreview = previewAfterGenerationCancelled(generation);
      if (cancelledPreview) return cancelledPreview;
      if (disposed || generation !== activeGeneration) throw new Error("classification-preview-cancelled");
      publish({ status: "ready", preview });
      return preview;
    } finally {
      if (activeGenerationAbort === abort) activeGenerationAbort = undefined;
    }
  }

  async function applyProviderOverlay(
    preview: ClassificationPreview,
    snapshot: PlatformTreeProjection,
    provider: ClassificationProvider,
    signal: AbortSignal,
    generation: number,
    generationStartedAt: number,
    categoryMetadata?: ClassificationPreviewCategoryMetadataReader
  ): Promise<ClassificationPreview> {
    const categories = await providerCategories(snapshot, categoryMetadata);
    const allowedDestinations = providerAllowedDestinations(categories);
    const work = createProviderWorkItems(preview);
    const { batches, oversize } = batchProviderWork(work, categories, providerBatchItemLimit, providerBatchBytesLimit);
    let current = preview;
    let completed = 0;
    let failed = 0;
    let batchesCompleted = 0;
    const publishProgress = () => publish({
      status: "generating",
      preview: current,
      progress: {
        phase: "provider-overlay",
        total: preview.items.length,
        completed,
        failed,
        batchesCompleted
      }
    });
    const applyGenerationDeadlineFallback = (remaining: readonly ProviderWorkItem[]) => {
      current = applyProviderFallback(current, remaining.map((item) => item.previewId), "provider-generation-deadline");
      completed += remaining.length;
      failed += remaining.length;
      publishProgress();
    };

    if (oversize.length > 0) {
      current = applyProviderFallback(current, oversize.map((item) => item.previewId), "provider-batch-too-large");
      completed += oversize.length;
      failed += oversize.length;
      publishProgress();
    }

    for (const [batchIndex, batch] of batches.entries()) {
      const cancelledPreview = previewAfterGenerationCancelled(generation);
      if (cancelledPreview) return cancelledPreview;
      if (disposed || generation !== activeGeneration) throw new Error("classification-preview-cancelled");
      if (now() - generationStartedAt >= providerGenerationDeadlineMs) {
        applyGenerationDeadlineFallback(batches.slice(batchIndex).flatMap((remainingBatch) => remainingBatch));
        break;
      }

      const result = await classifyProviderBatch(provider, {
        items: batch.map((item) => item.item),
        categories,
        allowedDestinations,
        signal
      });
      const cancelledAfterProvider = previewAfterGenerationCancelled(generation);
      if (cancelledAfterProvider) return cancelledAfterProvider;
      if (disposed || generation !== activeGeneration) throw new Error("classification-preview-cancelled");
      if (now() - generationStartedAt >= providerGenerationDeadlineMs) {
        applyGenerationDeadlineFallback([batch, ...batches.slice(batchIndex + 1)].flatMap((remainingBatch) => remainingBatch));
        break;
      }

      if (result.status === "unavailable") {
        current = applyProviderFallback(current, batch.map((item) => item.previewId), result.code);
        failed += batch.length;
      } else {
        const merged = mergeProviderBatch(current, snapshot, batch, result.proposals, categories);
        current = merged.preview;
        failed += merged.fallbackCount;
      }
      completed += batch.length;
      batchesCompleted += 1;
      publishProgress();
    }
    return current;
  }

  async function classifyProviderBatch(
    provider: ClassificationProvider,
    command: ClassificationProviderCommand
  ): Promise<ClassificationProviderBatchResult> {
    try {
      return await provider.classify(command);
    } catch {
      return { status: "unavailable", code: command.signal.aborted ? "provider-cancelled" : "provider-request-failed" };
    }
  }

  function previewAfterGenerationCancelled(generation: number): ClassificationPreview | undefined {
    return !disposed && generation !== activeGeneration && state.status === "ready" ? state.preview : undefined;
  }

  function abortActiveGeneration(): void {
    activeGenerationAbort?.abort();
    activeGenerationAbort = undefined;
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
      abortActiveGeneration();
      activeGeneration += 1;
      activeApply += 1;
      publish({ status: "idle" });
    },
    cancel() {
      activeGeneration += 1;
      abortActiveGeneration();
      if (state.status === "generating") {
        if (state.preview) publish({ status: "ready", preview: state.preview });
        else publish({ status: "idle" });
      }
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
      abortActiveGeneration();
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
  const categoryFolders = projectCanonicalTree(snapshot).categoryFolders;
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

async function providerCategories(
  snapshot: PlatformTreeProjection,
  categoryMetadata?: ClassificationPreviewCategoryMetadataReader
): Promise<readonly ClassificationProviderCategory[]> {
  const categoryFolders = projectCanonicalTree(snapshot).categoryFolders;
  if (categoryMetadata === undefined) return categoryFolders.map(classificationProviderCategoryFromFolder);
  try {
    const enrichment = await categoryMetadata.readCategoryMetadataEnrichment(categoryFolders);
    return enrichment.categories.map(classificationProviderCategoryFromFolder);
  } catch {
    return categoryFolders.map(classificationProviderCategoryFromFolder);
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

function createProviderWorkItems(preview: ClassificationPreview): readonly ProviderWorkItem[] {
  return preview.items.map((item) => {
    const url = providerUrlFromBasis(item.basis.url);
    return {
      previewId: item.previewId,
      item: {
        id: `provider:${preview.token}:${item.inputIndex}`,
        title: item.basis.title,
        ...(url === undefined ? {} : { url }),
        ancestorPath: [...item.basis.ancestorPath]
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
  preview: ClassificationPreview,
  snapshot: PlatformTreeProjection,
  batch: readonly ProviderWorkItem[],
  proposals: readonly ClassificationProviderProposal[],
  categories: readonly ClassificationProviderCategory[]
): Readonly<{ preview: ClassificationPreview; fallbackCount: number }> {
  const { byId } = indexSnapshot(snapshot);
  const workByProviderId = new Map(batch.map((item) => [item.item.id, item]));
  const allWorkByProviderId = new Map(createProviderWorkItems(preview).map((item) => [item.item.id, item]));
  const itemByPreviewId = new Map(preview.items.map((item) => [item.previewId, item]));
  const categoryTitleById = new Map(categories.map((category) => [category.folderId, category.title]));
  const lockedFallbackPreviewIds = new Set(preview.items
    .filter((item) => item.provider?.status === "fallback" && item.provider.code === "provider-result-out-of-batch")
    .map((item) => item.previewId));
  const outcomes = new Map<string, ProviderOutcome>();
  for (const item of batch) {
    if (!lockedFallbackPreviewIds.has(item.previewId)) {
      outcomes.set(item.previewId, { status: "fallback", code: "provider-result-missing" });
    }
  }
  const seen = new Set<string>();
  for (const rawProposal of proposals) {
    const itemId = providerProposalItemId(rawProposal);
    if (itemId === undefined) continue;
    const work = workByProviderId.get(itemId);
    if (!work) {
      const outOfBatchWork = allWorkByProviderId.get(itemId);
      const outOfBatchItem = outOfBatchWork === undefined ? undefined : itemByPreviewId.get(outOfBatchWork.previewId);
      if (outOfBatchWork !== undefined && outOfBatchItem?.provider?.status !== "accepted") {
        outcomes.set(outOfBatchWork.previewId, { status: "fallback", code: "provider-result-out-of-batch" });
      }
      continue;
    }
    if (lockedFallbackPreviewIds.has(work.previewId)) continue;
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
  let fallbackCount = 0;
  const next = advanceReadyRevision({
    ...preview,
    items: preview.items.map((item) => {
      const outcome = outcomes.get(item.previewId);
      if (!outcome) return item;
      if (outcome.status === "fallback") {
        fallbackCount += 1;
        return { ...item, provider: outcome };
      }
      const bookmark = byId.get(item.bookmarkId);
      if (!bookmark || bookmark.kind !== "bookmark") {
        fallbackCount += 1;
        return { ...item, provider: { status: "fallback", code: "provider-result-malformed" } };
      }
      return {
        ...item,
        proposal: { source: "provider", destination: outcome.destination, reason: outcome.reason },
        status: itemStatusForDestination(bookmark, outcome.destination),
        provider: {
          status: "accepted",
          reason: outcome.reason,
          ...(outcome.confidence === undefined ? {} : { confidence: outcome.confidence })
        },
        result: undefined
      };
    })
  });
  return { preview: next, fallbackCount };
}

function applyProviderFallback(
  preview: ClassificationPreview,
  previewIds: readonly string[],
  code: ClassificationProviderFallbackCode
): ClassificationPreview {
  const ids = new Set(previewIds);
  return advanceReadyRevision({
    ...preview,
    items: preview.items.map((item) => ids.has(item.previewId)
      ? { ...item, provider: { status: "fallback", code } }
      : item)
  });
}

function resolveProviderDestination(
  destination: ClassificationProviderDestination,
  categoryTitleById: ReadonlyMap<string, string>
): ClassificationPreviewDestination | undefined {
  if (destination.type === "uncategorized") return { type: "uncategorized", title: UNCATEGORIZED_TITLE };
  const title = categoryTitleById.get(destination.folderId);
  return title === undefined ? undefined : { type: "category-folder", folderId: destination.folderId, title };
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

function isRecord(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null;
}

function isBoundedReviewText(input: string): boolean {
  return input.length <= 160 && !/[\u0000-\u001f\u007f]/.test(input);
}

function providerUrlFromBasis(input: string): Readonly<{ origin: string; pathname: string }> | undefined {
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    return { origin: url.origin, pathname: url.pathname };
  } catch {
    return undefined;
  }
}

function localProposal(
  basis: ClassificationBasis,
  categoryFolders: readonly CategoryFolderFact[]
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
