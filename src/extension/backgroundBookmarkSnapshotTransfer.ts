import type { PlatformTreeProjection } from "../bookmarks/categoryHomeLocator";
import {
  BACKGROUND_BOOKMARK_CHANNEL,
  BACKGROUND_BOOKMARK_PROTOCOL_MAJOR
} from "./backgroundBookmarkProtocol";
import {
  hasExactKeys,
  hasRequiredAndOnlyKeys,
  isEnvelopeIdentifier,
  isRecord
} from "./runtimeWireDecoding";

type ResolvedSnapshotTransferLimits = Readonly<{
  maxFrameWireBytes: number;
  maxFramePayloadBytes: number;
  maxSnapshotBytes: number;
  maxSnapshotNodes: number;
}>;

export const BACKGROUND_BOOKMARK_SNAPSHOT_TRANSFER_LIMITS: ResolvedSnapshotTransferLimits = Object.freeze({
  maxFrameWireBytes: 2 * 1_024 * 1_024,
  maxFramePayloadBytes: 768 * 1_024,
  maxSnapshotBytes: 8 * 1_024 * 1_024,
  maxSnapshotNodes: 100_000
});

export type BackgroundBookmarkSnapshotTransferLimits = Partial<ResolvedSnapshotTransferLimits>;

export type BackgroundBookmarkSnapshotTransferHeader = Readonly<{
  kind: "snapshot-transfer-header";
  channel: typeof BACKGROUND_BOOKMARK_CHANNEL;
  protocolMajor: typeof BACKGROUND_BOOKMARK_PROTOCOL_MAJOR;
  sessionId: string;
  snapshotId: string;
  nodeCount: number;
  totalBytes: number;
  frameCount: number;
  encoding: "canonical-json-base64";
  integrity: Readonly<{
    algorithm: "sha-256";
    value: string;
  }>;
}>;

export type BackgroundBookmarkSnapshotTransferFrame = Readonly<{
  kind: "snapshot-transfer-frame";
  channel: typeof BACKGROUND_BOOKMARK_CHANNEL;
  protocolMajor: typeof BACKGROUND_BOOKMARK_PROTOCOL_MAJOR;
  sessionId: string;
  snapshotId: string;
  sequence: number;
  payload: string;
}>;

export type BackgroundBookmarkSnapshotTransfer = Readonly<{
  ok: true;
  header: BackgroundBookmarkSnapshotTransferHeader;
  frames: readonly BackgroundBookmarkSnapshotTransferFrame[];
}>;

export type BackgroundBookmarkSnapshotTransferBundle = Readonly<{
  header: BackgroundBookmarkSnapshotTransferHeader;
  frames: readonly BackgroundBookmarkSnapshotTransferFrame[];
}>;

export type BackgroundBookmarkSnapshotTransferFailure = Readonly<{
  ok: false;
  code: "invalid-transfer" | "snapshot-limit-exceeded";
}>;

export type BackgroundBookmarkSnapshotTransferAssembly =
  | Readonly<{
      ok: true;
      snapshot: PlatformTreeProjection;
      nodeCount: number;
      totalBytes: number;
    }>
  | BackgroundBookmarkSnapshotTransferFailure;

export type BackgroundBookmarkSnapshotTransferReference = Readonly<{
  snapshotId: string;
}>;

export async function encodeBackgroundBookmarkSnapshotTransfer(
  snapshot: PlatformTreeProjection,
  input: Readonly<{
    sessionId: string;
    snapshotId: string;
    limits?: BackgroundBookmarkSnapshotTransferLimits;
  }>
): Promise<BackgroundBookmarkSnapshotTransfer | BackgroundBookmarkSnapshotTransferFailure> {
  const limits = resolveLimits(input.limits);
  const validation = validatePlatformTreeProjection(snapshot);
  if (!validation.ok) return { ok: false, code: "invalid-transfer" };
  if (validation.nodeCount > limits.maxSnapshotNodes) {
    return { ok: false, code: "snapshot-limit-exceeded" };
  }
  if (!isEnvelopeIdentifier(input.sessionId) || !isEnvelopeIdentifier(input.snapshotId)) {
    return { ok: false, code: "invalid-transfer" };
  }

  const bytes = new TextEncoder().encode(canonicalJson(snapshot));
  if (bytes.byteLength > limits.maxSnapshotBytes) {
    return { ok: false, code: "snapshot-limit-exceeded" };
  }
  const maxFramePayloadBytes = limits.maxFramePayloadBytes;
  if (!Number.isInteger(maxFramePayloadBytes) || maxFramePayloadBytes <= 0) {
    return { ok: false, code: "invalid-transfer" };
  }
  const frames: BackgroundBookmarkSnapshotTransferFrame[] = [];
  for (let offset = 0; offset < bytes.byteLength; offset += maxFramePayloadBytes) {
    const chunk = bytes.slice(offset, Math.min(bytes.byteLength, offset + maxFramePayloadBytes));
    const frame: BackgroundBookmarkSnapshotTransferFrame = {
      kind: "snapshot-transfer-frame",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      sessionId: input.sessionId,
      snapshotId: input.snapshotId,
      sequence: frames.length,
      payload: bytesToBase64(chunk)
    };
    if (wireBytes(frame) >= limits.maxFrameWireBytes) {
      return { ok: false, code: "snapshot-limit-exceeded" };
    }
    frames.push(frame);
  }
  const header: BackgroundBookmarkSnapshotTransferHeader = {
    kind: "snapshot-transfer-header",
    channel: BACKGROUND_BOOKMARK_CHANNEL,
    protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
    sessionId: input.sessionId,
    snapshotId: input.snapshotId,
    nodeCount: validation.nodeCount,
    totalBytes: bytes.byteLength,
    frameCount: frames.length,
    encoding: "canonical-json-base64",
    integrity: {
      algorithm: "sha-256",
      value: await sha256Hex(bytes)
    }
  };
  return { ok: true, header, frames };
}

export function backgroundBookmarkSnapshotTransferBundle(
  transfer: BackgroundBookmarkSnapshotTransferBundle
): BackgroundBookmarkSnapshotTransferBundle {
  return { header: transfer.header, frames: transfer.frames };
}

export function assembleBackgroundBookmarkSnapshotTransferBundle(
  transfer: BackgroundBookmarkSnapshotTransferBundle,
  input: Readonly<{
    limits?: BackgroundBookmarkSnapshotTransferLimits;
  }> = {}
): Promise<BackgroundBookmarkSnapshotTransferAssembly> {
  return assembleBackgroundBookmarkSnapshotTransfer({
    header: transfer.header,
    frames: transfer.frames,
    sessionId: transfer.header.sessionId,
    limits: input.limits
  });
}

export async function assembleBackgroundBookmarkSnapshotTransfer(input: Readonly<{
  header: unknown;
  frames: readonly unknown[];
  sessionId: string;
  limits?: BackgroundBookmarkSnapshotTransferLimits;
}>): Promise<BackgroundBookmarkSnapshotTransferAssembly> {
  const limits = resolveLimits(input.limits);
  if (!isBackgroundBookmarkSnapshotTransferHeader(input.header, input.sessionId)) {
    return { ok: false, code: "invalid-transfer" };
  }
  const header = input.header;
  if (
    header.nodeCount > limits.maxSnapshotNodes
    || header.totalBytes > limits.maxSnapshotBytes
    || input.frames.length !== header.frameCount
  ) {
    return { ok: false, code: "invalid-transfer" };
  }
  const chunks: Uint8Array[] = [];
  for (let sequence = 0; sequence < header.frameCount; sequence += 1) {
    const frame = input.frames[sequence];
    if (!isBackgroundBookmarkSnapshotTransferFrame(frame, header, sequence)) {
      return { ok: false, code: "invalid-transfer" };
    }
    if (wireBytes(frame) >= limits.maxFrameWireBytes) {
      return { ok: false, code: "invalid-transfer" };
    }
    const payload = base64ToBytes(frame.payload);
    if (payload === undefined) return { ok: false, code: "invalid-transfer" };
    chunks.push(payload);
  }
  const bytes = concatBytes(chunks);
  if (bytes.byteLength !== header.totalBytes) return { ok: false, code: "invalid-transfer" };
  if (await sha256Hex(bytes) !== header.integrity.value) {
    return { ok: false, code: "invalid-transfer" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return { ok: false, code: "invalid-transfer" };
  }
  const validation = validatePlatformTreeProjection(parsed);
  if (!validation.ok || validation.nodeCount !== header.nodeCount) {
    return { ok: false, code: "invalid-transfer" };
  }
  return {
    ok: true,
    snapshot: parsed as PlatformTreeProjection,
    nodeCount: validation.nodeCount,
    totalBytes: bytes.byteLength
  };
}

function resolveLimits(
  overrides: BackgroundBookmarkSnapshotTransferLimits | undefined
): ResolvedSnapshotTransferLimits {
  return {
    ...BACKGROUND_BOOKMARK_SNAPSHOT_TRANSFER_LIMITS,
    ...overrides
  };
}

export function createBackgroundBookmarkSnapshotTransferReference(
  transfer: Pick<BackgroundBookmarkSnapshotTransferHeader, "snapshotId">
): BackgroundBookmarkSnapshotTransferReference {
  return { snapshotId: transfer.snapshotId };
}

export function isBackgroundBookmarkSnapshotTransferReference(
  input: unknown
): input is BackgroundBookmarkSnapshotTransferReference {
  return hasExactKeys(input, ["snapshotId"])
    && typeof input.snapshotId === "string"
    && isEnvelopeIdentifier(input.snapshotId);
}

export function isBackgroundBookmarkSnapshotTransferHeader(
  input: unknown,
  sessionId?: string
): input is BackgroundBookmarkSnapshotTransferHeader {
  return hasExactKeys(input, [
    "kind",
    "channel",
    "protocolMajor",
    "sessionId",
    "snapshotId",
    "nodeCount",
    "totalBytes",
    "frameCount",
    "encoding",
    "integrity"
  ])
    && input.kind === "snapshot-transfer-header"
    && input.channel === BACKGROUND_BOOKMARK_CHANNEL
    && input.protocolMajor === BACKGROUND_BOOKMARK_PROTOCOL_MAJOR
    && (sessionId === undefined || input.sessionId === sessionId)
    && typeof input.snapshotId === "string"
    && isEnvelopeIdentifier(input.snapshotId)
    && typeof input.nodeCount === "number"
    && Number.isInteger(input.nodeCount)
    && input.nodeCount >= 0
    && typeof input.totalBytes === "number"
    && Number.isInteger(input.totalBytes)
    && input.totalBytes >= 0
    && typeof input.frameCount === "number"
    && Number.isInteger(input.frameCount)
    && input.frameCount > 0
    && input.encoding === "canonical-json-base64"
    && hasExactKeys(input.integrity, ["algorithm", "value"])
    && input.integrity.algorithm === "sha-256"
    && typeof input.integrity.value === "string"
    && /^[0-9a-f]{64}$/u.test(input.integrity.value);
}

export function isBackgroundBookmarkSnapshotTransferFrame(
  input: unknown,
  header?: BackgroundBookmarkSnapshotTransferHeader,
  sequence?: number
): input is BackgroundBookmarkSnapshotTransferFrame {
  return hasExactKeys(input, [
    "kind",
    "channel",
    "protocolMajor",
    "sessionId",
    "snapshotId",
    "sequence",
    "payload"
  ])
    && input.kind === "snapshot-transfer-frame"
    && input.channel === BACKGROUND_BOOKMARK_CHANNEL
    && input.protocolMajor === BACKGROUND_BOOKMARK_PROTOCOL_MAJOR
    && (header === undefined || input.sessionId === header.sessionId)
    && (header === undefined || input.snapshotId === header.snapshotId)
    && (sequence === undefined || input.sequence === sequence)
    && typeof input.payload === "string";
}

function validatePlatformTreeProjection(
  input: unknown
): Readonly<{ ok: true; nodeCount: number }> | Readonly<{ ok: false }> {
  if (!hasExactKeys(input, ["roots", "categoryHomeIdentity"])) return { ok: false };
  if (!Array.isArray(input.roots) || !isCategoryHomeIdentity(input.categoryHomeIdentity)) {
    return { ok: false };
  }
  const seen = new Set<string>();
  let nodeCount = 0;
  const stack = input.roots.map((node) => ({ node, parentId: undefined as string | undefined }));
  while (stack.length > 0) {
    const { node, parentId } = stack.pop()!;
    if (!isSemanticBookmarkNode(node, parentId, seen)) return { ok: false };
    nodeCount += 1;
    for (let index = node.children.length - 1; index >= 0; index -= 1) {
      stack.push({ node: node.children[index], parentId: node.id });
    }
  }
  return { ok: true, nodeCount };
}

function isSemanticBookmarkNode(
  input: unknown,
  parentId: string | undefined,
  seen: Set<string>
): input is PlatformTreeProjection["roots"][number] {
  if (!hasRequiredAndOnlyKeys(
    input,
    ["id", "title", "kind", "children"],
    ["parentId", "index", "dateAdded", "rootRole", "url"]
  )) {
    return false;
  }
  if (
    typeof input.id !== "string"
    || input.id.length === 0
    || seen.has(input.id)
    || typeof input.title !== "string"
    || typeof input.kind !== "string"
    || !SEMANTIC_NODE_KINDS.has(input.kind)
    || !Array.isArray(input.children)
  ) {
    return false;
  }
  seen.add(input.id);
  if (input.parentId !== undefined && input.parentId !== parentId) return false;
  if (input.index !== undefined && !Number.isInteger(input.index)) return false;
  if (input.dateAdded !== undefined && typeof input.dateAdded !== "number") return false;
  if (
    input.rootRole !== undefined
    && (typeof input.rootRole !== "string" || !SEMANTIC_ROOT_ROLES.has(input.rootRole))
  ) {
    return false;
  }
  if (input.url !== undefined && typeof input.url !== "string") return false;
  if (input.kind !== "folder" && input.children.length !== 0) return false;
  return true;
}

function isCategoryHomeIdentity(input: unknown): boolean {
  if (!isRecord(input)) return false;
  if (input.status === "unsupported-platform") {
    return hasExactKeys(input, ["status", "code"])
      && input.code === "platform-signature-mismatch";
  }
  return input.status === "supported"
    && hasExactKeys(input, [
      "status",
      "rootId",
      "expectedCategoryHomeId",
      "categoryHomeRole"
    ])
    && typeof input.rootId === "string"
    && typeof input.expectedCategoryHomeId === "string"
    && input.categoryHomeRole === "category-home";
}

function canonicalJson(input: unknown): string {
  if (input === null || typeof input !== "object") return JSON.stringify(input);
  if (Array.isArray(input)) {
    return `[${input.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const record = input as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => {
    const value = record[key];
    if (value === undefined) return undefined;
    return `${JSON.stringify(key)}:${canonicalJson(value)}`;
  }).filter((part): part is string => part !== undefined).join(",")}}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]);
  }
  return btoa(binary);
}

function base64ToBytes(input: string): Uint8Array | undefined {
  try {
    const binary = atob(input);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return undefined;
  }
}

function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digestBytes = new Uint8Array(bytes.byteLength);
  digestBytes.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", digestBytes.buffer as ArrayBuffer);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function wireBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

const SEMANTIC_NODE_KINDS: ReadonlySet<string> = new Set([
  "bookmark",
  "folder",
  "separator"
]);
const SEMANTIC_ROOT_ROLES: ReadonlySet<string> = new Set([
  "root",
  "category-home",
  "other",
  "bookmarks-menu",
  "unfiled",
  "mobile",
  "managed",
  "tags",
  "unknown"
]);
