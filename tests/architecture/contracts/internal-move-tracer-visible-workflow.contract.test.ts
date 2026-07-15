import { describe, expect, it, vi } from "vitest";
import type { WriteThroughOutcome } from "../../../src/background/bookmarkOperationDispatcher";
import type { PlatformTreeProjection } from "../../../src/bookmarks/categoryHomeLocator";
import type {
  FloatingBookmarkWorkspace,
  FloatingBookmarkWorkspaceState
} from "../../../src/floating/floatingBookmarkWorkspace";
import {
  createInternalMoveTracer,
  deriveInternalMoveTracerChoices
} from "../../../src/internalTracer/internalMoveTracer";
import {
  deriveInternalMoveTracerView,
  INTERNAL_MOVE_TRACER_VISIBLE_CHOICE_LIMIT
} from "../../../src/internalTracer/domInternalMoveTracer";


async function flushAsync(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}
function snapshot(parentId = "category-a"): PlatformTreeProjection {
  return {
    categoryHomeIdentity: {
      status: "supported",
      rootId: "root",
      expectedCategoryHomeId: "bar",
      categoryHomeRole: "category-home"
    },
    roots: [{
      id: "root",
      title: "Root",
      kind: "folder",
      rootRole: "root",
      children: [{
        id: "bar",
        parentId: "root",
        title: "Bookmarks bar",
        kind: "folder",
        rootRole: "category-home",
        children: [{
          id: "category-a",
          parentId: "bar",
          title: "Design",
          kind: "folder",
          children: parentId === "category-a" ? [{
            id: "bookmark-1",
            parentId: "category-a",
            title: "Reference",
            kind: "bookmark",
            url: "https://example.com/reference",
            children: []
          }] : []
        }, {
          id: "category-b",
          parentId: "bar",
          title: "Engineering",
          kind: "folder",
          children: parentId === "category-b" ? [{
            id: "bookmark-1",
            parentId: "category-b",
            title: "Reference",
            kind: "bookmark",
            url: "https://example.com/reference",
            children: []
          }] : []
        }]
      }]
    }]
  };
}

function largeSnapshot(bookmarkCount: number): PlatformTreeProjection {
  return {
    categoryHomeIdentity: {
      status: "supported",
      rootId: "root",
      expectedCategoryHomeId: "bar",
      categoryHomeRole: "category-home"
    },
    roots: [{
      id: "root",
      title: "Root",
      kind: "folder",
      rootRole: "root",
      children: [{
        id: "bar",
        parentId: "root",
        title: "Bookmarks bar",
        kind: "folder",
        rootRole: "category-home",
        children: [{
          id: "category-main",
          parentId: "bar",
          title: "Bulk",
          kind: "folder",
          children: Array.from({ length: bookmarkCount }, (_, index) => ({
            id: `bookmark-${index}`,
            parentId: "category-main",
            index,
            title: `Bookmark ${index}`,
            kind: "bookmark" as const,
            url: `https://example.com/${index}`,
            children: []
          }))
        }]
      }]
    }]
  };
}

function supportBundleFixture() {
  const json = JSON.stringify({
    kind: "tabfolio-support-bundle",
    diagnostics: { events: [] },
    attachments: [],
    network: { generation: false, download: false }
  }, null, 2);
  return {
    status: "available" as const,
    label: "TabFolio Support Bundle" as const,
    filename: "tabfolio-support-bundle.json" as const,
    mimeType: "application/json;charset=utf-8" as const,
    previewJson: json,
    downloadJson: json,
    exactPreview: true as const,
    hiddenAttachments: false as const,
    network: { generation: false as const, download: false as const },
    eventCount: 0,
    byteLength: new TextEncoder().encode(json).length
  };
}
function createWorkspaceFixture(initial: FloatingBookmarkWorkspaceState) {
  let state = initial;
  let listener: ((next: FloatingBookmarkWorkspaceState) => void) | undefined;
  let contextInvalidationListener: (() => void) | undefined;
  const workspace: FloatingBookmarkWorkspace = {
    hydrate: vi.fn(async () => undefined),
    refresh: vi.fn(async () => undefined),
    execute: vi.fn(async () => {
      throw new Error("execute outcome was not arranged");
    }),
    readOriginatingPageContext: vi.fn(async () => ({
      status: "unavailable",
      code: "source-context-required"
    } as const)),
    saveOriginatingPage: vi.fn(async () => {
      throw new Error("save outcome was not arranged");
    }),
    saveWebSuggestion: vi.fn(async () => {
      throw new Error("web suggestion save outcome was not arranged");
    }),
    prepareSupportBundle: vi.fn(async () => supportBundleFixture()),
    subscribeOriginatingPageContextInvalidation(nextListener) {
      contextInvalidationListener = nextListener;
      return () => { contextInvalidationListener = undefined; };
    },
    subscribe(nextListener) {
      listener = nextListener;
      return () => { listener = undefined; };
    },
    state: () => state,
    dispose: vi.fn()
  };
  return {
    workspace,
    publish(next: FloatingBookmarkWorkspaceState) {
      state = next;
      listener?.(next);
    },
    invalidateOriginatingPageContext() {
      contextInvalidationListener?.();
    }
  };
}

describe("Internal Move Tracer visible workflow", () => {
  it("stores only selection ids and derives visible choices from the Workspace state reference", async () => {
    const initial: FloatingBookmarkWorkspaceState = { status: "unavailable" };
    const current: FloatingBookmarkWorkspaceState = {
      status: "current",
      snapshot: snapshot()
    };
    const fixture = createWorkspaceFixture(initial);
    vi.mocked(fixture.workspace.hydrate).mockImplementation(async () => {
      fixture.publish(current);
    });
    const tracer = createInternalMoveTracer({ workspace: fixture.workspace });

    await tracer.start();
    tracer.selectBookmark("bookmark-1");
    tracer.selectCategory("category-b");

    expect(tracer.state().workspaceState).toBe(current);
    expect(tracer.state().selection).toEqual({
      bookmarkId: "bookmark-1",
      categoryId: "category-b"
    });
    expect(tracer.state()).not.toHaveProperty("snapshot");
    expect(deriveInternalMoveTracerChoices(tracer.state().workspaceState)).toEqual({
      bookmarks: [{ id: "bookmark-1", label: "Bookmarks bar / Design / Reference" }],
      categories: [
        { id: "category-a", label: "Design" },
        { id: "category-b", label: "Engineering" }
      ]
    });
  });



  it("previews the exact Support Bundle JSON before a separate download", async () => {
    const initial: FloatingBookmarkWorkspaceState = { status: "unavailable" };
    const current: FloatingBookmarkWorkspaceState = {
      status: "current",
      snapshot: snapshot()
    };
    const fixture = createWorkspaceFixture(initial);
    vi.mocked(fixture.workspace.hydrate).mockImplementation(async () => {
      fixture.publish(current);
    });
    const tracer = createInternalMoveTracer({ workspace: fixture.workspace });

    await tracer.start();
    const prepared = await tracer.prepareSupportBundle();
    const view = deriveInternalMoveTracerView(tracer.state());
    let downloaded: unknown;
    const downloadedBundle = tracer.downloadPreparedSupportBundle((bundle) => {
      downloaded = bundle.downloadJson;
    });

    expect(prepared.previewJson).toBe(prepared.downloadJson);
    expect(view.supportBundlePreviewJson).toBe(prepared.previewJson);
    expect(view.supportBundleDownloadDisabled).toBe(false);
    expect(downloaded).toBe(prepared.previewJson);
    expect(downloadedBundle).toBe(prepared);
  });
  it("builds visible choice indexes once per installed Snapshot reference", () => {
    const current: FloatingBookmarkWorkspaceState = {
      status: "current",
      snapshot: largeSnapshot(8)
    };

    const first = deriveInternalMoveTracerChoices(current);
    const second = deriveInternalMoveTracerChoices(current);
    const replacement = deriveInternalMoveTracerChoices({
      status: "current",
      snapshot: largeSnapshot(8)
    });

    expect(second).toBe(first);
    expect(replacement).not.toBe(first);
    expect(replacement).toEqual(first);
  });

  it("renders a bounded bookmark choice window while preserving a selected off-window item", () => {
    const selectedBookmarkId = `bookmark-${INTERNAL_MOVE_TRACER_VISIBLE_CHOICE_LIMIT + 5}`;
    const view = deriveInternalMoveTracerView({
      workspaceState: {
        status: "current",
        snapshot: largeSnapshot(INTERNAL_MOVE_TRACER_VISIBLE_CHOICE_LIMIT + 10)
      },
      originatingPageContext: {
        status: "unavailable",
        code: "source-context-required"
      },
      selection: {
        bookmarkId: selectedBookmarkId,
        categoryId: "category-main"
      },
      phase: "ready"
    });

    expect(view.choices.bookmarks).toHaveLength(INTERNAL_MOVE_TRACER_VISIBLE_CHOICE_LIMIT);
    expect(view.choices.bookmarks.slice(0, 3).map((choice) => choice.id)).toEqual([
      "bookmark-0",
      "bookmark-1",
      "bookmark-2"
    ]);
    expect(view.choices.bookmarks[view.choices.bookmarks.length - 1]).toEqual({
      id: selectedBookmarkId,
      label: `Bookmarks bar / Bulk / Bookmark ${INTERNAL_MOVE_TRACER_VISIBLE_CHOICE_LIMIT + 5}`
    });
    expect(view.moveDisabled).toBe(false);
  });

  it("moves through the Workspace and installs its published state without retaining the outcome tree", async () => {
    const before: FloatingBookmarkWorkspaceState = {
      status: "current",
      snapshot: snapshot()
    };
    const after: FloatingBookmarkWorkspaceState = {
      status: "current",
      snapshot: snapshot("category-b")
    };
    const fixture = createWorkspaceFixture(before);
    const outcome = {
      status: "completed",
      report: {
        operation: "move-bookmark",
        items: [{
          inputIndex: 0,
          status: "applied",
          code: "bookmark-moved",
          nativeId: "bookmark-1"
        }]
      },
      snapshot: after.snapshot
    } as WriteThroughOutcome;
    vi.mocked(fixture.workspace.execute).mockImplementation(async () => {
      fixture.publish(after);
      return outcome;
    });
    const tracer = createInternalMoveTracer({ workspace: fixture.workspace });
    await tracer.start();
    tracer.selectBookmark("bookmark-1");
    tracer.selectCategory("category-b");

    await expect(tracer.move()).resolves.toBe(outcome);

    expect(fixture.workspace.execute).toHaveBeenCalledWith({
      type: "move-bookmark",
      bookmarkId: "bookmark-1",
      destination: { type: "category-folder", folderId: "category-b" }
    });
    expect(tracer.state().workspaceState).toBe(after);
    expect(tracer.state().lastOutcomeStatus).toBe("completed");
    expect(tracer.state()).not.toHaveProperty("outcome");
    expect(tracer.state()).not.toHaveProperty("tree");
  });

  it("refreshes the captured-page view when the Workspace publishes an invalidation refresh", async () => {
    const current: FloatingBookmarkWorkspaceState = {
      status: "current",
      snapshot: snapshot()
    };
    const fixture = createWorkspaceFixture(current);
    vi.mocked(fixture.workspace.readOriginatingPageContext)
      .mockResolvedValueOnce({
        status: "available",
        contextId: "context-1",
        title: "First Page",
        domain: "first.example"
      })
      .mockResolvedValueOnce({
        status: "available",
        contextId: "context-2",
        title: "Second Page",
        domain: "second.example"
      });
    const tracer = createInternalMoveTracer({ workspace: fixture.workspace });

    await tracer.start();
    tracer.selectCategory("category-a");
    expect(deriveInternalMoveTracerView(tracer.state()).originatingPageLabel).toBe("First Page (first.example)");
    expect(deriveInternalMoveTracerView(tracer.state()).saveDisabled).toBe(false);

    fixture.invalidateOriginatingPageContext();
    expect(tracer.state().originatingPageContext).toEqual({
      status: "unavailable",
      code: "source-context-required"
    });
    expect(deriveInternalMoveTracerView(tracer.state()).saveDisabled).toBe(true);
    await flushAsync();

    expect(tracer.state().originatingPageContext).toEqual({
      status: "available",
      contextId: "context-2",
      title: "Second Page",
      domain: "second.example"
    });
    expect(deriveInternalMoveTracerView(tracer.state()).originatingPageLabel).toBe("Second Page (second.example)");
    expect(deriveInternalMoveTracerView(tracer.state()).saveDisabled).toBe(false);
  });
  it.each([
    {
      code: "protocol-incompatible" as const,
      statusLabel: "Update required",
      guidance: "Reload the TabFolio extension, then close and reopen this tracer."
    },
    {
      code: "extension-context-invalidated" as const,
      statusLabel: "Reopen required",
      guidance: "Close and reopen this tracer to reconnect to TabFolio."
    },
    {
      code: "invalid-response" as const,
      statusLabel: "Restart required",
      guidance: "Close and reopen this tracer. If the error returns, reload TabFolio."
    }
  ])("permanently blocks the visible workflow for $code", ({
    code,
    statusLabel,
    guidance
  }) => {
    const initial: FloatingBookmarkWorkspaceState = {
      status: "current",
      snapshot: snapshot()
    };
    const terminal: FloatingBookmarkWorkspaceState = {
      status: "terminal",
      code,
      snapshot: initial.snapshot
    };
    const fixture = createWorkspaceFixture(initial);
    const tracer = createInternalMoveTracer({ workspace: fixture.workspace });
    fixture.publish(terminal);
    tracer.selectBookmark("bookmark-1");
    tracer.selectCategory("category-b");

    const state = tracer.state();
    const view = deriveInternalMoveTracerView(state);

    expect(state.workspaceState).toBe(terminal);
    expect(view.workspaceStatusLabel).toBe(statusLabel);
    expect(view.terminalGuidance).toBe(guidance);
    expect(view.refreshDisabled).toBe(true);
    expect(view.selectionDisabled).toBe(true);
    expect(view.moveDisabled).toBe(true);
    expect(view.resultLabel).toBe("Actions are blocked until this tracer is reopened");
  });
});
