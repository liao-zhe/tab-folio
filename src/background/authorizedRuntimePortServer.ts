import type {
  BackgroundBookmarkOperation,
  BookmarkOperationDispatcher
} from "./bookmarkOperationDispatcher";
import type {
  OriginatingPageContextView,
  SaveOriginatingPageOperation
} from "./originatingPageContext";
import type { PlatformTreeProjection } from "../bookmarks/categoryHomeLocator";
import { providerWebSuggestionSaveToBookmarkIntent } from "../bookmarks/providerWebSuggestionIntent";
import { buildPortableBookmarkBackup } from "../bookmarks/portableBookmarkBackup";
import {
  createSupportDiagnosticsRing,
  prepareSupportBundle,
  type SupportBundlePrepareResult,
  type SupportDiagnosticEventInput
} from "../diagnostics/supportDiagnostics";
import {
  createProviderBookmarkSearchUnavailableResponse,
  type ProviderBookmarkSearchCommand,
  type ProviderBookmarkSearchResponse
} from "../provider/bookmarkSearchProvider";
import type {
  ProviderConfigurationCommandResult,
  ProviderConfigurationView,
  SaveProviderConfigurationCommand
} from "../provider/providerConfiguration";
import {
  UNAVAILABLE_STORAGE_CAPABILITIES,
  type TabFolioStorageCapabilityView
} from "../storage/tabFolioStorageCoordinator";
import {
  createBackgroundBookmarkSnapshotTransferReference,
  encodeBackgroundBookmarkSnapshotTransfer,
  type BackgroundBookmarkSnapshotTransferLimits
} from "../extension/backgroundBookmarkSnapshotTransfer";
import {
  BACKGROUND_BOOKMARK_PORT_NAME,
  createBackgroundBookmarkHandshakeReady,
  createBackgroundBookmarkInvalidation,
  createBackgroundBookmarkOriginatingPageContextInvalidation,
  createBackgroundBookmarkRequestDecoder,
  createBackgroundBookmarkWireResponse,
  decodeBackgroundBookmarkHandshake,
  type BackgroundBookmarkBoundaryFailureCode,
  type BackgroundBookmarkWireCommand
} from "../extension/backgroundBookmarkProtocol";

export type AuthorizedRuntimeConnection = Readonly<{
  id?: string;
  frameId?: number;
  url?: string;
}>;

export type AuthorizedRuntimeEvent<TArgs extends unknown[]> = Readonly<{
  addListener(listener: (...args: TArgs) => void): void;
  removeListener(listener: (...args: TArgs) => void): void;
}>;

export type AuthorizedRuntimePort = Readonly<{
  name: string;
  sender?: AuthorizedRuntimeConnection;
  onMessage: AuthorizedRuntimeEvent<[unknown]>;
  onDisconnect: AuthorizedRuntimeEvent<[]>;
  postMessage(message: unknown): void;
  disconnect(): void;
}>;

export type AuthorizedRuntimePortServerRuntime = Readonly<{
  id: string;
  getURL(path: string): string;
  onConnect: AuthorizedRuntimeEvent<[AuthorizedRuntimePort]>;
}>;

export type AuthorizedRuntimePortServer = Readonly<{
  dispose(): void;
}>;

export type AuthorizedRuntimePortStorageCoordinator = Readonly<{
  initialize(): Promise<Readonly<{ capabilities: TabFolioStorageCapabilityView }>>;
  readCapabilities(): Promise<TabFolioStorageCapabilityView>;
}>;

export type AuthorizedRuntimePortProviderBookmarkSearch = Readonly<{
  search(command: ProviderBookmarkSearchCommand & Readonly<{ type: "search-provider-bookmarks" }>): Promise<ProviderBookmarkSearchResponse>;
}>;

export type AuthorizedRuntimePortSupportDiagnostics = Readonly<{
  prepare(): SupportBundlePrepareResult | Promise<SupportBundlePrepareResult>;
  record?(event: SupportDiagnosticEventInput): void;
}>;

export type AuthorizedRuntimePortProviderConfiguration = Readonly<{
  initialize(): Promise<ProviderConfigurationView>;
  readPublicView(): Promise<ProviderConfigurationView>;
  save(command: SaveProviderConfigurationCommand): Promise<ProviderConfigurationCommandResult>;
  markReviewed(): Promise<ProviderConfigurationCommandResult>;
  requestPermission(): Promise<ProviderConfigurationCommandResult>;
  setEnabled(enabled: boolean): Promise<ProviderConfigurationCommandResult>;
}>;

export function installAuthorizedRuntimePortServer(input: Readonly<{
  runtime: AuthorizedRuntimePortServerRuntime;
  dispatcher: BookmarkOperationDispatcher;
  invalidation?: Readonly<{
    subscribe(listener: () => void): () => void;
  }>;
  nextSnapshotId?: () => string;
  snapshotTransferLimits?: BackgroundBookmarkSnapshotTransferLimits;
  storage?: AuthorizedRuntimePortStorageCoordinator;
  providerConfiguration?: AuthorizedRuntimePortProviderConfiguration;
  providerBookmarkSearch?: AuthorizedRuntimePortProviderBookmarkSearch;
  supportDiagnostics?: AuthorizedRuntimePortSupportDiagnostics;
  originatingPageContext?: Readonly<{
    read(): Promise<OriginatingPageContextView>;
    resolveSave(command: SaveOriginatingPageOperation): Promise<Readonly<{ ok: true; operation: BackgroundBookmarkOperation }> | Readonly<{ ok: false; code: BackgroundBookmarkBoundaryFailureCode }>>;
    invalidation?: Readonly<{
      subscribe(listener: () => void): () => void;
    }>;
  }>;
}>): AuthorizedRuntimePortServer {
  const activeConnections = new Set<() => void>();
  let disposed = false;
  let storageInitialization: Promise<Readonly<{ capabilities: TabFolioStorageCapabilityView }>> | undefined;
  const awaitStorageInitialization = () => {
    storageInitialization ??= input.storage?.initialize();
    return storageInitialization;
  };
  const nextSnapshotId = input.nextSnapshotId ?? randomId;
  const onConnect = (port: AuthorizedRuntimePort) => {
    if (port.name !== BACKGROUND_BOOKMARK_PORT_NAME) return;
    const sender = port.sender;
    if (
      sender?.id !== input.runtime.id
      || sender.frameId !== 0
      || sender.url !== input.runtime.getURL("floating.html")
    ) {
      try {
        input.supportDiagnostics?.record?.({ kind: "boundary-failure", code: "forbidden-caller" });
        port.postMessage({ ok: false, code: "forbidden-caller" });
      } catch {
        // The unauthorized caller still gets closed below.
      }
      disconnectPort(port);
      return;
    }

    let connected = true;
    let unsubscribeInvalidation: () => void = () => undefined;
    let unsubscribeOriginatingPageContextInvalidation: () => void = () => undefined;
    let handleMessage: (message: unknown) => void;
    let terminateConnection!: () => void;
    const cleanupConnection = () => {
      if (!connected) return;
      connected = false;
      unsubscribeInvalidation();
      unsubscribeOriginatingPageContextInvalidation();
      port.onMessage.removeListener(handleMessage);
      port.onDisconnect.removeListener(onDisconnect);
      activeConnections.delete(terminateConnection);
    };
    terminateConnection = () => {
      if (!connected) return;
      cleanupConnection();
      disconnectPort(port);
    };
    const postOrTerminate = (message: unknown): boolean => {
      if (!connected) return false;
      try {
        port.postMessage(message);
        return true;
      } catch {
        terminateConnection();
        return false;
      }
    };
    const replaceMessageHandler = (nextHandler: (message: unknown) => void) => {
      port.onMessage.removeListener(handleMessage);
      handleMessage = nextHandler;
      if (connected) port.onMessage.addListener(handleMessage);
    };
    const onDisconnect = () => {
      cleanupConnection();
    };
    const onHandshake = (message: unknown) => {
      if (!connected) return;
      const decoded = decodeBackgroundBookmarkHandshake(message);
      if (!decoded.ok) {
        input.supportDiagnostics?.record?.({ kind: "boundary-failure", code: decoded.code });
        postOrTerminate(decoded);
        terminateConnection();
        return;
      }

      const requestDecoder = createBackgroundBookmarkRequestDecoder(decoded.value);
      let requestQueue = Promise.resolve();
      const schedule = (work: () => void | Promise<void>) => {
        const result = requestQueue.then(work, work);
        requestQueue = result.then(
          () => undefined,
          () => terminateConnection()
        );
      };
      const onRequest = (request: unknown) => {
        if (!connected) return;
        const requestResult = requestDecoder.decode(request);
        if (!requestResult.ok) {
          input.supportDiagnostics?.record?.({ kind: "boundary-failure", code: requestResult.code });
          schedule(() => {
            postOrTerminate(requestResult);
          });
          return;
        }

        schedule(async () => {
          if (!connected) return;
          const command = requestResult.value.command;
          if (command.type === "read-storage-capabilities") {
            const value = input.storage === undefined
              ? UNAVAILABLE_STORAGE_CAPABILITIES
              : (await awaitStorageInitialization(), await input.storage.readCapabilities());
            postOrTerminate(createBackgroundBookmarkWireResponse(
              decoded.value,
              requestResult.value.requestId,
              { ok: true, value }
            ));
            return;
          }

          if (isProviderConfigurationCommand(command)) {
            if (input.storage !== undefined) await awaitStorageInitialization();
            const value = input.providerConfiguration === undefined
              ? unavailableProviderConfigurationResult(command.type)
              : await executeProviderConfigurationCommand(input.providerConfiguration, command);
            postOrTerminate(createBackgroundBookmarkWireResponse(
              decoded.value,
              requestResult.value.requestId,
              { ok: true, value }
            ));
            return;
          }

          if (command.type === "search-provider-bookmarks") {
            const value = input.providerBookmarkSearch === undefined
              ? await executeUnavailableProviderBookmarkSearch(command)
              : await input.providerBookmarkSearch.search(command);
            postOrTerminate(createBackgroundBookmarkWireResponse(
              decoded.value,
              requestResult.value.requestId,
              { ok: true, value }
            ));
            return;
          }

          if (command.type === "prepare-support-bundle") {
            const value = input.supportDiagnostics === undefined
              ? prepareSupportBundle({
                  ring: createSupportDiagnosticsRing(),
                  build: { browserFamily: "unknown", extensionVersion: "0.1.0", buildId: "tabfolio-0.1.0-runtime" }
                })
              : await input.supportDiagnostics.prepare();
            postOrTerminate(createBackgroundBookmarkWireResponse(
              decoded.value,
              requestResult.value.requestId,
              { ok: true, value }
            ));
            return;
          }

          if (command.type === "prepare-portable-bookmark-backup") {
            const snapshot = await input.dispatcher.readSnapshot();
            const value = snapshot.status === "available"
              ? buildPortableBookmarkBackup(snapshot.snapshot)
              : { status: "snapshot-unavailable" as const, code: snapshot.code, diagnostic: snapshot.diagnostic };
            postOrTerminate(createBackgroundBookmarkWireResponse(
              decoded.value,
              requestResult.value.requestId,
              { ok: true, value }
            ));
            return;
          }

          if (input.storage !== undefined) await awaitStorageInitialization();

          if (command.type === "read-originating-page-context") {
            const value = input.originatingPageContext === undefined
              ? { status: "unavailable", code: "source-context-required" } as const
              : await input.originatingPageContext.read();
            postOrTerminate(createBackgroundBookmarkWireResponse(
              decoded.value,
              requestResult.value.requestId,
              { ok: true, value }
            ));
            return;
          }

          let dispatchCommand: BackgroundBookmarkOperation | undefined;
          if (command.type === "read-snapshot") {
            dispatchCommand = undefined;
          } else if (command.type === "save-originating-page") {
            if (input.originatingPageContext === undefined) {
              postOrTerminate(createBackgroundBookmarkWireResponse(
                decoded.value,
                requestResult.value.requestId,
                { ok: false, code: "source-context-required" }
              ));
              return;
            }
            const resolved = await input.originatingPageContext.resolveSave(command);
            if (!connected) return;
            if (!resolved.ok) {
              postOrTerminate(createBackgroundBookmarkWireResponse(
                decoded.value,
                requestResult.value.requestId,
                { ok: false, code: resolved.code }
              ));
              return;
            }
            dispatchCommand = resolved.operation;
          } else if (command.type === "save-web-suggestion") {
            dispatchCommand = providerWebSuggestionSaveToBookmarkIntent(command);
          } else {
            dispatchCommand = command;
          }

          if (dispatchCommand !== undefined) {
            const preflight = await input.dispatcher.readSnapshot();
            if (!connected) return;
            if (preflight.status === "available") {
              const withinLimits = await snapshotWithinTransferLimits(
                decoded.value.sessionId,
                preflight.snapshot
              );
              if (!withinLimits) {
                postOrTerminate(createBackgroundBookmarkWireResponse(
                  decoded.value,
                  requestResult.value.requestId,
                  { ok: false, code: "snapshot-limit-exceeded" }
                ));
                return;
              }
            }
          }
          const result = dispatchCommand === undefined
            ? await input.dispatcher.readSnapshot()
            : await input.dispatcher.dispatch(dispatchCommand);
          if (!connected) return;
          await postResultTransfer(
            decoded.value,
            requestResult.value.requestId,
            result
          );
        });
      };
      replaceMessageHandler(onRequest);
      if (!postOrTerminate(createBackgroundBookmarkHandshakeReady(decoded.value))) return;
      unsubscribeInvalidation = input.invalidation?.subscribe(() => {
        postOrTerminate(createBackgroundBookmarkInvalidation(decoded.value));
      }) ?? (() => undefined);
      unsubscribeOriginatingPageContextInvalidation = input.originatingPageContext?.invalidation?.subscribe(() => {
        postOrTerminate(createBackgroundBookmarkOriginatingPageContextInvalidation(decoded.value));
      }) ?? (() => undefined);
    };
    handleMessage = onHandshake;
    activeConnections.add(terminateConnection);
    port.onDisconnect.addListener(onDisconnect);
    port.onMessage.addListener(handleMessage);

    async function executeUnavailableProviderBookmarkSearch(
      command: ProviderBookmarkSearchCommand & Readonly<{ type: "search-provider-bookmarks" }>
    ): Promise<ProviderBookmarkSearchResponse> {
      const snapshot = await input.dispatcher.readSnapshot();
      if (snapshot.status !== "available") return { status: "snapshot-unavailable", code: "native-read-failed" };
      return createProviderBookmarkSearchUnavailableResponse(snapshot.snapshot, command);
    }

    async function postResultTransfer(
      handshake: Parameters<typeof createBackgroundBookmarkWireResponse>[0],
      requestId: string,
      result: Awaited<ReturnType<BookmarkOperationDispatcher["readSnapshot"]>>
        | Awaited<ReturnType<BookmarkOperationDispatcher["dispatch"]>>
    ): Promise<void> {
      const encoded = await encodeResultTransfer(handshake.sessionId, result);
      if (!encoded.ok) {
        postOrTerminate(createBackgroundBookmarkWireResponse(
          handshake,
          requestId,
          { ok: false, code: "snapshot-limit-exceeded" }
        ));
        return;
      }
      if (!postOrTerminate(createBackgroundBookmarkWireResponse(
        handshake,
        requestId,
        {
          ok: true,
          value: encoded.value
        }
      ))) return;
      if (encoded.transfer === undefined) return;
      if (!postOrTerminate(encoded.transfer.header)) return;
      for (const frame of encoded.transfer.frames) {
        if (!postOrTerminate(frame)) return;
      }
    }
  };

  async function snapshotWithinTransferLimits(
    sessionId: string,
    snapshot: PlatformTreeProjection
  ): Promise<boolean> {
    const transfer = await encodeBackgroundBookmarkSnapshotTransfer(snapshot, {
      sessionId,
      snapshotId: "preflight",
      limits: input.snapshotTransferLimits
    });
    return transfer.ok;
  }

  async function encodeResultTransfer(
    sessionId: string,
    result: Awaited<ReturnType<BookmarkOperationDispatcher["readSnapshot"]>>
      | Awaited<ReturnType<BookmarkOperationDispatcher["dispatch"]>>
  ): Promise<Readonly<{ ok: true; value: unknown; transfer?: Awaited<ReturnType<typeof encodeBackgroundBookmarkSnapshotTransfer>> & { ok: true } }>
    | Readonly<{ ok: false }>> {
    if ("snapshot" in result) {
      const { snapshot, ...rest } = result;
      if (result.status === "indeterminate") return { ok: true, value: rest };
      return encodeSnapshotValue(sessionId, snapshot, rest);
    }
    return { ok: true, value: result };
  }

  async function encodeSnapshotValue(
    sessionId: string,
    snapshot: PlatformTreeProjection,
    rest: Record<string, unknown>
  ): Promise<Readonly<{ ok: true; value: unknown; transfer: Awaited<ReturnType<typeof encodeBackgroundBookmarkSnapshotTransfer>> & { ok: true } }>
    | Readonly<{ ok: false }>> {
    const transfer = await encodeBackgroundBookmarkSnapshotTransfer(snapshot, {
      sessionId,
      snapshotId: nextSnapshotId(),
      limits: input.snapshotTransferLimits
    });
    if (!transfer.ok) return { ok: false };
    return {
      ok: true,
      value: { ...rest, snapshotTransfer: createBackgroundBookmarkSnapshotTransferReference(transfer.header) },
      transfer
    };
  };

  input.runtime.onConnect.addListener(onConnect);
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      input.runtime.onConnect.removeListener(onConnect);
      for (const terminateConnection of [...activeConnections]) {
        terminateConnection();
      }
    }
  };
}


type ProviderConfigurationWireCommand = Extract<BackgroundBookmarkWireCommand, {
  type: "read-provider-configuration"
    | "save-provider-configuration"
    | "mark-provider-reviewed"
    | "request-provider-permission"
    | "set-provider-enabled";
}>;

function isProviderConfigurationCommand(command: BackgroundBookmarkWireCommand): command is ProviderConfigurationWireCommand {
  return command.type === "read-provider-configuration"
    || command.type === "save-provider-configuration"
    || command.type === "mark-provider-reviewed"
    || command.type === "request-provider-permission"
    || command.type === "set-provider-enabled";
}

async function executeProviderConfigurationCommand(
  providerConfiguration: AuthorizedRuntimePortProviderConfiguration,
  command: ProviderConfigurationWireCommand
): Promise<ProviderConfigurationView | ProviderConfigurationCommandResult> {
  await providerConfiguration.initialize();
  if (command.type === "read-provider-configuration") return providerConfiguration.readPublicView();
  if (command.type === "save-provider-configuration") {
    return providerConfiguration.save({
      endpointBase: command.endpointBase,
      model: command.model,
      credential: command.credential
    });
  }
  if (command.type === "mark-provider-reviewed") return providerConfiguration.markReviewed();
  if (command.type === "request-provider-permission") return providerConfiguration.requestPermission();
  if (command.type === "set-provider-enabled") return providerConfiguration.setEnabled(command.enabled);
  return unavailableProviderConfigurationResult("unknown-provider-command");
}

function unavailableProviderConfigurationResult(
  commandType: string
): ProviderConfigurationView | ProviderConfigurationCommandResult {
  const value: ProviderConfigurationView = { status: "unavailable" };
  return commandType === "read-provider-configuration"
    ? value
    : { ok: false, code: "provider-storage-unavailable", value };
}

function disconnectPort(port: AuthorizedRuntimePort): void {
  try {
    port.disconnect();
  } catch {
    // The connection is already terminal.
  }
}

function randomId(): string {
  return globalThis.crypto.randomUUID();
}
