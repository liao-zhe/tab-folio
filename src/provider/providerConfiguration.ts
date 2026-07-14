import {
  createVersionedStorageRepository,
  DEFAULT_MIGRATION_LEDGER,
  TABFOLIO_STORAGE_KEYS,
  type MigrationLedger,
  type MigrationLedgerEntry,
  type PayloadDecodeResult,
  type RepositoryCapabilityStatus,
  type RepositoryReadResult,
  type TabFolioLocalStorageArea,
  type VersionedStorageRepository
} from "../storage/tabFolioStorageCoordinator";
import { hasControlCharacters, hasExactKeys, isRecord } from "../extension/runtimeWireDecoding";

export const PROVIDER_CONFIGURATION_STORAGE_KEY = "tabfolio.providerConfiguration.v1";
export const LEGACY_PROVIDER_CONFIGURATION_KEY = "tabfolio.aiSettings";
export const PROVIDER_CONFIGURATION_SCHEMA_VERSION = 1;

const PROVIDER_MODEL_LIMIT = 128;
const PROVIDER_CREDENTIAL_LIMIT = 4_096;
const PROVIDER_TIMEOUT_MS = 15_000;
const LOCAL_HTTP_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export type ProviderConfigurationRecord =
  | Readonly<{ state: "empty" }>
  | Readonly<{
      state: "configured";
      origin: string;
      endpointBase: string;
      model: string;
      credential: string;
      review: "pending-review" | "reviewed";
      enabled: boolean;
      source: "manual" | "legacy-ai-settings";
    }>;

export type ProviderConfigurationPermissionStatus = "granted" | "missing" | "unavailable";

export type ProviderConfigurationView =
  | Readonly<{ status: "not-configured" }>
  | Readonly<{
      status: "configured";
      origin: string;
      endpointBase: string;
      model: string;
      credentialPresent: true;
      review: "pending-review" | "reviewed";
      enabled: boolean;
      permission: ProviderConfigurationPermissionStatus;
    }>
  | Readonly<{ status: "missing" }>
  | Readonly<{ status: "corrupt"; resetRequired: true }>
  | Readonly<{ status: "incompatible"; resetRequired: true; storedSchemaVersion: number }>
  | Readonly<{ status: "unavailable" }>;

export type ProviderConfigurationCommandFailureCode =
  | "provider-not-configured"
  | "provider-storage-unavailable"
  | "provider-configuration-corrupt"
  | "provider-configuration-incompatible"
  | "provider-origin-invalid"
  | "provider-credential-required"
  | "provider-credential-invalid"
  | "provider-origin-replacement-requires-credential"
  | "provider-review-required"
  | "provider-permission-required"
  | "provider-permission-denied";

export type ProviderConfigurationCommandResult =
  | Readonly<{ ok: true; value: ProviderConfigurationView }>
  | Readonly<{ ok: false; code: ProviderConfigurationCommandFailureCode; value: ProviderConfigurationView }>;

export type ProviderCredentialCommand =
  | Readonly<{ type: "unchanged" }>
  | Readonly<{ type: "replace"; credential: string }>
  | Readonly<{ type: "clear" }>;

export type SaveProviderConfigurationCommand = Readonly<{
  endpointBase: string;
  model: string;
  credential: ProviderCredentialCommand;
}>;

export type ProviderExecutionConfiguration = Readonly<{
  origin: string;
  endpointBase: string;
  model: string;
  credential: string;
}>;

export type ProviderExecutionConfigurationResult =
  | Readonly<{ ok: true; value: ProviderExecutionConfiguration }>
  | Readonly<{ ok: false; code: ProviderConfigurationCommandFailureCode }>;

export type ProviderHostPermissionController = Readonly<{
  contains(origin: string): Promise<boolean>;
  request(origin: string): Promise<boolean>;
  remove(origin: string): Promise<void>;
}>;

export type ChromiumProviderPermissionsApi = Readonly<{
  contains(permissions: Readonly<{ origins: readonly string[] }>): Promise<boolean>;
  request(permissions: Readonly<{ origins: readonly string[] }>): Promise<boolean>;
  remove(permissions: Readonly<{ origins: readonly string[] }>): Promise<boolean>;
}>;

export type ProviderConfigurationService = Readonly<{
  repository: VersionedStorageRepository<ProviderConfigurationRecord>;
  initialize(): Promise<ProviderConfigurationView>;
  readPublicView(): Promise<ProviderConfigurationView>;
  save(command: SaveProviderConfigurationCommand): Promise<ProviderConfigurationCommandResult>;
  markReviewed(): Promise<ProviderConfigurationCommandResult>;
  requestPermission(): Promise<ProviderConfigurationCommandResult>;
  setEnabled(enabled: boolean): Promise<ProviderConfigurationCommandResult>;
  readExecutionConfiguration(): Promise<ProviderExecutionConfigurationResult>;
}>;

export type ProviderConfigurationServiceInput = Readonly<{
  localStorage: TabFolioLocalStorageArea;
  permissions: ProviderHostPermissionController;
  migrationLedger?: VersionedStorageRepository<MigrationLedger>;
}>;

export type NormalizedProviderEndpoint = Readonly<{
  origin: string;
  endpointBase: string;
}>;

export type ProviderUrlNormalizeResult =
  | Readonly<{ ok: true; value: NormalizedProviderEndpoint }>
  | Readonly<{ ok: false; code: "invalid-url" | "unsupported-scheme" | "http-host-not-allowed" | "url-components-not-allowed" }>;

export type ProviderRequestResult<T> =
  | Readonly<{ status: "available"; value: T }>
  | Readonly<{ status: "unavailable"; code: ProviderConfigurationCommandFailureCode | ProviderTransportFailureCode }>;

export type ProviderTransportFailureCode =
  | "provider-timeout"
  | "provider-cancelled"
  | "provider-redirect-rejected"
  | "provider-http-failed"
  | "provider-transport-failed"
  | "provider-response-malformed";

export type ProviderFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export type ProviderJsonRequestInput = Readonly<{
  service: Pick<ProviderConfigurationService, "readExecutionConfiguration">;
  fetch: ProviderFetch;
  endpointPath: string;
  body: unknown;
  timeoutMs?: number;
  signal?: AbortSignal;
}>;

export type ProviderProjectionBookmark = Readonly<{
  nativeId: string;
  title: string;
  url?: string;
  ancestorPath: readonly string[];
  pageBody?: string;
  cookies?: string;
  history?: readonly string[];
  importSource?: string;
}>;

export type ProviderProjectionCategory = Readonly<{
  nativeId: string;
  title: string;
  description?: string;
  keywords?: readonly string[];
  color?: string;
  icon?: string;
}>;

export type ProviderClassificationProjection = Readonly<{
  items: readonly Readonly<{
    id: string;
    title: string;
    url?: Readonly<{ origin: string; pathname: string }>;
    ancestorPath: readonly string[];
  }>[];
  categories: readonly Readonly<{
    id: string;
    title: string;
    description?: string;
    keywords?: readonly string[];
  }>[];
}>;

export function createProviderConfigurationService({
  localStorage,
  permissions,
  migrationLedger = createVersionedStorageRepository({
    storage: localStorage,
    key: TABFOLIO_STORAGE_KEYS.migrationLedger,
    schemaVersion: 1,
    decodePayload: decodeMigrationLedgerPayload
  })
}: ProviderConfigurationServiceInput): ProviderConfigurationService {
  const repository = createVersionedStorageRepository({
    storage: localStorage,
    key: PROVIDER_CONFIGURATION_STORAGE_KEY,
    schemaVersion: PROVIDER_CONFIGURATION_SCHEMA_VERSION,
    decodePayload: decodeProviderConfigurationRecord
  });
  let initialized: Promise<ProviderConfigurationView> | undefined;

  async function initialize(): Promise<ProviderConfigurationView> {
    initialized ??= initializeOnce();
    return initialized;
  }

  async function initializeOnce(): Promise<ProviderConfigurationView> {
    let ledger = await ensureMigrationLedger();
    if (ledger.status === "available") {
      ledger = await migrateLegacyProviderConfiguration(ledger.value);
    }
    return readPublicView();
  }

  async function readPublicView(): Promise<ProviderConfigurationView> {
    const result = await repository.read();
    return publicViewFromRead(result, permissions);
  }

  async function save(command: SaveProviderConfigurationCommand): Promise<ProviderConfigurationCommandResult> {
    await initialize();
    if (command.credential.type === "clear") {
      const current = await repository.read();
      const currentOrigin = current.status === "available" && current.value.state === "configured"
        ? current.value.origin
        : undefined;
      const written = await repository.write({ state: "empty" });
      if (written.status !== "available") return failureFromRead(written, await readPublicView());
      if (currentOrigin !== undefined) await removePermission(currentOrigin);
      return { ok: true, value: await readPublicView() };
    }

    const endpoint = normalizeProviderEndpoint(command.endpointBase);
    if (!endpoint.ok) return { ok: false, code: "provider-origin-invalid", value: await readPublicView() };
    if (!isValidProviderModel(command.model)) {
      return { ok: false, code: "provider-origin-invalid", value: await readPublicView() };
    }

    const current = await repository.read();
    const currentConfigured = current.status === "available" && current.value.state === "configured"
      ? current.value
      : undefined;
    let credential: string;
    if (command.credential.type === "unchanged") {
      if (currentConfigured === undefined) {
        return { ok: false, code: "provider-credential-required", value: await readPublicView() };
      }
      if (currentConfigured.origin !== endpoint.value.origin) {
        return { ok: false, code: "provider-origin-replacement-requires-credential", value: await readPublicView() };
      }
      credential = currentConfigured.credential;
    } else {
      const decodedCredential = decodeProviderCredential(command.credential.credential);
      if (!decodedCredential.ok) {
        return { ok: false, code: "provider-credential-invalid", value: await readPublicView() };
      }
      credential = decodedCredential.value;
    }

    const next: ProviderConfigurationRecord = {
      state: "configured",
      origin: endpoint.value.origin,
      endpointBase: endpoint.value.endpointBase,
      model: command.model,
      credential,
      review: "pending-review",
      enabled: false,
      source: "manual"
    };
    const written = await repository.write(next);
    if (written.status !== "available") return failureFromRead(written, await readPublicView());
    if (currentConfigured !== undefined && currentConfigured.origin !== next.origin) {
      await removePermission(currentConfigured.origin);
    }
    return { ok: true, value: await readPublicView() };
  }

  async function markReviewed(): Promise<ProviderConfigurationCommandResult> {
    await initialize();
    const current = await repository.read();
    if (current.status !== "available") return failureFromRead(current, await readPublicView());
    if (current.value.state !== "configured") {
      return { ok: false, code: "provider-not-configured", value: await readPublicView() };
    }
    const written = await repository.write({ ...current.value, review: "reviewed", enabled: false });
    if (written.status !== "available") return failureFromRead(written, await readPublicView());
    return { ok: true, value: await readPublicView() };
  }

  async function requestPermission(): Promise<ProviderConfigurationCommandResult> {
    await initialize();
    const current = await repository.read();
    if (current.status !== "available") return failureFromRead(current, await readPublicView());
    if (current.value.state !== "configured") {
      return { ok: false, code: "provider-not-configured", value: await readPublicView() };
    }
    if (current.value.review !== "reviewed") {
      return { ok: false, code: "provider-review-required", value: await readPublicView() };
    }
    const granted = await requestPermissionForOrigin(current.value.origin);
    if (!granted) return { ok: false, code: "provider-permission-denied", value: await readPublicView() };
    return { ok: true, value: await readPublicView() };
  }

  async function setEnabled(enabled: boolean): Promise<ProviderConfigurationCommandResult> {
    await initialize();
    const current = await repository.read();
    if (current.status !== "available") return failureFromRead(current, await readPublicView());
    if (current.value.state !== "configured") {
      return { ok: false, code: "provider-not-configured", value: await readPublicView() };
    }
    if (enabled) {
      if (current.value.review !== "reviewed") {
        return { ok: false, code: "provider-review-required", value: await readPublicView() };
      }
      if (!await containsPermission(current.value.origin)) {
        return { ok: false, code: "provider-permission-required", value: await readPublicView() };
      }
    }
    const written = await repository.write({ ...current.value, enabled });
    if (written.status !== "available") return failureFromRead(written, await readPublicView());
    return { ok: true, value: await readPublicView() };
  }

  async function readExecutionConfiguration(): Promise<ProviderExecutionConfigurationResult> {
    await initialize();
    const current = await repository.read();
    if (current.status === "missing") return { ok: false, code: "provider-not-configured" };
    if (current.status === "corrupt") return { ok: false, code: "provider-configuration-corrupt" };
    if (current.status === "incompatible") return { ok: false, code: "provider-configuration-incompatible" };
    if (current.status === "unavailable") return { ok: false, code: "provider-storage-unavailable" };
    if (current.value.state !== "configured") return { ok: false, code: "provider-not-configured" };
    if (!current.value.enabled) return { ok: false, code: "provider-permission-required" };
    if (current.value.review !== "reviewed") return { ok: false, code: "provider-review-required" };
    if (!await containsPermission(current.value.origin)) return { ok: false, code: "provider-permission-required" };
    return {
      ok: true,
      value: {
        origin: current.value.origin,
        endpointBase: current.value.endpointBase,
        model: current.value.model,
        credential: current.value.credential
      }
    };
  }

  async function ensureMigrationLedger(): Promise<RepositoryReadResult<MigrationLedger>> {
    const read = await migrationLedger.read();
    if (read.status !== "missing") return read;
    return migrationLedger.write(DEFAULT_MIGRATION_LEDGER);
  }

  async function migrateLegacyProviderConfiguration(
    ledger: MigrationLedger
  ): Promise<RepositoryReadResult<MigrationLedger>> {
    let currentLedger = ledger;
    const commitLedger = async (entry: MigrationLedgerEntry) => {
      currentLedger = { entries: { ...currentLedger.entries, [LEGACY_PROVIDER_CONFIGURATION_KEY]: entry } };
      return migrationLedger.write(currentLedger);
    };
    const removeLegacyKey = async () => {
      try {
        await localStorage.remove(LEGACY_PROVIDER_CONFIGURATION_KEY);
      } catch (error) {
        // Cleanup is retried on the next initialization; terminal ledger entries still win.
      }
    };
    if (currentLedger.entries[LEGACY_PROVIDER_CONFIGURATION_KEY] !== undefined) {
      await removeLegacyKey();
      return migrationLedger.read();
    }
    const legacy = await readLegacyProviderValue(localStorage);
    if (!Object.prototype.hasOwnProperty.call(legacy, LEGACY_PROVIDER_CONFIGURATION_KEY)) {
      return migrationLedger.read();
    }
    const decoded = decodeLegacyProviderConfiguration(legacy[LEGACY_PROVIDER_CONFIGURATION_KEY]);
    if (!decoded.ok) {
      await commitLedger({
        disposition: "invalid",
        sourceSchema: "legacy-extension-storage",
        reason: decoded.diagnostic
      });
      await removeLegacyKey();
      return migrationLedger.read();
    }
    const written = await repository.write(decoded.value);
    if (written.status !== "available") return migrationLedger.read();
    const readBack = await repository.read();
    if (readBack.status !== "available") return migrationLedger.read();
    await commitLedger({
      disposition: "migrated",
      sourceSchema: "legacy-extension-storage",
      reason: "pending-review"
    });
    await removeLegacyKey();
    return migrationLedger.read();
  }

  async function containsPermission(origin: string): Promise<boolean> {
    try {
      return await permissions.contains(origin);
    } catch (error) {
      return false;
    }
  }

  async function requestPermissionForOrigin(origin: string): Promise<boolean> {
    try {
      return await permissions.request(origin);
    } catch (error) {
      return false;
    }
  }

  async function removePermission(origin: string): Promise<void> {
    try {
      await permissions.remove(origin);
    } catch (error) {
      // Permission cleanup is best-effort and must not expose credentials or block clearing.
    }
  }

  return {
    repository,
    initialize,
    readPublicView,
    save,
    markReviewed,
    requestPermission,
    setEnabled,
    readExecutionConfiguration
  };
}

export function createChromiumProviderHostPermissionController(
  permissions: ChromiumProviderPermissionsApi
): ProviderHostPermissionController {
  return {
    contains(origin) {
      return permissions.contains({ origins: [providerOriginPermissionPattern(origin)] });
    },
    request(origin) {
      return permissions.request({ origins: [providerOriginPermissionPattern(origin)] });
    },
    async remove(origin) {
      await permissions.remove({ origins: [providerOriginPermissionPattern(origin)] });
    }
  };
}

export function providerOriginPermissionPattern(origin: string): string {
  return `${origin}/*`;
}

export function normalizeProviderEndpoint(input: string): ProviderUrlNormalizeResult {
  let url: URL;
  try {
    url = new URL(input);
  } catch (error) {
    return { ok: false, code: "invalid-url" };
  }
  if (url.username || url.password || url.search || url.hash) {
    return { ok: false, code: "url-components-not-allowed" };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, code: "unsupported-scheme" };
  }
  if (url.protocol === "http:" && !isAllowedHttpProviderHost(url.hostname)) {
    return { ok: false, code: "http-host-not-allowed" };
  }
  const pathname = url.pathname.endsWith("/") ? url.pathname : `${url.pathname}/`;
  const origin = url.origin;
  return {
    ok: true,
    value: {
      origin,
      endpointBase: `${origin}${pathname}`
    }
  };
}

export function decodeProviderConfigurationRecord(input: unknown): PayloadDecodeResult<ProviderConfigurationRecord> {
  if (!isRecord(input) || typeof input.state !== "string") {
    return { ok: false, diagnostic: "provider-configuration-shape-invalid" };
  }
  if (input.state === "empty") {
    return hasExactKeys(input, ["state"])
      ? { ok: true, value: { state: "empty" } }
      : { ok: false, diagnostic: "provider-empty-shape-invalid" };
  }
  if (input.state !== "configured" || !hasExactKeys(input, [
    "state",
    "origin",
    "endpointBase",
    "model",
    "credential",
    "review",
    "enabled",
    "source"
  ])) {
    return { ok: false, diagnostic: "provider-configured-shape-invalid" };
  }
  if (typeof input.origin !== "string" || typeof input.endpointBase !== "string") {
    return { ok: false, diagnostic: "provider-origin-invalid" };
  }
  const normalized = normalizeProviderEndpoint(input.endpointBase);
  if (!normalized.ok || normalized.value.origin !== input.origin || normalized.value.endpointBase !== input.endpointBase) {
    return { ok: false, diagnostic: "provider-origin-invalid" };
  }
  if (!isValidProviderModel(input.model)) return { ok: false, diagnostic: "provider-model-invalid" };
  const credential = decodeProviderCredential(input.credential);
  if (!credential.ok) return credential;
  if (input.review !== "pending-review" && input.review !== "reviewed") {
    return { ok: false, diagnostic: "provider-review-invalid" };
  }
  if (typeof input.enabled !== "boolean") return { ok: false, diagnostic: "provider-enabled-invalid" };
  if (input.enabled && input.review !== "reviewed") return { ok: false, diagnostic: "provider-enabled-review-invalid" };
  if (input.source !== "manual" && input.source !== "legacy-ai-settings") {
    return { ok: false, diagnostic: "provider-source-invalid" };
  }
  return {
    ok: true,
    value: {
      state: "configured",
      origin: input.origin,
      endpointBase: input.endpointBase,
      model: input.model,
      credential: credential.value,
      review: input.review,
      enabled: input.enabled,
      source: input.source
    }
  };
}

export function decodeLegacyProviderConfiguration(input: unknown): PayloadDecodeResult<ProviderConfigurationRecord> {
  if (!isRecord(input)) return { ok: false, diagnostic: "legacy-provider-shape-invalid" };
  const allowedKeys = new Set(["enabled", "baseUrl", "apiKey", "model", "lastTestedAt"]);
  if (!Object.keys(input).every((key) => allowedKeys.has(key))) {
    return { ok: false, diagnostic: "legacy-provider-extra-field" };
  }
  if (input.enabled !== undefined && typeof input.enabled !== "boolean") {
    return { ok: false, diagnostic: "legacy-provider-enabled-invalid" };
  }
  if (input.lastTestedAt !== undefined && (typeof input.lastTestedAt !== "string" || hasControlCharacters(input.lastTestedAt))) {
    return { ok: false, diagnostic: "legacy-provider-last-tested-invalid" };
  }
  const baseUrl = typeof input.baseUrl === "string" ? input.baseUrl : undefined;
  const apiKey = typeof input.apiKey === "string" ? input.apiKey : undefined;
  const model = typeof input.model === "string" ? input.model : undefined;
  if (baseUrl === undefined || apiKey === undefined || model === undefined) {
    return { ok: false, diagnostic: "legacy-provider-required-field-missing" };
  }
  const normalized = normalizeProviderEndpoint(baseUrl);
  if (!normalized.ok) return { ok: false, diagnostic: normalized.code };
  const credential = decodeProviderCredential(apiKey);
  if (!credential.ok) return credential;
  if (!isValidProviderModel(model)) return { ok: false, diagnostic: "provider-model-invalid" };
  return {
    ok: true,
    value: {
      state: "configured",
      origin: normalized.value.origin,
      endpointBase: normalized.value.endpointBase,
      model,
      credential: credential.value,
      review: "pending-review",
      enabled: false,
      source: "legacy-ai-settings"
    }
  };
}

export async function executeProviderJsonRequest<T = unknown>({
  service,
  fetch,
  endpointPath,
  body,
  timeoutMs = PROVIDER_TIMEOUT_MS,
  signal
}: ProviderJsonRequestInput): Promise<ProviderRequestResult<T>> {
  const execution = await service.readExecutionConfiguration();
  if (!execution.ok) return { status: "unavailable", code: execution.code };
  const endpoint = new URL(endpointPath, execution.value.endpointBase);
  if (endpoint.origin !== execution.value.origin) {
    return { status: "unavailable", code: "provider-redirect-rejected" };
  }

  const controller = new AbortController();
  let timeoutFired = false;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      timeoutFired = true;
      controller.abort();
      reject(new Error("provider-timeout"));
    }, timeoutMs);
  });
  const cancelFromCaller = () => controller.abort();
  if (signal?.aborted) {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
    return { status: "unavailable", code: "provider-cancelled" };
  }
  signal?.addEventListener("abort", cancelFromCaller, { once: true });

  try {
    const response = await Promise.race([
      fetch(endpoint, {
        method: "POST",
        signal: controller.signal,
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${execution.value.credential}`
        },
        body: JSON.stringify(body)
      }),
      timeout
    ]);
    if (response.url) {
      try {
        if (new URL(response.url).origin !== execution.value.origin) {
          return { status: "unavailable", code: "provider-redirect-rejected" };
        }
      } catch (error) {
        return { status: "unavailable", code: "provider-redirect-rejected" };
      }
    }
    if (!response.ok) return { status: "unavailable", code: "provider-http-failed" };
    try {
      return { status: "available", value: await response.json() as T };
    } catch (error) {
      return { status: "unavailable", code: "provider-response-malformed" };
    }
  } catch (error) {
    if (timeoutFired) return { status: "unavailable", code: "provider-timeout" };
    if (signal?.aborted) return { status: "unavailable", code: "provider-cancelled" };
    if (isRedirectLikeFailure(error)) return { status: "unavailable", code: "provider-redirect-rejected" };
    return { status: "unavailable", code: "provider-transport-failed" };
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
    signal?.removeEventListener("abort", cancelFromCaller);
  }
}

export function projectProviderClassificationInput(
  bookmarks: readonly ProviderProjectionBookmark[],
  categories: readonly ProviderProjectionCategory[],
  nextOpaqueId: (nativeId: string, index: number) => string = (_nativeId, index) => `item-${index + 1}`
): ProviderClassificationProjection {
  return {
    items: bookmarks.map((bookmark, index) => {
      const url = projectProviderUrl(bookmark.url);
      return {
        id: nextOpaqueId(bookmark.nativeId, index),
        title: bookmark.title,
        ...(url === undefined ? {} : { url }),
        ancestorPath: [...bookmark.ancestorPath]
      };
    }),
    categories: categories.map((category) => ({
      id: category.nativeId,
      title: category.title,
      ...(category.description === undefined ? {} : { description: category.description }),
      ...(category.keywords === undefined ? {} : { keywords: [...category.keywords] })
    }))
  };
}

function publicViewFromRead(
  result: RepositoryReadResult<ProviderConfigurationRecord>,
  permissions: ProviderHostPermissionController
): Promise<ProviderConfigurationView> {
  if (result.status === "missing") return Promise.resolve({ status: "not-configured" });
  if (result.status === "corrupt") return Promise.resolve({ status: "corrupt", resetRequired: true });
  if (result.status === "incompatible") {
    return Promise.resolve({
      status: "incompatible",
      resetRequired: true,
      storedSchemaVersion: result.storedSchemaVersion
    });
  }
  if (result.status === "unavailable") return Promise.resolve({ status: "unavailable" });
  if (result.value.state === "empty") return Promise.resolve({ status: "not-configured" });
  const record = result.value;
  return permissions.contains(record.origin)
    .then((granted) => providerConfigurationView(record, granted ? "granted" : "missing"))
    .catch(() => providerConfigurationView(record, "unavailable"));
}

function providerConfigurationView(
  record: Extract<ProviderConfigurationRecord, { state: "configured" }>,
  permission: ProviderConfigurationPermissionStatus
): ProviderConfigurationView {
  return {
    status: "configured",
    origin: record.origin,
    endpointBase: record.endpointBase,
    model: record.model,
    credentialPresent: true,
    review: record.review,
    enabled: permission === "granted" ? record.enabled : false,
    permission
  };
}

function isRedirectLikeFailure(error: unknown): boolean {
  return error instanceof Error && error.message.toLocaleLowerCase().includes("redirect");
}

function failureFromRead(
  read: RepositoryReadResult<ProviderConfigurationRecord>,
  view: ProviderConfigurationView
): ProviderConfigurationCommandResult {
  if (read.status === "corrupt") return { ok: false, code: "provider-configuration-corrupt", value: view };
  if (read.status === "incompatible") return { ok: false, code: "provider-configuration-incompatible", value: view };
  if (read.status === "unavailable") return { ok: false, code: "provider-storage-unavailable", value: view };
  return { ok: false, code: "provider-storage-unavailable", value: view };
}

function decodeProviderCredential(input: unknown): PayloadDecodeResult<string> {
  if (
    typeof input !== "string"
    || input.length === 0
    || input.length > PROVIDER_CREDENTIAL_LIMIT
    || hasControlCharacters(input)
  ) {
    return { ok: false, diagnostic: "provider-credential-invalid" };
  }
  return { ok: true, value: input };
}

function isValidProviderModel(input: unknown): input is string {
  return typeof input === "string"
    && input.length > 0
    && input.length <= PROVIDER_MODEL_LIMIT
    && !hasControlCharacters(input);
}

async function readLegacyProviderValue(storage: TabFolioLocalStorageArea): Promise<Record<string, unknown>> {
  try {
    return await storage.get(LEGACY_PROVIDER_CONFIGURATION_KEY);
  } catch (error) {
    return {};
  }
}

function decodeMigrationLedgerPayload(input: unknown): PayloadDecodeResult<MigrationLedger> {
  if (!hasExactKeys(input, ["entries"]) || !isRecord(input.entries)) {
    return { ok: false, diagnostic: "migration-ledger-shape-invalid" };
  }
  const entries: Record<string, MigrationLedgerEntry> = {};
  for (const [key, value] of Object.entries(input.entries)) {
    if (!isRecord(value) || typeof value.disposition !== "string") {
      return { ok: false, diagnostic: "migration-entry-invalid" };
    }
    if (value.disposition !== "migrated" && value.disposition !== "discarded" && value.disposition !== "invalid") {
      return { ok: false, diagnostic: "migration-disposition-invalid" };
    }
    entries[key] = {
      disposition: value.disposition,
      ...(typeof value.sourceSchema === "string" ? { sourceSchema: value.sourceSchema } : {}),
      ...(typeof value.reason === "string" ? { reason: value.reason } : {}),
      ...(Number.isInteger(value.migratedCount) ? { migratedCount: Number(value.migratedCount) } : {}),
      ...(Number.isInteger(value.skippedCount) ? { skippedCount: Number(value.skippedCount) } : {})
    };
  }
  return { ok: true, value: { entries } };
}

function isAllowedHttpProviderHost(hostname: string): boolean {
  return LOCAL_HTTP_HOSTS.has(hostname)
    || isIPv4Address(hostname)
    || isIPv6Address(hostname);
}

function isIPv4Address(hostname: string): boolean {
  const parts = hostname.split(".");
  return parts.length === 4 && parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const value = Number(part);
    return value >= 0 && value <= 255 && String(value) === part;
  });
}

function isIPv6Address(hostname: string): boolean {
  return hostname.includes(":") && /^[0-9a-f:]+$/i.test(hostname);
}

function projectProviderUrl(input: string | undefined): Readonly<{ origin: string; pathname: string }> | undefined {
  if (input === undefined) return undefined;
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    return { origin: url.origin, pathname: url.pathname };
  } catch (error) {
    return undefined;
  }
}