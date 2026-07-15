import { describe, expect, it, vi } from "vitest";
import { buildPortableBookmarkBackup, type PortableBookmarkBackup } from "../../../src/bookmarks/portableBookmarkBackup";
import { createInternalMoveTracer } from "../../../src/internalTracer/internalMoveTracer";
import { deriveInternalMoveTracerView } from "../../../src/internalTracer/domInternalMoveTracer";
import type { FloatingBookmarkWorkspace } from "../../../src/floating/floatingBookmarkWorkspace";
import type { WriteThroughOutcome } from "../../../src/background/bookmarkOperationDispatcher";
import { adaptChromiumBookmarkTree, adaptFirefoxBookmarkTree, type ChromiumBookmarkNode, type FirefoxBookmarkNode } from "../../../src/bookmarks/platformBookmarkAdapters";
import { installAuthorizedRuntimePortServer, type AuthorizedRuntimeConnection, type AuthorizedRuntimePort, type AuthorizedRuntimePortServerRuntime } from "../../../src/background/authorizedRuntimePortServer";
import type { BookmarkOperationDispatcher } from "../../../src/background/bookmarkOperationDispatcher";
import { BACKGROUND_BOOKMARK_CHANNEL, BACKGROUND_BOOKMARK_PORT_NAME, BACKGROUND_BOOKMARK_PROTOCOL_MAJOR } from "../../../src/extension/backgroundBookmarkProtocol";
import { createChromiumBookmarkTreeFixture, createFirefoxBookmarkTreeFixture } from "../fixtures/bookmark-trees";

describe("A20 Portable Bookmark Backup", () => {
  it("exports Chromium hierarchy and HTTP(S) bookmarks as Netscape Bookmark HTML with explicit limitations", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const snapshot = adaptChromiumBookmarkTree(fixture.tree as ChromiumBookmarkNode[]);

    const backup = buildPortableBookmarkBackup(snapshot);

    expect(backup).toMatchObject({
      status: "available",
      label: "Portable Bookmark Backup",
      filename: "tabfolio-portable-bookmark-backup.html",
      mimeType: "text/html;charset=utf-8",
      recovery: {
        createsRecoveryRecord: false,
        createsRestorePreview: false,
        exactUndo: false,
        alternateSourceOfTruth: false
      }
    });
    expect(backup.html).toContain("<!DOCTYPE NETSCAPE-Bookmark-file-1>");
    expect(backup.html).toContain("TabFolio Portable Bookmark Backup");
    expect(backup.html).toContain("manual browser import");
    expect(backup.html).toContain('<DT><H3>Other bookmarks</H3>');
    expect(backup.html).toContain('<DT><H3>任意本地化标题</H3>');
    expect(backup.html).toContain('<DT><A HREF="https://www.typescriptlang.org/docs/">TypeScript</A>');
    expect(backup.html.indexOf("Other bookmarks")).toBeLessThan(backup.html.indexOf("任意本地化标题"));
    expect(backup.limitations).toEqual([
      "native-ids-not-preserved",
      "exact-timestamps-not-preserved",
      "exact-placement-semantics-not-preserved",
      "operation-attribution-not-preserved"
    ]);
    expect(backup.omissions).toEqual([]);
  });

  it("reports Firefox separators and unsupported bookmark URLs instead of silently claiming completeness", () => {
    const fixture = createFirefoxBookmarkTreeFixture();
    const development = fixture.tree[0]!.children![0]!.children![0]!;
    development.children!.push({
      id: "firefox-local-file",
      parentId: development.id,
      index: 1,
      title: "Local file",
      url: "file:///tmp/bookmark.html",
      type: "bookmark"
    });
    const snapshot = adaptFirefoxBookmarkTree(fixture.tree as FirefoxBookmarkNode[]);

    const backup = buildPortableBookmarkBackup(snapshot);

    expect(backup.html).toContain('<DT><A HREF="https://developer.mozilla.org/">MDN</A>');
    expect(backup.html).not.toContain("firefox-separator");
    expect(backup.html).not.toContain("file:///tmp/bookmark.html");
    expect(backup.omissions).toEqual(expect.arrayContaining([
      expect.objectContaining({ nativeId: "firefox-separator", kind: "separator", reason: "unsupported-node-kind" }),
      expect.objectContaining({ nativeId: "firefox-local-file", kind: "bookmark", reason: "unsupported-url" })
    ]));
    expect(backup.counts.omittedNodes).toBe(2);
  });

  it("serves an explicit extension-origin backup action from a fresh snapshot without native writes or Recovery export", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const snapshot = adaptChromiumBookmarkTree(fixture.tree as ChromiumBookmarkNode[]);
    const dispatcher = {
      readSnapshot: vi.fn(async () => ({ status: "available" as const, snapshot })),
      dispatch: vi.fn()
    } as unknown as BookmarkOperationDispatcher;
    const serverFixture = createServerFixture(dispatcher);
    const port = serverFixture.connect(authorizedSender());

    port.onMessage.emit(handshake("portable-backup"));
    port.onMessage.emit({
      ...handshake("portable-backup"),
      requestId: "backup-1",
      operation: "prepare-portable-bookmark-backup",
      input: {}
    });
    await flushAsync();

    const response = responseFor(port, "backup-1");
    expect(response.result.ok).toBe(true);
    expect(response.result.value).toMatchObject({
      status: "available",
      label: "Portable Bookmark Backup",
      recovery: { createsRecoveryRecord: false, createsRestorePreview: false, exactUndo: false }
    });
    expect(response.result.value.html).toContain("https://www.typescriptlang.org/docs/");
    expect(dispatcher.readSnapshot).toHaveBeenCalledOnce();
    expect(dispatcher.dispatch).not.toHaveBeenCalled();
  });
  it("exposes a visible manual-import download action with the Portable Backup limitation copy", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const snapshot = adaptChromiumBookmarkTree(fixture.tree as ChromiumBookmarkNode[]);
    const prepared = buildPortableBookmarkBackup(snapshot);
    const workspace = createWorkspaceFixture(snapshot, prepared);
    const tracer = createInternalMoveTracer({ workspace });

    const view = deriveInternalMoveTracerView(tracer.state());
    expect(view.backupDisabled).toBe(false);
    expect(view.portableBackupNotice).toContain("manual browser import");
    expect(view.portableBackupLimitations).toEqual([
      "Cannot preserve native ids",
      "Cannot preserve exact timestamps",
      "Cannot preserve exact placement semantics",
      "Cannot preserve operation attribution"
    ]);

    const downloads: PortableBookmarkBackup[] = [];
    await expect(tracer.exportPortableBookmarkBackup((backup) => downloads.push(backup))).resolves.toBe(prepared);

    expect(workspace.preparePortableBookmarkBackup).toHaveBeenCalledOnce();
    expect(downloads).toEqual([prepared]);
    expect(tracer.state().lastPortableBackup).toEqual({
      status: "available",
      filename: "tabfolio-portable-bookmark-backup.html",
      omittedNodes: 0
    });
  });
});


function createWorkspaceFixture(
  snapshot: ReturnType<typeof adaptChromiumBookmarkTree>,
  backup: PortableBookmarkBackup
): FloatingBookmarkWorkspace & Readonly<{ preparePortableBookmarkBackup: ReturnType<typeof vi.fn> }> {
  const state = { status: "current" as const, snapshot };
  return {
    hydrate: vi.fn(async () => undefined),
    refresh: vi.fn(async () => undefined),
    execute: vi.fn(async (): Promise<WriteThroughOutcome> => ({
      status: "completed",
      snapshot,
      report: { operation: "move-bookmark", items: [] }
    })),
    readOriginatingPageContext: vi.fn(async () => ({ status: "unavailable" as const, code: "source-context-required" as const })),
    saveOriginatingPage: vi.fn(async (): Promise<WriteThroughOutcome> => ({
      status: "completed",
      snapshot,
      report: { operation: "save-bookmark", items: [] }
    })),
    saveWebSuggestion: vi.fn(async (): Promise<WriteThroughOutcome> => ({
      status: "completed",
      snapshot,
      report: { operation: "save-bookmark", items: [] }
    })),
    preparePortableBookmarkBackup: vi.fn(async () => backup),
    subscribeOriginatingPageContextInvalidation: vi.fn(() => () => undefined),
    subscribe: vi.fn(() => () => undefined),
    state: () => state,
    dispose: vi.fn()
  };
}
function createServerFixture(dispatcher: BookmarkOperationDispatcher) {
  const connections: Array<(port: AuthorizedRuntimePort) => void> = [];
  const runtime: AuthorizedRuntimePortServerRuntime = {
    id: "tabfolio",
    getURL(path) { return `chrome-extension://tabfolio/${path}`; },
    onConnect: {
      addListener(listener) { connections.push(listener); },
      removeListener(listener) {
        const index = connections.indexOf(listener);
        if (index >= 0) connections.splice(index, 1);
      }
    }
  };
  const server = installAuthorizedRuntimePortServer({ runtime, dispatcher });
  return {
    server,
    connect(sender: AuthorizedRuntimeConnection): MemoryRuntimePort {
      const port = new MemoryRuntimePort(sender);
      for (const listener of connections) listener(port);
      return port;
    }
  };
}

function responseFor(port: MemoryRuntimePort, requestId: string): Record<string, any> {
  const response = port.posted.find((message) => (
    typeof message === "object"
    && message !== null
    && (message as { kind?: unknown }).kind === "response"
    && (message as { requestId?: unknown }).requestId === requestId
  ));
  expect(response).toBeDefined();
  return response as Record<string, any>;
}

function authorizedSender(): AuthorizedRuntimeConnection {
  return { id: "tabfolio", frameId: 0, url: "chrome-extension://tabfolio/floating.html" };
}

function handshake(sessionId: string) {
  return {
    channel: BACKGROUND_BOOKMARK_CHANNEL,
    protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
    clientBuild: "a20-backup",
    sessionId
  } as const;
}

async function flushAsync(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

class MemoryRuntimePort implements AuthorizedRuntimePort {
  readonly name = BACKGROUND_BOOKMARK_PORT_NAME;
  readonly posted: unknown[] = [];
  readonly onMessage = new MemoryRuntimeEvent<[unknown]>();
  readonly onDisconnect = new MemoryRuntimeEvent<[]>();
  disconnectCount = 0;

  constructor(readonly sender: AuthorizedRuntimeConnection) {}

  postMessage(message: unknown): void { this.posted.push(message); }
  disconnect(): void {
    this.disconnectCount += 1;
    this.onDisconnect.emit();
  }
}

class MemoryRuntimeEvent<TArgs extends unknown[]> {
  private readonly listeners: Array<(...args: TArgs) => void> = [];
  addListener(listener: (...args: TArgs) => void): void { this.listeners.push(listener); }
  removeListener(listener: (...args: TArgs) => void): void {
    const index = this.listeners.indexOf(listener);
    if (index >= 0) this.listeners.splice(index, 1);
  }
  emit(...args: TArgs): void { for (const listener of [...this.listeners]) listener(...args); }
}