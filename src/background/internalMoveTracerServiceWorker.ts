import {
  installAuthorizedRuntimePortServer,
  type AuthorizedRuntimePortServer,
  type AuthorizedRuntimePortServerRuntime
} from "./authorizedRuntimePortServer";
import {
  createChromiumNativeBookmarkAdapter
} from "./chromiumNativeBookmarkAdapter";
import { createProductionBookmarkOperationDispatcher } from "./productionBookmarkOperationDispatcher";
import { adaptChromiumBookmarkTree } from "../bookmarks/platformBookmarkAdapters";
import { projectCanonicalTree } from "../bookmarks/canonicalTree";
import {
  createTabFolioStorageCoordinator,
  type NativeCategoryFolderSummary,
  type TabFolioLocalStorageArea
} from "../storage/tabFolioStorageCoordinator";
import { createBackgroundProviderBookmarkSearch } from "../provider/bookmarkSearchProvider";
import { createSupportDiagnosticsRing, prepareSupportBundle } from "../diagnostics/supportDiagnostics";
import { extensionOriginWorkspaceArtifact } from "../internalTracer/internalMoveTracerArtifact";
import {
  createChromiumProviderHostPermissionController,
  createProviderConfigurationService as createBackgroundProviderConfigurationService,
  type ChromiumProviderPermissionsApi
} from "../provider/providerConfiguration";
import {
  createSessionOriginatingPageContextRepository,
  readOriginatingPageContextView,
  resolveOriginatingPageSaveOperation,
  type OriginatingPageContextRepository,
  type OriginatingPageContextTabs,
  type OriginatingPageSessionStorageArea
} from "./originatingPageContext";
import {
  createSessionOriginatingPageWorkspaceWindowRepository,
  installOriginatingPageActionController,
  type OriginatingPageActionApi,
  type OriginatingPageActionController,
  type OriginatingPageActionTabs,
  type OriginatingPageActionWindows,
  type OriginatingPageWorkspaceWindowRepository
} from "./originatingPageActionController";

export type InternalMoveTracerServiceWorkerInput = Readonly<{
  runtime: AuthorizedRuntimePortServerRuntime;
  action?: OriginatingPageActionApi;
  tabs?: OriginatingPageActionTabs & OriginatingPageContextTabs;
  windows?: OriginatingPageActionWindows;
  sessionStorage?: OriginatingPageSessionStorageArea;
  localStorage?: TabFolioLocalStorageArea;
  permissions?: ChromiumProviderPermissionsApi;
  createNativeBookmarks?: typeof createChromiumNativeBookmarkAdapter;
  createDispatcher?: typeof createProductionBookmarkOperationDispatcher;
  installServer?: typeof installAuthorizedRuntimePortServer;
  installActionController?: typeof installOriginatingPageActionController;
  createOriginatingPageContextRepository?: (storage: OriginatingPageSessionStorageArea) => OriginatingPageContextRepository;
  createOriginatingPageWorkspaceWindowRepository?: (storage: OriginatingPageSessionStorageArea) => OriginatingPageWorkspaceWindowRepository;
  createStorageCoordinator?: typeof createTabFolioStorageCoordinator;
  createProviderConfigurationService?: typeof createBackgroundProviderConfigurationService;
  createProviderHostPermissionController?: typeof createChromiumProviderHostPermissionController;
  createProviderBookmarkSearch?: typeof createBackgroundProviderBookmarkSearch;
}>;

export function installInternalMoveTracerServiceWorker({
  runtime,
  action,
  tabs,
  windows,
  sessionStorage,
  localStorage,
  permissions,
  createNativeBookmarks = createChromiumNativeBookmarkAdapter,
  createDispatcher = createProductionBookmarkOperationDispatcher,
  installServer = installAuthorizedRuntimePortServer,
  installActionController = installOriginatingPageActionController,
  createOriginatingPageContextRepository = createSessionOriginatingPageContextRepository,
  createOriginatingPageWorkspaceWindowRepository = createSessionOriginatingPageWorkspaceWindowRepository,
  createStorageCoordinator = createTabFolioStorageCoordinator,
  createProviderConfigurationService = createBackgroundProviderConfigurationService,
  createProviderHostPermissionController = createChromiumProviderHostPermissionController,
  createProviderBookmarkSearch = createBackgroundProviderBookmarkSearch
}: InternalMoveTracerServiceWorkerInput): AuthorizedRuntimePortServer {
  const nativeBookmarks = createNativeBookmarks();
  const dispatcher = createDispatcher({
    adapter: nativeBookmarks,
    projectTree: adaptChromiumBookmarkTree
  });
  const storageCoordinator = localStorage === undefined
    ? undefined
    : createStorageCoordinator({
        localStorage,
        readNativeCategoryFolders: async () => readNativeCategoryFolders(nativeBookmarks)
      });
  const providerConfiguration = localStorage === undefined || permissions === undefined
    ? undefined
    : createProviderConfigurationService({
        localStorage,
        permissions: createProviderHostPermissionController(permissions),
        ...(storageCoordinator === undefined ? {} : { migrationLedger: storageCoordinator.migrationLedger })
      });
  const providerBookmarkSearch = providerConfiguration === undefined
    ? undefined
    : createProviderBookmarkSearch({
        service: providerConfiguration,
        readSnapshot: () => dispatcher.readSnapshot(),
        ...(storageCoordinator === undefined ? {} : { categoryMetadata: storageCoordinator })
      });
  const diagnosticsRing = createSupportDiagnosticsRing();
  diagnosticsRing.record({
    kind: "capability-state",
    browserFamily: extensionOriginWorkspaceArtifact.buildMetadata.browserFamily,
    build: {
      extensionVersion: extensionOriginWorkspaceArtifact.buildMetadata.extensionVersion,
      buildId: extensionOriginWorkspaceArtifact.buildMetadata.buildId
    },
    protocol: { runtimeProtocolMajor: extensionOriginWorkspaceArtifact.buildMetadata.runtimeProtocolMajor },
    capability: { name: "runtime", state: "available" }
  });
  const supportDiagnostics = {
    record: (event: Parameters<typeof diagnosticsRing.record>[0]) => {
      void diagnosticsRing.record(event);
    },
    async prepare() {
      const storage = storageCoordinator === undefined ? undefined : await storageCoordinator.readCapabilities().catch(() => undefined);
      const provider = providerConfiguration === undefined ? undefined : await providerConfiguration.readPublicView().catch(() => undefined);
      return prepareSupportBundle({
        ring: diagnosticsRing,
        build: {
          browserFamily: extensionOriginWorkspaceArtifact.buildMetadata.browserFamily,
          extensionVersion: extensionOriginWorkspaceArtifact.buildMetadata.extensionVersion,
          buildId: extensionOriginWorkspaceArtifact.buildMetadata.buildId
        },
        storage,
        provider
      });
    }
  };

  const contextRepository = sessionStorage === undefined
    ? undefined
    : createOriginatingPageContextRepository(sessionStorage);
  const workspaceWindowRepository = sessionStorage === undefined
    ? undefined
    : createOriginatingPageWorkspaceWindowRepository(sessionStorage);
  const contextInvalidationListeners = new Set<() => void>();
  const notifyContextChanged = () => {
    for (const listener of [...contextInvalidationListeners]) listener();
  };

  const actionController: OriginatingPageActionController | undefined = (
    contextRepository !== undefined
    && action !== undefined
    && tabs !== undefined
    && windows !== undefined
  )
    ? installActionController({
        action,
        runtime,
        tabs,
        windows,
        repository: contextRepository,
        ...(workspaceWindowRepository === undefined ? {} : { workspaceWindowRepository }),
        onContextChanged: notifyContextChanged
      })
    : undefined;

  const server = installServer({
    runtime,
    dispatcher,
    ...(storageCoordinator === undefined ? {} : { storage: storageCoordinator }),
    ...(providerConfiguration === undefined ? {} : { providerConfiguration }),
    ...(providerBookmarkSearch === undefined ? {} : { providerBookmarkSearch }),
    supportDiagnostics,
    invalidation: {
      subscribe(listener) {
        return nativeBookmarks.subscribeToChanges(listener);
      }
    },
    ...(contextRepository === undefined || tabs === undefined
      ? {}
      : {
          originatingPageContext: {
            read: () => readOriginatingPageContextView({ repository: contextRepository, tabs }),
            resolveSave: (command) => resolveOriginatingPageSaveOperation({
              repository: contextRepository,
              tabs,
              command
            }),
            invalidation: {
              subscribe(listener) {
                contextInvalidationListeners.add(listener);
                return () => contextInvalidationListeners.delete(listener);
              }
            }
          }
        })
  });

  return {
    dispose() {
      actionController?.dispose();
      server.dispose();
    }
  };
}

async function readNativeCategoryFolders(
  nativeBookmarks: ReturnType<typeof createChromiumNativeBookmarkAdapter>
): Promise<readonly NativeCategoryFolderSummary[]> {
  const snapshot = adaptChromiumBookmarkTree(await nativeBookmarks.getTree());
  return projectCanonicalTree(snapshot).categoryFolders.map((folder) => ({
    id: folder.id,
    title: folder.title
  }));
}
const chromium = globalThis.chrome;
const chromiumRuntime = chromium?.runtime;
if (chromiumRuntime) {
  installInternalMoveTracerServiceWorker({
    runtime: chromiumRuntime as unknown as AuthorizedRuntimePortServerRuntime,
    action: chromium.action as unknown as OriginatingPageActionApi | undefined,
    tabs: chromium.tabs as unknown as (OriginatingPageActionTabs & OriginatingPageContextTabs) | undefined,
    windows: chromium.windows as unknown as OriginatingPageActionWindows | undefined,
    sessionStorage: chromium.storage?.session as unknown as OriginatingPageSessionStorageArea | undefined,
    localStorage: chromium.storage?.local as unknown as TabFolioLocalStorageArea | undefined,
    permissions: chromium.permissions as unknown as ChromiumProviderPermissionsApi | undefined
  });
}
