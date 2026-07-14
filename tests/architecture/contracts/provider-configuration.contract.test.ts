import { describe, expect, it, vi } from "vitest";
import {
  createProviderConfigurationService,
  executeProviderJsonRequest,
  normalizeProviderEndpoint,
  projectProviderClassificationInput,
  providerOriginPermissionPattern,
  type ProviderHostPermissionController
} from "../../../src/provider/providerConfiguration";
import type { TabFolioLocalStorageArea } from "../../../src/storage/tabFolioStorageCoordinator";
import {
  BACKGROUND_BOOKMARK_CHANNEL,
  BACKGROUND_BOOKMARK_PORT_NAME,
  BACKGROUND_BOOKMARK_PROTOCOL_MAJOR
} from "../../../src/extension/backgroundBookmarkProtocol";
import {
  installAuthorizedRuntimePortServer,
  type AuthorizedRuntimeConnection,
  type AuthorizedRuntimePort,
  type AuthorizedRuntimePortServerRuntime
} from "../../../src/background/authorizedRuntimePortServer";
import type { BookmarkOperationDispatcher } from "../../../src/background/bookmarkOperationDispatcher";

describe("A13 Provider Configuration Repository", () => {
  it("normalizes Provider endpoint bases to one exact allowed Origin", () => {
    expect(normalizeProviderEndpoint("https://api.example.com/v1")).toEqual({
      ok: true,
      value: { origin: "https://api.example.com", endpointBase: "https://api.example.com/v1/" }
    });
    expect(normalizeProviderEndpoint("http://localhost:11434/v1")).toEqual({
      ok: true,
      value: { origin: "http://localhost:11434", endpointBase: "http://localhost:11434/v1/" }
    });
    expect(normalizeProviderEndpoint("http://192.168.1.10:11434/v1")).toEqual({
      ok: true,
      value: { origin: "http://192.168.1.10:11434", endpointBase: "http://192.168.1.10:11434/v1/" }
    });
    expect(providerOriginPermissionPattern("https://api.example.com")).toBe("https://api.example.com/*");
    expect(normalizeProviderEndpoint("http://api.example.com/v1")).toEqual({ ok: false, code: "http-host-not-allowed" });
    expect(normalizeProviderEndpoint("https://user:secret@api.example.com/v1")).toEqual({ ok: false, code: "url-components-not-allowed" });
    expect(normalizeProviderEndpoint("https://api.example.com/v1?key=secret#frag")).toEqual({ ok: false, code: "url-components-not-allowed" });
    expect(normalizeProviderEndpoint("file:///tmp/model")).toEqual({ ok: false, code: "unsupported-scheme" });
  });

  it("migrates valid legacy AI settings into disabled pending-review state without exposing credentials", async () => {
    const secret = "sk-live-secret-canary";
    const storage = memoryStorage({
      "tabfolio.aiSettings": {
        enabled: true,
        baseUrl: "https://api.example.com/v1",
        apiKey: secret,
        model: "mimo"
      }
    });
    const permissions = memoryPermissions();
    const service = createProviderConfigurationService({ localStorage: storage, permissions });

    const view = await service.initialize();

    expect(view).toEqual({
      status: "configured",
      origin: "https://api.example.com",
      endpointBase: "https://api.example.com/v1/",
      model: "mimo",
      credentialPresent: true,
      review: "pending-review",
      enabled: false,
      permission: "missing"
    });
    expect(JSON.stringify(view)).not.toContain(secret);
    expect(storage.records()).not.toHaveProperty("tabfolio.aiSettings");
    await expect(service.repository.read()).resolves.toMatchObject({
      status: "available",
      value: {
        state: "configured",
        origin: "https://api.example.com",
        endpointBase: "https://api.example.com/v1/",
        credential: secret,
        review: "pending-review",
        enabled: false,
        source: "legacy-ai-settings"
      }
    });
    expect(storage.records()["tabfolio.migrationLedger.v1"]).toMatchObject({
      payload: {
        entries: {
          "tabfolio.aiSettings": {
            disposition: "migrated",
            sourceSchema: "legacy-extension-storage",
            reason: "pending-review"
          }
        }
      }
    });
  });

  it("strictly rejects legacy Provider objects with unexpected fields without preserving credentials", async () => {
    const secret = "extra-field-secret";
    const storage = memoryStorage({
      "tabfolio.aiSettings": {
        enabled: true,
        baseUrl: "https://api.example.com/v1",
        apiKey: secret,
        model: "mimo",
        unexpected: "must-not-migrate"
      }
    });
    const service = createProviderConfigurationService({ localStorage: storage, permissions: memoryPermissions() });

    await expect(service.initialize()).resolves.toEqual({ status: "not-configured" });

    expect(JSON.stringify(storage.records())).not.toContain(secret);
    expect(storage.records()["tabfolio.migrationLedger.v1"]).toMatchObject({
      payload: { entries: { "tabfolio.aiSettings": { disposition: "invalid", reason: "legacy-provider-extra-field" } } }
    });
  });

  it("reruns a deterministic migration crash point after provider write but before terminal ledger", async () => {
    const secret = "sk-crash-secret";
    const storage = memoryStorage({
      "tabfolio.aiSettings": {
        enabled: true,
        baseUrl: "https://api.example.com/v1",
        apiKey: secret,
        model: "mimo"
      },
      "tabfolio.providerConfiguration.v1": {
        schemaVersion: 1,
        revision: 1,
        payload: {
          state: "configured",
          origin: "https://api.example.com",
          endpointBase: "https://api.example.com/v1/",
          model: "mimo",
          credential: secret,
          review: "pending-review",
          enabled: false,
          source: "legacy-ai-settings"
        }
      },
      "tabfolio.migrationLedger.v1": { schemaVersion: 1, revision: 1, payload: { entries: {} } }
    });
    const service = createProviderConfigurationService({ localStorage: storage, permissions: memoryPermissions() });

    await expect(service.initialize()).resolves.toMatchObject({
      status: "configured",
      review: "pending-review",
      enabled: false
    });

    expect(storage.records()).not.toHaveProperty("tabfolio.aiSettings");
    expect(storage.records()["tabfolio.providerConfiguration.v1"]).toMatchObject({ revision: 2 });
    expect(storage.records()["tabfolio.migrationLedger.v1"]).toMatchObject({
      payload: { entries: { "tabfolio.aiSettings": { disposition: "migrated", reason: "pending-review" } } }
    });
  });

  it("drops invalid or insecure legacy Provider credentials after a terminal invalid ledger entry", async () => {
    const secret = "do-not-preserve-me";
    const storage = memoryStorage({
      "tabfolio.aiSettings": {
        enabled: true,
        baseUrl: "http://evil.example/v1",
        apiKey: secret,
        model: "mimo"
      }
    });
    const service = createProviderConfigurationService({
      localStorage: storage,
      permissions: memoryPermissions()
    });

    await expect(service.initialize()).resolves.toEqual({ status: "not-configured" });

    expect(JSON.stringify(storage.records())).not.toContain(secret);
    expect(storage.records()).not.toHaveProperty("tabfolio.aiSettings");
    expect(storage.records()).not.toHaveProperty("tabfolio.providerConfiguration.v1");
    expect(storage.records()["tabfolio.migrationLedger.v1"]).toMatchObject({
      payload: {
        entries: {
          "tabfolio.aiSettings": { disposition: "invalid", reason: "http-host-not-allowed" }
        }
      }
    });
  });

  it("requires explicit review, exact permission grant, and enablement before execution", async () => {
    const permissions = memoryPermissions();
    const service = createProviderConfigurationService({
      localStorage: memoryStorage(),
      permissions
    });

    const saved = await service.save({
      endpointBase: "https://api.example.com/v1",
      model: "mimo",
      credential: { type: "replace", credential: "sk-secret" }
    });

    expect(saved).toMatchObject({ ok: true, value: { review: "pending-review", enabled: false, permission: "missing" } });
    expect(permissions.requested()).toEqual([]);
    await expect(service.setEnabled(true)).resolves.toMatchObject({ ok: false, code: "provider-review-required" });
    await expect(service.markReviewed()).resolves.toMatchObject({ ok: true, value: { review: "reviewed", enabled: false } });
    await expect(service.setEnabled(true)).resolves.toMatchObject({ ok: false, code: "provider-permission-required" });
    await expect(service.requestPermission()).resolves.toMatchObject({ ok: true, value: { permission: "granted" } });
    expect(permissions.requested()).toEqual(["https://api.example.com/*"]);
    await expect(service.setEnabled(true)).resolves.toMatchObject({ ok: true, value: { enabled: true } });
    await expect(service.readExecutionConfiguration()).resolves.toMatchObject({
      ok: true,
      value: { origin: "https://api.example.com", credential: "sk-secret" }
    });
    await expect(service.save({
      endpointBase: "https://other.example.com/v1",
      model: "mimo",
      credential: { type: "unchanged" }
    })).resolves.toMatchObject({ ok: false, code: "provider-origin-replacement-requires-credential" });
    await expect(service.save({
      endpointBase: "https://other.example.com/v1",
      model: "mimo",
      credential: { type: "replace", credential: "sk-new-secret" }
    })).resolves.toMatchObject({
      ok: true,
      value: { origin: "https://other.example.com", review: "pending-review", enabled: false, permission: "missing" }
    });
    await expect(permissions.contains("https://api.example.com")).resolves.toBe(false);
  });
});

describe("A13 Provider Adapter boundary", () => {
  it("sends requests with browser credentials omitted and maps responses to typed outcomes", async () => {
    const permissions = memoryPermissions(["https://api.example.com"]);
    const service = createProviderConfigurationService({ localStorage: memoryStorage(), permissions });
    await service.save({
      endpointBase: "https://api.example.com/v1",
      model: "mimo",
      credential: { type: "replace", credential: "sk-secret" }
    });
    await service.markReviewed();
    await service.setEnabled(true);
    const fetch = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    }));

    await expect(executeProviderJsonRequest({
      service,
      fetch,
      endpointPath: "chat/completions",
      body: { items: [{ id: "opaque-1" }] }
    })).resolves.toEqual({ status: "available", value: { ok: true } });

    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe("https://api.example.com/v1/chat/completions");
    expect(init).toMatchObject({
      method: "POST",
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      redirect: "error"
    });
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer sk-secret");
  });

  it("blocks missing permission with zero Provider requests and rejects redirects, timeout, cancellation, and malformed JSON as typed failures", async () => {
    const service = createProviderConfigurationService({ localStorage: memoryStorage(), permissions: memoryPermissions() });
    await service.save({
      endpointBase: "https://api.example.com/v1",
      model: "mimo",
      credential: { type: "replace", credential: "sk-secret" }
    });
    await service.markReviewed();
    const fetch = vi.fn(async () => new Response("{}", { status: 200 }));

    await expect(executeProviderJsonRequest({ service, fetch, endpointPath: "chat/completions", body: {} })).resolves.toEqual({
      status: "unavailable",
      code: "provider-permission-required"
    });
    expect(fetch).not.toHaveBeenCalled();

    const granted = createProviderConfigurationService({
      localStorage: memoryStorage({
        "tabfolio.providerConfiguration.v1": {
          schemaVersion: 1,
          revision: 1,
          payload: {
            state: "configured",
            origin: "https://api.example.com",
            endpointBase: "https://api.example.com/v1/",
            model: "mimo",
            credential: "sk-secret",
            review: "reviewed",
            enabled: true,
            source: "manual"
          }
        }
      }),
      permissions: memoryPermissions(["https://api.example.com"])
    });
    await expect(executeProviderJsonRequest({
      service: granted,
      fetch: vi.fn(async () => new Response("{}", { status: 200, headers: {}, statusText: "OK" })),
      endpointPath: "https://other.example.com/v1/chat/completions",
      body: {}
    })).resolves.toEqual({ status: "unavailable", code: "provider-redirect-rejected" });
    await expect(executeProviderJsonRequest({
      service: granted,
      fetch: vi.fn(async () => new Response("not json", { status: 200 })),
      endpointPath: "chat/completions",
      body: {}
    })).resolves.toEqual({ status: "unavailable", code: "provider-response-malformed" });
    await expect(executeProviderJsonRequest({
      service: granted,
      fetch: vi.fn(async () => { throw new Error("redirect blocked by fetch"); }),
      endpointPath: "chat/completions",
      body: {}
    })).resolves.toEqual({ status: "unavailable", code: "provider-redirect-rejected" });
    await expect(executeProviderJsonRequest({
      service: granted,
      fetch: vi.fn(() => new Promise<Response>(() => undefined)),
      endpointPath: "chat/completions",
      body: {},
      timeoutMs: 1
    })).resolves.toEqual({ status: "unavailable", code: "provider-timeout" });
    const revocablePermissions = memoryPermissions(["https://api.example.com"]);
    const revocable = createProviderConfigurationService({
      localStorage: memoryStorage({
        "tabfolio.providerConfiguration.v1": {
          schemaVersion: 1,
          revision: 1,
          payload: {
            state: "configured",
            origin: "https://api.example.com",
            endpointBase: "https://api.example.com/v1/",
            model: "mimo",
            credential: "sk-secret",
            review: "reviewed",
            enabled: true,
            source: "manual"
          }
        }
      }),
      permissions: revocablePermissions
    });
    await revocablePermissions.remove("https://api.example.com");
    const revokedFetch = vi.fn(async () => new Response("{}", { status: 200 }));
    await expect(executeProviderJsonRequest({
      service: revocable,
      fetch: revokedFetch,
      endpointPath: "chat/completions",
      body: {}
    })).resolves.toEqual({ status: "unavailable", code: "provider-permission-required" });
    expect(revokedFetch).not.toHaveBeenCalled();
    const controller = new AbortController();
    controller.abort();
    await expect(executeProviderJsonRequest({
      service: granted,
      fetch,
      endpointPath: "chat/completions",
      body: {},
      signal: controller.signal
    })).resolves.toEqual({ status: "unavailable", code: "provider-cancelled" });
  });

  it("projects only request-scoped opaque ids and necessary bookmark/category fields", () => {
    const projection = projectProviderClassificationInput([
      {
        nativeId: "native-secret-id",
        title: "Example",
        url: "https://user:pass@example.com/private/path?q=secret#fragment",
        ancestorPath: ["Root", "Design"],
        pageBody: "page-body-canary",
        cookies: "cookie-canary",
        history: ["history-canary"],
        importSource: "import-source-canary"
      }
    ], [
      {
        nativeId: "category-design",
        title: "Design",
        description: "Design resources",
        keywords: ["figma"],
        color: "#fff",
        icon: "secret-icon-canary"
      }
    ], () => "opaque-1");

    expect(projection).toEqual({
      items: [{
        id: "opaque-1",
        title: "Example",
        url: { origin: "https://example.com", pathname: "/private/path" },
        ancestorPath: ["Root", "Design"]
      }],
      categories: [{
        id: "category-design",
        title: "Design",
        description: "Design resources",
        keywords: ["figma"]
      }]
    });
    const serialized = JSON.stringify(projection);
    expect(serialized).not.toContain("native-secret-id");
    expect(serialized).not.toContain("user:pass");
    expect(serialized).not.toContain("q=secret");
    expect(serialized).not.toContain("fragment");
    expect(serialized).not.toContain("page-body-canary");
    expect(serialized).not.toContain("cookie-canary");
    expect(serialized).not.toContain("history-canary");
    expect(serialized).not.toContain("import-source-canary");
    expect(serialized).not.toContain("secret-icon-canary");
  });
});

describe("A13 Provider strict Port boundary", () => {
  it("serves non-secret Provider views and command results without dispatching bookmark writes", async () => {
    const providerView = {
      status: "configured",
      origin: "https://api.example.com",
      endpointBase: "https://api.example.com/v1/",
      model: "mimo",
      credentialPresent: true,
      review: "pending-review",
      enabled: false,
      permission: "missing"
    } as const;
    const providerConfiguration = {
      initialize: vi.fn(async () => providerView),
      readPublicView: vi.fn(async () => providerView),
      save: vi.fn(async () => ({ ok: true as const, value: providerView })),
      markReviewed: vi.fn(),
      requestPermission: vi.fn(),
      setEnabled: vi.fn()
    };
    const fixture = createServerFixture({ providerConfiguration });
    const port = fixture.connect(authorizedSender());
    const handshakeMessage = handshake("provider-session");

    port.onMessage.emit(handshakeMessage);
    port.onMessage.emit({
      ...handshakeMessage,
      requestId: "provider-read",
      operation: "read-provider-configuration",
      input: {}
    });
    port.onMessage.emit({
      ...handshakeMessage,
      requestId: "provider-save",
      operation: "save-provider-configuration",
      input: {
        endpointBase: "https://api.example.com/v1",
        model: "mimo",
        credential: { type: "replace", credential: "sk-port-secret" }
      }
    });
    await flushAsync();

    expect(responseFor(port, "provider-read").result).toEqual({ ok: true, value: providerView });
    expect(responseFor(port, "provider-save").result).toEqual({ ok: true, value: { ok: true, value: providerView } });
    expect(JSON.stringify(port.posted)).not.toContain("sk-port-secret");
    expect(providerConfiguration.save).toHaveBeenCalledWith({
      endpointBase: "https://api.example.com/v1",
      model: "mimo",
      credential: { type: "replace", credential: "sk-port-secret" }
    });
    expect(fixture.dispatcher.readSnapshot).not.toHaveBeenCalled();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
  });
});

function memoryStorage(
  initial: Record<string, unknown> = {},
  failure?: Error
): TabFolioLocalStorageArea & Readonly<{ records(): Record<string, unknown> }> {
  const records = new Map(Object.entries(initial));
  return {
    async get(keys) {
      if (failure) throw failure;
      const requested = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(requested.flatMap((key) => (
        records.has(key) ? [[key, records.get(key)]] : []
      )));
    },
    async set(items) {
      if (failure) throw failure;
      for (const [key, value] of Object.entries(items)) records.set(key, value);
    },
    async remove(keys) {
      if (failure) throw failure;
      for (const key of Array.isArray(keys) ? keys : [keys]) records.delete(key);
    },
    records: () => Object.fromEntries(records)
  };
}

function memoryPermissions(initialOrigins: readonly string[] = []): ProviderHostPermissionController & Readonly<{
  requested(): readonly string[];
}> {
  const granted = new Set(initialOrigins);
  const requests: string[] = [];
  return {
    async contains(origin) { return granted.has(origin); },
    async request(origin) {
      requests.push(providerOriginPermissionPattern(origin));
      granted.add(origin);
      return true;
    },
    async remove(origin) { granted.delete(origin); },
    requested: () => [...requests]
  };
}

function createServerFixture(input: Readonly<{
  providerConfiguration?: Parameters<typeof installAuthorizedRuntimePortServer>[0]["providerConfiguration"];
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
  const server = installAuthorizedRuntimePortServer({
    runtime,
    dispatcher,
    ...(input.providerConfiguration === undefined ? {} : { providerConfiguration: input.providerConfiguration })
  });
  return {
    server,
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

function authorizedSender(): AuthorizedRuntimeConnection {
  return { id: "tabfolio", frameId: 0, url: "chrome-extension://tabfolio/floating.html" };
}

function handshake(sessionId: string) {
  return {
    channel: BACKGROUND_BOOKMARK_CHANNEL,
    protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
    clientBuild: "a13-provider",
    sessionId
  } as const;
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

class MemoryRuntimeEvent<TArgs extends unknown[]> {
  private readonly listeners: Array<(...args: TArgs) => void> = [];
  addListener(listener: (...args: TArgs) => void): void { this.listeners.push(listener); }
  removeListener(listener: (...args: TArgs) => void): void {
    const index = this.listeners.indexOf(listener);
    if (index >= 0) this.listeners.splice(index, 1);
  }
  emit(...args: TArgs): void { for (const listener of [...this.listeners]) listener(...args); }
}