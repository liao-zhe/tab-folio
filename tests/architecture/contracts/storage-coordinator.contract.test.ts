import { describe, expect, it, vi } from "vitest";
import {
  createTabFolioStorageCoordinator,
  createVersionedStorageRepository,
  DEFAULT_CATEGORY_METADATA,
  DEFAULT_PREFERENCES,
  type TabFolioLocalStorageArea
} from "../../../src/storage/tabFolioStorageCoordinator";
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

describe("A12 versioned Storage Repositories", () => {
  it("distinguishes missing, available, corrupt, incompatible, and unavailable without overwriting defaults", async () => {
    const storage = memoryStorage({
      corrupt: { schemaVersion: 1, revision: 1, payload: { locale: "bad-locale" } },
      future: { schemaVersion: 99, revision: 1, payload: { locale: "system" } },
      available: { schemaVersion: 1, revision: 7, payload: { locale: "zh-CN" } }
    });
    const missing = createVersionedStorageRepository({
      storage,
      key: "missing",
      schemaVersion: 1,
      decodePayload: decodePreferences
    });
    const available = createVersionedStorageRepository({
      storage,
      key: "available",
      schemaVersion: 1,
      decodePayload: decodePreferences
    });
    const corrupt = createVersionedStorageRepository({
      storage,
      key: "corrupt",
      schemaVersion: 1,
      decodePayload: decodePreferences
    });
    const future = createVersionedStorageRepository({
      storage,
      key: "future",
      schemaVersion: 1,
      decodePayload: decodePreferences
    });
    const unavailable = createVersionedStorageRepository({
      storage: memoryStorage({}, new Error("storage unavailable")),
      key: "preferences",
      schemaVersion: 1,
      decodePayload: decodePreferences
    });

    await expect(missing.read()).resolves.toEqual({ status: "missing" });
    await expect(available.read()).resolves.toEqual({
      status: "available",
      revision: 7,
      value: { locale: "zh-CN" }
    });
    await expect(corrupt.read()).resolves.toMatchObject({ status: "corrupt" });
    await expect(future.read()).resolves.toEqual({
      status: "incompatible",
      storedSchemaVersion: 99
    });
    await expect(unavailable.read()).resolves.toMatchObject({ status: "unavailable" });
    expect(storage.records()).not.toHaveProperty("missing");
  });

  it("requires an explicit reset before replacing corrupt or incompatible repository values", async () => {
    const storage = memoryStorage({
      corrupt: { schemaVersion: 1, revision: 1, payload: { locale: "bad-locale" } },
      future: { schemaVersion: 99, revision: 4, payload: { locale: "system" } }
    });
    const corrupt = createVersionedStorageRepository({
      storage,
      key: "corrupt",
      schemaVersion: 1,
      decodePayload: decodePreferences
    });
    const future = createVersionedStorageRepository({
      storage,
      key: "future",
      schemaVersion: 1,
      decodePayload: decodePreferences
    });

    await expect(corrupt.write({ locale: "system" })).resolves.toMatchObject({ status: "corrupt" });
    await expect(future.write({ locale: "system" })).resolves.toEqual({
      status: "incompatible",
      storedSchemaVersion: 99
    });
    expect(storage.records()).toMatchObject({
      corrupt: { schemaVersion: 1, revision: 1, payload: { locale: "bad-locale" } },
      future: { schemaVersion: 99, revision: 4, payload: { locale: "system" } }
    });

    await expect(corrupt.reset({ locale: "zh-CN" })).resolves.toEqual({
      status: "available",
      revision: 1,
      value: { locale: "zh-CN" }
    });
    expect(storage.records()).toMatchObject({
      corrupt: { schemaVersion: 1, revision: 1, payload: { locale: "zh-CN" } }
    });
  });

  it("initializes independent Preferences, Category Metadata, and Migration Ledger envelopes", async () => {
    const storage = memoryStorage();
    const coordinator = createTabFolioStorageCoordinator({
      localStorage: storage,
      readNativeCategoryFolders: async () => []
    });

    const initialized = await coordinator.initialize();

    expect(initialized.capabilities).toEqual({
      preferences: { status: "available", revision: 1 },
      categoryMetadata: { status: "available", revision: 1, enrichment: "deferred-until-a20" },
      migrationLedger: { status: "available", revision: 1 }
    });
    expect(storage.records()).toEqual({
      "tabfolio.preferences.v1": { schemaVersion: 1, revision: 1, payload: DEFAULT_PREFERENCES },
      "tabfolio.categoryMetadata.v1": { schemaVersion: 1, revision: 1, payload: DEFAULT_CATEGORY_METADATA },
      "tabfolio.migrationLedger.v1": { schemaVersion: 1, revision: 1, payload: { entries: {} } }
    });
  });

  it("migrates legacy extension keys copy-on-write and only binds category metadata by one native folder id", async () => {
    const storage = memoryStorage({
      "tabfolio.locale": "zh-CN",
      "tabfolio.windowLayout": { left: 10, top: 20 },
      "tabfolio.categories": [
        { title: "Design", profile: { description: "Design resources", keywords: ["figma"] }, color: "#ff00aa" },
        { title: "Ambiguous", profile: { description: "Skip me", keywords: ["dup"] } },
        { title: "Missing", profile: { description: "Skip missing", keywords: ["ghost"] } }
      ]
    });
    const coordinator = createTabFolioStorageCoordinator({
      localStorage: storage,
      readNativeCategoryFolders: async () => [
        { id: "category-design", title: "Design" },
        { id: "category-a", title: "Ambiguous" },
        { id: "category-b", title: " ambiguous " }
      ]
    });

    await coordinator.initialize();

    await expect(coordinator.preferences.read()).resolves.toEqual({
      status: "available",
      revision: 1,
      value: { locale: "zh-CN" }
    });
    await expect(coordinator.categoryMetadata.read()).resolves.toEqual({
      status: "available",
      revision: 1,
      value: {
        categories: {
          "category-design": {
            classificationProfile: { description: "Design resources", keywords: ["figma"] },
            presentation: { color: "#ff00aa" }
          }
        }
      }
    });
    await expect(coordinator.migrationLedger.read()).resolves.toMatchObject({
      status: "available",
      value: {
        entries: {
          "tabfolio.locale": { disposition: "migrated", sourceSchema: "legacy-extension-storage" },
          "tabfolio.windowLayout": { disposition: "discarded", reason: "not-applicable" },
          "tabfolio.categories": { disposition: "migrated", migratedCount: 1, skippedCount: 2 }
        }
      }
    });
    expect(storage.records()).not.toHaveProperty("tabfolio.locale");
    expect(storage.records()).not.toHaveProperty("tabfolio.windowLayout");
    expect(storage.records()).not.toHaveProperty("tabfolio.categories");
  });

  it("lets a terminal Migration Ledger entry win over leftover legacy values", async () => {
    const storage = memoryStorage({
      "tabfolio.locale": "zh-CN",
      "tabfolio.migrationLedger.v1": {
        schemaVersion: 1,
        revision: 1,
        payload: {
          entries: {
            "tabfolio.locale": { disposition: "migrated", sourceSchema: "legacy-extension-storage" }
          }
        }
      }
    });
    const coordinator = createTabFolioStorageCoordinator({
      localStorage: storage,
      readNativeCategoryFolders: async () => []
    });

    await coordinator.initialize();

    await expect(coordinator.preferences.read()).resolves.toEqual({
      status: "available",
      revision: 1,
      value: DEFAULT_PREFERENCES
    });
    expect(storage.records()).not.toHaveProperty("tabfolio.locale");
  });

  it("does not overwrite or clean up legacy values when their target repository is corrupt", async () => {
    const storage = memoryStorage({
      "tabfolio.locale": "zh-CN",
      "tabfolio.preferences.v1": { schemaVersion: 1, revision: 1, payload: { locale: "bad-locale" } }
    });
    const coordinator = createTabFolioStorageCoordinator({
      localStorage: storage,
      readNativeCategoryFolders: async () => []
    });

    await expect(coordinator.initialize()).resolves.toEqual({
      capabilities: {
        preferences: { status: "corrupt", resetRequired: true },
        categoryMetadata: { status: "available", revision: 1, enrichment: "deferred-until-a20" },
        migrationLedger: { status: "available", revision: 1 }
      }
    });
    expect(storage.records()).toHaveProperty("tabfolio.locale", "zh-CN");
    await expect(coordinator.migrationLedger.read()).resolves.toEqual({
      status: "available",
      revision: 1,
      value: { entries: {} }
    });
  });
});

describe("A12 storage capability Port view", () => {
  it("serves redacted storage capabilities through the authorized Port after the initialization barrier", async () => {
    const capabilities = {
      preferences: { status: "available", revision: 3 },
      categoryMetadata: { status: "corrupt", resetRequired: true, enrichment: "unavailable" },
      migrationLedger: { status: "available", revision: 2 }
    } as const;
    const storage = {
      initialize: vi.fn(async () => ({ capabilities })),
      readCapabilities: vi.fn(async () => capabilities)
    };
    const fixture = createServerFixture({ storage });
    const port = fixture.connect(authorizedSender());

    port.onMessage.emit(handshake("session-storage"));
    port.onMessage.emit({
      ...handshake("session-storage"),
      requestId: "storage-1",
      operation: "read-storage-capabilities",
      input: {}
    });
    await flushAsync();

    expect(storage.initialize).toHaveBeenCalledOnce();
    expect(storage.readCapabilities).toHaveBeenCalledOnce();
    expect(responseFor(port, "storage-1").result).toEqual({ ok: true, value: capabilities });
    expect(JSON.stringify(port.posted)).not.toContain("apiKey");
    expect(fixture.dispatcher.readSnapshot).not.toHaveBeenCalled();
    expect(fixture.dispatcher.dispatch).not.toHaveBeenCalled();
  });
});

function decodePreferences(input: unknown) {
  return input !== null
    && typeof input === "object"
    && !Array.isArray(input)
    && ["system", "en", "zh-CN"].includes((input as { locale?: unknown }).locale as string)
    ? { ok: true as const, value: input as { locale: "system" | "en" | "zh-CN" } }
    : { ok: false as const, diagnostic: "invalid preferences" };
}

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

function createServerFixture(input: Readonly<{
  storage?: Parameters<typeof installAuthorizedRuntimePortServer>[0]["storage"];
}> = {}) {
  const connections: Array<(port: AuthorizedRuntimePort) => void> = [];
  const runtime: AuthorizedRuntimePortServerRuntime = {
    id: "tabfolio",
    getURL(path) {
      return `chrome-extension://tabfolio/${path}`;
    },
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
  const server = installAuthorizedRuntimePortServer({ runtime, dispatcher, storage: input.storage });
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
    clientBuild: "a12-storage",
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