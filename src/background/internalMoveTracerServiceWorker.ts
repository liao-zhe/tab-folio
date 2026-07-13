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

export type InternalMoveTracerServiceWorkerInput = Readonly<{
  runtime: AuthorizedRuntimePortServerRuntime;
  createNativeBookmarks?: typeof createChromiumNativeBookmarkAdapter;
  createDispatcher?: typeof createProductionBookmarkOperationDispatcher;
  installServer?: typeof installAuthorizedRuntimePortServer;
}>;

export function installInternalMoveTracerServiceWorker({
  runtime,
  createNativeBookmarks = createChromiumNativeBookmarkAdapter,
  createDispatcher = createProductionBookmarkOperationDispatcher,
  installServer = installAuthorizedRuntimePortServer
}: InternalMoveTracerServiceWorkerInput): AuthorizedRuntimePortServer {
  const nativeBookmarks = createNativeBookmarks();
  const dispatcher = createDispatcher({
    adapter: nativeBookmarks,
    projectTree: adaptChromiumBookmarkTree
  });

  return installServer({
    runtime,
    dispatcher,
    invalidation: {
      subscribe(listener) {
        return nativeBookmarks.subscribeToChanges(listener);
      }
    }
  });
}

const chromiumRuntime = globalThis.chrome?.runtime;
if (chromiumRuntime) {
  installInternalMoveTracerServiceWorker({
    runtime: chromiumRuntime as unknown as AuthorizedRuntimePortServerRuntime
  });
}
