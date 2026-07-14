import type { BookmarkSaveDestination, BookmarkSaveIntent } from "../bookmarks/canonicalTree";

export const ORIGINATING_PAGE_CONTEXT_STORAGE_KEY = "tabfolio.originatingPageContext";
export const ORIGINATING_PAGE_CONTEXT_SCHEMA_VERSION = 1;

export const ORIGINATING_PAGE_CONTEXT_UNAVAILABLE_CODES = Object.freeze([
  "source-context-required",
  "source-tab-changed",
  "source-tab-closed",
  "active-tab-grant-lost",
  "unsupported-page",
  "context-storage-unavailable"
] as const);

export type OriginatingPageContextUnavailableCode =
  typeof ORIGINATING_PAGE_CONTEXT_UNAVAILABLE_CODES[number];

export type OriginatingPageContextPayload = Readonly<{
  contextId: string;
  generation: number;
  tabId: number;
  windowId: number;
  url: string;
}>;

export type VersionedOriginatingPageContext = Readonly<{
  schemaVersion: typeof ORIGINATING_PAGE_CONTEXT_SCHEMA_VERSION;
  payload: OriginatingPageContextPayload;
}>;

export type OriginatingPageContextReadResult =
  | Readonly<{ status: "missing" }>
  | Readonly<{ status: "available"; payload: OriginatingPageContextPayload }>
  | Readonly<{ status: "corrupt" }>
  | Readonly<{ status: "incompatible" }>
  | Readonly<{ status: "unavailable" }>;

export type OriginatingPageContextView =
  | Readonly<{
      status: "available";
      contextId: string;
      title: string;
      domain: string;
    }>
  | Readonly<{
      status: "unavailable";
      code: OriginatingPageContextUnavailableCode;
    }>;

export type OriginatingPageTabSnapshot = Readonly<{
  id?: number;
  windowId?: number;
  url?: string;
  title?: string;
}>;

export type OriginatingPageContextRepository = Readonly<{
  read(): Promise<OriginatingPageContextReadResult>;
  write(payload: OriginatingPageContextPayload): Promise<void>;
  clear(): Promise<void>;
}>;

export type OriginatingPageSessionStorageArea = Readonly<{
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
}>;

export type SaveOriginatingPageOperation = Readonly<{
  type: "save-originating-page";
  contextId: string;
  destination: Extract<BookmarkSaveDestination, { type: "category-folder" }>;
}>;

export type OriginatingPageContextTabs = Readonly<{
  get(tabId: number): Promise<OriginatingPageTabSnapshot>;
}>;

export function createSessionOriginatingPageContextRepository(
  storage: OriginatingPageSessionStorageArea
): OriginatingPageContextRepository {
  return {
    async read() {
      let values: Record<string, unknown>;
      try {
        values = await storage.get(ORIGINATING_PAGE_CONTEXT_STORAGE_KEY);
      } catch {
        return { status: "unavailable" };
      }
      const value = values[ORIGINATING_PAGE_CONTEXT_STORAGE_KEY];
      if (value === undefined) return { status: "missing" };
      const decoded = decodeVersionedOriginatingPageContext(value);
      if (decoded === "incompatible") return { status: "incompatible" };
      if (decoded === undefined) return { status: "corrupt" };
      return { status: "available", payload: decoded.payload };
    },
    async write(payload) {
      const value: VersionedOriginatingPageContext = {
        schemaVersion: ORIGINATING_PAGE_CONTEXT_SCHEMA_VERSION,
        payload
      };
      await storage.set({ [ORIGINATING_PAGE_CONTEXT_STORAGE_KEY]: value });
    },
    async clear() {
      await storage.remove(ORIGINATING_PAGE_CONTEXT_STORAGE_KEY);
    }
  };
}

export function createMemoryOriginatingPageContextRepository(
  initial?: OriginatingPageContextPayload
): OriginatingPageContextRepository & Readonly<{ records(): readonly OriginatingPageContextPayload[] }> {
  let current = initial;
  const records: OriginatingPageContextPayload[] = [];
  return {
    async read() {
      return current === undefined
        ? { status: "missing" }
        : { status: "available", payload: current };
    },
    async write(payload) {
      current = payload;
      records.push(payload);
    },
    async clear() {
      current = undefined;
    },
    records: () => [...records]
  };
}

export async function readOriginatingPageContextView(input: Readonly<{
  repository: OriginatingPageContextRepository;
  tabs: OriginatingPageContextTabs;
}>): Promise<OriginatingPageContextView> {
  const result = await validateOriginatingPageContext(input.repository, input.tabs, undefined);
  if (!result.ok) {
    await clearInvalidatedContext(input.repository, result.code);
    return { status: "unavailable", code: result.code };
  }
  return {
    status: "available",
    contextId: result.payload.contextId,
    title: normalizeTitle(result.tab.title, result.tab.url),
    domain: new URL(result.tab.url).hostname
  };
}

export async function resolveOriginatingPageSaveOperation(input: Readonly<{
  repository: OriginatingPageContextRepository;
  tabs: OriginatingPageContextTabs;
  command: SaveOriginatingPageOperation;
}>): Promise<Readonly<{ ok: true; operation: BookmarkSaveIntent }> | Readonly<{ ok: false; code: OriginatingPageContextUnavailableCode }>> {
  const result = await validateOriginatingPageContext(
    input.repository,
    input.tabs,
    input.command.contextId
  );
  if (!result.ok) {
    await clearInvalidatedContext(input.repository, result.code);
    return result;
  }
  return {
    ok: true,
    operation: {
      type: "save-bookmark",
      title: normalizeTitle(result.tab.title, result.tab.url),
      url: result.tab.url,
      destination: input.command.destination
    }
  };
}

export function isOriginatingPageContextUnavailableCode(
  input: unknown
): input is OriginatingPageContextUnavailableCode {
  return typeof input === "string"
    && ORIGINATING_PAGE_CONTEXT_UNAVAILABLE_CODES.includes(
      input as OriginatingPageContextUnavailableCode
    );
}

export function createOriginatingPageContextPayload(input: Readonly<{
  tab: OriginatingPageTabSnapshot;
  contextId: string;
  generation: number;
}>): OriginatingPageContextPayload | undefined {
  if (
    !Number.isInteger(input.tab.id)
    || !Number.isInteger(input.tab.windowId)
    || input.tab.id === undefined
    || input.tab.windowId === undefined
    || !isSupportedOriginatingPageUrl(input.tab.url)
  ) {
    return undefined;
  }
  return {
    contextId: input.contextId,
    generation: input.generation,
    tabId: input.tab.id,
    windowId: input.tab.windowId,
    url: input.tab.url
  };
}

export function isSupportedOriginatingPageUrl(url: unknown): url is string {
  if (typeof url !== "string" || url.length === 0 || /[\u0000-\u001f\u007f-\u009f]/u.test(url)) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return (parsed.protocol === "http:" || parsed.protocol === "https:")
      && parsed.username.length === 0
      && parsed.password.length === 0;
  } catch {
    return false;
  }
}

async function validateOriginatingPageContext(
  repository: OriginatingPageContextRepository,
  tabs: OriginatingPageContextTabs,
  expectedContextId: string | undefined
): Promise<Readonly<{ ok: true; payload: OriginatingPageContextPayload; tab: Required<Pick<OriginatingPageTabSnapshot, "url">> & OriginatingPageTabSnapshot }> | Readonly<{ ok: false; code: OriginatingPageContextUnavailableCode }>> {
  const stored = await repository.read();
  if (stored.status === "unavailable") return { ok: false, code: "context-storage-unavailable" };
  if (stored.status === "corrupt" || stored.status === "incompatible" || stored.status === "missing") {
    return { ok: false, code: "source-context-required" };
  }
  const payload = stored.payload;
  if (expectedContextId !== undefined && payload.contextId !== expectedContextId) {
    return { ok: false, code: "source-context-required" };
  }

  let tab: OriginatingPageTabSnapshot;
  try {
    tab = await tabs.get(payload.tabId);
  } catch {
    return { ok: false, code: "source-tab-closed" };
  }
  if (tab.id !== undefined && tab.id !== payload.tabId) return { ok: false, code: "source-tab-changed" };
  if (tab.windowId !== undefined && tab.windowId !== payload.windowId) {
    return { ok: false, code: "source-tab-changed" };
  }
  if (tab.url === undefined) return { ok: false, code: "active-tab-grant-lost" };
  if (!isSupportedOriginatingPageUrl(tab.url)) return { ok: false, code: "unsupported-page" };
  if (tab.url !== payload.url) return { ok: false, code: "source-tab-changed" };
  return { ok: true, payload, tab: tab as Required<Pick<OriginatingPageTabSnapshot, "url">> & OriginatingPageTabSnapshot };
}

async function clearInvalidatedContext(
  repository: OriginatingPageContextRepository,
  code: OriginatingPageContextUnavailableCode
): Promise<void> {
  if (code === "source-tab-changed"
    || code === "source-tab-closed"
    || code === "active-tab-grant-lost"
    || code === "unsupported-page") {
    try {
      await repository.clear();
    } catch {
      // A failing clear keeps Save disabled via the original validation failure.
    }
  }
}

function normalizeTitle(title: string | undefined, url: string): string {
  const trimmed = title?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : new URL(url).hostname;
}

function decodeVersionedOriginatingPageContext(input: unknown): VersionedOriginatingPageContext | "incompatible" | undefined {
  if (!isRecord(input) || !hasExactKeys(input, ["schemaVersion", "payload"])) return undefined;
  if (input.schemaVersion !== ORIGINATING_PAGE_CONTEXT_SCHEMA_VERSION) {
    return typeof input.schemaVersion === "number" ? "incompatible" : undefined;
  }
  const payload = input.payload;
  if (!isRecord(payload) || !hasExactKeys(payload, ["contextId", "generation", "tabId", "windowId", "url"])) {
    return undefined;
  }
  if (
    typeof payload.contextId !== "string"
    || payload.contextId.length === 0
    || typeof payload.generation !== "number"
    || !Number.isInteger(payload.generation)
    || payload.generation < 0
    || typeof payload.tabId !== "number"
    || !Number.isInteger(payload.tabId)
    || typeof payload.windowId !== "number"
    || !Number.isInteger(payload.windowId)
    || !isSupportedOriginatingPageUrl(payload.url)
  ) {
    return undefined;
  }
  return {
    schemaVersion: ORIGINATING_PAGE_CONTEXT_SCHEMA_VERSION,
    payload: {
      contextId: payload.contextId,
      generation: payload.generation,
      tabId: payload.tabId,
      windowId: payload.windowId,
      url: payload.url
    }
  };
}

function isRecord(input: unknown): input is Record<string, unknown> {
  return input !== null && typeof input === "object" && !Array.isArray(input);
}

function hasExactKeys(input: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(input).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}
