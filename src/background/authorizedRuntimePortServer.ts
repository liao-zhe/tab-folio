import type { BookmarkOperationDispatcher } from "./bookmarkOperationDispatcher";
import {
  BACKGROUND_BOOKMARK_PORT_NAME,
  createBackgroundBookmarkHandshakeReady,
  createBackgroundBookmarkInvalidation,
  createBackgroundBookmarkRequestDecoder,
  createBackgroundBookmarkWireResponse,
  decodeBackgroundBookmarkHandshake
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

export function installAuthorizedRuntimePortServer(input: Readonly<{
  runtime: AuthorizedRuntimePortServerRuntime;
  dispatcher: BookmarkOperationDispatcher;
  invalidation?: Readonly<{
    subscribe(listener: () => void): () => void;
  }>;
}>): AuthorizedRuntimePortServer {
  const activeConnections = new Set<() => void>();
  let disposed = false;
  const onConnect = (port: AuthorizedRuntimePort) => {
    if (port.name !== BACKGROUND_BOOKMARK_PORT_NAME) return;
    const sender = port.sender;
    if (
      sender?.id !== input.runtime.id
      || sender.frameId !== 0
      || sender.url !== input.runtime.getURL("floating.html")
    ) {
      try {
        port.postMessage({ ok: false, code: "forbidden-caller" });
      } catch {
        // The unauthorized caller still gets closed below.
      }
      disconnectPort(port);
      return;
    }

    let connected = true;
    let unsubscribeInvalidation: () => void = () => undefined;
    let handleMessage: (message: unknown) => void;
    let terminateConnection!: () => void;
    const cleanupConnection = () => {
      if (!connected) return;
      connected = false;
      unsubscribeInvalidation();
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
          schedule(() => {
            postOrTerminate(requestResult);
          });
          return;
        }

        schedule(async () => {
          if (!connected) return;
          const command = requestResult.value.command;
          const result = command.type === "read-snapshot"
            ? await input.dispatcher.readSnapshot()
            : await input.dispatcher.dispatch(command);
          if (!connected) return;
          postOrTerminate(createBackgroundBookmarkWireResponse(
            decoded.value,
            requestResult.value.requestId,
            {
              ok: true,
              value: result
            }
          ));
        });
      };
      replaceMessageHandler(onRequest);
      if (!postOrTerminate(createBackgroundBookmarkHandshakeReady(decoded.value))) return;
      unsubscribeInvalidation = input.invalidation?.subscribe(() => {
        postOrTerminate(createBackgroundBookmarkInvalidation(decoded.value));
      }) ?? (() => undefined);
    };
    handleMessage = onHandshake;
    activeConnections.add(terminateConnection);
    port.onDisconnect.addListener(onDisconnect);
    port.onMessage.addListener(handleMessage);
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

function disconnectPort(port: AuthorizedRuntimePort): void {
  try {
    port.disconnect();
  } catch {
    // The connection is already terminal.
  }
}
