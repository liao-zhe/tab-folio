import type {
  BackgroundBookmarkOperation,
  WriteThroughOutcome
} from "../background/bookmarkOperationDispatcher";
import type { PlatformTreeProjection } from "../bookmarks/categoryHomeLocator";
import type { PortableBookmarkBackupResult } from "../bookmarks/portableBookmarkBackup";
import type { SupportBundlePrepareResult } from "../diagnostics/supportDiagnostics";
import type {
  ProviderBookmarkSearchCommand,
  ProviderBookmarkSearchResponse
} from "../provider/bookmarkSearchProvider";
import type {
  ProviderConfigurationCommandResult,
  ProviderConfigurationView,
  SaveProviderConfigurationCommand
} from "../provider/providerConfiguration";
import type { TabFolioStorageCapabilityView } from "../storage/tabFolioStorageCoordinator";
import type {
  OriginatingPageContextView,
  SaveOriginatingPageOperation
} from "../background/originatingPageContext";
import type { SaveProviderWebSuggestionOperation } from "../bookmarks/providerWebSuggestionIntent";
import type {
  BackgroundBookmarkPort,
  BackgroundBookmarkTransferOutcome
} from "../extension/backgroundBookmarkPort";
import {
  assembleBackgroundBookmarkSnapshotTransferBundle,
  type BackgroundBookmarkSnapshotTransferBundle
} from "../extension/backgroundBookmarkSnapshotTransfer";
import {
  RuntimeOperationFailure,
  RuntimePortFailure,
  type RuntimePortFailureCode
} from "../extension/runtimeMessaging";

export type FloatingBookmarkWorkspaceTerminalCode = Extract<
  RuntimePortFailureCode,
  "protocol-incompatible" | "extension-context-invalidated" | "invalid-response"
>;

export type FloatingBookmarkWorkspaceState =
  | Readonly<{ status: "unavailable"; snapshot?: never }>
  | Readonly<{ status: "current"; snapshot: PlatformTreeProjection }>
  | Readonly<{ status: "uncertain"; snapshot?: PlatformTreeProjection }>
  | Readonly<{
      status: "terminal";
      code: FloatingBookmarkWorkspaceTerminalCode;
      snapshot?: PlatformTreeProjection;
    }>
  | Readonly<{ status: "disposed"; snapshot?: PlatformTreeProjection }>;

export class FloatingBookmarkWorkspaceWriteBlocked extends Error {
  readonly kind = "floating-bookmark-workspace-write-blocked";
  readonly name = "FloatingBookmarkWorkspaceWriteBlocked";

  constructor(
    readonly freshness: "unavailable" | "uncertain" | "terminal" | "disposed",
    readonly code?: FloatingBookmarkWorkspaceTerminalCode
  ) {
    super(code ? `floating-bookmark-workspace-${freshness}:${code}` : `floating-bookmark-workspace-${freshness}`);
  }
}

export type FloatingBookmarkWorkspace = Readonly<{
  hydrate(): Promise<void>;
  refresh(): Promise<void>;
  execute(operation: BackgroundBookmarkOperation): Promise<WriteThroughOutcome>;
  readOriginatingPageContext(): Promise<OriginatingPageContextView>;
  saveOriginatingPage(command: Omit<SaveOriginatingPageOperation, "type">): Promise<WriteThroughOutcome>;
  saveWebSuggestion(command: Omit<SaveProviderWebSuggestionOperation, "type">): Promise<WriteThroughOutcome>;
  readStorageCapabilities?(): Promise<TabFolioStorageCapabilityView>;
  readProviderConfiguration?(): Promise<ProviderConfigurationView>;
  saveProviderConfiguration?(command: SaveProviderConfigurationCommand): Promise<ProviderConfigurationCommandResult>;
  markProviderReviewed?(): Promise<ProviderConfigurationCommandResult>;
  requestProviderPermission?(): Promise<ProviderConfigurationCommandResult>;
  setProviderEnabled?(enabled: boolean): Promise<ProviderConfigurationCommandResult>;
  searchProviderBookmarks?(command: ProviderBookmarkSearchCommand): Promise<ProviderBookmarkSearchResponse>;
  preparePortableBookmarkBackup?(): Promise<PortableBookmarkBackupResult>;
  prepareSupportBundle?(): Promise<SupportBundlePrepareResult>;
  subscribeOriginatingPageContextInvalidation(listener: () => void): () => void;
  subscribe(listener: (state: FloatingBookmarkWorkspaceState) => void): () => void;
  state(): FloatingBookmarkWorkspaceState;
  dispose(): void;
}>;

type PortSession = {
  readonly port: BackgroundBookmarkPort;
  readonly disconnected: Promise<RuntimePortFailure>;
  resolveDisconnect(failure: RuntimePortFailure): void;
  unsubscribeInvalidation(): void;
  unsubscribeOriginatingPageContextInvalidation(): void;
  unsubscribeDisconnect(): void;
  disconnectFailure?: RuntimePortFailure;
};

export function createFloatingBookmarkWorkspace(input: Readonly<{
  connect(): BackgroundBookmarkPort;
}>): FloatingBookmarkWorkspace {
  let currentState: FloatingBookmarkWorkspaceState = { status: "unavailable" };
  const listeners = new Set<(state: FloatingBookmarkWorkspaceState) => void>();
  const originatingPageContextInvalidationListeners = new Set<() => void>();
  let activeSession: PortSession | undefined;
  let snapshotQueue: Promise<void> = Promise.resolve();
  let disposed = false;
  let invalidationPending = false;
  let invalidationFlushQueued = false;
  let invalidationRefreshScheduled = false;
  let reconnectScheduled = false;

  function notify(): void {
    for (const listener of [...listeners]) {
      try {
        listener(currentState);
      } catch {
        // Observer failures cannot redefine Workspace state or operation settlement.
      }
    }
  }

  function publish(state: FloatingBookmarkWorkspaceState): void {
    if (disposed) return;
    currentState = state;
    notify();
  }

  function installCurrent(snapshot: PlatformTreeProjection): void {
    publish({ status: "current", snapshot });
  }

  function installUncertain(snapshot: PlatformTreeProjection): void {
    publish({ status: "uncertain", snapshot });
  }

  function markUncertain(): void {
    if (currentState.status === "terminal") return;
    if (disposed) return;
    const snapshot = currentState.snapshot;
    const nextState: FloatingBookmarkWorkspaceState = snapshot
      ? { status: "uncertain", snapshot }
      : { status: "unavailable" };
    if (
      currentState.status === nextState.status
      && currentState.snapshot === nextState.snapshot
    ) return;
    publish(nextState);
  }

  function markTerminal(code: FloatingBookmarkWorkspaceTerminalCode): void {
    const snapshot = currentState.snapshot;
    publish(snapshot
      ? { status: "terminal", code, snapshot }
      : { status: "terminal", code });
  }

  function requireCurrent(): void {
    if (currentState.status !== "current") {
      throw new FloatingBookmarkWorkspaceWriteBlocked(
        currentState.status,
        currentState.status === "terminal" ? currentState.code : undefined
      );
    }
  }

  function schedule<T>(task: () => Promise<T>): Promise<T> {
    const result = snapshotQueue.then(task, task);
    snapshotQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  function openSession(): PortSession {
    const port = input.connect();
    let resolveDisconnect!: (failure: RuntimePortFailure) => void;
    const disconnected = new Promise<RuntimePortFailure>((resolve) => {
      resolveDisconnect = resolve;
    });
    const session: PortSession = {
      port,
      disconnected,
      resolveDisconnect,
      unsubscribeInvalidation: () => undefined,
      unsubscribeOriginatingPageContextInvalidation: () => undefined,
      unsubscribeDisconnect: () => undefined
    };
    activeSession = session;
    session.unsubscribeInvalidation = port.subscribeInvalidation(() => {
      if (activeSession === session) requestInvalidationRefresh();
    });
    session.unsubscribeOriginatingPageContextInvalidation = port.subscribeOriginatingPageContextInvalidation?.(() => {
      if (activeSession !== session) return;
      for (const listener of [...originatingPageContextInvalidationListeners]) listener();
    }) ?? (() => undefined);
    session.unsubscribeDisconnect = port.subscribeDisconnect((failure) => {
      disconnectSession(session, failure);
    });
    if (activeSession !== session) {
      session.unsubscribeInvalidation();
      session.unsubscribeOriginatingPageContextInvalidation();
      session.unsubscribeDisconnect();
    }
    if (session.disconnectFailure) throw session.disconnectFailure;
    return session;
  }

  function ensureSession(): PortSession {
    if (disposed) {
      throw new FloatingBookmarkWorkspaceWriteBlocked("disposed");
    }
    if (currentState.status === "terminal") {
      throw new FloatingBookmarkWorkspaceWriteBlocked("terminal", currentState.code);
    }
    try {
      return activeSession ?? openSession();
    } catch (error) {
      if (error instanceof RuntimePortFailure && isTerminalPortFailure(error.code)) {
        markTerminal(error.code);
      }
      throw error;
    }
  }

  function disconnectSession(session: PortSession, failure: RuntimePortFailure): void {
    if (session.disconnectFailure) return;
    session.disconnectFailure = failure;
    session.resolveDisconnect(failure);
    if (activeSession !== session) return;
    activeSession = undefined;
    session.unsubscribeInvalidation();
    session.unsubscribeOriginatingPageContextInvalidation();
    session.unsubscribeDisconnect();
    session.port.dispose();
    if (isTerminalPortFailure(failure.code)) {
      markTerminal(failure.code);
      return;
    }
    markUncertain();
    requestReconnect();
  }

  function throughSession<T>(session: PortSession, request: Promise<T>): Promise<T> {
    return Promise.race([
      request,
      session.disconnected.then((failure) => Promise.reject(failure))
    ]);
  }

  async function refreshNow(): Promise<void> {
    if (disposed) return;
    if (currentState.status === "terminal") {
      throw new FloatingBookmarkWorkspaceWriteBlocked("terminal", currentState.code);
    }
    const session = ensureSession();
    try {
      const transfer = await throughSession(session, session.port.read());
      const snapshot = await throughSession(session, assembleSnapshotTransfer(transfer));
      if (!disposed && activeSession === session) installCurrent(snapshot);
    } catch (error) {
      if (error instanceof RuntimePortFailure) disconnectSession(session, error);
      else markUncertain();
      throw error;
    }
  }

  async function executeNow(
    operation: BackgroundBookmarkOperation | SaveOriginatingPageOperation | SaveProviderWebSuggestionOperation
  ): Promise<WriteThroughOutcome> {
    requireCurrent();
    const session = ensureSession();
    let outcome: WriteThroughOutcome;
    try {
      const transferOutcome = await throughSession(session, session.port.execute(operation));
      outcome = await throughSession(session, installOutcomeTransfer(transferOutcome));
    } catch (error) {
      if (error instanceof RuntimePortFailure) disconnectSession(session, error);
      else markUncertain();
      throw error;
    }

    if (disposed || activeSession !== session) return outcome;
    let hasKnownSnapshot = false;
    if ("snapshot" in outcome) {
      hasKnownSnapshot = true;
      if (outcome.status === "indeterminate") installUncertain(outcome.snapshot);
      else installCurrent(outcome.snapshot);
    } else {
      markUncertain();
    }
    if (!hasKnownSnapshot || outcome.status === "indeterminate") {
      requestInvalidationRefresh();
    }
    return outcome;
  }

  async function assembleSnapshotTransfer(
    transfer: BackgroundBookmarkSnapshotTransferBundle
  ): Promise<PlatformTreeProjection> {
    const assembled = await assembleBackgroundBookmarkSnapshotTransferBundle(transfer);
    if (assembled.ok) return assembled.snapshot;
    throw new RuntimeOperationFailure(assembled.code);
  }

  async function installOutcomeTransfer(
    transferOutcome: BackgroundBookmarkTransferOutcome
  ): Promise<WriteThroughOutcome> {
    const { transfer, ...outcome } = transferOutcome;
    if (transfer === undefined) {
      if (outcome.status === "completed" || outcome.status === "partial") {
        throw new RuntimeOperationFailure("invalid-transfer");
      }
      return outcome as WriteThroughOutcome;
    }
    const snapshot = await assembleSnapshotTransfer(transfer);
    return { ...outcome, snapshot } as WriteThroughOutcome;
  }

  function requestInvalidationRefresh(): void {
    if (disposed) return;
    invalidationPending = true;
    if (invalidationFlushQueued || invalidationRefreshScheduled) return;
    invalidationFlushQueued = true;
    queueMicrotask(() => {
      invalidationFlushQueued = false;
      if (disposed || invalidationRefreshScheduled) return;
      invalidationRefreshScheduled = true;
      const refresh = schedule(async () => {
        invalidationPending = false;
        await refreshNow();
      });
      void refresh.then(
        () => finishInvalidationRefresh(),
        () => finishInvalidationRefresh()
      );
    });
  }

  function finishInvalidationRefresh(): void {
    invalidationRefreshScheduled = false;
    if (invalidationPending) requestInvalidationRefresh();
  }

  function requestReconnect(): void {
    if (disposed || reconnectScheduled) return;
    reconnectScheduled = true;
    const reconnect = schedule(refreshNow);
    void reconnect.then(
      () => { reconnectScheduled = false; },
      () => { reconnectScheduled = false; }
    );
  }

  async function readOriginatingPageContext(): Promise<OriginatingPageContextView> {
    if (disposed) {
      throw new FloatingBookmarkWorkspaceWriteBlocked("disposed");
    }
    if (currentState.status === "terminal") {
      throw new FloatingBookmarkWorkspaceWriteBlocked("terminal", currentState.code);
    }
    const session = ensureSession();
    try {
      if (session.port.readOriginatingPageContext === undefined) {
        return { status: "unavailable", code: "source-context-required" };
      }
      return await throughSession(session, session.port.readOriginatingPageContext());
    } catch (error) {
      if (error instanceof RuntimePortFailure) disconnectSession(session, error);
      throw error;
    }
  }

  async function prepareSupportBundle(): Promise<SupportBundlePrepareResult> {
    if (disposed) {
      throw new FloatingBookmarkWorkspaceWriteBlocked("disposed");
    }
    if (currentState.status === "terminal") {
      throw new FloatingBookmarkWorkspaceWriteBlocked("terminal", currentState.code);
    }
    const session = ensureSession();
    try {
      if (session.port.prepareSupportBundle === undefined) {
        throw new RuntimeOperationFailure("invalid-response");
      }
      return await throughSession(session, session.port.prepareSupportBundle());
    } catch (error) {
      if (error instanceof RuntimePortFailure) disconnectSession(session, error);
      throw error;
    }
  }

  function ensureReadableSession(): PortSession {
    if (disposed) {
      throw new FloatingBookmarkWorkspaceWriteBlocked("disposed");
    }
    if (currentState.status === "terminal") {
      throw new FloatingBookmarkWorkspaceWriteBlocked("terminal", currentState.code);
    }
    return ensureSession();
  }

  async function readStorageCapabilities(): Promise<TabFolioStorageCapabilityView> {
    const session = ensureReadableSession();
    try {
      if (session.port.readStorageCapabilities === undefined) {
        throw new RuntimeOperationFailure("unknown-operation");
      }
      return await throughSession(session, session.port.readStorageCapabilities());
    } catch (error) {
      if (error instanceof RuntimePortFailure) disconnectSession(session, error);
      throw error;
    }
  }

  async function readProviderConfiguration(): Promise<ProviderConfigurationView> {
    const session = ensureReadableSession();
    try {
      if (session.port.readProviderConfiguration === undefined) {
        return { status: "unavailable" };
      }
      return await throughSession(session, session.port.readProviderConfiguration());
    } catch (error) {
      if (error instanceof RuntimePortFailure) disconnectSession(session, error);
      throw error;
    }
  }

  async function saveProviderConfiguration(
    command: SaveProviderConfigurationCommand
  ): Promise<ProviderConfigurationCommandResult> {
    const session = ensureReadableSession();
    try {
      if (session.port.saveProviderConfiguration === undefined) {
        return { ok: false, code: "provider-storage-unavailable", value: { status: "unavailable" } };
      }
      return await throughSession(session, session.port.saveProviderConfiguration(command));
    } catch (error) {
      if (error instanceof RuntimePortFailure) disconnectSession(session, error);
      throw error;
    }
  }

  async function markProviderReviewed(): Promise<ProviderConfigurationCommandResult> {
    const session = ensureReadableSession();
    try {
      if (session.port.markProviderReviewed === undefined) {
        return { ok: false, code: "provider-storage-unavailable", value: { status: "unavailable" } };
      }
      return await throughSession(session, session.port.markProviderReviewed());
    } catch (error) {
      if (error instanceof RuntimePortFailure) disconnectSession(session, error);
      throw error;
    }
  }

  async function requestProviderPermission(): Promise<ProviderConfigurationCommandResult> {
    const session = ensureReadableSession();
    try {
      if (session.port.requestProviderPermission === undefined) {
        return { ok: false, code: "provider-storage-unavailable", value: { status: "unavailable" } };
      }
      return await throughSession(session, session.port.requestProviderPermission());
    } catch (error) {
      if (error instanceof RuntimePortFailure) disconnectSession(session, error);
      throw error;
    }
  }

  async function setProviderEnabled(enabled: boolean): Promise<ProviderConfigurationCommandResult> {
    const session = ensureReadableSession();
    try {
      if (session.port.setProviderEnabled === undefined) {
        return { ok: false, code: "provider-storage-unavailable", value: { status: "unavailable" } };
      }
      return await throughSession(session, session.port.setProviderEnabled(enabled));
    } catch (error) {
      if (error instanceof RuntimePortFailure) disconnectSession(session, error);
      throw error;
    }
  }

  async function searchProviderBookmarks(
    command: ProviderBookmarkSearchCommand
  ): Promise<ProviderBookmarkSearchResponse> {
    const session = ensureReadableSession();
    try {
      if (session.port.searchProviderBookmarks === undefined) {
        return { status: "snapshot-unavailable", code: "native-read-failed" };
      }
      return await throughSession(session, session.port.searchProviderBookmarks(command));
    } catch (error) {
      if (error instanceof RuntimePortFailure) disconnectSession(session, error);
      throw error;
    }
  }
  async function preparePortableBookmarkBackup(): Promise<PortableBookmarkBackupResult> {
    if (disposed) {
      throw new FloatingBookmarkWorkspaceWriteBlocked("disposed");
    }
    if (currentState.status === "terminal") {
      throw new FloatingBookmarkWorkspaceWriteBlocked("terminal", currentState.code);
    }
    const session = ensureSession();
    try {
      if (session.port.preparePortableBookmarkBackup === undefined) {
        throw new RuntimeOperationFailure("unknown-operation");
      }
      return await throughSession(session, session.port.preparePortableBookmarkBackup());
    } catch (error) {
      if (error instanceof RuntimePortFailure) disconnectSession(session, error);
      throw error;
    }
  }
  function refresh(): Promise<void> {
    if (disposed) {
      return Promise.reject(new FloatingBookmarkWorkspaceWriteBlocked("disposed"));
    }
    if (currentState.status === "terminal") {
      return Promise.reject(new FloatingBookmarkWorkspaceWriteBlocked("terminal", currentState.code));
    }
    return schedule(refreshNow);
  }

  return {
    hydrate: refresh,
    refresh,
    execute(operation) {
      try {
        requireCurrent();
      } catch (error) {
        return Promise.reject(error);
      }
      return schedule(() => executeNow(operation));
    },
    readOriginatingPageContext,
    saveOriginatingPage(command) {
      try {
        requireCurrent();
      } catch (error) {
        return Promise.reject(error);
      }
      return schedule(() => executeNow({ type: "save-originating-page", ...command } as SaveOriginatingPageOperation));
    },
    saveWebSuggestion(command) {
      try {
        requireCurrent();
      } catch (error) {
        return Promise.reject(error);
      }
      return schedule(() => executeNow({ type: "save-web-suggestion", ...command } as SaveProviderWebSuggestionOperation));
    },
    readStorageCapabilities() {
      return schedule(readStorageCapabilities);
    },
    readProviderConfiguration() {
      return schedule(readProviderConfiguration);
    },
    saveProviderConfiguration(command) {
      return schedule(() => saveProviderConfiguration(command));
    },
    markProviderReviewed() {
      return schedule(markProviderReviewed);
    },
    requestProviderPermission() {
      return schedule(requestProviderPermission);
    },
    setProviderEnabled(enabled) {
      return schedule(() => setProviderEnabled(enabled));
    },
    searchProviderBookmarks(command) {
      return schedule(() => searchProviderBookmarks(command));
    },
    preparePortableBookmarkBackup() {
      return schedule(preparePortableBookmarkBackup);
    },
    prepareSupportBundle() {
      return schedule(prepareSupportBundle);
    },
    subscribeOriginatingPageContextInvalidation(listener) {
      if (disposed) return () => undefined;
      originatingPageContextInvalidationListeners.add(listener);
      return () => originatingPageContextInvalidationListeners.delete(listener);
    },
    subscribe(listener) {
      if (disposed) return () => undefined;
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    state: () => currentState,
    dispose() {
      if (disposed) return;
      disposed = true;
      invalidationPending = false;
      const session = activeSession;
      activeSession = undefined;
      session?.unsubscribeInvalidation();
      session?.unsubscribeOriginatingPageContextInvalidation();
      session?.unsubscribeDisconnect();
      session?.port.dispose();
      const snapshot = currentState.snapshot;
      currentState = snapshot
        ? { status: "disposed", snapshot }
        : { status: "disposed" };
      notify();
      originatingPageContextInvalidationListeners.clear();
      listeners.clear();
    }
  };
}

function isTerminalPortFailure(
  code: RuntimePortFailureCode
): code is FloatingBookmarkWorkspaceTerminalCode {
  return code === "protocol-incompatible"
    || code === "extension-context-invalidated"
    || code === "invalid-response";
}
