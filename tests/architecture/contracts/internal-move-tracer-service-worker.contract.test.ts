import { describe, expect, it, vi } from "vitest";
import type { BookmarkOperationDispatcher } from "../../../src/background/bookmarkOperationDispatcher";
import type { ChromiumNativeBookmarkAdapter } from "../../../src/background/chromiumNativeBookmarkAdapter";
import {
  installInternalMoveTracerServiceWorker,
  type InternalMoveTracerServiceWorkerInput
} from "../../../src/background/internalMoveTracerServiceWorker";
import type {
  AuthorizedRuntimePortServer,
  AuthorizedRuntimePortServerRuntime
} from "../../../src/background/authorizedRuntimePortServer";
import { adaptChromiumBookmarkTree } from "../../../src/bookmarks/platformBookmarkAdapters";

describe("Internal Move Tracer service worker", () => {
  it("composes one production Dispatcher and forwards native changes to the authorized Port", () => {
    let nativeChangeListener: (() => void) | undefined;
    const unsubscribeNative = vi.fn();
    const nativeBookmarks = {
      subscribeToChanges(listener: () => void) {
        nativeChangeListener = listener;
        return unsubscribeNative;
      }
    } as unknown as ChromiumNativeBookmarkAdapter;
    const dispatcher = {} as BookmarkOperationDispatcher;
    const server = { dispose: vi.fn() } as AuthorizedRuntimePortServer;
    const runtime = {} as AuthorizedRuntimePortServerRuntime;
    const createNativeBookmarks = vi.fn(() => nativeBookmarks);
    const createDispatcher = vi.fn((
      _input: Parameters<NonNullable<InternalMoveTracerServiceWorkerInput["createDispatcher"]>>[0]
    ) => dispatcher);
    const installServer = vi.fn((
      _input: Parameters<NonNullable<InternalMoveTracerServiceWorkerInput["installServer"]>>[0]
    ) => server);

    const installed = installInternalMoveTracerServiceWorker({
      runtime,
      createNativeBookmarks,
      createDispatcher,
      installServer
    });

    expect(installed).toBe(server);
    expect(createNativeBookmarks).toHaveBeenCalledTimes(1);
    expect(createDispatcher).toHaveBeenCalledTimes(1);
    expect(createDispatcher.mock.calls[0]?.[0]).toEqual({
      adapter: nativeBookmarks,
      projectTree: adaptChromiumBookmarkTree
    });
    expect(installServer).toHaveBeenCalledTimes(1);
    const serverInput = installServer.mock.calls[0]?.[0];
    expect(serverInput?.runtime).toBe(runtime);
    expect(serverInput?.dispatcher).toBe(dispatcher);

    const invalidated = vi.fn();
    const unsubscribe = serverInput?.invalidation?.subscribe(invalidated);
    nativeChangeListener?.();

    expect(invalidated).toHaveBeenCalledTimes(1);
    unsubscribe?.();
    expect(unsubscribeNative).toHaveBeenCalledTimes(1);
  });
});
