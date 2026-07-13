import type { PlatformTreeProjection } from "../bookmarks/categoryHomeLocator";
import type {
  BackgroundBookmarkOperation,
  BookmarkOperationDispatcher,
  SnapshotReadResult,
  WriteThroughOutcome
} from "../background/bookmarkOperationDispatcher";
import {
  BACKGROUND_BOOKMARK_CHANNEL,
  BACKGROUND_BOOKMARK_PORT_NAME,
  BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
  isBackgroundBookmarkHandshakeReady,
  isBackgroundBookmarkInvalidation,
  isBackgroundBookmarkWireResponse
} from "./backgroundBookmarkProtocol";
import { RuntimeOperationFailure, RuntimePortFailure } from "./runtimeMessaging";
import {
  hasExactKeys,
  hasRequiredAndOnlyKeys,
  isEnvelopeIdentifier,
  isRecord
} from "./runtimeWireDecoding";

export type BackgroundBookmarkPort = Readonly<{
  read(): Promise<PlatformTreeProjection>;
  execute(operation: BackgroundBookmarkOperation): Promise<WriteThroughOutcome>;
  subscribeInvalidation(listener: () => void): () => void;
  subscribeDisconnect(listener: (failure: RuntimePortFailure) => void): () => void;
  dispose(): void;
}>;

export type BackgroundBookmarkInvalidationSource = Readonly<{
  subscribe(listener: () => void): () => void;
}>;

export type BackgroundBookmarkDisconnectSource = Readonly<{
  subscribe(listener: (failure: RuntimePortFailure) => void): () => void;
}>;

type InMemoryBackgroundBookmarkPortInput = Readonly<{
  dispatcher: Pick<BookmarkOperationDispatcher, "dispatch" | "readSnapshot">;
  invalidation?: BackgroundBookmarkInvalidationSource;
  disconnect?: BackgroundBookmarkDisconnectSource;
}>;

export function createInMemoryBackgroundBookmarkPort({
  dispatcher,
  invalidation,
  disconnect
}: InMemoryBackgroundBookmarkPortInput): BackgroundBookmarkPort {
  const invalidationListeners = new Set<() => void>();
  const disconnectListeners = new Set<(failure: RuntimePortFailure) => void>();
  let disconnectFailure: RuntimePortFailure | undefined;
  const disposedFailure = new RuntimePortFailure(
    "runtime-unavailable",
    "Background Bookmark Port is disposed"
  );
  let disposed = false;
  const unsubscribeInvalidationSource = invalidation?.subscribe(() => {
    if (disposed) return;
    [...invalidationListeners].forEach((listener) => listener());
  }) ?? (() => undefined);
  const unsubscribeDisconnectSource = disconnect?.subscribe((failure) => {
    if (disposed || disconnectFailure) return;
    disconnectFailure = failure;
    [...disconnectListeners].forEach((listener) => listener(failure));
  }) ?? (() => undefined);

  const requireConnected = () => {
    if (disposed) throw disposedFailure;
    if (disconnectFailure) throw disconnectFailure;
  };

  return {
    async read(): Promise<PlatformTreeProjection> {
      requireConnected();
      const result = await dispatcher.readSnapshot();
      if (result.status === "available") return result.snapshot;
      throw new RuntimeOperationFailure("native-read-failed");
    },
    async execute(operation: BackgroundBookmarkOperation): Promise<WriteThroughOutcome> {
      requireConnected();
      return dispatcher.dispatch(operation);
    },
    subscribeInvalidation(listener: () => void): () => void {
      invalidationListeners.add(listener);
      return () => invalidationListeners.delete(listener);
    },
    subscribeDisconnect(listener: (failure: RuntimePortFailure) => void): () => void {
      if (disconnectFailure) {
        listener(disconnectFailure);
        return () => undefined;
      }
      disconnectListeners.add(listener);
      return () => disconnectListeners.delete(listener);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      unsubscribeInvalidationSource();
      unsubscribeDisconnectSource();
      invalidationListeners.clear();
      disconnectListeners.clear();
    }
  };
}

export type ChromiumBackgroundBookmarkRuntimeEvent<TArgs extends unknown[]> = Readonly<{
  addListener(listener: (...args: TArgs) => void): void;
  removeListener(listener: (...args: TArgs) => void): void;
}>;

export type ChromiumBackgroundBookmarkRuntimePort = Readonly<{
  onMessage: ChromiumBackgroundBookmarkRuntimeEvent<[unknown]>;
  onDisconnect: ChromiumBackgroundBookmarkRuntimeEvent<[]>;
  postMessage(message: unknown): void;
  disconnect(): void;
}>;

export type ChromiumBackgroundBookmarkRuntime = Readonly<{
  connect(connectInfo: Readonly<{ name: string }>): ChromiumBackgroundBookmarkRuntimePort;
  readonly lastError?: Readonly<{ message?: string }>;
}>;

type ChromiumBackgroundBookmarkPortInput = Readonly<{
  runtime: ChromiumBackgroundBookmarkRuntime;
  clientBuild: string;
  nextSessionId?: () => string;
  nextRequestId?: () => string;
}>;

type ReadyWaiter = Readonly<{
  resolve(): void;
  reject(error: unknown): void;
}>;

type WireDecodeResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false }>;

type PendingRequest = Readonly<{
  accept(value: unknown): boolean;
  reject(error: unknown): void;
}>;

export function createChromiumBackgroundBookmarkPort({
  runtime,
  clientBuild,
  nextSessionId = randomId,
  nextRequestId = randomId
}: ChromiumBackgroundBookmarkPortInput): BackgroundBookmarkPort {
  const sessionId = nextSessionId();
  let runtimePort: ChromiumBackgroundBookmarkRuntimePort;
  try {
    runtimePort = runtime.connect({ name: BACKGROUND_BOOKMARK_PORT_NAME });
  } catch (error) {
    throw toRuntimePortFailure(error);
  }
  const readyWaiters = new Set<ReadyWaiter>();
  const pendingRequests = new Map<string, PendingRequest>();
  const issuedRequestIds = new Set<string>();
  const invalidationListeners = new Set<() => void>();
  const disconnectListeners = new Set<(failure: RuntimePortFailure) => void>();
  let ready = false;
  let disposed = false;
  let terminalFailure: RuntimePortFailure | undefined;
  let rawPortDisconnected = false;
  const disposedFailure = new RuntimePortFailure(
    "runtime-unavailable",
    "Background Bookmark Port is disposed"
  );
  let terminate: (failure: RuntimePortFailure, disconnectRuntime: boolean) => void;

  const onMessage = (message: unknown) => {
    if (!ready) {
      if (
        !isBackgroundBookmarkHandshakeReady(message)
        || message.clientBuild !== clientBuild
        || message.sessionId !== sessionId
      ) {
        const failure = isBoundaryFailure(message) && message.code === "protocol-incompatible"
          ? new RuntimePortFailure("protocol-incompatible")
          : new RuntimePortFailure("invalid-response", "Invalid handshake response");
        terminate(failure, true);
        return;
      }
      ready = true;
      [...readyWaiters].forEach((waiter) => waiter.resolve());
      readyWaiters.clear();
      return;
    }

    if (isBoundaryFailure(message)) {
      terminate(new RuntimePortFailure("invalid-response", message.code), true);
      return;
    }

    if (isBackgroundBookmarkInvalidation(message)) {
      if (message.sessionId !== sessionId) {
        terminate(new RuntimePortFailure("invalid-response", "Invalid invalidation session"), true);
        return;
      }
      [...invalidationListeners].forEach((listener) => listener());
      return;
    }

    if (!isBackgroundBookmarkWireResponse(message) || message.sessionId !== sessionId) {
      terminate(new RuntimePortFailure("invalid-response", "Invalid response envelope"), true);
      return;
    }
    const pending = pendingRequests.get(message.requestId);
    if (!pending) {
      terminate(new RuntimePortFailure(
        "invalid-response",
        "Response request id is not pending"
      ), true);
      return;
    }
    if (!message.result.ok) {
      pendingRequests.delete(message.requestId);
      pending.reject(new RuntimeOperationFailure(message.result.code));
      return;
    }
    if (pending.accept(message.result.value)) {
      pendingRequests.delete(message.requestId);
    } else {
      terminate(new RuntimePortFailure("invalid-response", "Invalid response payload"), true);
    }
  };

  const onDisconnect = () => {
    rawPortDisconnected = true;
    const diagnostic = runtime.lastError?.message;
    const code = diagnostic?.includes("Extension context invalidated")
      ? "extension-context-invalidated"
      : "port-disconnected";
    terminate(new RuntimePortFailure(code, diagnostic), false);
  };
  const disconnectRuntimePort = () => {
    if (rawPortDisconnected) return;
    rawPortDisconnected = true;
    try {
      runtimePort.disconnect();
    } catch {
      // The Port is already terminal or disposed.
    }
  };
  terminate = (failure, disconnectRuntime) => {
    if (disposed || terminalFailure) return;
    terminalFailure = failure;
    runtimePort.onMessage.removeListener(onMessage);
    runtimePort.onDisconnect.removeListener(onDisconnect);
    [...readyWaiters].forEach((waiter) => waiter.reject(failure));
    readyWaiters.clear();
    [...pendingRequests.values()].forEach((pending) => pending.reject(failure));
    pendingRequests.clear();
    invalidationListeners.clear();
    [...disconnectListeners].forEach((listener) => listener(failure));
    if (disconnectRuntime) disconnectRuntimePort();
  };
  runtimePort.onMessage.addListener(onMessage);
  runtimePort.onDisconnect.addListener(onDisconnect);
  try {
    runtimePort.postMessage({
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild,
      sessionId
    });
  } catch (error) {
    terminate(toRuntimePortFailure(error), true);
  }

  const waitUntilReady = (): Promise<void> => {
    if (terminalFailure) return Promise.reject(terminalFailure);
    if (disposed) return Promise.reject(disposedFailure);
    if (ready) return Promise.resolve();
    return new Promise((resolve, reject) => {
      readyWaiters.add({ resolve, reject });
    });
  };

  const sendRequest = async <T>(
    operation: "read-snapshot" | "move-bookmark",
    input: unknown,
    decode: (value: unknown) => WireDecodeResult<T>
  ): Promise<T> => {
    await waitUntilReady();
    if (terminalFailure) throw terminalFailure;
    if (disposed) throw disposedFailure;
    const requestId = nextRequestId();
    if (!isEnvelopeIdentifier(requestId) || issuedRequestIds.has(requestId)) {
      const failure = new RuntimePortFailure(
        "invalid-response",
        "Request id source produced an invalid or repeated id"
      );
      terminate(failure, true);
      throw failure;
    }
    issuedRequestIds.add(requestId);
    return new Promise((resolve, reject) => {
      pendingRequests.set(requestId, {
        accept(value) {
          const result = decode(value);
          if (!result.ok) return false;
          resolve(result.value);
          return true;
        },
        reject
      });
      try {
        runtimePort.postMessage({
          channel: BACKGROUND_BOOKMARK_CHANNEL,
          protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
          clientBuild,
          sessionId,
          requestId,
          operation,
          input
        });
      } catch (error) {
        terminate(toRuntimePortFailure(error), true);
      }
    });
  };

  return {
    async read(): Promise<PlatformTreeProjection> {
      const result = await sendRequest("read-snapshot", {}, decodeSnapshotReadResult);
      if (result.status === "available") return result.snapshot;
      throw new RuntimeOperationFailure("native-read-failed");
    },
    async execute(operation: BackgroundBookmarkOperation): Promise<WriteThroughOutcome> {
      if (operation.type !== "move-bookmark") {
        throw new RuntimeOperationFailure("unknown-operation");
      }
      if (operation.destination.type !== "category-folder") {
        throw new RuntimeOperationFailure("invalid-input");
      }
      return sendRequest(
        "move-bookmark",
        {
          bookmarkId: operation.bookmarkId,
          destination: operation.destination
        },
        decodeWriteThroughOutcome
      );
    },
    subscribeInvalidation(listener: () => void): () => void {
      if (disposed || terminalFailure) return () => undefined;
      invalidationListeners.add(listener);
      return () => invalidationListeners.delete(listener);
    },
    subscribeDisconnect(listener: (failure: RuntimePortFailure) => void): () => void {
      if (disposed) return () => undefined;
      if (terminalFailure) {
        listener(terminalFailure);
        return () => undefined;
      }
      disconnectListeners.add(listener);
      return () => disconnectListeners.delete(listener);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      invalidationListeners.clear();
      disconnectListeners.clear();
      [...readyWaiters].forEach((waiter) => waiter.reject(disposedFailure));
      readyWaiters.clear();
      [...pendingRequests.values()].forEach((pending) => pending.reject(disposedFailure));
      pendingRequests.clear();
      runtimePort.onMessage.removeListener(onMessage);
      runtimePort.onDisconnect.removeListener(onDisconnect);
      disconnectRuntimePort();
    }
  };
}

function decodeSnapshotReadResult(input: unknown): WireDecodeResult<SnapshotReadResult> {
  if (isAvailableSnapshotReadResult(input) || isUnavailableSnapshotReadResult(input)) {
    return { ok: true, value: input };
  }
  return { ok: false };
}

function decodeWriteThroughOutcome(input: unknown): WireDecodeResult<WriteThroughOutcome> {
  if (!isRecord(input) || !isMoveOperationReport(input.report)) return { ok: false };
  if (input.status === "completed" || input.status === "partial") {
    if (
      !hasRequiredAndOnlyKeys(input, ["status", "report", "snapshot"], ["recovery"])
      || !isPlatformTreeProjection(input.snapshot)
      || !isRecoveryMetadata(input.recovery)
    ) {
      return { ok: false };
    }
    return { ok: true, value: input as WriteThroughOutcome };
  }
  if (input.status === "rejected") {
    if (
      !hasRequiredAndOnlyKeys(input, ["status", "code", "report"], ["snapshot", "recovery"])
      || typeof input.code !== "string"
      || !MOVE_REJECTED_CODES.has(input.code)
      || (input.code === "plan-snapshot-unavailable" && input.snapshot !== undefined)
      || (input.snapshot !== undefined && !isPlatformTreeProjection(input.snapshot))
      || !isRecoveryMetadata(input.recovery)
    ) {
      return { ok: false };
    }
    return { ok: true, value: input as WriteThroughOutcome };
  }
  if (input.status === "indeterminate") {
    if (
      !hasRequiredAndOnlyKeys(input, ["status", "code", "report"], ["snapshot", "recovery"])
      || typeof input.code !== "string"
      || !INDETERMINATE_CODES.has(input.code)
      || (input.snapshot !== undefined && !isPlatformTreeProjection(input.snapshot))
      || !isRecoveryMetadata(input.recovery)
    ) {
      return { ok: false };
    }
    return { ok: true, value: input as WriteThroughOutcome };
  }
  return { ok: false };
}

function isAvailableSnapshotReadResult(
  input: unknown
): input is Extract<SnapshotReadResult, { status: "available" }> {
  return hasExactKeys(input, ["status", "snapshot"])
    && input.status === "available"
    && isPlatformTreeProjection(input.snapshot);
}

function isUnavailableSnapshotReadResult(
  input: unknown
): input is Extract<SnapshotReadResult, { status: "unavailable" }> {
  return hasExactKeys(input, ["status", "code", "diagnostic"])
    && input.status === "unavailable"
    && input.code === "native-read-failed"
    && typeof input.diagnostic === "string";
}

function isPlatformTreeProjection(input: unknown): input is PlatformTreeProjection {
  return hasExactKeys(input, ["roots", "categoryHomeIdentity"])
    && Array.isArray(input.roots)
    && input.roots.every((node) => isSemanticBookmarkNode(node, new Set()))
    && isCategoryHomeIdentity(input.categoryHomeIdentity);
}

function isSemanticBookmarkNode(input: unknown, seen: Set<object>): boolean {
  if (!hasRequiredAndOnlyKeys(
    input,
    ["id", "title", "kind", "children"],
    ["parentId", "index", "dateAdded", "rootRole", "url"]
  )) {
    return false;
  }
  if (seen.has(input)) return false;
  seen.add(input);
  const valid = typeof input.id === "string"
    && typeof input.title === "string"
    && typeof input.kind === "string"
    && SEMANTIC_NODE_KINDS.has(input.kind)
    && (input.parentId === undefined || typeof input.parentId === "string")
    && (input.index === undefined || Number.isInteger(input.index))
    && (input.dateAdded === undefined || typeof input.dateAdded === "number")
    && (input.rootRole === undefined
      || (typeof input.rootRole === "string" && SEMANTIC_ROOT_ROLES.has(input.rootRole)))
    && (input.url === undefined || typeof input.url === "string")
    && Array.isArray(input.children)
    && input.children.every((child) => isSemanticBookmarkNode(child, seen));
  seen.delete(input);
  return valid;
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

function isMoveOperationReport(input: unknown): boolean {
  return hasExactKeys(input, ["operation", "items"])
    && input.operation === "move-bookmark"
    && Array.isArray(input.items)
    && input.items.every(isMoveOperationItemResult);
}

function isMoveOperationItemResult(input: unknown): boolean {
  if (!isRecord(input) || !Number.isInteger(input.inputIndex) || Number(input.inputIndex) < 0) {
    return false;
  }
  if (input.status === "applied" || input.status === "unchanged") {
    return hasExactKeys(input, ["inputIndex", "status", "code", "nativeId"])
      && input.code === (input.status === "applied" ? "bookmark-moved" : "bookmark-unchanged")
      && typeof input.nativeId === "string";
  }
  if (input.status === "rejected") {
    return hasRequiredAndOnlyKeys(
      input,
      ["inputIndex", "status", "code"],
      ["nativeId", "diagnostic"]
    )
      && typeof input.code === "string"
      && MOVE_ITEM_REJECTED_CODES.has(input.code)
      && (input.nativeId === undefined || typeof input.nativeId === "string")
      && (input.diagnostic === undefined || typeof input.diagnostic === "string");
  }
  if (input.status === "failed") {
    return hasRequiredAndOnlyKeys(
      input,
      ["inputIndex", "status", "code", "diagnostic"],
      ["nativeId"]
    )
      && typeof input.code === "string"
      && MOVE_FAILED_CODES.has(input.code)
      && typeof input.diagnostic === "string"
      && (input.nativeId === undefined || typeof input.nativeId === "string");
  }
  if (input.status === "indeterminate") {
    return hasRequiredAndOnlyKeys(
      input,
      ["inputIndex", "status", "code", "diagnostic"],
      ["nativeId"]
    )
      && input.code === "native-outcome-unknown"
      && typeof input.diagnostic === "string"
      && (input.nativeId === undefined || typeof input.nativeId === "string");
  }
  if (input.status === "not-attempted") {
    return hasRequiredAndOnlyKeys(
      input,
      ["inputIndex", "status", "code", "diagnostic"],
      ["nativeId"]
    )
      && typeof input.code === "string"
      && NOT_ATTEMPTED_CODES.has(input.code)
      && typeof input.diagnostic === "string"
      && (input.nativeId === undefined || typeof input.nativeId === "string");
  }
  return false;
}

function isRecoveryMetadata(input: unknown): boolean {
  if (input === undefined) return true;
  if (!hasRequiredAndOnlyKeys(
    input,
    ["recordId"],
    ["revision", "directUndo", "restorePreview"]
  )) {
    return false;
  }
  return typeof input.recordId === "string"
    && (input.revision === undefined || Number.isInteger(input.revision))
    && (input.directUndo === undefined || (
      hasExactKeys(input.directUndo, ["type", "recoveryId"])
      && input.directUndo.type === "direct-undo"
      && typeof input.directUndo.recoveryId === "string"
    ))
    && (input.restorePreview === undefined || isRecord(input.restorePreview));
}

function isBoundaryFailure(input: unknown): input is Readonly<{ ok: false; code: string }> {
  return isRecord(input)
    && Object.keys(input).length === 2
    && input.ok === false
    && typeof input.code === "string";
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
const MOVE_ITEM_REJECTED_CODES: ReadonlySet<string> = new Set([
  "category-home-unavailable",
  "category-home-invalid",
  "all-bookmarks-not-destination",
  "all-bookmarks-order-unsupported",
  "bookmark-not-found",
  "source-not-bookmark",
  "target-not-bookmark",
  "category-folder-not-found",
  "destination-not-category-folder",
  "scope-not-category-folder",
  "bookmark-outside-scope",
  "cross-parent-reorder"
]);
const MOVE_REJECTED_CODES: ReadonlySet<string> = new Set([
  ...MOVE_ITEM_REJECTED_CODES,
  "all-items-rejected",
  "batch-stopped",
  "backup-unavailable",
  "plan-snapshot-unavailable"
]);
const MOVE_FAILED_CODES: ReadonlySet<string> = new Set([
  "native-move-failed",
  "native-effect-failed"
]);
const NOT_ATTEMPTED_CODES: ReadonlySet<string> = new Set([
  "plan-snapshot-unavailable",
  "backup-unavailable",
  "uncategorized-folder-unavailable",
  "batch-stopped"
]);
const INDETERMINATE_CODES: ReadonlySet<string> = new Set([
  "recovery-checkpoint-unavailable",
  "final-snapshot-unavailable"
]);

function toRuntimePortFailure(error: unknown): RuntimePortFailure {
  if (error instanceof RuntimePortFailure) return error;
  const diagnostic = error instanceof Error ? error.message : String(error);
  const code = diagnostic.includes("Extension context invalidated")
    ? "extension-context-invalidated"
    : "port-disconnected";
  return new RuntimePortFailure(code, diagnostic);
}

function randomId(): string {
  return globalThis.crypto.randomUUID();
}
