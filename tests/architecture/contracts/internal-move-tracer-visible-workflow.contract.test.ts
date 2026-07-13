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
import { deriveInternalMoveTracerView } from "../../../src/internalTracer/domInternalMoveTracer";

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

function createWorkspaceFixture(initial: FloatingBookmarkWorkspaceState) {
  let state = initial;
  let listener: ((next: FloatingBookmarkWorkspaceState) => void) | undefined;
  const workspace: FloatingBookmarkWorkspace = {
    hydrate: vi.fn(async () => undefined),
    refresh: vi.fn(async () => undefined),
    execute: vi.fn(async () => {
      throw new Error("execute outcome was not arranged");
    }),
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
