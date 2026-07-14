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
  createNativeBookmarks?: typeof createChromiumNativeBookmarkAdapter;
  createDispatcher?: typeof createProductionBookmarkOperationDispatcher;
  installServer?: typeof installAuthorizedRuntimePortServer;
  installActionController?: typeof installOriginatingPageActionController;
  createOriginatingPageContextRepository?: (storage: OriginatingPageSessionStorageArea) => OriginatingPageContextRepository;
  createOriginatingPageWorkspaceWindowRepository?: (storage: OriginatingPageSessionStorageArea) => OriginatingPageWorkspaceWindowRepository;
}>;

export function installInternalMoveTracerServiceWorker({
  runtime,
  action,
  tabs,
  windows,
  sessionStorage,
  createNativeBookmarks = createChromiumNativeBookmarkAdapter,
  createDispatcher = createProductionBookmarkOperationDispatcher,
  installServer = installAuthorizedRuntimePortServer,
  installActionController = installOriginatingPageActionController,
  createOriginatingPageContextRepository = createSessionOriginatingPageContextRepository,
  createOriginatingPageWorkspaceWindowRepository = createSessionOriginatingPageWorkspaceWindowRepository
}: InternalMoveTracerServiceWorkerInput): AuthorizedRuntimePortServer {
  const nativeBookmarks = createNativeBookmarks();
  const dispatcher = createDispatcher({
    adapter: nativeBookmarks,
    projectTree: adaptChromiumBookmarkTree
  });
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

const chromium = globalThis.chrome;
const chromiumRuntime = chromium?.runtime;
if (chromiumRuntime) {
  installInternalMoveTracerServiceWorker({
    runtime: chromiumRuntime as unknown as AuthorizedRuntimePortServerRuntime,
    action: chromium.action as unknown as OriginatingPageActionApi | undefined,
    tabs: chromium.tabs as unknown as (OriginatingPageActionTabs & OriginatingPageContextTabs) | undefined,
    windows: chromium.windows as unknown as OriginatingPageActionWindows | undefined,
    sessionStorage: chromium.storage?.session as unknown as OriginatingPageSessionStorageArea | undefined
  });
}
