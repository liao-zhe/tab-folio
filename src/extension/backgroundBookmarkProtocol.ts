import {
  ORIGINATING_PAGE_CONTEXT_UNAVAILABLE_CODES,
  type OriginatingPageContextUnavailableCode,
  type SaveOriginatingPageOperation
} from "../background/originatingPageContext";
import type { TabFolioStorageCapabilityView } from "../storage/tabFolioStorageCoordinator";
import type { SupportBundlePrepareResult } from "../diagnostics/supportDiagnostics";
import type {
  ApplyClassificationPreviewOperation,
  ApplyImportPreviewOperation,
  ImportCompatibilityOperation,
  MoveBookmarksOperation
} from "../background/bookmarkOperationDispatcher";
import type {
  BookmarkDeleteBatchIntent,
  BookmarkMutationIntent,
  CategoryFolderMutationIntent
} from "../bookmarks/canonicalTree";
import type { ProviderBookmarkSearchCommand } from "../provider/bookmarkSearchProvider";
import type { ProviderCredentialCommand, SaveProviderConfigurationCommand } from "../provider/providerConfiguration";
import type { SaveProviderWebSuggestionOperation } from "../bookmarks/providerWebSuggestionIntent";
import {
  hasControlCharacters,
  hasExactKeys,
  hasRequiredAndOnlyKeys,
  isEnvelopeIdentifier,
  isRecord
} from "./runtimeWireDecoding";

export const BACKGROUND_BOOKMARK_PORT_NAME = "tabfolio:background-bookmark-port";
export const BACKGROUND_BOOKMARK_CHANNEL = "tabfolio:background-bookmarks";
export const BACKGROUND_BOOKMARK_PROTOCOL_MAJOR = 2;
export const BACKGROUND_BOOKMARK_PROTOCOL_LIMITS = Object.freeze({
  nativeIdCharacters: 256,
  titleCharacters: 512,
  urlBytes: 8 * 1_024,
  pathSegments: 32,
  pathSegmentCharacters: 128,
  pathBytes: 2 * 1_024,
  searchQueryCharacters: 512,
  visibleRows: 100,
  orderedItems: 1_000,
  serializedCommandBytes: 2 * 1_024 * 1_024
});

export type BackgroundBookmarkBoundaryFailureCode =
  | "forbidden-caller"
  | "protocol-incompatible"
  | "invalid-envelope"
  | "invalid-input"
  | "limit-exceeded"
  | "snapshot-limit-exceeded"
  | OriginatingPageContextUnavailableCode
  | "request-replayed"
  | "unknown-operation";

export type BackgroundBookmarkBoundaryFailure = Readonly<{
  ok: false;
  code: BackgroundBookmarkBoundaryFailureCode;
}>;

export type BackgroundBookmarkDecodeResult<T> =
  | Readonly<{ ok: true; value: T }>
  | BackgroundBookmarkBoundaryFailure;

export type BackgroundBookmarkHandshake = Readonly<{
  channel: typeof BACKGROUND_BOOKMARK_CHANNEL;
  protocolMajor: typeof BACKGROUND_BOOKMARK_PROTOCOL_MAJOR;
  clientBuild: string;
  sessionId: string;
}>;

export type BackgroundBookmarkHandshakeReady = Readonly<{
  kind: "handshake-ready";
  channel: typeof BACKGROUND_BOOKMARK_CHANNEL;
  protocolMajor: typeof BACKGROUND_BOOKMARK_PROTOCOL_MAJOR;
  clientBuild: string;
  sessionId: string;
}>;

export type BackgroundBookmarkInvalidation = Readonly<{
  kind: "snapshot-invalidated";
  channel: typeof BACKGROUND_BOOKMARK_CHANNEL;
  protocolMajor: typeof BACKGROUND_BOOKMARK_PROTOCOL_MAJOR;
  sessionId: string;
}>;

export type BackgroundBookmarkOriginatingPageContextInvalidation = Readonly<{
  kind: "originating-page-context-invalidated";
  channel: typeof BACKGROUND_BOOKMARK_CHANNEL;
  protocolMajor: typeof BACKGROUND_BOOKMARK_PROTOCOL_MAJOR;
  sessionId: string;
}>;

export type BackgroundBookmarkMoveDestination = Readonly<{
  type: "category-folder";
  folderId: string;
}>;

export type BackgroundBookmarkWireCommand =
  | Readonly<{ type: "read-snapshot" }>
  | Readonly<{ type: "read-originating-page-context" }>
  | Readonly<{ type: "read-storage-capabilities" }>
  | Readonly<{ type: "prepare-portable-bookmark-backup" }>
  | Readonly<{ type: "prepare-support-bundle" }>
  | Readonly<{ type: "read-provider-configuration" }>
  | (Readonly<{ type: "save-provider-configuration" }> & SaveProviderConfigurationCommand)
  | Readonly<{ type: "mark-provider-reviewed" }>
  | Readonly<{ type: "request-provider-permission" }>
  | Readonly<{ type: "set-provider-enabled"; enabled: boolean }>
  | (Readonly<{ type: "search-provider-bookmarks" }> & Omit<ProviderBookmarkSearchCommand, "type" | "signal">)
  | Readonly<{
      type: "move-bookmark";
      bookmarkId: string;
      destination: BackgroundBookmarkMoveDestination;
    }>
  | CategoryFolderMutationIntent
  | Extract<BookmarkMutationIntent, { type: "reorder-bookmark" }>
  | BookmarkDeleteBatchIntent
  | MoveBookmarksOperation
  | ApplyClassificationPreviewOperation
  | ApplyImportPreviewOperation
  | ImportCompatibilityOperation
  | SaveProviderWebSuggestionOperation
  | SaveOriginatingPageOperation;

export type BackgroundBookmarkWireRequest = Readonly<{
  channel: typeof BACKGROUND_BOOKMARK_CHANNEL;
  protocolMajor: typeof BACKGROUND_BOOKMARK_PROTOCOL_MAJOR;
  clientBuild: string;
  sessionId: string;
  requestId: string;
  operation: BackgroundBookmarkWireCommand["type"];
  input: unknown;
}>;

export type BackgroundBookmarkDecodedRequest = Readonly<{
  requestId: string;
  command: BackgroundBookmarkWireCommand;
}>;

export type BackgroundBookmarkRequestDecoder = Readonly<{
  decode(input: unknown): BackgroundBookmarkDecodeResult<BackgroundBookmarkDecodedRequest>;
}>;

export type BackgroundBookmarkWireResponse<T> = Readonly<{
  kind: "response";
  channel: typeof BACKGROUND_BOOKMARK_CHANNEL;
  protocolMajor: typeof BACKGROUND_BOOKMARK_PROTOCOL_MAJOR;
  sessionId: string;
  requestId: string;
  result: BackgroundBookmarkDecodeResult<T>;
}>;

const BOUNDARY_FAILURE_CODES: ReadonlySet<BackgroundBookmarkBoundaryFailureCode> = new Set([
  "forbidden-caller",
  "protocol-incompatible",
  "invalid-envelope",
  "invalid-input",
  "limit-exceeded",
  "snapshot-limit-exceeded",
  ...ORIGINATING_PAGE_CONTEXT_UNAVAILABLE_CODES,
  "request-replayed",
  "unknown-operation"
]);

export function decodeBackgroundBookmarkHandshake(
  input: unknown
): BackgroundBookmarkDecodeResult<BackgroundBookmarkHandshake> {
  if (!hasExactKeys(input, ["channel", "protocolMajor", "clientBuild", "sessionId"])) {
    return failure("invalid-envelope");
  }
  if (
    input.channel !== BACKGROUND_BOOKMARK_CHANNEL
    || typeof input.protocolMajor !== "number"
    || typeof input.clientBuild !== "string"
    || typeof input.sessionId !== "string"
    || !isEnvelopeIdentifier(input.clientBuild)
    || !isEnvelopeIdentifier(input.sessionId)
  ) {
    return failure("invalid-envelope");
  }
  if (input.protocolMajor !== BACKGROUND_BOOKMARK_PROTOCOL_MAJOR) {
    return failure("protocol-incompatible");
  }
  return {
    ok: true,
    value: {
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: input.clientBuild,
      sessionId: input.sessionId
    }
  };
}

export function createBackgroundBookmarkHandshakeReady(
  handshake: BackgroundBookmarkHandshake
): BackgroundBookmarkHandshakeReady {
  return {
    kind: "handshake-ready",
    channel: BACKGROUND_BOOKMARK_CHANNEL,
    protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
    clientBuild: handshake.clientBuild,
    sessionId: handshake.sessionId
  };
}

export function isBackgroundBookmarkHandshakeReady(
  input: unknown
): input is BackgroundBookmarkHandshakeReady {
  return hasExactKeys(input, [
    "kind",
    "channel",
    "protocolMajor",
    "clientBuild",
    "sessionId"
  ])
    && input.kind === "handshake-ready"
    && input.channel === BACKGROUND_BOOKMARK_CHANNEL
    && input.protocolMajor === BACKGROUND_BOOKMARK_PROTOCOL_MAJOR
    && typeof input.clientBuild === "string"
    && typeof input.sessionId === "string"
    && isEnvelopeIdentifier(input.clientBuild)
    && isEnvelopeIdentifier(input.sessionId);
}

export function createBackgroundBookmarkInvalidation(
  handshake: BackgroundBookmarkHandshake
): BackgroundBookmarkInvalidation {
  return {
    kind: "snapshot-invalidated",
    channel: BACKGROUND_BOOKMARK_CHANNEL,
    protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
    sessionId: handshake.sessionId
  };
}

export function createBackgroundBookmarkOriginatingPageContextInvalidation(
  handshake: BackgroundBookmarkHandshake
): BackgroundBookmarkOriginatingPageContextInvalidation {
  return {
    kind: "originating-page-context-invalidated",
    channel: BACKGROUND_BOOKMARK_CHANNEL,
    protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
    sessionId: handshake.sessionId
  };
}

export function isBackgroundBookmarkInvalidation(
  input: unknown
): input is BackgroundBookmarkInvalidation {
  return hasExactKeys(input, ["kind", "channel", "protocolMajor", "sessionId"])
    && input.kind === "snapshot-invalidated"
    && input.channel === BACKGROUND_BOOKMARK_CHANNEL
    && input.protocolMajor === BACKGROUND_BOOKMARK_PROTOCOL_MAJOR
    && typeof input.sessionId === "string"
    && isEnvelopeIdentifier(input.sessionId);
}

export function isBackgroundBookmarkOriginatingPageContextInvalidation(
  input: unknown
): input is BackgroundBookmarkOriginatingPageContextInvalidation {
  return hasExactKeys(input, ["kind", "channel", "protocolMajor", "sessionId"])
    && input.kind === "originating-page-context-invalidated"
    && input.channel === BACKGROUND_BOOKMARK_CHANNEL
    && input.protocolMajor === BACKGROUND_BOOKMARK_PROTOCOL_MAJOR
    && typeof input.sessionId === "string"
    && isEnvelopeIdentifier(input.sessionId);
}
export function createBackgroundBookmarkWireResponse<T>(
  handshake: BackgroundBookmarkHandshake,
  requestId: string,
  result: BackgroundBookmarkDecodeResult<T>
): BackgroundBookmarkWireResponse<T> {
  return {
    kind: "response",
    channel: BACKGROUND_BOOKMARK_CHANNEL,
    protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
    sessionId: handshake.sessionId,
    requestId,
    result
  };
}

export function isBackgroundBookmarkWireResponse(
  input: unknown
): input is BackgroundBookmarkWireResponse<unknown> {
  return hasExactKeys(input, [
    "kind",
    "channel",
    "protocolMajor",
    "sessionId",
    "requestId",
    "result"
  ])
    && input.kind === "response"
    && input.channel === BACKGROUND_BOOKMARK_CHANNEL
    && input.protocolMajor === BACKGROUND_BOOKMARK_PROTOCOL_MAJOR
    && typeof input.sessionId === "string"
    && typeof input.requestId === "string"
    && isEnvelopeIdentifier(input.sessionId)
    && isEnvelopeIdentifier(input.requestId)
    && isDecodeResult(input.result);
}

export function createBackgroundBookmarkRequestDecoder(
  handshake: BackgroundBookmarkHandshake
): BackgroundBookmarkRequestDecoder {
  const seenRequestIds = new Set<string>();

  return {
    decode(input) {
      const serializedBytes = serializedCommandByteLength(input);
      if (serializedBytes === undefined) return failure("invalid-envelope");
      if (serializedBytes > BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.serializedCommandBytes) {
        return failure("limit-exceeded");
      }

      const envelope = decodeRequestEnvelope(input, handshake);
      if (!envelope.ok) return envelope;
      if (seenRequestIds.has(envelope.value.requestId)) {
        return failure("request-replayed");
      }
      seenRequestIds.add(envelope.value.requestId);

      const command = decodeCommand(envelope.value.operation, envelope.value.input);
      if (!command.ok) return command;

      return {
        ok: true,
        value: {
          requestId: envelope.value.requestId,
          command: command.value
        }
      };
    }
  };
}

export function decodeBackgroundBookmarkNativeId(
  input: unknown
): BackgroundBookmarkDecodeResult<string> {
  if (
    typeof input !== "string"
    || input.length === 0
    || hasControlCharacters(input)
  ) {
    return failure("invalid-input");
  }
  if (characterCount(input) > BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.nativeIdCharacters) {
    return failure("limit-exceeded");
  }
  return { ok: true, value: input };
}

export function decodeBackgroundBookmarkTitle(
  input: unknown
): BackgroundBookmarkDecodeResult<string> {
  if (typeof input !== "string" || hasControlCharacters(input)) {
    return failure("invalid-input");
  }
  if (characterCount(input) > BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.titleCharacters) {
    return failure("limit-exceeded");
  }
  return { ok: true, value: input };
}

export function decodeBackgroundBookmarkUrl(
  input: unknown
): BackgroundBookmarkDecodeResult<string> {
  if (typeof input !== "string" || input.length === 0 || hasControlCharacters(input)) {
    return failure("invalid-input");
  }
  if (new TextEncoder().encode(input).byteLength > BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.urlBytes) {
    return failure("limit-exceeded");
  }
  try {
    const url = new URL(input);
    if (
      (url.protocol !== "http:" && url.protocol !== "https:")
      || url.username.length > 0
      || url.password.length > 0
    ) {
      return failure("invalid-input");
    }
  } catch {
    return failure("invalid-input");
  }
  return { ok: true, value: input };
}

export function decodeBackgroundBookmarkPath(
  input: unknown
): BackgroundBookmarkDecodeResult<readonly string[]> {
  if (!Array.isArray(input)) return failure("invalid-input");
  if (input.length > BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.pathSegments) {
    return failure("limit-exceeded");
  }
  let totalBytes = 0;
  for (const segment of input) {
    if (
      typeof segment !== "string"
      || segment.length === 0
      || hasControlCharacters(segment)
    ) {
      return failure("invalid-input");
    }
    const segmentCharacters = characterCount(segment);
    if (segmentCharacters > BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.pathSegmentCharacters) {
      return failure("limit-exceeded");
    }
    totalBytes += new TextEncoder().encode(segment).byteLength;
  }
  if (totalBytes > BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.pathBytes) {
    return failure("limit-exceeded");
  }
  return { ok: true, value: [...input] };
}

export function decodeBackgroundBookmarkOrderedNativeIds(
  input: unknown
): BackgroundBookmarkDecodeResult<readonly string[]> {
  if (!Array.isArray(input)) return failure("invalid-input");
  if (input.length > BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.orderedItems) {
    return failure("limit-exceeded");
  }
  const decoded: string[] = [];
  const identities = new Set<string>();
  for (const item of input) {
    const nativeId = decodeBackgroundBookmarkNativeId(item);
    if (!nativeId.ok) return nativeId;
    if (identities.has(nativeId.value)) return failure("invalid-input");
    identities.add(nativeId.value);
    decoded.push(nativeId.value);
  }
  return { ok: true, value: decoded };
}

function decodeRequestEnvelope(
  input: unknown,
  handshake: BackgroundBookmarkHandshake
): BackgroundBookmarkDecodeResult<Readonly<{
  requestId: string;
  operation: string;
  input: unknown;
}>> {
  if (!hasExactKeys(input, [
    "channel",
    "protocolMajor",
    "clientBuild",
    "sessionId",
    "requestId",
    "operation",
    "input"
  ])) {
    return failure("invalid-envelope");
  }
  if (typeof input.protocolMajor !== "number") return failure("invalid-envelope");
  if (input.protocolMajor !== BACKGROUND_BOOKMARK_PROTOCOL_MAJOR) {
    return failure("protocol-incompatible");
  }
  if (
    input.channel !== BACKGROUND_BOOKMARK_CHANNEL
    || input.protocolMajor !== handshake.protocolMajor
    || input.clientBuild !== handshake.clientBuild
    || input.sessionId !== handshake.sessionId
    || typeof input.requestId !== "string"
    || typeof input.operation !== "string"
    || !isEnvelopeIdentifier(input.requestId)
    || !isEnvelopeIdentifier(input.operation)
  ) {
    return failure("invalid-envelope");
  }
  return {
    ok: true,
    value: {
      requestId: input.requestId,
      operation: input.operation,
      input: input.input
    }
  };
}

function decodeCommand(
  operation: string,
  input: unknown
): BackgroundBookmarkDecodeResult<BackgroundBookmarkWireCommand> {
  if (operation === "read-snapshot") {
    if (!hasExactKeys(input, [])) return failure("invalid-input");
    return { ok: true, value: { type: "read-snapshot" } };
  }
  if (operation === "read-originating-page-context") {
    if (!hasExactKeys(input, [])) return failure("invalid-input");
    return { ok: true, value: { type: "read-originating-page-context" } };
  }
  if (operation === "read-storage-capabilities") {
    if (!hasExactKeys(input, [])) return failure("invalid-input");
    return { ok: true, value: { type: "read-storage-capabilities" } };
  }
  if (operation === "prepare-portable-bookmark-backup") {
    if (!hasExactKeys(input, [])) return failure("invalid-input");
    return { ok: true, value: { type: "prepare-portable-bookmark-backup" } };
  }
  if (operation === "prepare-support-bundle") {
    if (!hasExactKeys(input, [])) return failure("invalid-input");
    return { ok: true, value: { type: "prepare-support-bundle" } };
  }
  if (operation === "read-provider-configuration") {
    if (!hasExactKeys(input, [])) return failure("invalid-input");
    return { ok: true, value: { type: "read-provider-configuration" } };
  }
  if (operation === "save-provider-configuration") return decodeSaveProviderConfigurationCommand(input);
  if (operation === "mark-provider-reviewed") {
    if (!hasExactKeys(input, [])) return failure("invalid-input");
    return { ok: true, value: { type: "mark-provider-reviewed" } };
  }
  if (operation === "request-provider-permission") {
    if (!hasExactKeys(input, [])) return failure("invalid-input");
    return { ok: true, value: { type: "request-provider-permission" } };
  }
  if (operation === "set-provider-enabled") {
    if (!hasExactKeys(input, ["enabled"]) || typeof input.enabled !== "boolean") return failure("invalid-input");
    return { ok: true, value: { type: "set-provider-enabled", enabled: input.enabled } };
  }
  if (operation === "search-provider-bookmarks") return decodeProviderBookmarkSearchCommand(input);
  if (operation === "move-bookmark") return decodeMoveBookmarkCommand(input);
  if (operation === "create-category-folder") return decodeCreateCategoryFolderCommand(input);
  if (operation === "rename-category-folder") return decodeRenameCategoryFolderCommand(input);
  if (operation === "reorder-category-folder") return decodeReorderCategoryFolderCommand(input);
  if (operation === "delete-category-folder") return decodeDeleteCategoryFolderCommand(input);
  if (operation === "reorder-bookmark") return decodeReorderBookmarkCommand(input);
  if (operation === "delete-bookmarks") return decodeDeleteBookmarksCommand(input);
  if (operation === "move-bookmarks") return decodeMoveBookmarksCommand(input);
  if (operation === "apply-classification-preview") return decodeApplyClassificationPreviewCommand(input);
  if (operation === "apply-import-preview") return decodeApplyImportPreviewCommand(input);
  if (operation === "apply-import-preview-compatibility") return decodeApplyImportPreviewCompatibilityCommand(input);
  if (operation === "save-web-suggestion") return decodeSaveProviderWebSuggestionCommand(input);
  if (operation === "save-originating-page") return decodeSaveOriginatingPageCommand(input);
  return failure("unknown-operation");
}

function decodeProviderBookmarkSearchCommand(
  input: unknown
): BackgroundBookmarkDecodeResult<Extract<BackgroundBookmarkWireCommand, { type: "search-provider-bookmarks" }>> {
  if (!hasRequiredAndOnlyKeys(input, ["query"], ["previousQuery", "candidateBookmarkIds", "offset", "limit"])) return failure("invalid-input");
  if (typeof input.query !== "string" || hasControlCharacters(input.query)) return failure("invalid-input");
  const query = input.query.trim().replace(/\s+/g, " ");
  if (!query) return failure("invalid-input");
  if (characterCount(query) > BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.searchQueryCharacters) return failure("limit-exceeded");
  const previousQuery = decodeOptionalSearchQuery(input.previousQuery);
  if (previousQuery === undefined && input.previousQuery !== undefined) return failure("invalid-input");
  const candidateBookmarkIds = decodeOptionalSearchCandidateIds(input.candidateBookmarkIds);
  if (candidateBookmarkIds === undefined && input.candidateBookmarkIds !== undefined) return failure("invalid-input");
  const offset = decodeOptionalWindowInteger(input.offset, 0, Number.MAX_SAFE_INTEGER);
  if (offset === undefined) return failure("invalid-input");
  const limit = decodeOptionalWindowInteger(input.limit, 1, BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.visibleRows);
  if (limit === undefined) return failure("invalid-input");
  return {
    ok: true,
    value: {
      type: "search-provider-bookmarks",
      query,
      ...(previousQuery === undefined ? {} : { previousQuery }),
      ...(candidateBookmarkIds === undefined ? {} : { candidateBookmarkIds }),
      ...(input.offset === undefined ? {} : { offset }),
      ...(input.limit === undefined ? {} : { limit })
    }
  };
}

function decodeOptionalSearchQuery(input: unknown): string | undefined {
  if (input === undefined) return undefined;
  if (typeof input !== "string" || hasControlCharacters(input)) return undefined;
  const query = input.trim().replace(/\s+/g, " ");
  if (!query) return undefined;
  return characterCount(query) > BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.searchQueryCharacters ? undefined : query;
}

function decodeOptionalSearchCandidateIds(input: unknown): readonly string[] | undefined {
  if (input === undefined) return undefined;
  if (!Array.isArray(input) || input.length > 5) return undefined;
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const value of input) {
    const id = decodeBackgroundBookmarkNativeId(value);
    if (!id.ok || seen.has(id.value)) return undefined;
    ids.push(id.value);
    seen.add(id.value);
  }
  return ids;
}

function decodeOptionalWindowInteger(input: unknown, min: number, max: number): number | undefined {
  if (input === undefined) return min;
  if (!Number.isInteger(input) || Number(input) < min || Number(input) > max) return undefined;
  return Number(input);
}

function decodeSaveProviderConfigurationCommand(
  input: unknown
): BackgroundBookmarkDecodeResult<Extract<BackgroundBookmarkWireCommand, { type: "save-provider-configuration" }>> {
  if (!hasExactKeys(input, ["endpointBase", "model", "credential"])) return failure("invalid-input");
  if (!isBoundedProviderText(input.endpointBase, BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.urlBytes)) {
    return failure("invalid-input");
  }
  if (!isBoundedProviderText(input.model, 128)) return failure("invalid-input");
  const credential = decodeProviderCredentialCommand(input.credential);
  if (credential === undefined) return failure("invalid-input");
  return {
    ok: true,
    value: {
      type: "save-provider-configuration",
      endpointBase: input.endpointBase,
      model: input.model,
      credential
    }
  };
}

function decodeProviderCredentialCommand(input: unknown): ProviderCredentialCommand | undefined {
  if (!isRecord(input) || typeof input.type !== "string") return undefined;
  if (input.type === "unchanged" || input.type === "clear") {
    return hasExactKeys(input, ["type"]) ? { type: input.type } : undefined;
  }
  if (input.type === "replace") {
    return hasExactKeys(input, ["type", "credential"])
      && isBoundedProviderText(input.credential, 4096)
      ? { type: "replace", credential: input.credential }
      : undefined;
  }
  return undefined;
}

function isBoundedProviderText(input: unknown, maxCharacters: number): input is string {
  return typeof input === "string"
    && input.length > 0
    && input.length <= maxCharacters
    && !hasControlCharacters(input);
}

function decodeMoveBookmarkCommand(
  input: unknown
): BackgroundBookmarkDecodeResult<Extract<BackgroundBookmarkWireCommand, { type: "move-bookmark" }>> {
  if (!hasExactKeys(input, ["bookmarkId", "destination"])) {
    return failure("invalid-input");
  }
  const bookmarkId = decodeBackgroundBookmarkNativeId(input.bookmarkId);
  if (!bookmarkId.ok) return bookmarkId;
  const destination = decodeMoveDestination(input.destination);
  if (!destination.ok) return destination;
  return {
    ok: true,
    value: {
      type: "move-bookmark",
      bookmarkId: bookmarkId.value,
      destination: destination.value
    }
  };
}

function decodeCreateCategoryFolderCommand(
  input: unknown
): BackgroundBookmarkDecodeResult<Extract<BackgroundBookmarkWireCommand, { type: "create-category-folder" }>> {
  if (!hasExactKeys(input, ["title"])) return failure("invalid-input");
  const title = decodeNonEmptyTitle(input.title);
  if (!title.ok) return title;
  return { ok: true, value: { type: "create-category-folder", title: title.value } };
}

function decodeRenameCategoryFolderCommand(
  input: unknown
): BackgroundBookmarkDecodeResult<Extract<BackgroundBookmarkWireCommand, { type: "rename-category-folder" }>> {
  if (!hasExactKeys(input, ["folderId", "title"])) return failure("invalid-input");
  const folderId = decodeBackgroundBookmarkNativeId(input.folderId);
  if (!folderId.ok) return folderId;
  const title = decodeNonEmptyTitle(input.title);
  if (!title.ok) return title;
  return { ok: true, value: { type: "rename-category-folder", folderId: folderId.value, title: title.value } };
}

function decodeReorderCategoryFolderCommand(
  input: unknown
): BackgroundBookmarkDecodeResult<Extract<BackgroundBookmarkWireCommand, { type: "reorder-category-folder" }>> {
  if (!hasExactKeys(input, ["sourceFolderId", "targetFolderId", "placement"])) return failure("invalid-input");
  const sourceFolderId = decodeBackgroundBookmarkNativeId(input.sourceFolderId);
  if (!sourceFolderId.ok) return sourceFolderId;
  const targetFolderId = decodeBackgroundBookmarkNativeId(input.targetFolderId);
  if (!targetFolderId.ok) return targetFolderId;
  if (input.placement !== "before" && input.placement !== "after") return failure("invalid-input");
  return {
    ok: true,
    value: {
      type: "reorder-category-folder",
      sourceFolderId: sourceFolderId.value,
      targetFolderId: targetFolderId.value,
      placement: input.placement
    }
  };
}

function decodeDeleteCategoryFolderCommand(
  input: unknown
): BackgroundBookmarkDecodeResult<Extract<BackgroundBookmarkWireCommand, { type: "delete-category-folder" }>> {
  if (!hasExactKeys(input, ["folderId"])) return failure("invalid-input");
  const folderId = decodeBackgroundBookmarkNativeId(input.folderId);
  if (!folderId.ok) return folderId;
  return { ok: true, value: { type: "delete-category-folder", folderId: folderId.value } };
}

function decodeReorderBookmarkCommand(
  input: unknown
): BackgroundBookmarkDecodeResult<Extract<BackgroundBookmarkWireCommand, { type: "reorder-bookmark" }>> {
  if (!hasExactKeys(input, ["sourceBookmarkId", "targetBookmarkId", "placement", "scope"])) return failure("invalid-input");
  const sourceBookmarkId = decodeBackgroundBookmarkNativeId(input.sourceBookmarkId);
  if (!sourceBookmarkId.ok) return sourceBookmarkId;
  const targetBookmarkId = decodeBackgroundBookmarkNativeId(input.targetBookmarkId);
  if (!targetBookmarkId.ok) return targetBookmarkId;
  if (input.placement !== "before" && input.placement !== "after") return failure("invalid-input");
  const scope = decodeBookmarkReorderScope(input.scope);
  if (!scope.ok) return scope;
  return {
    ok: true,
    value: {
      type: "reorder-bookmark",
      sourceBookmarkId: sourceBookmarkId.value,
      targetBookmarkId: targetBookmarkId.value,
      placement: input.placement,
      scope: scope.value
    }
  };
}

function decodeDeleteBookmarksCommand(
  input: unknown
): BackgroundBookmarkDecodeResult<BookmarkDeleteBatchIntent> {
  if (!hasExactKeys(input, ["bookmarkIds"])) return failure("invalid-input");
  const bookmarkIds = decodeNativeIdBatch(input.bookmarkIds);
  if (!bookmarkIds.ok) return bookmarkIds;
  return { ok: true, value: { type: "delete-bookmarks", bookmarkIds: bookmarkIds.value } };
}

function decodeMoveBookmarksCommand(
  input: unknown
): BackgroundBookmarkDecodeResult<MoveBookmarksOperation> {
  if (!hasExactKeys(input, ["items"]) || !Array.isArray(input.items)) return failure("invalid-input");
  if (input.items.length === 0) return failure("invalid-input");
  if (input.items.length > BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.orderedItems) return failure("limit-exceeded");
  const items: MoveBookmarksOperation["items"][number][] = [];
  for (const item of input.items) {
    if (!hasExactKeys(item, ["bookmarkId", "destination"])) return failure("invalid-input");
    const bookmarkId = decodeBackgroundBookmarkNativeId(item.bookmarkId);
    if (!bookmarkId.ok) return bookmarkId;
    const destination = decodeMoveDestination(item.destination);
    if (!destination.ok) return destination;
    items.push({ bookmarkId: bookmarkId.value, destination: destination.value });
  }
  return { ok: true, value: { type: "move-bookmarks", items } };
}

function decodeApplyClassificationPreviewCommand(
  input: unknown
): BackgroundBookmarkDecodeResult<ApplyClassificationPreviewOperation> {
  if (!hasExactKeys(input, ["items"]) || !Array.isArray(input.items)) return failure("invalid-input");
  if (input.items.length === 0) return failure("invalid-input");
  if (input.items.length > BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.orderedItems) return failure("limit-exceeded");
  const items: ApplyClassificationPreviewOperation["items"][number][] = [];
  for (const item of input.items) {
    if (!hasExactKeys(item, ["bookmarkId", "destination"])) return failure("invalid-input");
    const bookmarkId = decodeBackgroundBookmarkNativeId(item.bookmarkId);
    if (!bookmarkId.ok) return bookmarkId;
    const destination = decodeImportPreviewDestination(item.destination);
    if (!destination.ok) return destination;
    items.push({ bookmarkId: bookmarkId.value, destination: destination.value });
  }
  return { ok: true, value: { type: "apply-classification-preview", items } };
}

function decodeApplyImportPreviewCompatibilityCommand(
  input: unknown
): BackgroundBookmarkDecodeResult<ImportCompatibilityOperation> {
  if (!hasExactKeys(input, ["items"]) || !Array.isArray(input.items)) return failure("invalid-input");
  if (input.items.length === 0) return failure("invalid-input");
  if (input.items.length > BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.orderedItems) return failure("limit-exceeded");
  const items: ImportCompatibilityOperation["items"][number][] = [];
  for (const item of input.items) {
    if (!hasRequiredAndOnlyKeys(item, ["title", "url", "destination"], ["previewId"])) return failure("invalid-input");
    if (item.previewId !== undefined && (typeof item.previewId !== "string" || hasControlCharacters(item.previewId))) {
      return failure("invalid-input");
    }
    const title = decodeNonEmptyTitle(item.title);
    if (!title.ok) return title;
    const url = decodeBackgroundBookmarkUrl(item.url);
    if (!url.ok) return url;
    const destination = decodeImportPreviewDestination(item.destination);
    if (!destination.ok) return destination;
    items.push({
      ...(item.previewId === undefined ? {} : { previewId: item.previewId }),
      title: title.value,
      url: url.value,
      destination: destination.value
    });
  }
  return { ok: true, value: { type: "apply-import-preview-compatibility", items } };
}

function decodeBookmarkReorderScope(
  input: unknown
): BackgroundBookmarkDecodeResult<Extract<BookmarkMutationIntent, { type: "reorder-bookmark" }>["scope"]> {
  if (hasExactKeys(input, ["type"]) && input.type === "all-bookmarks") {
    return { ok: true, value: { type: "all-bookmarks" } };
  }
  return decodeMoveDestination(input);
}

function decodeNativeIdBatch(input: unknown): BackgroundBookmarkDecodeResult<readonly string[]> {
  if (!Array.isArray(input)) return failure("invalid-input");
  if (input.length === 0) return failure("invalid-input");
  if (input.length > BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.orderedItems) return failure("limit-exceeded");
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const value of input) {
    const id = decodeBackgroundBookmarkNativeId(value);
    if (!id.ok) return id;
    if (seen.has(id.value)) return failure("invalid-input");
    seen.add(id.value);
    ids.push(id.value);
  }
  return { ok: true, value: ids };
}

function decodeNonEmptyTitle(input: unknown): BackgroundBookmarkDecodeResult<string> {
  const title = decodeBackgroundBookmarkTitle(input);
  if (!title.ok) return title;
  const normalized = title.value.trim().replace(/\s+/g, " ");
  return normalized ? { ok: true, value: normalized } : failure("invalid-input");
}
function decodeApplyImportPreviewCommand(
  input: unknown
): BackgroundBookmarkDecodeResult<ApplyImportPreviewOperation> {
  if (!hasExactKeys(input, ["items"])) return failure("invalid-input");
  if (!Array.isArray(input.items)) return failure("invalid-input");
  if (input.items.length === 0) return failure("invalid-input");
  if (input.items.length > BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.orderedItems) {
    return failure("limit-exceeded");
  }

  const items: Array<ApplyImportPreviewOperation["items"][number]> = [];
  for (const item of input.items) {
    if (!hasExactKeys(item, ["previewId", "title", "url", "destination"])) {
      return failure("invalid-input");
    }
    if (typeof item.previewId !== "string" || !isEnvelopeIdentifier(item.previewId)) {
      return failure("invalid-input");
    }
    const title = decodeBackgroundBookmarkTitle(item.title);
    if (!title.ok) return title;
    const normalizedTitle = title.value.trim().replace(/\s+/g, " ");
    if (!normalizedTitle) return failure("invalid-input");
    const url = decodeBackgroundBookmarkUrl(item.url);
    if (!url.ok) return url;
    const destination = decodeImportPreviewDestination(item.destination);
    if (!destination.ok) return destination;
    items.push({
      previewId: item.previewId,
      title: normalizedTitle,
      url: url.value,
      destination: destination.value
    });
  }

  return { ok: true, value: { type: "apply-import-preview", items } };
}
function decodeSaveOriginatingPageCommand(
  input: unknown
): BackgroundBookmarkDecodeResult<SaveOriginatingPageOperation> {
  if (!hasExactKeys(input, ["contextId", "destination"])) {
    return failure("invalid-input");
  }
  if (typeof input.contextId !== "string" || !isEnvelopeIdentifier(input.contextId)) {
    return failure("invalid-input");
  }
  const destination = decodeMoveDestination(input.destination);
  if (!destination.ok) return destination;
  return {
    ok: true,
    value: {
      type: "save-originating-page",
      contextId: input.contextId,
      destination: destination.value
    }
  };
}

function decodeSaveProviderWebSuggestionCommand(
  input: unknown
): BackgroundBookmarkDecodeResult<SaveProviderWebSuggestionOperation> {
  if (!hasExactKeys(input, ["title", "url", "destination"])) {
    return failure("invalid-input");
  }
  const title = decodeBackgroundBookmarkTitle(input.title);
  if (!title.ok) return title;
  const normalizedTitle = title.value.trim().replace(/\s+/g, " ");
  if (!normalizedTitle) return failure("invalid-input");
  const url = decodeBackgroundBookmarkUrl(input.url);
  if (!url.ok) return url;
  const destination = decodeMoveDestination(input.destination);
  if (!destination.ok) return destination;
  return {
    ok: true,
    value: {
      type: "save-web-suggestion",
      title: normalizedTitle,
      url: url.value,
      destination: destination.value
    }
  };
}
function decodeImportPreviewDestination(
  input: unknown
): BackgroundBookmarkDecodeResult<ApplyImportPreviewOperation["items"][number]["destination"]> {
  if (hasExactKeys(input, ["type"]) && input.type === "uncategorized") {
    return { ok: true, value: { type: "uncategorized" } };
  }
  return decodeMoveDestination(input);
}
function decodeMoveDestination(
  input: unknown
): BackgroundBookmarkDecodeResult<BackgroundBookmarkMoveDestination> {
  if (!hasExactKeys(input, ["type", "folderId"]) || input.type !== "category-folder") {
    return failure("invalid-input");
  }
  const folderId = decodeBackgroundBookmarkNativeId(input.folderId);
  if (!folderId.ok) return folderId;
  return {
    ok: true,
    value: { type: "category-folder", folderId: folderId.value }
  };
}

function serializedCommandByteLength(input: unknown): number | undefined {
  try {
    const serialized = JSON.stringify(input);
    if (serialized === undefined) return undefined;
    return new TextEncoder().encode(serialized).byteLength;
  } catch {
    return undefined;
  }
}

function characterCount(value: string): number {
  return Array.from(value).length;
}

function isDecodeResult(input: unknown): input is BackgroundBookmarkDecodeResult<unknown> {
  if (hasExactKeys(input, ["ok", "value"])) return input.ok === true;
  return hasExactKeys(input, ["ok", "code"])
    && input.ok === false
    && typeof input.code === "string"
    && BOUNDARY_FAILURE_CODES.has(input.code as BackgroundBookmarkBoundaryFailureCode);
}

function failure(code: BackgroundBookmarkBoundaryFailureCode): BackgroundBookmarkBoundaryFailure {
  return { ok: false, code };
}
