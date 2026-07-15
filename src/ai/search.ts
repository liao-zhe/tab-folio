export type AISearchMode = "search_all" | "refine_previous";

export type AISearchBookmark = {
  id: string;
  title: string;
  url: string;
  domain: string;
  categoryId: string;
  categoryLabel: string;
  path: string[];
  nativeOrder: number;
};

export type AISearchBookmarkResult = {
  bookmarkId: string;
  confidence?: number;
  reason?: string;
};

export type AISearchWebSuggestion = {
  title?: string;
  url?: string;
  domain?: string;
  confidence?: number;
  reason?: string;
};

export type AISearchProviderResponse = {
  mode?: AISearchMode;
  answer?: string;
  bookmarkResults?: AISearchBookmarkResult[];
  webSuggestions?: AISearchWebSuggestion[];
};

export type AISearchCandidate =
  | {
      id: string;
      kind: "bookmark";
      bookmarkId: string;
      title: string;
      url: string;
      domain: string;
      categoryId: string;
      categoryLabel: string;
      path: string[];
      confidence: number;
      reason: string;
      source: "ai" | "local";
    }
  | {
      id: string;
      kind: "web";
      title: string;
      url: string;
      domain: string;
      confidence: number;
      reason: string;
      source: "ai";
      unverified: true;
      unsaved: true;
    };

export type AISearchSession = {
  query: string;
  mode: AISearchMode;
  candidates: AISearchCandidate[];
};

export type AISearchResult = {
  mode: AISearchMode;
  status: "empty" | "ai" | "local" | "fallback" | "no-match";
  answer: string;
  candidates: AISearchCandidate[];
  fallbackReason?: string;
  session?: AISearchSession;
};

export type AISearchWorkflowInput = {
  query: string;
  bookmarks: AISearchBookmark[];
  activeCategoryId?: string;
  previousSession?: AISearchSession;
  preferAI?: boolean;
  aiResponse?: unknown;
  aiError?: unknown;
};

const maxCandidates = 5;

export function runAISearchWorkflow(input: AISearchWorkflowInput): AISearchResult {
  const query = normalizeText(input.query);
  const mode = resolveSearchMode(query, input.previousSession);

  if (!query) {
    return {
      mode: "search_all",
      status: "empty",
      answer: "Enter a natural-language question to search saved bookmarks.",
      candidates: []
    };
  }

  if (input.preferAI && !input.aiError && input.aiResponse !== undefined) {
    try {
      const response = normalizeProviderResponse(input.aiResponse);
      const candidates = candidatesFromProviderResponse(response, input.bookmarks);
      if (candidates.length > 0 || hasExplicitEmptyProviderResult(response)) {
        return buildResult(query, {
          mode: response.mode ?? mode,
          status: candidates.length > 0 ? "ai" : "no-match",
          answer: response.answer || (candidates.length > 0 ? "AI found matching candidates." : "AI did not find a matching bookmark or suggestion."),
          candidates
        });
      }
      return localFallback(input, mode, "AI returned no usable candidates.");
    } catch (error) {
      return localFallback(input, mode, formatFallbackReason(error));
    }
  }

  if (input.preferAI && input.aiError) {
    return localFallback(input, mode, formatFallbackReason(input.aiError));
  }

  return buildLocalResult(input, mode, "local");
}

export function parseAISearchContent(content: string): AISearchProviderResponse {
  try {
    return JSON.parse(content) as AISearchProviderResponse;
  } catch {
    const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/) ?? content.match(/~~~(?:json)?\s*([\s\S]*?)~~~/);
    const object = fenced?.[1] ?? content.match(/\{[\s\S]*\}/)?.[0];
    if (!object) throw new Error("AI Search response is not JSON");
    return JSON.parse(object) as AISearchProviderResponse;
  }
}

export function buildAISearchSessionContext(session?: AISearchSession) {
  if (!session) return undefined;
  return {
    previousQuery: session.query,
    previousMode: session.mode,
    previousCandidates: session.candidates.slice(0, maxCandidates).map((candidate, index) => ({
      candidateNumber: index + 1,
      kind: candidate.kind,
      title: candidate.title,
      url: candidate.url,
      domain: candidate.domain,
      category: candidate.kind === "bookmark" ? candidate.categoryLabel : "Web Suggestion",
      path: candidate.kind === "bookmark" ? candidate.path : []
    }))
  };
}

function normalizeProviderResponse(response: unknown): AISearchProviderResponse {
  if (typeof response === "string") return parseAISearchContent(response);
  if (!isRecord(response)) throw new Error("AI Search response is not an object");
  return response as AISearchProviderResponse;
}

function candidatesFromProviderResponse(response: AISearchProviderResponse, bookmarks: AISearchBookmark[]) {
  const byId = new Map(bookmarks.map((bookmark) => [bookmark.id, bookmark]));
  const used = new Set<string>();
  const candidates: AISearchCandidate[] = [];

  for (const result of Array.isArray(response.bookmarkResults) ? response.bookmarkResults : []) {
    const bookmarkId = typeof result.bookmarkId === "string" ? result.bookmarkId : "";
    if (!bookmarkId || used.has(`bookmark:${bookmarkId}`)) continue;
    const bookmark = byId.get(bookmarkId);
    if (!bookmark) continue;
    used.add(`bookmark:${bookmarkId}`);
    candidates.push({
      id: `bookmark:${bookmark.id}`,
      kind: "bookmark",
      bookmarkId: bookmark.id,
      title: bookmark.title || bookmark.domain || bookmark.url,
      url: bookmark.url,
      domain: bookmark.domain,
      categoryId: bookmark.categoryId,
      categoryLabel: bookmark.categoryLabel,
      path: bookmark.path,
      confidence: normalizeConfidence(result.confidence, 0.7),
      reason: normalizeReason(result.reason, `Matched saved bookmark in ${bookmark.categoryLabel}.`),
      source: "ai"
    });
    if (candidates.length >= maxCandidates) return candidates;
  }

  for (const suggestion of Array.isArray(response.webSuggestions) ? response.webSuggestions : []) {
    const candidate = normalizeWebSuggestion(suggestion);
    if (!candidate || used.has(candidate.id)) continue;
    used.add(candidate.id);
    candidates.push(candidate);
    if (candidates.length >= maxCandidates) return candidates;
  }

  return candidates;
}

function normalizeWebSuggestion(suggestion: AISearchWebSuggestion): AISearchCandidate | undefined {
  const rawUrl = typeof suggestion.url === "string" ? suggestion.url.trim() : "";
  if (!isOpenableUrl(rawUrl)) return undefined;
  const domain = normalizeDomain(typeof suggestion.domain === "string" && suggestion.domain.trim() ? suggestion.domain : domainFromUrl(rawUrl));
  const title = normalizeReason(suggestion.title, domain || rawUrl);

  return {
    id: `web:${normalizeUrlForId(rawUrl)}`,
    kind: "web",
    title,
    url: rawUrl,
    domain,
    confidence: normalizeConfidence(suggestion.confidence, 0.55),
    reason: normalizeReason(suggestion.reason, "AI recommended this external page."),
    source: "ai",
    unverified: true,
    unsaved: true
  };
}

function localFallback(input: AISearchWorkflowInput, mode: AISearchMode, reason: string): AISearchResult {
  return buildLocalResult(input, mode, "fallback", reason);
}

function buildLocalResult(
  input: AISearchWorkflowInput,
  mode: AISearchMode,
  status: "local" | "fallback",
  fallbackReason?: string
): AISearchResult {
  const candidates = localBookmarkCandidates(input.query, input.bookmarks, input.activeCategoryId, mode, input.previousSession);
  return buildResult(input.query, {
    mode,
    status: candidates.length > 0 ? status : "no-match",
    answer: candidates.length > 0
      ? (status === "fallback" ? "AI Search used local fallback and found saved bookmarks." : "Local search found saved bookmarks.")
      : (status === "fallback" ? "AI Search used local fallback but found no matching bookmarks." : "No matching saved bookmarks were found."),
    candidates,
    fallbackReason
  });
}

function localBookmarkCandidates(
  query: string,
  bookmarks: AISearchBookmark[],
  activeCategoryId?: string,
  mode: AISearchMode = "search_all",
  previousSession?: AISearchSession
): AISearchCandidate[] {
  const normalizedQuery = normalizeText(query);
  const queryTokens = tokenise(normalizedQuery);
  const previousIds = new Set(
    previousSession?.candidates
      .filter((candidate): candidate is Extract<AISearchCandidate, { kind: "bookmark" }> => candidate.kind === "bookmark")
      .map((candidate) => candidate.bookmarkId) ?? []
  );
  const excludedIds = excludedPreviousCandidateIds(normalizedQuery, previousSession);
  if (mode === "refine_previous" && previousSession && isExclusionQuery(normalizedQuery)) {
    const remaining = previousSession.candidates
      .filter((candidate): candidate is Extract<AISearchCandidate, { kind: "bookmark" }> => candidate.kind === "bookmark" && !excludedIds.has(candidate.bookmarkId))
      .slice(0, maxCandidates)
      .map((candidate) => ({
        ...candidate,
        source: "local" as const,
        reason: "Kept from the previous results after excluding the earlier candidate."
      }));
    if (remaining.length > 0) return remaining;
  }
  const scopedBookmarks = mode === "refine_previous" && previousIds.size > 0
    ? bookmarks.filter((bookmark) => previousIds.has(bookmark.id))
    : bookmarks;

  const scored = scopedBookmarks
    .filter((bookmark) => bookmark.url && !excludedIds.has(bookmark.id))
    .map((bookmark) => ({ bookmark, score: scoreBookmark(bookmark, normalizedQuery, queryTokens, activeCategoryId) }))
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score || left.bookmark.nativeOrder - right.bookmark.nativeOrder)
    .slice(0, maxCandidates);

  if (scored.length === 0 && mode === "refine_previous" && previousIds.size > 0) {
    return localBookmarkCandidates(query, bookmarks, activeCategoryId, "search_all", undefined);
  }

  return scored.map(({ bookmark, score }) => ({
    id: `bookmark:${bookmark.id}`,
    kind: "bookmark",
    bookmarkId: bookmark.id,
    title: bookmark.title || bookmark.domain || bookmark.url,
    url: bookmark.url,
    domain: bookmark.domain,
    categoryId: bookmark.categoryId,
    categoryLabel: bookmark.categoryLabel,
    path: bookmark.path,
    confidence: Math.min(0.99, Math.max(0.35, score / 120)),
    reason: localReason(bookmark, normalizedQuery, activeCategoryId),
    source: "local"
  }));
}

function scoreBookmark(bookmark: AISearchBookmark, query: string, tokens: string[], activeCategoryId?: string) {
  const title = normalizeText(bookmark.title);
  const url = normalizeText(bookmark.url);
  const domain = normalizeText(bookmark.domain);
  const category = normalizeText(`${bookmark.categoryId} ${bookmark.categoryLabel}`);
  const path = normalizeText(bookmark.path.join(" "));
  let score = 0;

  if (title.includes(query)) score += 80;
  if (domain.includes(query)) score += 72;
  if (url.includes(query)) score += 60;
  if (category.includes(query)) score += 44;
  if (path.includes(query)) score += 32;

  for (const token of tokens) {
    if (token.length < 2) continue;
    if (title.includes(token)) score += 18;
    if (domain.includes(token)) score += 16;
    if (url.includes(token)) score += 11;
    if (category.includes(token)) score += 9;
    if (path.includes(token)) score += 7;
  }

  if (activeCategoryId && bookmark.categoryId === activeCategoryId) score += 14;
  return score;
}

function localReason(bookmark: AISearchBookmark, query: string, activeCategoryId?: string) {
  const normalizedQuery = normalizeText(query);
  if (normalizeText(bookmark.title).includes(normalizedQuery)) return "Matched the saved bookmark title.";
  if (normalizeText(bookmark.domain).includes(normalizedQuery)) return "Matched the saved bookmark domain.";
  if (normalizeText(bookmark.url).includes(normalizedQuery)) return "Matched the saved bookmark URL.";
  if (normalizeText(`${bookmark.categoryLabel} ${bookmark.path.join(" ")}`).includes(normalizedQuery)) {
    return "Matched the category or folder path.";
  }
  if (activeCategoryId && bookmark.categoryId === activeCategoryId) return "Ranked higher because it is in the active category.";
  return "Matched saved bookmark metadata.";
}

function buildResult(query: string, input: Omit<AISearchResult, "session">): AISearchResult {
  return {
    ...input,
    session: input.candidates.length > 0
      ? {
          query,
          mode: input.mode,
          candidates: input.candidates
        }
      : undefined
  };
}

function resolveSearchMode(query: string, previousSession?: AISearchSession): AISearchMode {
  if (!previousSession || previousSession.candidates.length === 0) return "search_all";
  return isLikelyFollowUp(query) ? "refine_previous" : "search_all";
}

function isLikelyFollowUp(query: string) {
  const normalized = normalizeText(query);
  return [
    "not that",
    "not this",
    "not first",
    "another",
    "only",
    "just",
    "refine",
    "instead",
    "different",
    "previous",
    "candidate"
  ].some((phrase) => normalized.includes(phrase));
}

function isExclusionQuery(query: string) {
  return ["not that", "not this", "not first", "another", "different"].some((phrase) => query.includes(phrase));
}

function excludedPreviousCandidateIds(query: string, previousSession?: AISearchSession) {
  const excluded = new Set<string>();
  if (!previousSession || !query || !isExclusionQuery(query)) return excluded;

  const firstBookmark = previousSession.candidates.find(
    (candidate): candidate is Extract<AISearchCandidate, { kind: "bookmark" }> => candidate.kind === "bookmark"
  );
  if (firstBookmark) excluded.add(firstBookmark.bookmarkId);
  return excluded;
}

function hasExplicitEmptyProviderResult(response: AISearchProviderResponse) {
  return Array.isArray(response.bookmarkResults) && Array.isArray(response.webSuggestions);
}

function tokenise(value: string) {
  return value.split(/[\s,.;:/\\|()[\]{}'"!?@#$%^&*_+=~-]+/).filter(Boolean);
}

function normalizeText(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function normalizeReason(value: unknown, fallback: string) {
  const text = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  return text ? text.slice(0, 180) : fallback;
}

function normalizeConfidence(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
}

function isOpenableUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function normalizeUrlForId(value: string) {
  try {
    const url = new URL(value);
    url.hash = "";
    return url.toString();
  } catch {
    return value.trim();
  }
}

function domainFromUrl(value: string) {
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function normalizeDomain(value: string) {
  return value.trim().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
}

function formatFallbackReason(error: unknown) {
  return error instanceof Error ? error.message : String(error || "AI Search failed");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
