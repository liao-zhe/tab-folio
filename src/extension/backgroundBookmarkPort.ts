import type { PlatformTreeProjection } from "../bookmarks/categoryHomeLocator";
import { buildPortableBookmarkBackup, type PortableBookmarkBackupResult } from "../bookmarks/portableBookmarkBackup";
import { prepareSupportBundle, createSupportDiagnosticsRing, type SupportBundlePrepareResult } from "../diagnostics/supportDiagnostics";
import {
  providerWebSuggestionSaveToBookmarkIntent,
  type SaveProviderWebSuggestionOperation
} from "../bookmarks/providerWebSuggestionIntent";
import {
  createProviderBookmarkSearchUnavailableResponse,
  decodeProviderBookmarkSearchResponse,
  type ProviderBookmarkSearchCommand,
  type ProviderBookmarkSearchResponse
} from "../provider/bookmarkSearchProvider";
import type {
  ProviderConfigurationCommandFailureCode,
  ProviderConfigurationCommandResult,
  ProviderConfigurationView,
  SaveProviderConfigurationCommand
} from "../provider/providerConfiguration";
import {
  isOriginatingPageContextUnavailableCode,
  type OriginatingPageContextView,
  type SaveOriginatingPageOperation
} from "../background/originatingPageContext";
import {
  UNAVAILABLE_STORAGE_CAPABILITIES,
  type CategoryMetadataCapabilityStatus,
  type RepositoryCapabilityStatus,
  type TabFolioStorageCapabilityView
} from "../storage/tabFolioStorageCoordinator";
import type {
  BackgroundBookmarkOperation,
  BookmarkOperationDispatcher,
  WriteThroughOutcome
} from "../background/bookmarkOperationDispatcher";
import {
  BACKGROUND_BOOKMARK_CHANNEL,
  BACKGROUND_BOOKMARK_PORT_NAME,
  BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
  isBackgroundBookmarkHandshakeReady,
  isBackgroundBookmarkInvalidation,
  isBackgroundBookmarkOriginatingPageContextInvalidation,
  isBackgroundBookmarkWireResponse,
  type BackgroundBookmarkWireCommand
} from "./backgroundBookmarkProtocol";
import { RuntimeOperationFailure, RuntimePortFailure } from "./runtimeMessaging";
import {
  backgroundBookmarkSnapshotTransferBundle,
  encodeBackgroundBookmarkSnapshotTransfer,
  isBackgroundBookmarkSnapshotTransferFrame,
  isBackgroundBookmarkSnapshotTransferHeader,
  isBackgroundBookmarkSnapshotTransferReference,
  type BackgroundBookmarkSnapshotTransferBundle,
  type BackgroundBookmarkSnapshotTransferFrame,
  type BackgroundBookmarkSnapshotTransferHeader,
  type BackgroundBookmarkSnapshotTransferReference
} from "./backgroundBookmarkSnapshotTransfer";
import {
  hasControlCharacters,
  hasExactKeys,
  hasRequiredAndOnlyKeys,
  isEnvelopeIdentifier,
  isRecord
} from "./runtimeWireDecoding";

export type BackgroundBookmarkTransferOutcome = Readonly<{
  status: WriteThroughOutcome["status"];
  code?: string;
  report: WriteThroughOutcome["report"];
  recovery?: WriteThroughOutcome["recovery"];
  transfer?: BackgroundBookmarkSnapshotTransferBundle;
}>;

export type BackgroundBookmarkPort = Readonly<{
  read(): Promise<BackgroundBookmarkSnapshotTransferBundle>;
  readOriginatingPageContext?(): Promise<OriginatingPageContextView>;
  readStorageCapabilities?(): Promise<TabFolioStorageCapabilityView>;
  readProviderConfiguration?(): Promise<ProviderConfigurationView>;
  saveProviderConfiguration?(command: SaveProviderConfigurationCommand): Promise<ProviderConfigurationCommandResult>;
  markProviderReviewed?(): Promise<ProviderConfigurationCommandResult>;
  requestProviderPermission?(): Promise<ProviderConfigurationCommandResult>;
  setProviderEnabled?(enabled: boolean): Promise<ProviderConfigurationCommandResult>;
  searchProviderBookmarks?(command: ProviderBookmarkSearchCommand): Promise<ProviderBookmarkSearchResponse>;
  preparePortableBookmarkBackup?(): Promise<PortableBookmarkBackupResult>;
  prepareSupportBundle?(): Promise<SupportBundlePrepareResult>;
  execute(operation: BackgroundBookmarkOperation | SaveOriginatingPageOperation | SaveProviderWebSuggestionOperation): Promise<BackgroundBookmarkTransferOutcome>;
  subscribeInvalidation(listener: () => void): () => void;
  subscribeOriginatingPageContextInvalidation?(listener: () => void): () => void;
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
  let snapshotSequence = 0;
  const sessionId = "in-memory-background-bookmark-port";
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
    async read(): Promise<BackgroundBookmarkSnapshotTransferBundle> {
      requireConnected();
      const result = await dispatcher.readSnapshot();
      if (result.status === "available") {
        snapshotSequence += 1;
        return encodeSnapshotTransferOrThrow(
          result.snapshot,
          sessionId,
          `snapshot-${snapshotSequence}`
        );
      }
      throw new RuntimeOperationFailure("native-read-failed");
    },
    async readOriginatingPageContext(): Promise<OriginatingPageContextView> {
      requireConnected();
      return { status: "unavailable", code: "source-context-required" };
    },
    async readStorageCapabilities(): Promise<TabFolioStorageCapabilityView> {
      requireConnected();
      return UNAVAILABLE_STORAGE_CAPABILITIES;
    },
    async readProviderConfiguration(): Promise<ProviderConfigurationView> {
      requireConnected();
      return { status: "unavailable" };
    },
    async saveProviderConfiguration(): Promise<ProviderConfigurationCommandResult> {
      requireConnected();
      return { ok: false, code: "provider-storage-unavailable", value: { status: "unavailable" } };
    },
    async markProviderReviewed(): Promise<ProviderConfigurationCommandResult> {
      requireConnected();
      return { ok: false, code: "provider-storage-unavailable", value: { status: "unavailable" } };
    },
    async requestProviderPermission(): Promise<ProviderConfigurationCommandResult> {
      requireConnected();
      return { ok: false, code: "provider-storage-unavailable", value: { status: "unavailable" } };
    },
    async setProviderEnabled(): Promise<ProviderConfigurationCommandResult> {
      requireConnected();
      return { ok: false, code: "provider-storage-unavailable", value: { status: "unavailable" } };
    },
    async searchProviderBookmarks(command: ProviderBookmarkSearchCommand): Promise<ProviderBookmarkSearchResponse> {
      requireConnected();
      const snapshot = await dispatcher.readSnapshot();
      if (snapshot.status !== "available") return { status: "snapshot-unavailable", code: "native-read-failed" };
      return createProviderBookmarkSearchUnavailableResponse(snapshot.snapshot, command);
    },

    async prepareSupportBundle(): Promise<SupportBundlePrepareResult> {
      requireConnected();
      const ring = createSupportDiagnosticsRing();
      return prepareSupportBundle({
        ring,
        build: { browserFamily: "unknown", extensionVersion: "0.1.0", buildId: "tabfolio-0.1.0-in-memory" }
      });
    },

    async preparePortableBookmarkBackup(): Promise<PortableBookmarkBackupResult> {
      requireConnected();
      const snapshot = await dispatcher.readSnapshot();
      return snapshot.status === "available"
        ? buildPortableBookmarkBackup(snapshot.snapshot)
        : { status: "snapshot-unavailable", code: snapshot.code, diagnostic: snapshot.diagnostic };
    },

    async execute(operation: BackgroundBookmarkOperation | SaveOriginatingPageOperation | SaveProviderWebSuggestionOperation): Promise<BackgroundBookmarkTransferOutcome> {
      requireConnected();
      if (operation.type === "save-originating-page") {
        throw new RuntimeOperationFailure("source-context-required");
      }
      const dispatchOperation = operation.type === "save-web-suggestion"
        ? providerWebSuggestionSaveToBookmarkIntent(operation)
        : operation;
      const outcome = await dispatcher.dispatch(dispatchOperation);
      if (!("snapshot" in outcome) || outcome.status === "indeterminate") {
        return stripSnapshot(outcome);
      }
      snapshotSequence += 1;
      return {
        ...stripSnapshot(outcome),
        transfer: await encodeSnapshotTransferOrThrow(
          outcome.snapshot,
          sessionId,
          `snapshot-${snapshotSequence}`
        )
      };
    },
    subscribeInvalidation(listener: () => void): () => void {
      invalidationListeners.add(listener);
      return () => invalidationListeners.delete(listener);
    },
    subscribeOriginatingPageContextInvalidation(): () => void {
      return () => undefined;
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
  | Readonly<{
      ok: true;
      value: T;
      snapshotTransfer?: BackgroundBookmarkSnapshotTransferReference;
    }>
  | Readonly<{ ok: false }>;

type PendingRequest = Readonly<{
  accept(value: unknown): boolean;
  reject(error: unknown): void;
}>;

type SnapshotReadWireValue =
  | Readonly<{ status: "available" }>
  | Readonly<{ status: "unavailable"; code: "native-read-failed"; diagnostic: string }>;

type SnapshotReadWireAvailable = Readonly<{
  status: "available";
  snapshotTransfer: BackgroundBookmarkSnapshotTransferReference;
}>;

type SnapshotReadWireUnavailable = Extract<SnapshotReadWireValue, { status: "unavailable" }>;

type PendingTransfer = {
  readonly snapshotId: string;
  header?: BackgroundBookmarkSnapshotTransferHeader;
  frames: BackgroundBookmarkSnapshotTransferFrame[];
  resolve(bundle: BackgroundBookmarkSnapshotTransferBundle): void;
  reject(error: unknown): void;
};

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
  const pendingTransfers = new Map<string, PendingTransfer>();
  const invalidationListeners = new Set<() => void>();
  const originatingPageContextInvalidationListeners = new Set<() => void>();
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

    if (isBackgroundBookmarkOriginatingPageContextInvalidation(message)) {
      if (message.sessionId !== sessionId) {
        terminate(new RuntimePortFailure("invalid-response", "Invalid originating page context invalidation session"), true);
        return;
      }
      [...originatingPageContextInvalidationListeners].forEach((listener) => listener());
      return;
    }
    if (isBackgroundBookmarkSnapshotTransferHeader(message, sessionId)) {
      const pending = pendingTransfers.get(message.snapshotId);
      if (!pending || pending.header !== undefined) {
        terminate(new RuntimePortFailure("invalid-response", "Unexpected snapshot transfer header"), true);
        return;
      }
      pending.header = message;
      return;
    }

    if (isBackgroundBookmarkSnapshotTransferFrame(message)) {
      const pending = pendingTransfers.get(message.snapshotId);
      if (
        !pending
        || pending.header === undefined
        || !isBackgroundBookmarkSnapshotTransferFrame(message, pending.header)
      ) {
        terminate(new RuntimePortFailure("invalid-response", "Unexpected snapshot transfer frame"), true);
        return;
      }
      pending.frames.push(message);
      if (pending.frames.length === pending.header.frameCount) {
        pendingTransfers.delete(message.snapshotId);
        pending.resolve({ header: pending.header, frames: [...pending.frames] });
      }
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
    [...pendingTransfers.values()].forEach((pending) => pending.reject(failure));
    pendingTransfers.clear();
    invalidationListeners.clear();
    originatingPageContextInvalidationListeners.clear();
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
    operation: BackgroundBookmarkWireCommand["type"],
    input: unknown,
    decode: (value: unknown) => WireDecodeResult<T>
  ): Promise<Readonly<{ value: T; transfer?: BackgroundBookmarkSnapshotTransferBundle }>> => {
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
          if (result.snapshotTransfer === undefined) {
            resolve({ value: result.value });
            return true;
          }
          const snapshotId = result.snapshotTransfer.snapshotId;
          if (pendingTransfers.has(snapshotId)) return false;
          pendingTransfers.set(snapshotId, {
            snapshotId,
            frames: [],
            resolve(transfer) {
              resolve({ value: result.value, transfer });
            },
            reject
          });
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
    async read(): Promise<BackgroundBookmarkSnapshotTransferBundle> {
      const result = await sendRequest("read-snapshot", {}, decodeSnapshotReadResult);
      if (result.value.status === "available" && result.transfer !== undefined) return result.transfer;
      throw new RuntimeOperationFailure("native-read-failed");
    },
    async readOriginatingPageContext(): Promise<OriginatingPageContextView> {
      const result = await sendRequest(
        "read-originating-page-context",
        {},
        decodeOriginatingPageContextView
      );
      return result.value;
    },
    async readStorageCapabilities(): Promise<TabFolioStorageCapabilityView> {
      const result = await sendRequest(
        "read-storage-capabilities",
        {},
        decodeStorageCapabilityView
      );
      return result.value;
    },
    async readProviderConfiguration(): Promise<ProviderConfigurationView> {
      const result = await sendRequest(
        "read-provider-configuration",
        {},
        decodeProviderConfigurationView
      );
      return result.value;
    },
    async saveProviderConfiguration(command: SaveProviderConfigurationCommand): Promise<ProviderConfigurationCommandResult> {
      const result = await sendRequest(
        "save-provider-configuration",
        command,
        decodeProviderConfigurationCommandResult
      );
      return result.value;
    },
    async markProviderReviewed(): Promise<ProviderConfigurationCommandResult> {
      const result = await sendRequest(
        "mark-provider-reviewed",
        {},
        decodeProviderConfigurationCommandResult
      );
      return result.value;
    },
    async requestProviderPermission(): Promise<ProviderConfigurationCommandResult> {
      const result = await sendRequest(
        "request-provider-permission",
        {},
        decodeProviderConfigurationCommandResult
      );
      return result.value;
    },
    async setProviderEnabled(enabled: boolean): Promise<ProviderConfigurationCommandResult> {
      const result = await sendRequest(
        "set-provider-enabled",
        { enabled },
        decodeProviderConfigurationCommandResult
      );
      return result.value;
    },
    async searchProviderBookmarks(command: ProviderBookmarkSearchCommand): Promise<ProviderBookmarkSearchResponse> {
      const result = await sendRequest(
        "search-provider-bookmarks",
        {
          query: command.query,
          ...(command.previousQuery === undefined ? {} : { previousQuery: command.previousQuery }),
          ...(command.candidateBookmarkIds === undefined ? {} : { candidateBookmarkIds: command.candidateBookmarkIds }),
          ...(command.offset === undefined ? {} : { offset: command.offset }),
          ...(command.limit === undefined ? {} : { limit: command.limit })
        },
        decodeProviderBookmarkSearchResult
      );
      return result.value;
    },
    async prepareSupportBundle(): Promise<SupportBundlePrepareResult> {
      const result = await sendRequest(
        "prepare-support-bundle",
        {},
        decodeSupportBundlePrepareResult
      );
      return result.value;
    },

    async preparePortableBookmarkBackup(): Promise<PortableBookmarkBackupResult> {
      const result = await sendRequest(
        "prepare-portable-bookmark-backup",
        {},
        decodePortableBookmarkBackupResult
      );
      return result.value;
    },
    async execute(operation: BackgroundBookmarkOperation | SaveOriginatingPageOperation | SaveProviderWebSuggestionOperation): Promise<BackgroundBookmarkTransferOutcome> {
      let result: Readonly<{ value: BackgroundBookmarkTransferOutcome; transfer?: BackgroundBookmarkSnapshotTransferBundle }>;
      if (operation.type === "move-bookmark") {
        if (operation.destination.type !== "category-folder") {
          throw new RuntimeOperationFailure("invalid-input");
        }
        result = await sendRequest(
          "move-bookmark",
          {
            bookmarkId: operation.bookmarkId,
            destination: operation.destination
          },
          decodeWriteThroughOutcome
        );
      } else if (operation.type === "create-category-folder") {
        result = await sendRequest(
          "create-category-folder",
          { title: operation.title },
          decodeWriteThroughOutcome
        );
      } else if (operation.type === "rename-category-folder") {
        result = await sendRequest(
          "rename-category-folder",
          { folderId: operation.folderId, title: operation.title },
          decodeWriteThroughOutcome
        );
      } else if (operation.type === "reorder-category-folder") {
        result = await sendRequest(
          "reorder-category-folder",
          {
            sourceFolderId: operation.sourceFolderId,
            targetFolderId: operation.targetFolderId,
            placement: operation.placement
          },
          decodeWriteThroughOutcome
        );
      } else if (operation.type === "delete-category-folder") {
        result = await sendRequest(
          "delete-category-folder",
          { folderId: operation.folderId },
          decodeWriteThroughOutcome
        );
      } else if (operation.type === "reorder-bookmark") {
        result = await sendRequest(
          "reorder-bookmark",
          {
            sourceBookmarkId: operation.sourceBookmarkId,
            targetBookmarkId: operation.targetBookmarkId,
            placement: operation.placement,
            scope: operation.scope
          },
          decodeWriteThroughOutcome
        );
      } else if (operation.type === "delete-bookmarks") {
        result = await sendRequest(
          "delete-bookmarks",
          { bookmarkIds: operation.bookmarkIds },
          decodeWriteThroughOutcome
        );
      } else if (operation.type === "move-bookmarks") {
        result = await sendRequest(
          "move-bookmarks",
          { items: operation.items },
          decodeWriteThroughOutcome
        );
      } else if (operation.type === "apply-classification-preview") {
        result = await sendRequest(
          "apply-classification-preview",
          { items: operation.items },
          decodeWriteThroughOutcome
        );
      } else if (operation.type === "apply-import-preview") {
        result = await sendRequest(
          "apply-import-preview",
          { items: operation.items },
          decodeWriteThroughOutcome
        );
      } else if (operation.type === "apply-import-preview-compatibility") {
        result = await sendRequest(
          "apply-import-preview-compatibility",
          { items: operation.items },
          decodeWriteThroughOutcome
        );
      } else if (operation.type === "save-originating-page") {
        result = await sendRequest(
          "save-originating-page",
          {
            contextId: operation.contextId,
            destination: operation.destination
          },
          decodeWriteThroughOutcome
        );
      } else if (operation.type === "save-web-suggestion") {
        if (operation.destination.type !== "category-folder") {
          throw new RuntimeOperationFailure("invalid-input");
        }
        result = await sendRequest(
          "save-web-suggestion",
          {
            title: operation.title,
            url: operation.url,
            destination: operation.destination
          },
          decodeWriteThroughOutcome
        );
      } else {
        throw new RuntimeOperationFailure("unknown-operation");
      }
      if (result.transfer === undefined) return result.value;
      return { ...result.value, transfer: result.transfer };
    },
    subscribeInvalidation(listener: () => void): () => void {
      if (disposed || terminalFailure) return () => undefined;
      invalidationListeners.add(listener);
      return () => invalidationListeners.delete(listener);
    },
    subscribeOriginatingPageContextInvalidation(listener: () => void): () => void {
      if (disposed || terminalFailure) return () => undefined;
      originatingPageContextInvalidationListeners.add(listener);
      return () => originatingPageContextInvalidationListeners.delete(listener);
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
      originatingPageContextInvalidationListeners.clear();
      disconnectListeners.clear();
      [...readyWaiters].forEach((waiter) => waiter.reject(disposedFailure));
      readyWaiters.clear();
      [...pendingRequests.values()].forEach((pending) => pending.reject(disposedFailure));
      pendingRequests.clear();
      [...pendingTransfers.values()].forEach((pending) => pending.reject(disposedFailure));
      pendingTransfers.clear();
      runtimePort.onMessage.removeListener(onMessage);
      runtimePort.onDisconnect.removeListener(onDisconnect);
      disconnectRuntimePort();
    }
  };
}

function decodeSupportBundlePrepareResult(input: unknown): WireDecodeResult<SupportBundlePrepareResult> {
  if (!isRecord(input) || !hasExactKeys(input, [
    "status",
    "label",
    "filename",
    "mimeType",
    "previewJson",
    "downloadJson",
    "exactPreview",
    "hiddenAttachments",
    "network",
    "eventCount",
    "byteLength"
  ])) return { ok: false };
  if (
    input.status !== "available"
    || input.label !== "TabFolio Support Bundle"
    || input.filename !== "tabfolio-support-bundle.json"
    || input.mimeType !== "application/json;charset=utf-8"
    || typeof input.previewJson !== "string"
    || typeof input.downloadJson !== "string"
    || input.previewJson !== input.downloadJson
    || input.exactPreview !== true
    || input.hiddenAttachments !== false
    || !hasExactKeys(input.network, ["generation", "download"])
    || input.network.generation !== false
    || input.network.download !== false
    || !Number.isInteger(input.eventCount)
    || !Number.isInteger(input.byteLength)
  ) return { ok: false };
  const eventCount = input.eventCount as number;
  const byteLength = input.byteLength as number;
  return {
    ok: true,
    value: {
      status: "available",
      label: "TabFolio Support Bundle",
      filename: "tabfolio-support-bundle.json",
      mimeType: "application/json;charset=utf-8",
      previewJson: input.previewJson,
      downloadJson: input.downloadJson,
      exactPreview: true,
      hiddenAttachments: false,
      network: { generation: false, download: false },
      eventCount,
      byteLength
    }
  };
}
function decodePortableBookmarkBackupResult(input: unknown): WireDecodeResult<PortableBookmarkBackupResult> {
  if (!isRecord(input) || typeof input.status !== "string") return { ok: false };
  if (input.status === "snapshot-unavailable") {
    return hasExactKeys(input, ["status", "code", "diagnostic"])
      && input.code === "native-read-failed"
      && typeof input.diagnostic === "string"
      ? { ok: true, value: { status: "snapshot-unavailable", code: "native-read-failed", diagnostic: input.diagnostic } }
      : { ok: false };
  }
  if (input.status !== "available" || !hasExactKeys(input, [
    "status",
    "label",
    "filename",
    "mimeType",
    "html",
    "manualImportNotice",
    "limitations",
    "omissions",
    "counts",
    "recovery"
  ])) return { ok: false };
  if (
    input.label !== "Portable Bookmark Backup"
    || typeof input.filename !== "string"
    || input.mimeType !== "text/html;charset=utf-8"
    || typeof input.html !== "string"
    || typeof input.manualImportNotice !== "string"
    || !Array.isArray(input.limitations)
    || !input.limitations.every(isPortableBookmarkBackupLimitation)
    || !Array.isArray(input.omissions)
    || !input.omissions.every(isPortableBookmarkBackupOmission)
    || !isPortableBookmarkBackupCounts(input.counts)
    || !isPortableBookmarkBackupRecovery(input.recovery)
  ) return { ok: false };
  return {
    ok: true,
    value: {
      status: "available",
      label: "Portable Bookmark Backup",
      filename: input.filename,
      mimeType: "text/html;charset=utf-8",
      html: input.html,
      manualImportNotice: input.manualImportNotice,
      limitations: [...input.limitations],
      omissions: [...input.omissions],
      counts: input.counts,
      recovery: input.recovery
    }
  };
}

function isPortableBookmarkBackupLimitation(input: unknown): boolean {
  return input === "native-ids-not-preserved"
    || input === "exact-timestamps-not-preserved"
    || input === "exact-placement-semantics-not-preserved"
    || input === "operation-attribution-not-preserved";
}

function isPortableBookmarkBackupOmission(input: unknown): boolean {
  return hasRequiredAndOnlyKeys(input, ["nativeId", "title", "kind", "reason", "path"], ["url"])
    && typeof input.nativeId === "string"
    && typeof input.title === "string"
    && typeof input.kind === "string"
    && (input.reason === "unsupported-node-kind" || input.reason === "unsupported-url")
    && Array.isArray(input.path)
    && input.path.every((segment) => typeof segment === "string")
    && (input.url === undefined || typeof input.url === "string");
}

function isPortableBookmarkBackupCounts(input: unknown): input is Extract<PortableBookmarkBackupResult, { status: "available" }>["counts"] {
  return hasExactKeys(input, ["exportedFolders", "exportedBookmarks", "omittedNodes"])
    && Number.isInteger(input.exportedFolders)
    && Number.isInteger(input.exportedBookmarks)
    && Number.isInteger(input.omittedNodes);
}

function isPortableBookmarkBackupRecovery(input: unknown): input is Extract<PortableBookmarkBackupResult, { status: "available" }>["recovery"] {
  return hasExactKeys(input, ["createsRecoveryRecord", "createsRestorePreview", "exactUndo", "alternateSourceOfTruth"])
    && input.createsRecoveryRecord === false
    && input.createsRestorePreview === false
    && input.exactUndo === false
    && input.alternateSourceOfTruth === false;
}

function decodeProviderBookmarkSearchResult(input: unknown): WireDecodeResult<ProviderBookmarkSearchResponse> {
  const value = decodeProviderBookmarkSearchResponse(input);
  return value === undefined ? { ok: false } : { ok: true, value };
}

function decodeProviderConfigurationCommandResult(input: unknown): WireDecodeResult<ProviderConfigurationCommandResult> {
  if (!isRecord(input) || typeof input.ok !== "boolean") return { ok: false };
  if (input.ok === true) {
    const view = decodeProviderConfigurationView(input.value);
    return view.ok ? { ok: true, value: { ok: true, value: view.value } } : { ok: false };
  }
  if (input.ok === false && typeof input.code === "string" && PROVIDER_CONFIGURATION_FAILURE_CODES.has(input.code)) {
    const view = decodeProviderConfigurationView(input.value);
    return view.ok
      ? { ok: true, value: { ok: false, code: input.code as ProviderConfigurationCommandFailureCode, value: view.value } }
      : { ok: false };
  }
  return { ok: false };
}

function decodeProviderConfigurationView(input: unknown): WireDecodeResult<ProviderConfigurationView> {
  if (!isRecord(input) || typeof input.status !== "string") return { ok: false };
  if (input.status === "not-configured" || input.status === "missing" || input.status === "unavailable") {
    return hasExactKeys(input, ["status"]) ? { ok: true, value: { status: input.status } } : { ok: false };
  }
  if (input.status === "corrupt") {
    return hasExactKeys(input, ["status", "resetRequired"]) && input.resetRequired === true
      ? { ok: true, value: { status: "corrupt", resetRequired: true } }
      : { ok: false };
  }
  if (input.status === "incompatible") {
    return hasExactKeys(input, ["status", "resetRequired", "storedSchemaVersion"])
      && input.resetRequired === true
      && Number.isInteger(input.storedSchemaVersion)
      ? { ok: true, value: {
          status: "incompatible",
          resetRequired: true,
          storedSchemaVersion: Number(input.storedSchemaVersion)
        } }
      : { ok: false };
  }
  if (input.status !== "configured" || !hasExactKeys(input, [
    "status",
    "origin",
    "endpointBase",
    "model",
    "credentialPresent",
    "review",
    "enabled",
    "permission"
  ])) return { ok: false };
  if (
    !isSafeProviderDisplayText(input.origin)
    || !isSafeProviderDisplayText(input.endpointBase)
    || !isSafeProviderDisplayText(input.model)
    || input.credentialPresent !== true
    || (input.review !== "pending-review" && input.review !== "reviewed")
    || typeof input.enabled !== "boolean"
    || (input.permission !== "granted" && input.permission !== "missing" && input.permission !== "unavailable")
  ) return { ok: false };
  return {
    ok: true,
    value: {
      status: "configured",
      origin: input.origin,
      endpointBase: input.endpointBase,
      model: input.model,
      credentialPresent: true,
      review: input.review,
      enabled: input.enabled,
      permission: input.permission
    }
  };
}

const PROVIDER_CONFIGURATION_FAILURE_CODES: ReadonlySet<string> = new Set([
  "provider-not-configured",
  "provider-storage-unavailable",
  "provider-configuration-corrupt",
  "provider-configuration-incompatible",
  "provider-origin-invalid",
  "provider-credential-required",
  "provider-credential-invalid",
  "provider-origin-replacement-requires-credential",
  "provider-review-required",
  "provider-permission-required",
  "provider-permission-denied"
]);

function isSafeProviderDisplayText(input: unknown): input is string {
  return typeof input === "string" && input.length > 0 && !hasControlCharacters(input);
}

function decodeStorageCapabilityView(input: unknown): WireDecodeResult<TabFolioStorageCapabilityView> {
  if (!isRecord(input)) return { ok: false };
  const preferences = decodeRepositoryCapability(input.preferences);
  const categoryMetadata = decodeRepositoryCapability(input.categoryMetadata);
  const migrationLedger = decodeRepositoryCapability(input.migrationLedger);
  if (!preferences || !categoryMetadata || !migrationLedger) return { ok: false };
  if (!isRecord(input.categoryMetadata)) return { ok: false };
  const enrichment = input.categoryMetadata.enrichment;
  if (enrichment !== "available" && enrichment !== "unavailable") return { ok: false };
  return {
    ok: true,
    value: {
      preferences,
      categoryMetadata: withCategoryMetadataEnrichment(categoryMetadata, enrichment),
      migrationLedger
    } as TabFolioStorageCapabilityView
  };
}

function withCategoryMetadataEnrichment(
  status: RepositoryCapabilityStatus,
  enrichment: CategoryMetadataCapabilityStatus["enrichment"]
): CategoryMetadataCapabilityStatus {
  return { ...status, enrichment } as CategoryMetadataCapabilityStatus;
}

function decodeRepositoryCapability(input: unknown): RepositoryCapabilityStatus | undefined {
  if (!isRecord(input) || typeof input.status !== "string") return undefined;
  if (input.status === "available") {
    return Number.isInteger(input.revision)
      ? { status: "available", revision: Number(input.revision) }
      : undefined;
  }
  if (input.status === "missing" || input.status === "unavailable") return { status: input.status };
  if (input.status === "corrupt") {
    return input.resetRequired === true ? { status: "corrupt", resetRequired: true } : undefined;
  }
  if (input.status === "incompatible") {
    return input.resetRequired === true && Number.isInteger(input.storedSchemaVersion)
      ? { status: "incompatible", resetRequired: true, storedSchemaVersion: Number(input.storedSchemaVersion) }
      : undefined;
  }
  return undefined;
}

function decodeSnapshotReadResult(input: unknown): WireDecodeResult<SnapshotReadWireValue> {
  if (isAvailableSnapshotReadResult(input)) {
    return { ok: true, value: { status: "available" }, snapshotTransfer: input.snapshotTransfer };
  }
  if (isUnavailableSnapshotReadResult(input)) return { ok: true, value: input };
  return { ok: false };
}

function decodeWriteThroughOutcome(input: unknown): WireDecodeResult<BackgroundBookmarkTransferOutcome> {
  if (!isRecord(input) || !isBookmarkOperationReport(input.report)) return { ok: false };
  if (input.status === "completed" || input.status === "partial") {
    if (
      !hasRequiredAndOnlyKeys(input, ["status", "report", "snapshotTransfer"], ["recovery"])
      || !isBackgroundBookmarkSnapshotTransferReference(input.snapshotTransfer)
      || !isRecoveryMetadata(input.recovery)
    ) {
      return { ok: false };
    }
    return withSnapshotTransfer(input as Record<string, unknown> & Readonly<{
      snapshotTransfer: BackgroundBookmarkSnapshotTransferReference;
    }>);
  }
  if (input.status === "rejected") {
    if (
      !hasRequiredAndOnlyKeys(input, ["status", "code", "report"], ["snapshotTransfer", "recovery"])
      || typeof input.code !== "string"
      || !OUTCOME_REJECTED_CODES.has(input.code)
      || (input.code === "plan-snapshot-unavailable" && input.snapshotTransfer !== undefined)
      || (input.snapshotTransfer !== undefined
        && !isBackgroundBookmarkSnapshotTransferReference(input.snapshotTransfer))
      || !isRecoveryMetadata(input.recovery)
    ) {
      return { ok: false };
    }
    return maybeWithSnapshotTransfer(input);
  }
  if (input.status === "indeterminate") {
    if (
      !hasRequiredAndOnlyKeys(input, ["status", "code", "report"], ["recovery"])
      || typeof input.code !== "string"
      || !INDETERMINATE_CODES.has(input.code)
      || !isRecoveryMetadata(input.recovery)
    ) {
      return { ok: false };
    }
    return { ok: true, value: input as BackgroundBookmarkTransferOutcome };
  }
  return { ok: false };
}

function withSnapshotTransfer(
  input: Record<string, unknown> & Readonly<{
    snapshotTransfer: BackgroundBookmarkSnapshotTransferReference;
  }>
): WireDecodeResult<BackgroundBookmarkTransferOutcome> {
  const { snapshotTransfer, ...value } = input;
  return { ok: true, value: value as BackgroundBookmarkTransferOutcome, snapshotTransfer };
}

function maybeWithSnapshotTransfer(
  input: Record<string, unknown>
): WireDecodeResult<BackgroundBookmarkTransferOutcome> {
  const { snapshotTransfer, ...value } = input;
  if (snapshotTransfer === undefined) {
    return { ok: true, value: value as BackgroundBookmarkTransferOutcome };
  }
  return {
    ok: true,
    value: value as BackgroundBookmarkTransferOutcome,
    snapshotTransfer: snapshotTransfer as BackgroundBookmarkSnapshotTransferReference
  };
}

function stripSnapshot(outcome: WriteThroughOutcome): BackgroundBookmarkTransferOutcome {
  const { snapshot: _snapshot, ...rest } = outcome as WriteThroughOutcome & Readonly<{
    snapshot?: PlatformTreeProjection;
  }>;
  return rest as BackgroundBookmarkTransferOutcome;
}

async function encodeSnapshotTransferOrThrow(
  snapshot: PlatformTreeProjection,
  sessionId: string,
  snapshotId: string
): Promise<BackgroundBookmarkSnapshotTransferBundle> {
  const encoded = await encodeBackgroundBookmarkSnapshotTransfer(snapshot, { sessionId, snapshotId });
  if (!encoded.ok) throw new RuntimeOperationFailure(encoded.code);
  return backgroundBookmarkSnapshotTransferBundle(encoded);
}

function isAvailableSnapshotReadResult(
  input: unknown
): input is SnapshotReadWireAvailable {
  return hasExactKeys(input, ["status", "snapshotTransfer"])
    && input.status === "available"
    && isBackgroundBookmarkSnapshotTransferReference(input.snapshotTransfer);
}

function isUnavailableSnapshotReadResult(
  input: unknown
): input is SnapshotReadWireUnavailable {
  return hasExactKeys(input, ["status", "code", "diagnostic"])
    && input.status === "unavailable"
    && input.code === "native-read-failed"
    && typeof input.diagnostic === "string";
}

function decodeOriginatingPageContextView(input: unknown): WireDecodeResult<OriginatingPageContextView> {
  if (!isRecord(input) || typeof input.status !== "string") return { ok: false };
  if (input.status === "available") {
    if (!hasExactKeys(input, ["status", "contextId", "title", "domain"])) {
      return { ok: false };
    }
    return typeof input.contextId === "string"
      && isEnvelopeIdentifier(input.contextId)
      && typeof input.title === "string"
      && !hasControlCharacters(input.title)
      && typeof input.domain === "string"
      && input.domain.length > 0
      && !hasControlCharacters(input.domain)
      ? { ok: true, value: input as OriginatingPageContextView }
      : { ok: false };
  }
  if (input.status === "unavailable") {
    return hasExactKeys(input, ["status", "code"])
      && isOriginatingPageContextUnavailableCode(input.code)
      ? { ok: true, value: input as OriginatingPageContextView }
      : { ok: false };
  }
  return { ok: false };
}

type DecodableBookmarkOperationReportType =
  | "move-bookmark"
  | "reorder-bookmark"
  | "move-bookmarks"
  | "apply-classification-preview"
  | "delete-bookmarks"
  | "save-bookmark"
  | "apply-import-preview"
  | "apply-import-preview-compatibility"
  | "create-category-folder"
  | "rename-category-folder"
  | "reorder-category-folder"
  | "delete-category-folder"
  | "direct-undo"
  | "apply-restore-preview";

function isBookmarkOperationReport(input: unknown): boolean {
  if (!hasRequiredAndOnlyKeys(input, ["operation", "items"], ["details"])) return false;
  const operation = input.operation;
  if (!isDecodableBookmarkOperationReportType(operation)) return false;
  if (input.details !== undefined && !isRecord(input.details)) return false;
  return Array.isArray(input.items)
    && input.items.every((item) => isBookmarkOperationItemResult(item));
}

function isDecodableBookmarkOperationReportType(input: unknown): input is DecodableBookmarkOperationReportType {
  return input === "move-bookmark"
    || input === "reorder-bookmark"
    || input === "move-bookmarks"
    || input === "apply-classification-preview"
    || input === "delete-bookmarks"
    || input === "save-bookmark"
    || input === "apply-import-preview"
    || input === "apply-import-preview-compatibility"
    || input === "create-category-folder"
    || input === "rename-category-folder"
    || input === "reorder-category-folder"
    || input === "delete-category-folder"
    || input === "direct-undo"
    || input === "apply-restore-preview";
}

function isBookmarkOperationItemResult(input: unknown): boolean {
  if (!isRecord(input) || !Number.isInteger(input.inputIndex) || Number(input.inputIndex) < 0) {
    return false;
  }
  if (input.status === "applied") {
    return hasExactKeys(input, ["inputIndex", "status", "code", "nativeId"])
      && typeof input.code === "string"
      && APPLIED_CODES.has(input.code)
      && typeof input.nativeId === "string";
  }
  if (input.status === "unchanged") {
    return hasExactKeys(input, ["inputIndex", "status", "code", "nativeId"])
      && typeof input.code === "string"
      && UNCHANGED_CODES.has(input.code)
      && typeof input.nativeId === "string";
  }
  if (input.status === "rejected") {
    return hasRequiredAndOnlyKeys(
      input,
      ["inputIndex", "status", "code"],
      ["nativeId", "diagnostic"]
    )
      && typeof input.code === "string"
      && ITEM_REJECTED_CODES.has(input.code)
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
      && FAILED_CODES.has(input.code)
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

const APPLIED_CODES: ReadonlySet<string> = new Set([
  "bookmark-created",
  "bookmark-moved",
  "bookmark-deleted",
  "category-folder-created",
  "category-folder-renamed",
  "category-folder-reordered",
  "category-folder-deleted",
  "restore-applied"
]);
const UNCHANGED_CODES: ReadonlySet<string> = new Set([
  "bookmark-duplicate",
  "bookmark-unchanged",
  "category-folder-reused",
  "category-folder-unchanged",
  "category-folder-order-unchanged",
  "restore-unchanged"
]);
const ITEM_REJECTED_CODES: ReadonlySet<string> = new Set([
  "category-home-unavailable",
  "category-home-invalid",
  "all-bookmarks-not-category",
  "category-folder-not-found",
  "category-title-invalid",
  "limit-exceeded",
  "category-title-conflict",
  "category-title-ambiguous",
  "uncategorized-folder-ambiguous",
  "all-bookmarks-not-destination",
  "all-bookmarks-order-unsupported",
  "bookmark-not-found",
  "source-not-bookmark",
  "target-not-bookmark",
  "destination-not-category-folder",
  "bookmark-url-invalid",
  "scope-not-category-folder",
  "bookmark-outside-scope",
  "cross-parent-reorder",
  "direct-undo-unavailable",
  "direct-undo-drifted",
  "restore-preview-unavailable",
  "restore-preview-stale"
]);
const OUTCOME_REJECTED_CODES: ReadonlySet<string> = new Set([
  ...ITEM_REJECTED_CODES,
  "all-items-rejected",
  "batch-stopped",
  "backup-unavailable",
  "plan-snapshot-unavailable"
]);
const FAILED_CODES: ReadonlySet<string> = new Set([
  "native-create-failed",
  "native-update-failed",
  "native-remove-failed",
  "native-move-failed",
  "native-effect-failed",
  "category-folder-delete-partial",
  "restore-effect-failed"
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
