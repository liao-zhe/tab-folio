import type { SnapshotReadResult } from "../background/bookmarkOperationDispatcher";
import type { PlatformTreeProjection } from "../bookmarks/categoryHomeLocator";
import {
  projectCanonicalTree,
  type BookmarkSearchDocument,
  type CanonicalTree,
  type CategoryFolderFact
} from "../bookmarks/canonicalTree";
import {
  createWorkspaceLocalSearch,
  type WorkspaceLocalSearchReady,
  type WorkspaceLocalSearchResult
} from "../floating/workspaceLocalSearch";
import {
  executeProviderJsonRequest,
  type ProviderConfigurationCommandFailureCode,
  type ProviderConfigurationService,
  type ProviderFetch,
  type ProviderTransportFailureCode
} from "./providerConfiguration";
import type { CategoryMetadataEnrichmentResult } from "../storage/categoryMetadata";

const PROVIDER_BOOKMARK_SEARCH_ENDPOINT_PATH = "chat/completions";
const PROVIDER_BOOKMARK_SEARCH_REQUEST_TIMEOUT_MS = 25_000;
const PROVIDER_BOOKMARK_SEARCH_MAX_ITEMS = 1_000;
const PROVIDER_SEARCH_TEXT_LIMIT = 512;
const PROVIDER_WEB_SUGGESTION_LIMIT = 10;

export type ProviderBookmarkSearchCommand = Readonly<{
  type?: "search-provider-bookmarks";
  query: string;
  previousQuery?: string;
  candidateBookmarkIds?: readonly string[];
  offset?: number;
  limit?: number;
  signal?: AbortSignal;
}>;

export type ProviderBookmarkSearchFallbackCode =
  | "provider-not-configured"
  | "provider-permission-required"
  | "provider-unavailable"
  | "provider-request-timeout"
  | "provider-cancelled"
  | "provider-request-failed"
  | "provider-response-invalid"
  | "provider-item-limit-exceeded";

export type ProviderBookmarkSearchStatus =
  | Readonly<{
      status: "available";
      bookmarkResultCount: number;
      webSuggestionCount: number;
      droppedBookmarkReferences: number;
    }>
  | Readonly<{ status: "fallback"; code: ProviderBookmarkSearchFallbackCode }>;

export type ProviderWebSuggestion = Readonly<{
  kind: "web-suggestion";
  title: string;
  url: string;
  domain: string;
  reason?: string;
  saved: false;
  verified: false;
}>;

export type ProviderBookmarkSearchResponse =
  | Readonly<{ status: "empty-query"; query: "" }>
  | Readonly<{ status: "snapshot-unavailable"; code: "native-read-failed" }>
  | Readonly<{
      status: "ready";
      query: string;
      baseline: WorkspaceLocalSearchReady;
      provider: ProviderBookmarkSearchStatus;
      bookmarkResults: readonly WorkspaceLocalSearchResult[];
      webSuggestions: readonly ProviderWebSuggestion[];
    }>;

type BackgroundProviderBookmarkSearchInput = Readonly<{
  service: Pick<ProviderConfigurationService, "readExecutionConfiguration">;
  readSnapshot(): Promise<SnapshotReadResult>;
  fetch?: ProviderFetch;
  endpointPath?: string;
  requestTimeoutMs?: number;
  categoryMetadata?: ProviderBookmarkSearchCategoryMetadataReader;
}>;

type ProviderBookmarkSearchCategoryMetadataReader = Readonly<{
  readCategoryMetadataEnrichment(categoryFolders: readonly CategoryFolderFact[]): Promise<CategoryMetadataEnrichmentResult>;
}>;

type ProviderFailureCode = ProviderConfigurationCommandFailureCode | ProviderTransportFailureCode;

type ProviderSearchItem = Readonly<{
  id: string;
  document: BookmarkSearchDocument;
}>;

type ProviderSearchCategory = Readonly<{
  id: string;
  title: string;
  description?: string;
  keywords?: readonly string[];
}>;

type ProviderBookmarkSearchPayload = Readonly<{
  bookmarkResults: readonly unknown[];
  webSuggestions: readonly unknown[];
}>;

export function createBackgroundProviderBookmarkSearch({
  service,
  readSnapshot,
  fetch = globalThis.fetch.bind(globalThis),
  endpointPath = PROVIDER_BOOKMARK_SEARCH_ENDPOINT_PATH,
  requestTimeoutMs = PROVIDER_BOOKMARK_SEARCH_REQUEST_TIMEOUT_MS,
  categoryMetadata
}: BackgroundProviderBookmarkSearchInput): Readonly<{
  search(command: ProviderBookmarkSearchCommand): Promise<ProviderBookmarkSearchResponse>;
}> {
  return {
    async search(command): Promise<ProviderBookmarkSearchResponse> {
      const query = normalizeSearchQuery(command.query);
      if (!query) return { status: "empty-query", query: "" };

      const snapshot = await readSnapshot();
      if (snapshot.status !== "available") {
        return { status: "snapshot-unavailable", code: "native-read-failed" };
      }

      const local = localBaseline(snapshot.snapshot, query, command);
      const baseline = local.baseline;
      const tree = local.tree;
      const providerItems = providerSearchItems(tree, command.candidateBookmarkIds);
      const providerCategories = await providerSearchCategories(tree.categoryFolders, categoryMetadata);
      if (providerItems.length > PROVIDER_BOOKMARK_SEARCH_MAX_ITEMS) {
        return fallback(query, baseline, "provider-item-limit-exceeded");
      }

      const execution = await service.readExecutionConfiguration();
      if (!execution.ok) return fallback(query, baseline, mapProviderFailure(execution.code));

      const response = await executeProviderJsonRequest({
        service,
        fetch,
        endpointPath,
        body: createProviderBookmarkSearchRequest(execution.value.model, query, tree, command.previousQuery, providerItems, providerCategories),
        timeoutMs: requestTimeoutMs,
        signal: command.signal
      });
      if (response.status === "unavailable") {
        return fallback(query, baseline, mapProviderFailure(response.code));
      }

      const decoded = decodeProviderBookmarkSearchPayload(response.value);
      if (!decoded.ok) return fallback(query, baseline, "provider-response-invalid");
      const merged = mergeProviderBookmarkSearch(tree, providerItems, decoded.value);
      return {
        status: "ready",
        query,
        baseline,
        provider: {
          status: "available",
          bookmarkResultCount: merged.bookmarkResults.length,
          webSuggestionCount: merged.webSuggestions.length,
          droppedBookmarkReferences: merged.droppedBookmarkReferences
        },
        bookmarkResults: merged.bookmarkResults,
        webSuggestions: merged.webSuggestions
      };
    }
  };
}

export function createProviderBookmarkSearchUnavailableResponse(
  snapshot: PlatformTreeProjection,
  command: ProviderBookmarkSearchCommand,
  code: ProviderBookmarkSearchFallbackCode = "provider-not-configured"
): ProviderBookmarkSearchResponse {
  const query = normalizeSearchQuery(command.query);
  if (!query) return { status: "empty-query", query: "" };
  const local = localBaseline(snapshot, query, command);
  return fallback(query, local.baseline, code);
}

export function createProviderBookmarkSearchRequest(
  model: string,
  query: string,
  tree: CanonicalTree,
  previousQuery?: string,
  items: readonly ProviderSearchItem[] = providerSearchItems(tree),
  categories: readonly ProviderSearchCategory[] = nativeProviderSearchCategories(tree.categoryFolders)
): unknown {
  return {
    model,
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: [
          "Search only the provided saved bookmarks and optionally suggest external web pages.",
          "Return strict JSON with bookmarkResults and webSuggestions arrays.",
          "Saved bookmark results must reference only opaque itemId values.",
          "Web suggestions are unsaved and unverified; do not claim that they were checked."
        ].join(" ")
      },
      {
        role: "user",
        content: JSON.stringify({
          query,
          ...(previousQuery === undefined ? {} : { previousQuery }),
          items: items.map((item) => projectProviderSearchItem(tree, item)),
          categoryFolders: categories.map((category, index) => ({
            id: `category-${index + 1}`,
            title: category.title,
            ...(category.description === undefined ? {} : { description: category.description }),
            ...(category.keywords === undefined ? {} : { keywords: [...category.keywords] })
          }))
        })
      }
    ]
  };
}

export function decodeProviderBookmarkSearchResponse(input: unknown): ProviderBookmarkSearchResponse | undefined {
  if (!isRecord(input) || typeof input.status !== "string") return undefined;
  if (input.status === "empty-query") {
    return hasExactKeys(input, ["status", "query"]) && input.query === ""
      ? { status: "empty-query", query: "" }
      : undefined;
  }
  if (input.status === "snapshot-unavailable") {
    return hasExactKeys(input, ["status", "code"]) && input.code === "native-read-failed"
      ? { status: "snapshot-unavailable", code: "native-read-failed" }
      : undefined;
  }
  if (!hasExactKeys(input, ["status", "query", "baseline", "provider", "bookmarkResults", "webSuggestions"])) {
    return undefined;
  }
  if (input.status !== "ready" || !isSafeText(input.query, PROVIDER_SEARCH_TEXT_LIMIT)) return undefined;
  const baseline = decodeLocalSearchReady(input.baseline);
  const provider = decodeProviderSearchStatus(input.provider);
  if (!baseline || !provider || !Array.isArray(input.bookmarkResults) || !Array.isArray(input.webSuggestions)) {
    return undefined;
  }
  const bookmarkResults = input.bookmarkResults.map(decodeBookmarkResult);
  const webSuggestions = input.webSuggestions.map(decodeWebSuggestion);
  if (bookmarkResults.some((item) => item === undefined) || webSuggestions.some((item) => item === undefined)) {
    return undefined;
  }
  return {
    status: "ready",
    query: input.query,
    baseline,
    provider,
    bookmarkResults: bookmarkResults as WorkspaceLocalSearchResult[],
    webSuggestions: webSuggestions as ProviderWebSuggestion[]
  };
}

function localBaseline(
  snapshot: PlatformTreeProjection,
  query: string,
  window: Readonly<{ offset?: number; limit?: number }>
): Readonly<{ baseline: WorkspaceLocalSearchReady; tree: CanonicalTree }> {
  let tree: CanonicalTree | undefined;
  const search = createWorkspaceLocalSearch({
    workspace: { state: () => ({ status: "current", snapshot }) },
    projectTree(input) {
      tree = projectCanonicalTree(input);
      return tree;
    }
  });
  const baseline = search.search(query, window);
  if (baseline.status !== "ready") {
    throw new Error("current snapshot local search unexpectedly unavailable");
  }
  return {
    baseline,
    tree: tree ?? projectCanonicalTree(snapshot)
  };
}

async function providerSearchCategories(
  categoryFolders: readonly CategoryFolderFact[],
  metadataReader?: ProviderBookmarkSearchCategoryMetadataReader
): Promise<readonly ProviderSearchCategory[]> {
  if (metadataReader === undefined) return nativeProviderSearchCategories(categoryFolders);
  try {
    const enrichment = await metadataReader.readCategoryMetadataEnrichment(categoryFolders);
    return enrichment.categories.map(providerSearchCategoryFromFolder);
  } catch {
    return nativeProviderSearchCategories(categoryFolders);
  }
}

function nativeProviderSearchCategories(
  categoryFolders: readonly CategoryFolderFact[]
): readonly ProviderSearchCategory[] {
  return categoryFolders.map(providerSearchCategoryFromFolder);
}

function providerSearchCategoryFromFolder(
  folder: CategoryFolderFact & Readonly<{
    classificationProfile?: Readonly<{ description: string; keywords: readonly string[] }>;
  }>
): ProviderSearchCategory {
  return {
    id: folder.id,
    title: folder.title,
    ...(folder.classificationProfile === undefined ? {} : {
      description: folder.classificationProfile.description,
      keywords: [...folder.classificationProfile.keywords]
    })
  };
}
function providerSearchItems(
  tree: CanonicalTree,
  candidateBookmarkIds?: readonly string[]
): readonly ProviderSearchItem[] {
  const documents = candidateBookmarkIds === undefined
    ? tree.searchDocuments
    : candidateBookmarkIds.flatMap((bookmarkId) => (
        tree.searchDocuments.find((document) => document.bookmarkId === bookmarkId) ?? []
      ));
  return documents.map((document, index) => ({
    id: `item-${index + 1}`,
    document
  }));
}

function projectProviderSearchItem(tree: CanonicalTree, item: ProviderSearchItem): unknown {
  const assignment = tree.assignmentOf(item.document.bookmarkId);
  return {
    id: item.id,
    title: item.document.title,
    ...(providerUrlProjection(item.document.url) === undefined ? {} : { url: providerUrlProjection(item.document.url) }),
    ancestorPath: [...item.document.ancestorTitles],
    ...(assignment === undefined ? {} : { categoryTitle: assignment.title })
  };
}

function decodeProviderBookmarkSearchPayload(input: unknown): Readonly<{ ok: true; value: ProviderBookmarkSearchPayload }> | Readonly<{ ok: false }> {
  const payload = extractProviderBookmarkSearchPayload(input);
  if (
    !isRecord(payload)
    || !Array.isArray(payload.bookmarkResults)
    || !Array.isArray(payload.webSuggestions)
  ) return { ok: false };
  return {
    ok: true,
    value: {
      bookmarkResults: [...payload.bookmarkResults],
      webSuggestions: [...payload.webSuggestions]
    }
  };
}

function extractProviderBookmarkSearchPayload(input: unknown): unknown {
  if (isRecord(input) && Array.isArray(input.bookmarkResults) && Array.isArray(input.webSuggestions)) return input;
  if (!isRecord(input) || !Array.isArray(input.choices)) return undefined;
  const first = input.choices[0];
  if (!isRecord(first) || !isRecord(first.message) || typeof first.message.content !== "string") return undefined;
  try {
    return JSON.parse(first.message.content) as unknown;
  } catch {
    return undefined;
  }
}

function mergeProviderBookmarkSearch(
  tree: CanonicalTree,
  items: readonly ProviderSearchItem[],
  payload: ProviderBookmarkSearchPayload
): Readonly<{
  bookmarkResults: readonly WorkspaceLocalSearchResult[];
  webSuggestions: readonly ProviderWebSuggestion[];
  droppedBookmarkReferences: number;
}> {
  const itemById = new Map(items.map((item) => [item.id, item]));
  const seen = new Set<string>();
  const bookmarkResults: WorkspaceLocalSearchResult[] = [];
  let droppedBookmarkReferences = 0;
  for (const raw of payload.bookmarkResults) {
    const itemId = providerBookmarkResultItemId(raw);
    if (!itemId || seen.has(itemId)) {
      droppedBookmarkReferences += 1;
      continue;
    }
    const item = itemById.get(itemId);
    if (!item) {
      droppedBookmarkReferences += 1;
      continue;
    }
    const result = bookmarkResultFromCurrentFacts(tree, item.document);
    if (!result) {
      droppedBookmarkReferences += 1;
      continue;
    }
    seen.add(itemId);
    bookmarkResults.push(result);
  }
  const webSuggestions = payload.webSuggestions
    .slice(0, PROVIDER_WEB_SUGGESTION_LIMIT)
    .flatMap((raw) => {
      const suggestion = decodeProviderWebSuggestion(raw);
      return suggestion ? [suggestion] : [];
    });
  return { bookmarkResults, webSuggestions, droppedBookmarkReferences };
}

function bookmarkResultFromCurrentFacts(
  tree: CanonicalTree,
  document: BookmarkSearchDocument
): WorkspaceLocalSearchResult | undefined {
  const node = tree.node(document.bookmarkId);
  if (node?.kind !== "bookmark" || !node.url) return undefined;
  return {
    bookmarkId: document.bookmarkId,
    title: node.title,
    domain: domainFromUrl(node.url),
    location: document.ancestorTitles,
    matchReasons: ["provider"]
  };
}

function decodeProviderWebSuggestion(input: unknown): ProviderWebSuggestion | undefined {
  if (!isRecord(input) || !hasRequiredAndOnlyKeys(input, ["title", "url"], ["reason"])) return undefined;
  if (!isSafeText(input.title, 512) || !isSafeText(input.url, 8 * 1_024)) return undefined;
  if (input.reason !== undefined && !isSafeText(input.reason, 512)) return undefined;
  const url = normalizeSuggestionUrl(input.url);
  if (!url) return undefined;
  return {
    kind: "web-suggestion",
    title: input.title,
    url,
    domain: domainFromUrl(url),
    ...(input.reason === undefined ? {} : { reason: input.reason }),
    saved: false,
    verified: false
  };
}

function providerBookmarkResultItemId(input: unknown): string | undefined {
  return isRecord(input) && typeof input.itemId === "string" && !hasControlCharacters(input.itemId)
    ? input.itemId
    : undefined;
}

function fallback(
  query: string,
  baseline: WorkspaceLocalSearchReady,
  code: ProviderBookmarkSearchFallbackCode
): ProviderBookmarkSearchResponse {
  return {
    status: "ready",
    query,
    baseline,
    provider: { status: "fallback", code },
    bookmarkResults: baseline.results,
    webSuggestions: []
  };
}

function mapProviderFailure(code: ProviderFailureCode): ProviderBookmarkSearchFallbackCode {
  if (code === "provider-timeout") return "provider-request-timeout";
  if (code === "provider-cancelled") return "provider-cancelled";
  if (code === "provider-response-malformed") return "provider-response-invalid";
  if (code === "provider-permission-required" || code === "provider-permission-denied" || code === "provider-review-required") {
    return "provider-permission-required";
  }
  if (
    code === "provider-not-configured"
    || code === "provider-origin-invalid"
    || code === "provider-credential-required"
    || code === "provider-credential-invalid"
    || code === "provider-origin-replacement-requires-credential"
  ) {
    return "provider-not-configured";
  }
  if (
    code === "provider-storage-unavailable"
    || code === "provider-configuration-corrupt"
    || code === "provider-configuration-incompatible"
  ) {
    return "provider-unavailable";
  }
  return "provider-request-failed";
}

function normalizeSearchQuery(query: string): string {
  const normalized = query.trim().replace(/\s+/g, " ");
  return normalized.length > PROVIDER_SEARCH_TEXT_LIMIT ? normalized.slice(0, PROVIDER_SEARCH_TEXT_LIMIT) : normalized;
}

function providerUrlProjection(value: string): Readonly<{ origin: string; pathname: string }> | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    return { origin: url.origin, pathname: url.pathname };
  } catch {
    return undefined;
  }
}

function normalizeSuggestionUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (
      (url.protocol !== "http:" && url.protocol !== "https:")
      || url.username
      || url.password
      || hasControlCharacters(value)
    ) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

function domainFromUrl(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function decodeProviderSearchStatus(input: unknown): ProviderBookmarkSearchStatus | undefined {
  if (!isRecord(input) || typeof input.status !== "string") return undefined;
  if (input.status === "fallback") {
    return hasExactKeys(input, ["status", "code"]) && isProviderBookmarkSearchFallbackCode(input.code)
      ? { status: "fallback", code: input.code }
      : undefined;
  }
  if (input.status !== "available" || !hasExactKeys(input, [
    "status",
    "bookmarkResultCount",
    "webSuggestionCount",
    "droppedBookmarkReferences"
  ])) return undefined;
  return Number.isInteger(input.bookmarkResultCount)
    && Number.isInteger(input.webSuggestionCount)
    && Number.isInteger(input.droppedBookmarkReferences)
    ? {
        status: "available",
        bookmarkResultCount: Number(input.bookmarkResultCount),
        webSuggestionCount: Number(input.webSuggestionCount),
        droppedBookmarkReferences: Number(input.droppedBookmarkReferences)
      }
    : undefined;
}

function decodeLocalSearchReady(input: unknown): WorkspaceLocalSearchReady | undefined {
  if (!isRecord(input) || input.status !== "ready" || !hasExactKeys(input, ["status", "query", "total", "window", "results"])) {
    return undefined;
  }
  if (!isSafeText(input.query, PROVIDER_SEARCH_TEXT_LIMIT) || !Number.isInteger(input.total)) return undefined;
  if (!isRecord(input.window) || !Number.isInteger(input.window.offset) || !Number.isInteger(input.window.limit)) {
    return undefined;
  }
  if (!Array.isArray(input.results)) return undefined;
  const results = input.results.map(decodeBookmarkResult);
  if (results.some((item) => item === undefined)) return undefined;
  return {
    status: "ready",
    query: input.query,
    total: Number(input.total),
    window: { offset: Number(input.window.offset), limit: Number(input.window.limit) },
    results: results as WorkspaceLocalSearchResult[]
  };
}

function decodeBookmarkResult(input: unknown): WorkspaceLocalSearchResult | undefined {
  if (!isRecord(input) || !hasExactKeys(input, ["bookmarkId", "title", "domain", "location", "matchReasons"])) return undefined;
  if (!isSafeText(input.bookmarkId, 256) || !isSafeText(input.title, 512) || !isSafeText(input.domain, 512)) return undefined;
  if (!Array.isArray(input.location) || !input.location.every((part) => isSafeText(part, 128))) return undefined;
  if (
    !Array.isArray(input.matchReasons)
    || !input.matchReasons.every((reason) => (
      reason === "title" || reason === "url" || reason === "location" || reason === "provider"
    ))
  ) return undefined;
  return {
    bookmarkId: input.bookmarkId,
    title: input.title,
    domain: input.domain,
    location: [...input.location],
    matchReasons: [...input.matchReasons] as WorkspaceLocalSearchResult["matchReasons"]
  };
}

function decodeWebSuggestion(input: unknown): ProviderWebSuggestion | undefined {
  if (!isRecord(input) || !hasRequiredAndOnlyKeys(input, [
    "kind",
    "title",
    "url",
    "domain",
    "saved",
    "verified"
  ], ["reason"])) return undefined;
  if (
    input.kind !== "web-suggestion"
    || input.saved !== false
    || input.verified !== false
    || !isSafeText(input.title, 512)
    || !isSafeText(input.url, 8 * 1_024)
    || !isSafeText(input.domain, 512)
    || (input.reason !== undefined && !isSafeText(input.reason, 512))
  ) return undefined;
  return {
    kind: "web-suggestion",
    title: input.title,
    url: input.url,
    domain: input.domain,
    ...(input.reason === undefined ? {} : { reason: input.reason }),
    saved: false,
    verified: false
  };
}

function isProviderBookmarkSearchFallbackCode(input: unknown): input is ProviderBookmarkSearchFallbackCode {
  return input === "provider-not-configured"
    || input === "provider-permission-required"
    || input === "provider-unavailable"
    || input === "provider-request-timeout"
    || input === "provider-cancelled"
    || input === "provider-request-failed"
    || input === "provider-response-invalid"
    || input === "provider-item-limit-exceeded";
}

function isSafeText(input: unknown, maxCharacters: number): input is string {
  return typeof input === "string"
    && input.length > 0
    && Array.from(input).length <= maxCharacters
    && !hasControlCharacters(input);
}

function isRecord(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input);
}

function hasExactKeys<TKeys extends string>(
  input: unknown,
  keys: readonly TKeys[]
): input is Record<TKeys, unknown> {
  if (!isRecord(input)) return false;
  const actual = Object.keys(input).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length
    && actual.every((key, index) => key === expected[index]);
}

function hasRequiredAndOnlyKeys<TRequired extends string, TOptional extends string>(
  input: unknown,
  required: readonly TRequired[],
  optional: readonly TOptional[] = []
): input is Record<TRequired, unknown> & Partial<Record<TOptional, unknown>> {
  if (!isRecord(input)) return false;
  const allowed: readonly string[] = [...required, ...optional];
  return required.every((key) => Object.prototype.hasOwnProperty.call(input, key))
    && Object.keys(input).every((key) => allowed.includes(key));
}

function hasControlCharacters(value: string): boolean {
  return /[\u0000-\u001f\u007f-\u009f]/u.test(value);
}
