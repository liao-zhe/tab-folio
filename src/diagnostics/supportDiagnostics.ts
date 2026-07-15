import { BACKGROUND_BOOKMARK_PROTOCOL_MAJOR } from "../extension/backgroundBookmarkProtocol";
import type { BrowserFamily } from "../internalTracer/internalMoveTracerArtifact";
import type { ProviderConfigurationView } from "../provider/providerConfiguration";
import type { TabFolioStorageCapabilityView } from "../storage/tabFolioStorageCoordinator";

export const SUPPORT_DIAGNOSTICS_SCHEMA_VERSION = 1 as const;
export const SUPPORT_DIAGNOSTICS_MAX_EVENTS = 200;
export const SUPPORT_DIAGNOSTICS_MAX_BYTES = 256 * 1024;

const SUPPORT_DIAGNOSTIC_EVENT_KINDS = [
  "boundary-failure",
  "capability-state",
  "provider-state",
  "recovery-summary",
  "queue-state",
  "transfer-state"
] as const;

const SUPPORT_DIAGNOSTIC_CAPABILITY_NAMES = [
  "runtime",
  "storage",
  "provider",
  "recovery",
  "snapshot-transfer",
  "category-metadata",
  "migration-ledger"
] as const;

const SUPPORT_DIAGNOSTIC_CAPABILITY_STATES = [
  "available",
  "missing",
  "configured",
  "not-configured",
  "enabled",
  "disabled",
  "review-required",
  "permission-granted",
  "permission-missing",
  "permission-unavailable",
  "corrupt",
  "incompatible",
  "unavailable"
] as const;

const SUPPORT_DIAGNOSTIC_ELAPSED_BUCKETS = ["under-10ms", "10-99ms", "100-999ms", "1-9s", "10s-plus"] as const;
const SUPPORT_DIAGNOSTIC_QUEUE_DEPTH_BUCKETS = ["0", "1", "2-10", "11-100", "101-plus"] as const;
const SUPPORT_DIAGNOSTIC_BYTE_BUCKETS = ["0", "1-4k", "4k-64k", "64k-256k", "256k-plus"] as const;

const SUPPORT_DIAGNOSTIC_COUNT_NAMES = [
  "bookmarkNodes",
  "categoryFolders",
  "omittedNodes",
  "events",
  "active",
  "completed",
  "failed",
  "partial",
  "indeterminate",
  "interruptedBeforeEffects",
  "interruptedWithEffects",
  "activePreview",
  "resolved"
] as const;

const RECOVERY_DIAGNOSTIC_COUNT_NAMES = [
  "active",
  "completed",
  "failed",
  "partial",
  "indeterminate",
  "interruptedBeforeEffects",
  "interruptedWithEffects",
  "activePreview",
  "resolved"
] as const;

export type SupportDiagnosticEventKind = typeof SUPPORT_DIAGNOSTIC_EVENT_KINDS[number];
export type SupportDiagnosticCapabilityName = typeof SUPPORT_DIAGNOSTIC_CAPABILITY_NAMES[number];
export type SupportDiagnosticCapabilityState = typeof SUPPORT_DIAGNOSTIC_CAPABILITY_STATES[number];
export type SupportDiagnosticElapsedBucket = typeof SUPPORT_DIAGNOSTIC_ELAPSED_BUCKETS[number];
export type SupportDiagnosticQueueDepthBucket = typeof SUPPORT_DIAGNOSTIC_QUEUE_DEPTH_BUCKETS[number];
export type SupportDiagnosticByteBucket = typeof SUPPORT_DIAGNOSTIC_BYTE_BUCKETS[number];
export type SupportDiagnosticCountName = typeof SUPPORT_DIAGNOSTIC_COUNT_NAMES[number];
export type RecoveryDiagnosticCountName = typeof RECOVERY_DIAGNOSTIC_COUNT_NAMES[number];

export type SupportDiagnosticEventInput = Readonly<{
  kind: SupportDiagnosticEventKind;
  browserFamily?: BrowserFamily | "unknown";
  build?: Readonly<{
    extensionVersion: string;
    buildId: string;
  }>;
  protocol?: Readonly<{
    runtimeProtocolMajor?: number;
    storageSchemaVersion?: number;
    providerSchemaVersion?: number;
    recoverySchemaVersion?: number;
  }>;
  capability?: Readonly<{
    name: SupportDiagnosticCapabilityName;
    state: SupportDiagnosticCapabilityState;
  }>;
  code?: string;
  counts?: Partial<Record<SupportDiagnosticCountName, number>>;
  elapsed?: SupportDiagnosticElapsedBucket;
  queue?: Readonly<{
    state: "idle" | "busy" | "blocked";
    depth: SupportDiagnosticQueueDepthBucket;
  }>;
  transfer?: Readonly<{
    state: "idle" | "streaming" | "completed" | "failed";
    frames?: SupportDiagnosticQueueDepthBucket;
    bytes?: SupportDiagnosticByteBucket;
  }>;
}>;

export type SupportDiagnosticEvent = SupportDiagnosticEventInput & Readonly<{
  sequence: number;
}>;

export type SupportDiagnosticsRecordResult =
  | Readonly<{ ok: true; event: SupportDiagnosticEvent }>
  | Readonly<{ ok: false; code: "diagnostic-event-rejected" }>;

export type SupportDiagnosticsRing = Readonly<{
  record(input: SupportDiagnosticEventInput): SupportDiagnosticsRecordResult;
  snapshot(): readonly SupportDiagnosticEvent[];
  clear(): void;
  byteLength(): number;
}>;

export type RecoveryDiagnosticsSummary = Readonly<{
  status: "available";
  counts: Readonly<Partial<Record<RecoveryDiagnosticCountName, number>>>;
}> | Readonly<{ status: "unavailable" }>;

export type SupportBundle = Readonly<{
  kind: "tabfolio-support-bundle";
  schemaVersion: typeof SUPPORT_DIAGNOSTICS_SCHEMA_VERSION;
  generatedBy: "explicit-extension-origin-command";
  build: Readonly<{
    browserFamily: BrowserFamily | "unknown";
    extensionVersion: string;
    buildId: string;
  }>;
  protocol: Readonly<{
    runtimeProtocolMajor: typeof BACKGROUND_BOOKMARK_PROTOCOL_MAJOR;
  }>;
  capabilities: Readonly<{
    storage: ReturnType<typeof summarizeStorageCapabilities>;
    provider: ReturnType<typeof summarizeProviderConfiguration>;
    recovery: RecoveryDiagnosticsSummary;
  }>;
  diagnostics: Readonly<{
    eventCount: number;
    maxEvents: typeof SUPPORT_DIAGNOSTICS_MAX_EVENTS;
    maxBytes: typeof SUPPORT_DIAGNOSTICS_MAX_BYTES;
    events: readonly SupportDiagnosticEvent[];
  }>;
  attachments: readonly [];
  network: Readonly<{ generation: false; download: false }>;
}>;

export type SupportBundlePrepareResult = Readonly<{
  status: "available";
  label: "TabFolio Support Bundle";
  filename: "tabfolio-support-bundle.json";
  mimeType: "application/json;charset=utf-8";
  previewJson: string;
  downloadJson: string;
  exactPreview: true;
  hiddenAttachments: false;
  network: Readonly<{ generation: false; download: false }>;
  eventCount: number;
  byteLength: number;
}>;

export function createSupportDiagnosticsRing(input: Readonly<{
  maxEvents?: number;
  maxBytes?: number;
}> = {}): SupportDiagnosticsRing {
  const maxEvents = input.maxEvents ?? SUPPORT_DIAGNOSTICS_MAX_EVENTS;
  const maxBytes = input.maxBytes ?? SUPPORT_DIAGNOSTICS_MAX_BYTES;
  let sequence = 0;
  let events: SupportDiagnosticEvent[] = [];

  function evict(): void {
    while (events.length > maxEvents) events = events.slice(1);
    while (events.length > 0 && serializedByteLength(events) > maxBytes) events = events.slice(1);
  }

  return {
    record(inputEvent) {
      const sanitized = sanitizeDiagnosticEvent(inputEvent);
      if (sanitized === undefined) return { ok: false, code: "diagnostic-event-rejected" };
      sequence += 1;
      const event = Object.freeze({ sequence, ...sanitized });
      events = [...events, event];
      evict();
      return events.includes(event)
        ? { ok: true, event }
        : { ok: false, code: "diagnostic-event-rejected" };
    },
    snapshot() {
      return events.map((event) => ({ ...event }));
    },
    clear() {
      events = [];
    },
    byteLength() {
      return serializedByteLength(events);
    }
  };
}

export function prepareSupportBundle(input: Readonly<{
  ring: Pick<SupportDiagnosticsRing, "snapshot">;
  build: Readonly<{
    browserFamily: BrowserFamily | "unknown";
    extensionVersion: string;
    buildId: string;
  }>;
  storage?: TabFolioStorageCapabilityView;
  provider?: ProviderConfigurationView;
  recovery?: RecoveryDiagnosticsSummary;
}>): SupportBundlePrepareResult {
  const events = input.ring.snapshot();
  const bundle: SupportBundle = {
    kind: "tabfolio-support-bundle",
    schemaVersion: SUPPORT_DIAGNOSTICS_SCHEMA_VERSION,
    generatedBy: "explicit-extension-origin-command",
    build: {
      browserFamily: input.build.browserFamily,
      extensionVersion: input.build.extensionVersion,
      buildId: input.build.buildId
    },
    protocol: {
      runtimeProtocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR
    },
    capabilities: {
      storage: summarizeStorageCapabilities(input.storage),
      provider: summarizeProviderConfiguration(input.provider),
      recovery: sanitizeRecoveryDiagnosticsSummary(input.recovery)
    },
    diagnostics: {
      eventCount: events.length,
      maxEvents: SUPPORT_DIAGNOSTICS_MAX_EVENTS,
      maxBytes: SUPPORT_DIAGNOSTICS_MAX_BYTES,
      events
    },
    attachments: [],
    network: { generation: false, download: false }
  };
  const json = JSON.stringify(bundle, null, 2);
  return {
    status: "available",
    label: "TabFolio Support Bundle",
    filename: "tabfolio-support-bundle.json",
    mimeType: "application/json;charset=utf-8",
    previewJson: json,
    downloadJson: json,
    exactPreview: true,
    hiddenAttachments: false,
    network: { generation: false, download: false },
    eventCount: events.length,
    byteLength: byteLength(json)
  };
}

export function summarizeProviderConfiguration(input: ProviderConfigurationView | undefined): Readonly<{
  status: "configured" | "missing" | "corrupt" | "incompatible" | "unavailable";
  configured: boolean;
  permission?: "granted" | "missing" | "unavailable";
}> {
  if (input === undefined || input.status === "unavailable") return { status: "unavailable", configured: false };
  if (input.status === "not-configured") return { status: "missing", configured: false };
  if (input.status === "missing") return { status: "missing", configured: false };
  if (input.status === "corrupt") return { status: "corrupt", configured: false };
  if (input.status === "incompatible") return { status: "incompatible", configured: false };
  return {
    status: "configured",
    configured: true,
    permission: input.permission
  };
}

export function summarizeStorageCapabilities(input: TabFolioStorageCapabilityView | undefined): Readonly<{
  preferences: string;
  categoryMetadata: string;
  categoryMetadataEnrichment: "available" | "unavailable";
  migrationLedger: string;
}> {
  return {
    preferences: input?.preferences.status ?? "unavailable",
    categoryMetadata: input?.categoryMetadata.status ?? "unavailable",
    categoryMetadataEnrichment: input?.categoryMetadata.enrichment ?? "unavailable",
    migrationLedger: input?.migrationLedger.status ?? "unavailable"
  };
}

function sanitizeDiagnosticEvent(input: SupportDiagnosticEventInput): SupportDiagnosticEventInput | undefined {
  if (!hasOnlyKeys(input, ["kind", "browserFamily", "build", "protocol", "capability", "code", "counts", "elapsed", "queue", "transfer"])) return undefined;
  if (!isEventKind(input.kind)) return undefined;
  const output: Record<string, unknown> = { kind: input.kind };
  if (input.browserFamily !== undefined) {
    if (!isBrowserFamily(input.browserFamily)) return undefined;
    output.browserFamily = input.browserFamily;
  }
  if (input.build !== undefined) {
    if (!hasOnlyKeys(input.build, ["extensionVersion", "buildId"])) return undefined;
    if (!isSafeToken(input.build.extensionVersion) || !isSafeToken(input.build.buildId)) return undefined;
    output.build = { extensionVersion: input.build.extensionVersion, buildId: input.build.buildId };
  }
  if (input.protocol !== undefined) {
    if (!hasOnlyKeys(input.protocol, ["runtimeProtocolMajor", "storageSchemaVersion", "providerSchemaVersion", "recoverySchemaVersion"])) return undefined;
    const protocol = copyVersionNumbers(input.protocol);
    if (protocol === undefined) return undefined;
    output.protocol = protocol;
  }
  if (input.capability !== undefined) {
    if (!hasOnlyKeys(input.capability, ["name", "state"])) return undefined;
    if (!isCapabilityName(input.capability.name) || !isCapabilityState(input.capability.state)) return undefined;
    output.capability = { name: input.capability.name, state: input.capability.state };
  }
  if (input.code !== undefined) {
    if (!isStableCode(input.code)) return undefined;
    output.code = input.code;
  }
  if (input.counts !== undefined) {
    const counts = copyCounts(input.counts);
    if (counts === undefined) return undefined;
    output.counts = counts;
  }
  if (input.elapsed !== undefined) {
    if (!isElapsedBucket(input.elapsed)) return undefined;
    output.elapsed = input.elapsed;
  }
  if (input.queue !== undefined) {
    if (!hasOnlyKeys(input.queue, ["state", "depth"])) return undefined;
    if (!isQueueState(input.queue.state) || !isQueueDepth(input.queue.depth)) return undefined;
    output.queue = { state: input.queue.state, depth: input.queue.depth };
  }
  if (input.transfer !== undefined) {
    if (!hasOnlyKeys(input.transfer, ["state", "frames", "bytes"])) return undefined;
    if (!isTransferState(input.transfer.state)) return undefined;
    if (input.transfer.frames !== undefined && !isQueueDepth(input.transfer.frames)) return undefined;
    if (input.transfer.bytes !== undefined && !isByteBucket(input.transfer.bytes)) return undefined;
    output.transfer = {
      state: input.transfer.state,
      ...(input.transfer.frames === undefined ? {} : { frames: input.transfer.frames }),
      ...(input.transfer.bytes === undefined ? {} : { bytes: input.transfer.bytes })
    };
  }
  return output as SupportDiagnosticEventInput;
}

function copyVersionNumbers(input: NonNullable<SupportDiagnosticEventInput["protocol"]>): NonNullable<SupportDiagnosticEventInput["protocol"]> | undefined {
  const output: Record<string, number> = {};
  for (const key of ["runtimeProtocolMajor", "storageSchemaVersion", "providerSchemaVersion", "recoverySchemaVersion"] as const) {
    const value = input[key];
    if (value === undefined) continue;
    if (!Number.isInteger(value) || value < 0 || value > 10_000) return undefined;
    output[key] = value;
  }
  return output;
}

function copyCounts(input: Partial<Record<SupportDiagnosticCountName, number>>): Partial<Record<SupportDiagnosticCountName, number>> | undefined {
  if (!hasOnlyKeys(input, SUPPORT_DIAGNOSTIC_COUNT_NAMES)) return undefined;
  const output: Partial<Record<SupportDiagnosticCountName, number>> = {};
  for (const [key, value] of Object.entries(input) as [SupportDiagnosticCountName, number][]) {
    if (!Number.isInteger(value) || value < 0 || value > 1_000_000) return undefined;
    output[key] = value;
  }
  return output;
}

function sanitizeRecoveryDiagnosticsSummary(input: RecoveryDiagnosticsSummary | undefined): RecoveryDiagnosticsSummary {
  if (input === undefined || input.status === "unavailable") return { status: "unavailable" };
  if (!hasOnlyKeys(input, ["status", "counts"])) return { status: "unavailable" };
  const counts = copyRecoveryCounts(input.counts);
  if (counts === undefined) return { status: "unavailable" };
  return { status: "available", counts };
}

function copyRecoveryCounts(input: Partial<Record<RecoveryDiagnosticCountName, number>>): Partial<Record<RecoveryDiagnosticCountName, number>> | undefined {
  if (!hasOnlyKeys(input, RECOVERY_DIAGNOSTIC_COUNT_NAMES)) return undefined;
  const output: Partial<Record<RecoveryDiagnosticCountName, number>> = {};
  for (const [key, value] of Object.entries(input) as [RecoveryDiagnosticCountName, number][]) {
    if (!Number.isInteger(value) || value < 0 || value > 1_000_000) return undefined;
    output[key] = value;
  }
  return output;
}

function hasOnlyKeys(input: object, keys: readonly string[]): boolean {
  const allowed = new Set(keys);
  return Object.keys(input).every((key) => allowed.has(key));
}

function isEventKind(input: string): input is SupportDiagnosticEventKind {
  return includesString(SUPPORT_DIAGNOSTIC_EVENT_KINDS, input);
}

function isBrowserFamily(input: string): input is BrowserFamily | "unknown" {
  return input === "chromium" || input === "firefox" || input === "unknown";
}

function isCapabilityName(input: string): input is SupportDiagnosticCapabilityName {
  return includesString(SUPPORT_DIAGNOSTIC_CAPABILITY_NAMES, input);
}

function isCapabilityState(input: string): input is SupportDiagnosticCapabilityState {
  return includesString(SUPPORT_DIAGNOSTIC_CAPABILITY_STATES, input);
}

function isElapsedBucket(input: string): input is SupportDiagnosticElapsedBucket {
  return includesString(SUPPORT_DIAGNOSTIC_ELAPSED_BUCKETS, input);
}

function isQueueState(input: string): input is "idle" | "busy" | "blocked" {
  return input === "idle" || input === "busy" || input === "blocked";
}

function isTransferState(input: string): input is "idle" | "streaming" | "completed" | "failed" {
  return input === "idle" || input === "streaming" || input === "completed" || input === "failed";
}

function isQueueDepth(input: string): input is SupportDiagnosticQueueDepthBucket {
  return includesString(SUPPORT_DIAGNOSTIC_QUEUE_DEPTH_BUCKETS, input);
}

function isByteBucket(input: string): input is SupportDiagnosticByteBucket {
  return includesString(SUPPORT_DIAGNOSTIC_BYTE_BUCKETS, input);
}

function includesString<TValue extends string>(values: readonly TValue[], input: string): input is TValue {
  return (values as readonly string[]).includes(input);
}

function isStableCode(input: string): boolean {
  return /^[a-z][a-z0-9-]{0,79}$/.test(input) && !input.includes("sk-") && !input.includes("http");
}

function isSafeToken(input: string): boolean {
  return /^[a-z0-9][a-z0-9.-]{0,79}$/i.test(input) && !input.includes("http") && !input.includes("sk-");
}

function serializedByteLength(events: readonly SupportDiagnosticEvent[]): number {
  return byteLength(JSON.stringify(events));
}

function byteLength(input: string): number {
  return new TextEncoder().encode(input).length;
}