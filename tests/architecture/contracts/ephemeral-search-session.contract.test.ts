import { describe, expect, it, vi } from "vitest";
import type { PlatformTreeProjection, SemanticBookmarkNode } from "../../../src/bookmarks/categoryHomeLocator";
import type { FloatingBookmarkWorkspaceState } from "../../../src/floating/floatingBookmarkWorkspace";
import {
  createWorkspaceSearchSession,
  type WorkspaceSearchSessionSearch
} from "../../../src/floating/workspaceSearchSession";
import type {
  ProviderBookmarkSearchCommand,
  ProviderBookmarkSearchResponse
} from "../../../src/provider/bookmarkSearchProvider";
import { createDeferred } from "../support/deferred";

describe("S03 ephemeral Search Session", () => {
  it("refines the immediately previous results with at most five current candidate references", async () => {
    const holder = stateHolder({ status: "current", snapshot: tree({ bookmarks: bookmarks(7) }) });
    const searchProviderBookmarks = vi.fn(async (command: ProviderBookmarkSearchCommand) =>
      ready(command.query, bookmarks(7).map((node) => node.id)));
    const session = createWorkspaceSearchSession({ workspace: holder, searchProviderBookmarks });

    await session.search("api docs", { mode: "fresh" });
    await session.search("typescript details", { mode: "refine-previous" });

    expect(searchProviderBookmarks).toHaveBeenNthCalledWith(1, { query: "api docs" });
    expect(searchProviderBookmarks).toHaveBeenNthCalledWith(2, {
      query: "typescript details",
      previousQuery: "api docs",
      candidateBookmarkIds: ["b-0", "b-1", "b-2", "b-3", "b-4"]
    });
    expect(session.state()).toMatchObject({
      status: "active",
      currentQuery: "typescript details",
      previousQuery: "api docs",
      candidateBookmarkIds: ["b-0", "b-1", "b-2", "b-3", "b-4"]
    });
  });

  it("starts clean searches intentionally and clears all context on close or dispose", async () => {
    const holder = stateHolder({ status: "current", snapshot: tree({ bookmarks: bookmarks(3) }) });
    const calls: ProviderBookmarkSearchCommand[] = [];
    const session = createWorkspaceSearchSession({
      workspace: holder,
      async searchProviderBookmarks(command) {
        calls.push(command);
        return ready(command.query, ["b-0", "b-1", "b-2"]);
      }
    });

    await session.search("first", { mode: "fresh" });
    await session.search("second", { mode: "fresh" });
    session.clear();
    await session.search("third", { mode: "refine-previous" });
    session.dispose();
    await expect(session.search("after dispose", { mode: "fresh" })).resolves.toEqual({ status: "disposed" });

    expect(calls).toEqual([
      { query: "first" },
      { query: "second" },
      { query: "third" }
    ]);
    expect(session.state()).toEqual({ status: "disposed" });
  });

  it("revalidates prior candidates against a newly installed Snapshot before follow-up Provider calls", async () => {
    const holder = stateHolder({
      status: "current",
      snapshot: tree({ bookmarks: [
        bookmark("stable", "Stable", "https://stable.example", "folder-reading"),
        bookmark("changed", "Changed", "https://old.example", "folder-reading"),
        bookmark("missing", "Missing", "https://missing.example", "folder-reading")
      ] })
    });
    const calls: ProviderBookmarkSearchCommand[] = [];
    const session = createWorkspaceSearchSession({
      workspace: holder,
      async searchProviderBookmarks(command) {
        calls.push(command);
        return ready(command.query, ["stable", "changed", "missing"]);
      }
    });

    await session.search("first", { mode: "fresh" });
    holder.current = {
      status: "current",
      snapshot: tree({ bookmarks: [
        bookmark("stable", "Stable", "https://stable.example", "folder-reading"),
        bookmark("changed", "Changed", "https://new.example", "folder-reading")
      ] })
    };
    await session.search("refine", { mode: "refine-previous" });

    expect(calls[1]).toEqual({
      query: "refine",
      previousQuery: "first",
      candidateBookmarkIds: ["stable"]
    });
  });

  it("does not let late Provider results overwrite a newer live session", async () => {
    const holder = stateHolder({ status: "current", snapshot: tree({ bookmarks: bookmarks(3) }) });
    const first = createDeferred<ProviderBookmarkSearchResponse>();
    const second = createDeferred<ProviderBookmarkSearchResponse>();
    const searchProviderBookmarks = vi.fn((command: ProviderBookmarkSearchCommand) =>
      command.query === "slow" ? first.promise : second.promise);
    const session = createWorkspaceSearchSession({ workspace: holder, searchProviderBookmarks });

    const slow = session.search("slow", { mode: "fresh" });
    const fast = session.search("fast", { mode: "fresh" });
    second.resolve(ready("fast", ["b-2"]));
    await expect(fast).resolves.toMatchObject({ status: "ready", query: "fast" });
    first.resolve(ready("slow", ["b-0"]));
    await expect(slow).resolves.toMatchObject({ status: "ready", query: "slow" });

    expect(session.state()).toMatchObject({
      status: "active",
      currentQuery: "fast",
      candidateBookmarkIds: ["b-2"]
    });
  });

  it("keeps uncertain or disposed Workspace states non-actionable and read-only", async () => {
    const holder = stateHolder({ status: "uncertain", snapshot: tree({ bookmarks: bookmarks(1) }) });
    const searchProviderBookmarks = vi.fn<WorkspaceSearchSessionSearch>();
    const session = createWorkspaceSearchSession({ workspace: holder, searchProviderBookmarks });

    await expect(session.search("query", { mode: "fresh" })).resolves.toEqual({
      status: "snapshot-not-current",
      workspaceStatus: "uncertain"
    });
    expect(searchProviderBookmarks).not.toHaveBeenCalled();
  });
});

function ready(query: string, ids: readonly string[]): ProviderBookmarkSearchResponse {
  return {
    status: "ready",
    query,
    baseline: {
      status: "ready",
      query,
      total: ids.length,
      window: { offset: 0, limit: 20 },
      results: ids.map((id) => result(id))
    },
    provider: { status: "fallback", code: "provider-not-configured" },
    bookmarkResults: ids.map((id) => result(id)),
    webSuggestions: []
  };
}

function result(bookmarkId: string) {
  return {
    bookmarkId,
    title: `Bookmark ${bookmarkId}`,
    domain: `${bookmarkId}.example`,
    location: ["Root", "Reading"],
    matchReasons: ["title" as const]
  };
}

function stateHolder(initial: FloatingBookmarkWorkspaceState): {
  current: FloatingBookmarkWorkspaceState;
  state(): FloatingBookmarkWorkspaceState;
} {
  return {
    current: initial,
    state() { return this.current; }
  };
}

function tree(input: Readonly<{ bookmarks?: readonly SemanticBookmarkNode[] }> = {}): PlatformTreeProjection {
  const reading = folder("folder-reading", "Reading", input.bookmarks ?? []);
  const home = folder("home", "Category Home", [folder("cat-reference", "Reference")], { rootRole: "category-home" });
  return {
    roots: [folder("root", "Root", [home, reading], { rootRole: "root", parentId: undefined })],
    categoryHomeIdentity: { status: "supported", rootId: "root", expectedCategoryHomeId: "home", categoryHomeRole: "category-home" }
  };
}

function bookmarks(count: number): readonly SemanticBookmarkNode[] {
  return Array.from({ length: count }, (_, index) =>
    bookmark(`b-${index}`, `Bookmark ${index}`, `https://b-${index}.example`, "folder-reading"));
}

function folder(
  id: string,
  title: string,
  children: readonly SemanticBookmarkNode[] = [],
  overrides: Partial<SemanticBookmarkNode> = {}
): SemanticBookmarkNode {
  const parentId = overrides.parentId
    ?? (id === "root" ? undefined : id === "home" || id === "folder-reading" || id.startsWith("cat-") ? "home" : undefined);
  return {
    id,
    ...(parentId === undefined ? {} : { parentId }),
    title,
    kind: "folder",
    children: children.map((child, index) => ({ ...child, parentId: id, index })),
    ...overrides
  };
}

function bookmark(id: string, title: string, url: string, parentId: string): SemanticBookmarkNode {
  return { id, parentId, title, url, kind: "bookmark", children: [] };
}
