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

    expect(installed).not.toBe(server);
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

    installed.dispose();
    expect(server.dispose).toHaveBeenCalledTimes(1);
  });
  it("forwards Originating Page Context changes through the same authorized invalidation channel", () => {
    const nativeBookmarks = {
      subscribeToChanges() {
        return vi.fn();
      }
    } as unknown as ChromiumNativeBookmarkAdapter;
    const dispatcher = {} as BookmarkOperationDispatcher;
    const server = { dispose: vi.fn() } as AuthorizedRuntimePortServer;
    const runtime = {} as AuthorizedRuntimePortServerRuntime;
    const createNativeBookmarks = vi.fn(() => nativeBookmarks);
    const createDispatcher = vi.fn(() => dispatcher);
    const installServer = vi.fn((
      _input: Parameters<NonNullable<InternalMoveTracerServiceWorkerInput["installServer"]>>[0]
    ) => server);
    let actionControllerInput: Parameters<NonNullable<InternalMoveTracerServiceWorkerInput["installActionController"]>>[0] | undefined;
    const installActionController = vi.fn((
      input: Parameters<NonNullable<InternalMoveTracerServiceWorkerInput["installActionController"]>>[0]
    ) => {
      actionControllerInput = input;
      return { dispose: vi.fn() };
    });

    installInternalMoveTracerServiceWorker({
      runtime,
      action: {} as never,
      tabs: {} as never,
      windows: {} as never,
      sessionStorage: {
        get: vi.fn(async () => ({})),
        set: vi.fn(async () => undefined),
        remove: vi.fn(async () => undefined)
      },
      createNativeBookmarks,
      createDispatcher,
      installServer,
      installActionController
    });

    const invalidated = vi.fn();
    const unsubscribe = installServer.mock.calls[0]?.[0].originatingPageContext?.invalidation?.subscribe(invalidated);
    actionControllerInput?.onContextChanged?.();
    unsubscribe?.();
    actionControllerInput?.onContextChanged?.();

    expect(invalidated).toHaveBeenCalledTimes(1);
  });
});
