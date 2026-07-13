import { afterEach, describe, expect, it, vi } from "vitest";
import type { WriteThroughOutcome } from "../../../src/background/bookmarkOperationDispatcher";
import {
  toLegacyBookmarkMutationResult,
  toLegacyCategoryCommandResult,
  toLegacyReorderResult,
  toLegacySaveBookmarkResult
} from "../../../src/background/legacyBookmarkOperationResponses";
import {
  adaptChromiumBookmarkTree
} from "../../../src/bookmarks/platformBookmarkAdapters";
import { createChromiumBookmarkTreeFixture } from "../fixtures/bookmark-trees";

const runtimeDispatcher = vi.hoisted(() => ({
  dispatch: vi.fn(),
  readSnapshot: vi.fn(),
  listRecoveryRecords: vi.fn(),
  previewRestore: vi.fn(),
  prepareRecoveryExport: vi.fn(),
  confirmRecoveryExportRelease: vi.fn(),
  removeRecoveryRecord: vi.fn()
}));

vi.mock("../../../src/background/productionBookmarkOperationDispatcher", () => ({
  createProductionBookmarkOperationDispatcher: () => runtimeDispatcher
}));

describe("Legacy Recovery and runtime message boundary", () => {
  afterEach(() => {
    runtimeDispatcher.dispatch.mockReset();
    runtimeDispatcher.readSnapshot.mockReset();
    runtimeDispatcher.listRecoveryRecords.mockReset();
    runtimeDispatcher.previewRestore.mockReset();
    runtimeDispatcher.prepareRecoveryExport.mockReset();
    runtimeDispatcher.confirmRecoveryExportRelease.mockReset();
    runtimeDispatcher.removeRecoveryRecord.mockReset();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("preserves Recovery and Direct Undo metadata on protected legacy success responses", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const snapshot = adaptChromiumBookmarkTree(fixture.tree);
    const recovery = {
      recordId: "recovery-protected-1",
      directUndo: {
        type: "direct-undo" as const,
        recoveryId: "recovery-protected-1"
      }
    };
    const translate = [
      () => toLegacyCategoryCommandResult({
        status: "completed",
        snapshot,
        recovery,
        report: {
          operation: "create-category-folder",
          items: [{
            inputIndex: 0,
            status: "applied",
            code: "category-folder-created",
            nativeId: "created-category"
          }]
        }
      }),
      () => toLegacySaveBookmarkResult({
        status: "completed",
        snapshot,
        recovery,
        report: {
          operation: "save-bookmark",
          items: [{
            inputIndex: 0,
            status: "applied",
            code: "bookmark-created",
            nativeId: fixture.readableBookmarkId
          }]
        }
      }),
      () => toLegacyBookmarkMutationResult({
        status: "completed",
        snapshot,
        recovery,
        report: {
          operation: "move-bookmark",
          items: [{
            inputIndex: 0,
            status: "applied",
            code: "bookmark-moved",
            nativeId: fixture.readableBookmarkId
          }]
        }
      }, {
        type: "move-bookmark",
        bookmarkId: fixture.readableBookmarkId,
        destination: { type: "category-folder", folderId: "chromium-development" }
      }),
      () => toLegacyReorderResult({
        status: "completed",
        snapshot,
        recovery,
        report: {
          operation: "reorder-category-folder",
          items: [{
            inputIndex: 0,
            status: "applied",
            code: "category-folder-reordered",
            nativeId: "chromium-development"
          }]
        }
      }, "chromium-development")
    ];

    for (const createResponse of translate) {
      expect(createResponse()).toMatchObject({ recovery });
    }
  });

  it("dispatches Direct Undo through the production Dispatcher without translating its outcome", async () => {
    let messageListener: Parameters<typeof chrome.runtime.onMessage.addListener>[0] | undefined;
    vi.stubGlobal("chrome", createChromeStub((listener) => {
      messageListener = listener;
    }));
    const outcome = directUndoOutcome();
    runtimeDispatcher.dispatch.mockResolvedValue(outcome);

    await import("../../../src/background/service-worker");
    if (!messageListener) throw new Error("The service worker did not install its message listener");

    const response = await new Promise<unknown>((resolve) => {
      const keepsPortOpen = messageListener?.(
        { type: "tabfolio:direct-undo", recoveryId: "recovery-source-1" },
        {} as chrome.runtime.MessageSender,
        resolve
      );
      expect(keepsPortOpen).toBe(true);
    });

    expect(runtimeDispatcher.dispatch).toHaveBeenCalledOnce();
    expect(runtimeDispatcher.dispatch).toHaveBeenCalledWith({
      type: "direct-undo",
      recoveryId: "recovery-source-1"
    });
    expect(response).toEqual({ ok: true, data: outcome });
    expect((response as { data: unknown }).data).toBe(outcome);
  });

  it("lists durable Recovery Records through the runtime boundary", async () => {
    let messageListener: Parameters<typeof chrome.runtime.onMessage.addListener>[0] | undefined;
    vi.stubGlobal("chrome", createChromeStub((listener) => {
      messageListener = listener;
    }));
    const listed = {
      status: "available",
      value: [{ id: "interrupted-operation", state: "interrupted-with-effects" }]
    } as const;
    runtimeDispatcher.listRecoveryRecords.mockResolvedValue(listed);

    await import("../../../src/background/service-worker");
    if (!messageListener) throw new Error("The service worker did not install its message listener");

    const response = await new Promise<unknown>((resolve) => {
      messageListener?.(
        { type: "tabfolio:list-recovery-records" },
        {} as chrome.runtime.MessageSender,
        resolve
      );
    });

    expect(runtimeDispatcher.listRecoveryRecords).toHaveBeenCalledOnce();
    expect(response).toEqual({ ok: true, data: listed });
  });
});

function directUndoOutcome(): WriteThroughOutcome {
  const fixture = createChromiumBookmarkTreeFixture();
  return {
    status: "completed",
    snapshot: adaptChromiumBookmarkTree(fixture.tree),
    recovery: { recordId: "recovery-undo-1" },
    report: {
      operation: "direct-undo",
      items: [{
        inputIndex: 0,
        status: "applied",
        code: "bookmark-moved",
        nativeId: fixture.readableBookmarkId
      }]
    }
  };
}

function createChromeStub(
  installMessageListener: (
    listener: Parameters<typeof chrome.runtime.onMessage.addListener>[0]
  ) => void
): typeof chrome {
  const event = { addListener: vi.fn(), removeListener: vi.fn() };
  return {
    runtime: {
      onInstalled: { addListener: vi.fn() },
      onMessage: { addListener: installMessageListener },
      setUninstallURL: vi.fn()
    },
    action: { onClicked: { addListener: vi.fn() } },
    scripting: {
      insertCSS: vi.fn(),
      executeScript: vi.fn()
    },
    bookmarks: {
      getTree: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      move: vi.fn(),
      remove: vi.fn(),
      onCreated: event,
      onRemoved: event,
      onChanged: event,
      onMoved: event,
      onChildrenReordered: event
    }
  } as unknown as typeof chrome;
}
