import { describe, expect, it } from "vitest";
import {
  installAuthorizedRuntimePortServer,
  type AuthorizedRuntimeConnection,
  type AuthorizedRuntimePort,
  type AuthorizedRuntimePortServerRuntime
} from "../../../src/background/authorizedRuntimePortServer";
import {
  createChromiumBackgroundBookmarkPort,
  type ChromiumBackgroundBookmarkRuntime,
  type ChromiumBackgroundBookmarkRuntimePort
} from "../../../src/extension/backgroundBookmarkPort";
import { createFloatingBookmarkWorkspace } from "../../../src/floating/floatingBookmarkWorkspace";
import { createInternalMoveTracer } from "../../../src/internalTracer/internalMoveTracer";
import {
  adaptChromiumBookmarkTree,
  type ChromiumBookmarkNode
} from "../../../src/bookmarks/platformBookmarkAdapters";
import type { PlatformTreeProjection } from "../../../src/bookmarks/categoryHomeLocator";
import { createChromiumBookmarkTreeFixture } from "../fixtures/bookmark-trees";
import { InMemoryNativeBookmarkAdapter } from "../support/in-memory-native-bookmark-adapter";
import { createRecoveryBackedBookmarkDispatcher } from "../support/recovery-backed-bookmark-dispatcher";

describe("Internal Move Tracer end-to-end", () => {
  it("moves visible intent through the authorized Port and installs the refreshed Snapshot before settlement", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const nativeBookmarks = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
      nativeBookmarks,
      (tree) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      "a08-tracer"
    );
    const runtime = createLinkedRuntime();
    installAuthorizedRuntimePortServer({
      runtime: runtime.server,
      dispatcher
    });
    const port = createChromiumBackgroundBookmarkPort({
      runtime: runtime.client,
      clientBuild: "a08-internal-tracer",
      nextSessionId: () => "e2e-session",
      nextRequestId: sequentialIds("e2e-request")
    });
    const workspace = createFloatingBookmarkWorkspace({ connect: () => port });
    const tracer = createInternalMoveTracer({ workspace });

    await tracer.start();
    tracer.selectBookmark(fixture.readableBookmarkId);
    tracer.selectCategory("chromium-development");
    const events: string[] = [];
    workspace.subscribe((state) => {
      if (
        state.status === "current"
        && findNode(state.snapshot, fixture.readableBookmarkId)?.parentId === "chromium-development"
      ) {
        events.push("installed");
      }
    });

    const outcome = await tracer.move();
    events.push("settled");

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        operation: "move-bookmark",
        items: [{
          inputIndex: 0,
          status: "applied",
          code: "bookmark-moved",
          nativeId: fixture.readableBookmarkId
        }]
      }
    });
    expect(tracer.state().workspaceState).toBe(workspace.state());
    expect(tracer.state().lastOutcomeStatus).toBe("completed");
    expect(events).toEqual(["installed", "settled"]);
    expect(nativeBookmarks.calls).toEqual([
      { operation: "getTree" },
      { operation: "getTree" },
      { operation: "getTree" },
      {
        operation: "move",
        id: fixture.readableBookmarkId,
        destination: {
          parentId: "chromium-development"
        }
      },
      { operation: "getTree" }
    ]);
  });
});

function sequentialIds(prefix: string): () => string {
  let next = 0;
  return () => `${prefix}-${++next}`;
}

function findNode(
  snapshot: PlatformTreeProjection,
  id: string
): { parentId?: string } | undefined {
  const visit = (
    nodes: PlatformTreeProjection["roots"]
  ): { parentId?: string } | undefined => {
    for (const node of nodes) {
      if (node.id === id) return node;
      const descendant = visit(node.children);
      if (descendant) return descendant;
    }
    return undefined;
  };
  return visit(snapshot.roots);
}

function createLinkedRuntime(): Readonly<{
  client: ChromiumBackgroundBookmarkRuntime;
  server: AuthorizedRuntimePortServerRuntime;
}> {
  const connections = new MemoryEvent<[AuthorizedRuntimePort]>();
  const server: AuthorizedRuntimePortServerRuntime = {
    id: "tabfolio",
    getURL(path) {
      return `chrome-extension://tabfolio/${path}`;
    },
    onConnect: connections
  };
  const client: ChromiumBackgroundBookmarkRuntime = {
    connect({ name }) {
      const linked = createLinkedPort(name, {
        id: "tabfolio",
        frameId: 0,
        url: "chrome-extension://tabfolio/floating.html"
      });
      connections.emit(linked.server);
      return linked.client;
    }
  };
  return { client, server };
}

function createLinkedPort(
  name: string,
  sender: AuthorizedRuntimeConnection
): Readonly<{
  client: ChromiumBackgroundBookmarkRuntimePort;
  server: AuthorizedRuntimePort;
}> {
  const clientMessages = new MemoryEvent<[unknown]>();
  const serverMessages = new MemoryEvent<[unknown]>();
  const clientDisconnect = new MemoryEvent<[]>();
  const serverDisconnect = new MemoryEvent<[]>();
  let disconnected = false;
  const disconnect = () => {
    if (disconnected) return;
    disconnected = true;
    clientDisconnect.emit();
    serverDisconnect.emit();
  };

  return {
    client: {
      onMessage: clientMessages,
      onDisconnect: clientDisconnect,
      postMessage(message) {
        if (!disconnected) serverMessages.emit(message);
      },
      disconnect
    },
    server: {
      name,
      sender,
      onMessage: serverMessages,
      onDisconnect: serverDisconnect,
      postMessage(message) {
        if (!disconnected) clientMessages.emit(message);
      },
      disconnect
    }
  };
}

class MemoryEvent<TArgs extends unknown[]> {
  private readonly listeners = new Set<(...args: TArgs) => void>();

  addListener(listener: (...args: TArgs) => void): void {
    this.listeners.add(listener);
  }

  removeListener(listener: (...args: TArgs) => void): void {
    this.listeners.delete(listener);
  }

  emit(...args: TArgs): void {
    [...this.listeners].forEach((listener) => listener(...args));
  }
}
