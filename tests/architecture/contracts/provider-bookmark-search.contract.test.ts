import { describe, expect, it, vi } from "vitest";
import type { PlatformTreeProjection, SemanticBookmarkNode } from "../../../src/bookmarks/categoryHomeLocator";
import {
  BACKGROUND_BOOKMARK_CHANNEL,
  BACKGROUND_BOOKMARK_PORT_NAME,
  BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
  createBackgroundBookmarkRequestDecoder
} from "../../../src/extension/backgroundBookmarkProtocol";
import {
  createChromiumBackgroundBookmarkPort,
  type ChromiumBackgroundBookmarkRuntime,
  type ChromiumBackgroundBookmarkRuntimePort
} from "../../../src/extension/backgroundBookmarkPort";
import {
  installAuthorizedRuntimePortServer,
  type AuthorizedRuntimeConnection,
  type AuthorizedRuntimePort,
  type AuthorizedRuntimePortServerRuntime
} from "../../../src/background/authorizedRuntimePortServer";
import type { BookmarkOperationDispatcher } from "../../../src/background/bookmarkOperationDispatcher";
import {
  createBackgroundProviderBookmarkSearch,
  type ProviderBookmarkSearchResponse
} from "../../../src/provider/bookmarkSearchProvider";
import {
  createProviderConfigurationService,
  providerOriginPermissionPattern,
  type ProviderHostPermissionController
} from "../../../src/provider/providerConfiguration";
import type { TabFolioLocalStorageArea } from "../../../src/storage/tabFolioStorageCoordinator";

type ProviderRequestBody = Readonly<{
  model: string;
  messages: readonly Readonly<{ role: string; content: string }>[];
}>;

describe("S02 Background Provider Bookmark Search", () => {
  it("sends a privacy-minimized Provider request and accepts only current native bookmark facts", async () => {
    const snapshot = tree({
      categories: [folder("cat-engineering", "Engineering")],
      bookmarks: [
        bookmark("native-api", "API Reference", "https://docs.example/api?q=secret#fragment", "cat-engineering"),
        bookmark("native-weather", "Weather", "https://weather.example", "folder-reading")
      ]
    });
    const service = await configuredService(["https://api.example.com"]);
    const fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as ProviderRequestBody;
      const user = body.messages.find((message) => message.role === "user");
      const payload = JSON.parse(user?.content ?? "{}");

      expect(body.model).toBe("mimo");
      expect(payload.query).toBe("api docs");
      expect(payload.categoryFolders).toContainEqual({
        id: "category-1",
        title: "Engineering",
        description: "Engineering references",
        keywords: ["api", "docs"]
      });
      expect(payload.items).toContainEqual({
        id: "item-1",
        title: "API Reference",
        url: { origin: "https://docs.example", pathname: "/api" },
        ancestorPath: ["Root", "Category Home", "Engineering"],
        categoryTitle: "Engineering"
      });
      const serialized = JSON.stringify(body);
      expect(serialized).not.toContain("native-api");
      expect(serialized).not.toContain("q=secret");
      expect(serialized).not.toContain("fragment");
      expect(serialized).not.toContain("sk-secret");
      expect(serialized).not.toContain("#3366ff");
      expect(serialized).not.toContain("code");

      return jsonResponse({
        choices: [{
          message: {
            content: JSON.stringify({
              bookmarkResults: [
                { itemId: "item-1", url: "https://model-supplied.example/must-not-win", reason: "saved API docs" },
                { itemId: "item-1", reason: "duplicate should drop" },
                { itemId: "missing-item", reason: "unknown should drop" }
              ],
              webSuggestions: [
                { title: "External API Guide", url: "https://web.example/guide", reason: "unsaved suggestion" }
              ]
            })
          }
        }]
      });
    });
    const categoryMetadata = {
      readCategoryMetadataEnrichment: vi.fn(async (folders: readonly { id: string; title: string; parentId: string; index?: number }[]) => ({
        status: "available" as const,
        categories: folders.map((folder) => folder.id === "cat-engineering"
          ? {
              ...folder,
              classificationProfile: { description: "Engineering references", keywords: ["api", "docs"] },
              presentation: { color: "#3366ff", icon: "code" }
            }
          : folder),
        ignoredMetadataIds: []
      }))
    };
    const search = createBackgroundProviderBookmarkSearch({
      service,
      fetch,
      categoryMetadata,
      readSnapshot: async () => ({ status: "available", snapshot })
    });

    const result = await search.search({ query: "api docs", limit: 10 });

    expect(result.status).toBe("ready");
    if (result.status !== "ready") throw new Error("expected ready");
    expect(result.provider).toEqual({
      status: "available",
      bookmarkResultCount: 1,
      webSuggestionCount: 1,
      droppedBookmarkReferences: 2
    });
    expect(result.bookmarkResults).toEqual([{
      bookmarkId: "native-api",
      title: "API Reference",
      domain: "docs.example",
      location: ["Root", "Category Home", "Engineering"],
      matchReasons: ["provider"]
    }]);
    expect(result.webSuggestions).toEqual([{
      kind: "web-suggestion",
      title: "External API Guide",
      url: "https://web.example/guide",
      domain: "web.example",
      reason: "unsaved suggestion",
      saved: false,
      verified: false
    }]);
    expect(JSON.stringify(result)).not.toContain("sk-secret");
    expect(JSON.stringify(result)).not.toContain("api.example.com");
    expect(fetch).toHaveBeenCalledOnce();
    expect(categoryMetadata.readCategoryMetadataEnrichment).toHaveBeenCalledWith([
      { id: "cat-engineering", title: "Engineering", parentId: "home", index: 0 }
    ]);
  });

  it("returns the deterministic local baseline with zero Provider requests when permission is missing", async () => {
    const service = await configuredService([]);
    const fetch = vi.fn(async () => jsonResponse({ bookmarkResults: [], webSuggestions: [] }));
    const search = createBackgroundProviderBookmarkSearch({
      service,
      fetch,
      readSnapshot: async () => ({
        status: "available",
        snapshot: tree({ bookmarks: [bookmark("native-api", "API Reference", "https://docs.example/api", "folder-reading")] })
      })
    });

    const result = await search.search({ query: "api" });

    expect(result.status).toBe("ready");
    if (result.status !== "ready") throw new Error("expected ready");
    expect(result.provider).toEqual({ status: "fallback", code: "provider-permission-required" });
    expect(result.bookmarkResults.map((item) => item.bookmarkId)).toEqual(["native-api"]);
    expect(result.webSuggestions).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("falls back with typed statuses for malformed output, timeout, cancellation, and oversized candidate sets", async () => {
    const service = await configuredService(["https://api.example.com"]);
    const snapshot = tree({ bookmarks: [bookmark("native-api", "API Reference", "https://docs.example/api", "folder-reading")] });

    const malformed = createBackgroundProviderBookmarkSearch({
      service,
      fetch: vi.fn(async () => jsonResponse({ choices: [{ message: { content: "not-json" } }] })),
      readSnapshot: async () => ({ status: "available", snapshot })
    });
    await expect(malformed.search({ query: "api" })).resolves.toMatchObject({
      status: "ready",
      provider: { status: "fallback", code: "provider-response-invalid" },
      bookmarkResults: [{ bookmarkId: "native-api" }]
    });

    const timedOut = createBackgroundProviderBookmarkSearch({
      service,
      fetch: vi.fn(() => new Promise<Response>(() => undefined)),
      requestTimeoutMs: 1,
      readSnapshot: async () => ({ status: "available", snapshot })
    });
    await expect(timedOut.search({ query: "api" })).resolves.toMatchObject({
      status: "ready",
      provider: { status: "fallback", code: "provider-request-timeout" },
      bookmarkResults: [{ bookmarkId: "native-api" }]
    });

    const controller = new AbortController();
    controller.abort();
    const cancelledFetch = vi.fn(async () => jsonResponse({ bookmarkResults: [], webSuggestions: [] }));
    const cancelled = createBackgroundProviderBookmarkSearch({
      service,
      fetch: cancelledFetch,
      readSnapshot: async () => ({ status: "available", snapshot })
    });
    await expect(cancelled.search({ query: "api", signal: controller.signal })).resolves.toMatchObject({
      status: "ready",
      provider: { status: "fallback", code: "provider-cancelled" },
      bookmarkResults: [{ bookmarkId: "native-api" }]
    });
    expect(cancelledFetch).not.toHaveBeenCalled();

    const oversizedFetch = vi.fn(async () => jsonResponse({ bookmarkResults: [], webSuggestions: [] }));
    const oversized = createBackgroundProviderBookmarkSearch({
      service,
      fetch: oversizedFetch,
      readSnapshot: async () => ({
        status: "available",
        snapshot: tree({
          bookmarks: Array.from({ length: 1001 }, (_, index) =>
            bookmark(`native-${index}`, `Bookmark ${index}`, `https://docs.example/${index}`, "folder-reading"))
        })
      })
    });
    await expect(oversized.search({ query: "bookmark", limit: 3 })).resolves.toMatchObject({
      status: "ready",
      provider: { status: "fallback", code: "provider-item-limit-exceeded" },
      bookmarkResults: [
        { bookmarkId: "native-0" },
        { bookmarkId: "native-1" },
        { bookmarkId: "native-2" }
      ]
    });
    expect(oversizedFetch).not.toHaveBeenCalled();
  });
});

describe("S02 Provider Bookmark Search runtime boundary", () => {
  it("strictly decodes the authorized search operation", () => {
    const handshake = runtimeHandshake("search-session");
    const decoder = createBackgroundBookmarkRequestDecoder(handshake);

    expect(decoder.decode({
      ...handshake,
      requestId: "request-1",
      operation: "search-provider-bookmarks",
      input: { query: "api docs", offset: 2, limit: 5 }
    })).toEqual({
      ok: true,
      value: {
        requestId: "request-1",
        command: { type: "search-provider-bookmarks", query: "api docs", offset: 2, limit: 5 }
      }
    });
    expect(decoder.decode({
      ...handshake,
      requestId: "request-2",
      operation: "search-provider-bookmarks",
      input: { query: "api docs", nativeIds: ["native-api"] }
    })).toEqual({ ok: false, code: "invalid-input" });
    expect(decoder.decode({
      ...handshake,
      requestId: "request-3",
      operation: "search-provider-bookmarks",
      input: { query: "   " }
    })).toEqual({ ok: false, code: "invalid-input" });
  });

  it("executes provider search through the authorized server without entering the native write queue", async () => {
    const value = providerSearchReady();
    const providerBookmarkSearch = {
      search: vi.fn(async () => value)
    };
    const fixture = createServerFixture({ providerBookmarkSearch });
    const port = fixture.connect(authorizedSender());
    const handshake = runtimeHandshake("server-search");

    port.onMessage.emit(handshake);
    port.onMessage.emit({
      ...handshake,
      requestId: "search-request",
      operation: "search-provider-bookmarks",
      input: { query: "api docs", limit: 5 }
    });
    await flushAsync();

    expect(responseFor(port, "search-request").result).toEqual({ ok: true, value });
    expect(providerBookmarkSearch.search).toHaveBeenCalledWith({ type: "search-provider-bookmarks", query: "api docs", limit: 5 });
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
  });

  it("lets the Chromium port submit search and decode only redacted provider status", async () => {
    const runtime = new MemoryChromiumRuntime();
    const port = createChromiumBackgroundBookmarkPort({
      runtime,
      clientBuild: "s02-search",
      nextSessionId: () => "client-session",
      nextRequestId: () => "client-request"
    });
    const runtimePort = runtime.requirePort();
    runtimePort.onMessage.emit({
      kind: "handshake-ready",
      ...runtimeHandshake("client-session"),
      clientBuild: "s02-search"
    });

    const pending = port.searchProviderBookmarks?.({ query: "api docs", limit: 5 });
    await Promise.resolve();
    expect(runtimePort.posted[1]).toMatchObject({
      operation: "search-provider-bookmarks",
      input: { query: "api docs", limit: 5 }
    });
    runtimePort.onMessage.emit({
      kind: "response",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      sessionId: "client-session",
      requestId: "client-request",
      result: { ok: true, value: providerSearchReady() }
    });

    await expect(pending).resolves.toEqual(providerSearchReady());
  });
});

function providerSearchReady(): ProviderBookmarkSearchResponse {
  return {
    status: "ready",
    query: "api docs",
    baseline: {
      status: "ready",
      query: "api docs",
      total: 1,
      window: { offset: 0, limit: 20 },
      results: [{
        bookmarkId: "native-api",
        title: "API Reference",
        domain: "docs.example",
        location: ["Root", "Reading"],
        matchReasons: ["title"]
      }]
    },
    provider: { status: "fallback", code: "provider-not-configured" },
    bookmarkResults: [{
      bookmarkId: "native-api",
      title: "API Reference",
      domain: "docs.example",
      location: ["Root", "Reading"],
      matchReasons: ["title"]
    }],
    webSuggestions: []
  };
}

async function configuredService(grantedOrigins: readonly string[]) {
  const service = createProviderConfigurationService({ localStorage: memoryStorage(), permissions: memoryPermissions(grantedOrigins) });
  await service.save({
    endpointBase: "https://api.example.com/v1",
    model: "mimo",
    credential: { type: "replace", credential: "sk-secret" }
  });
  await service.markReviewed();
  await service.setEnabled(true);
  return service;
}

function tree(input: Readonly<{
  categories?: readonly SemanticBookmarkNode[];
  bookmarks?: readonly SemanticBookmarkNode[];
}> = {}): PlatformTreeProjection {
  const inputBookmarks = input.bookmarks ?? [];
  const categories = input.categories ?? [folder("cat-reference", "Reference")];
  const categoryIds = new Set(categories.map((category) => category.id));
  const home = folder(
    "home",
    "Category Home",
    categories.map((category) => folder(
      category.id,
      category.title,
      inputBookmarks.filter((bookmarkNode) => bookmarkNode.parentId === category.id)
    )),
    { rootRole: "category-home" }
  );
  const reading = folder(
    "folder-reading",
    "Reading",
    inputBookmarks.filter((bookmarkNode) => !categoryIds.has(bookmarkNode.parentId ?? ""))
  );
  return {
    roots: [folder("root", "Root", [home, reading], { rootRole: "root", parentId: undefined })],
    categoryHomeIdentity: { status: "supported", rootId: "root", expectedCategoryHomeId: "home", categoryHomeRole: "category-home" }
  };
}

function folder(
  id: string,
  title: string,
  children: readonly SemanticBookmarkNode[] = [],
  overrides: Partial<SemanticBookmarkNode> = {}
): SemanticBookmarkNode {
  const parentId = overrides.parentId
    ?? (id === "root" ? undefined : id === "home" || id === "folder-reading" || id.startsWith("cat-") ? "home" : undefined);
  return {
    id,
    ...(parentId === undefined ? {} : { parentId }),
    title,
    kind: "folder",
    children: children.map((child, index) => ({ ...child, parentId: id, index })),
    ...overrides
  };
}

function bookmark(id: string, title: string, url: string, parentId: string): SemanticBookmarkNode {
  return { id, parentId, title, url, kind: "bookmark", children: [] };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

function memoryStorage(initial: Record<string, unknown> = {}): TabFolioLocalStorageArea {
  const records = new Map(Object.entries(initial));
  return {
    async get(keys) {
      const requested = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(requested.flatMap((key) => (
        records.has(key) ? [[key, records.get(key)]] : []
      )));
    },
    async set(items) {
      for (const [key, value] of Object.entries(items)) records.set(key, value);
    },
    async remove(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) records.delete(key);
    }
  };
}

function memoryPermissions(initialOrigins: readonly string[] = []): ProviderHostPermissionController {
  const granted = new Set(initialOrigins);
  return {
    async contains(origin) { return granted.has(origin); },
    async request(origin) {
      granted.add(providerOriginPermissionPattern(origin).slice(0, -2));
      return true;
    },
    async remove(origin) { granted.delete(origin); }
  };
}

function runtimeHandshake(sessionId: string) {
  return {
    channel: BACKGROUND_BOOKMARK_CHANNEL,
    protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
    clientBuild: "s02-search",
    sessionId
  } as const;
}

function authorizedSender(): AuthorizedRuntimeConnection {
  return { id: "tabfolio", frameId: 0, url: "chrome-extension://tabfolio/floating.html" };
}

function createServerFixture(input: Readonly<{
  providerBookmarkSearch?: Parameters<typeof installAuthorizedRuntimePortServer>[0]["providerBookmarkSearch"];
}> = {}) {
  const connections: Array<(port: AuthorizedRuntimePort) => void> = [];
  const runtime: AuthorizedRuntimePortServerRuntime = {
    id: "tabfolio",
    getURL(path) { return `chrome-extension://tabfolio/${path}`; },
    onConnect: {
      addListener(listener) { connections.push(listener); },
      removeListener(listener) {
        const index = connections.indexOf(listener);
        if (index >= 0) connections.splice(index, 1);
      }
    }
  };
  const dispatcher = {
    readSnapshot: vi.fn(),
    dispatch: vi.fn()
  } as unknown as BookmarkOperationDispatcher;
  installAuthorizedRuntimePortServer({
    runtime,
    dispatcher,
    ...(input.providerBookmarkSearch === undefined ? {} : { providerBookmarkSearch: input.providerBookmarkSearch })
  });
  return {
    dispatcher,
    connect(sender: AuthorizedRuntimeConnection): MemoryRuntimePort {
      const port = new MemoryRuntimePort(sender);
      for (const listener of connections) listener(port);
      return port;
    }
  };
}

function responseFor(port: MemoryRuntimePort, requestId: string): Record<string, any> {
  const response = port.posted.find((message) => (
    typeof message === "object"
    && message !== null
    && (message as { kind?: unknown }).kind === "response"
    && (message as { requestId?: unknown }).requestId === requestId
  ));
  expect(response).toBeDefined();
  return response as Record<string, any>;
}

async function flushAsync(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

class MemoryRuntimePort implements AuthorizedRuntimePort {
  readonly name = BACKGROUND_BOOKMARK_PORT_NAME;
  readonly posted: unknown[] = [];
  readonly onMessage = new MemoryRuntimeEvent<[unknown]>();
  readonly onDisconnect = new MemoryRuntimeEvent<[]>();
  disconnectCount = 0;

  constructor(readonly sender: AuthorizedRuntimeConnection) {}

  postMessage(message: unknown): void { this.posted.push(message); }
  disconnect(): void {
    this.disconnectCount += 1;
    this.onDisconnect.emit();
  }
}

class MemoryChromiumRuntime implements ChromiumBackgroundBookmarkRuntime {
  readonly ports: MemoryChromiumRuntimePort[] = [];
  lastError?: Readonly<{ message?: string }>;

  connect(connectInfo: Readonly<{ name: string }>): ChromiumBackgroundBookmarkRuntimePort {
    const port = new MemoryChromiumRuntimePort(connectInfo.name);
    this.ports.push(port);
    return port;
  }

  requirePort(): MemoryChromiumRuntimePort {
    const port = this.ports[0];
    expect(port).toBeDefined();
    return port!;
  }
}

class MemoryChromiumRuntimePort implements ChromiumBackgroundBookmarkRuntimePort {
  readonly onMessage = new MemoryRuntimeEvent<[unknown]>();
  readonly onDisconnect = new MemoryRuntimeEvent<[]>();
  readonly posted: unknown[] = [];
  disconnected = false;

  constructor(readonly name: string) {}

  postMessage(message: unknown): void { this.posted.push(message); }
  disconnect(): void {
    this.disconnected = true;
    this.onDisconnect.emit();
  }
}

class MemoryRuntimeEvent<TArgs extends unknown[]> {
  private readonly listeners: Array<(...args: TArgs) => void> = [];
  addListener(listener: (...args: TArgs) => void): void { this.listeners.push(listener); }
  removeListener(listener: (...args: TArgs) => void): void {
    const index = this.listeners.indexOf(listener);
    if (index >= 0) this.listeners.splice(index, 1);
  }
  emit(...args: TArgs): void { for (const listener of [...this.listeners]) listener(...args); }
}
