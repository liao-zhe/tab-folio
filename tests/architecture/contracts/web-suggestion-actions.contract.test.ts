import { describe, expect, it, vi } from "vitest";
import type { PlatformTreeProjection, SemanticBookmarkNode } from "../../../src/bookmarks/categoryHomeLocator";
import type { FloatingBookmarkWorkspaceState } from "../../../src/floating/floatingBookmarkWorkspace";
import {
  createWorkspaceSearchActions,
  groupWorkspaceSearchResults
} from "../../../src/floating/workspaceSearchActions";
import type {
  ProviderBookmarkSearchResponse,
  ProviderWebSuggestion
} from "../../../src/provider/bookmarkSearchProvider";

describe("S04 explicit Web Suggestion actions", () => {
  it("renders saved Bookmark Results separately and opens a selected bookmark from current native facts", async () => {
    const opened: string[] = [];
    const saveWebSuggestion = vi.fn();
    const holder = stateHolder({
      status: "current",
      snapshot: tree({
        bookmarks: [bookmark("target", "Old Result", "https://old.example/stale", "folder-reading")]
      })
    });
    const actions = createWorkspaceSearchActions({
      workspace: holder,
      openUrl: async (url) => { opened.push(url); },
      saveWebSuggestion
    });

    const groups = groupWorkspaceSearchResults(readySearchResponse({
      bookmarkResults: [{
        bookmarkId: "target",
        title: "Model Display",
        domain: "model.example",
        location: ["Model"],
        matchReasons: ["provider"]
      }],
      webSuggestions: [suggestion("External Guide", "https://web.example/guide")]
    }));

    expect(groups).toMatchObject({
      savedBookmarks: {
        kind: "saved-bookmark-results",
        label: "Bookmark Results",
        items: [{ bookmarkId: "target" }]
      },
      webSuggestions: {
        kind: "unsaved-unverified-web-suggestions",
        label: "Web Suggestions",
        saved: false,
        verified: false,
        items: [{ kind: "web-suggestion", saved: false, verified: false }]
      }
    });
    expect(opened).toEqual([]);
    expect(saveWebSuggestion).not.toHaveBeenCalled();

    holder.current = {
      status: "current",
      snapshot: tree({
        bookmarks: [bookmark("target", "Current Result", "https://current.example/native", "folder-reading")]
      })
    };
    await expect(actions.openBookmarkResult(groups.savedBookmarks.items[0]!.bookmarkId))
      .resolves.toEqual({
        status: "opened",
        bookmarkId: "target",
        url: "https://current.example/native"
      });
    expect(opened).toEqual(["https://current.example/native"]);
  });

  it("keeps stale or uncertain Bookmark Results non-actionable", async () => {
    const opened: string[] = [];
    const holder = stateHolder({
      status: "current",
      snapshot: tree({
        bookmarks: [bookmark("target", "Target", "https://target.example", "folder-reading")]
      })
    });
    const actions = createWorkspaceSearchActions({
      workspace: holder,
      openUrl: async (url) => { opened.push(url); }
    });

    holder.current = { status: "uncertain", snapshot: holder.current.snapshot };
    await expect(actions.openBookmarkResult("target")).resolves.toEqual({
      status: "unavailable",
      code: "snapshot-not-current"
    });

    holder.current = { status: "current", snapshot: tree() };
    await expect(actions.openBookmarkResult("target")).resolves.toEqual({
      status: "unavailable",
      code: "result-stale"
    });
    expect(opened).toEqual([]);
  });

  it("opens Web Suggestions only after explicit action and strict URL validation", async () => {
    const opened: string[] = [];
    const actions = createWorkspaceSearchActions({
      workspace: stateHolder({ status: "current", snapshot: tree() }),
      openUrl: async (url) => { opened.push(url); }
    });

    await expect(actions.openWebSuggestion(suggestion("Guide", "https://web.example/guide")))
      .resolves.toEqual({ status: "opened", url: "https://web.example/guide" });

    for (const invalid of [
      "/relative",
      "ftp://web.example/file",
      "https://user:secret@web.example/private",
      "https://web.example/control\u0000"
    ]) {
      await expect(actions.openWebSuggestion(suggestion("Invalid", invalid)))
        .resolves.toEqual({ status: "unavailable", code: "invalid-url" });
    }
    expect(opened).toEqual(["https://web.example/guide"]);
  });

  it("saves Web Suggestions only with an explicit Category Destination and dedicated provider-originated intent", async () => {
    const outcome = {
      status: "completed",
      report: {
        operation: "save-bookmark",
        items: [{ inputIndex: 0, status: "applied", code: "bookmark-created", nativeId: "native-1" }]
      }
    } as const;
    const saveWebSuggestion = vi.fn(async () => outcome);
    const actions = createWorkspaceSearchActions({
      workspace: stateHolder({ status: "current", snapshot: tree() }),
      saveWebSuggestion
    });

    await expect(actions.saveWebSuggestion(suggestion("Guide", "https://web.example/guide")))
      .resolves.toEqual({ status: "unavailable", code: "missing-destination" });
    await expect(actions.saveWebSuggestion(
      suggestion("Invalid", "https://user:secret@web.example/private"),
      { type: "category-folder", folderId: "category-1" }
    )).resolves.toEqual({ status: "unavailable", code: "invalid-url" });

    const saved = await actions.saveWebSuggestion(
      suggestion("Guide", "https://web.example/guide"),
      { type: "category-folder", folderId: "category-1" }
    );

    expect(saved).toEqual({
      status: "submitted",
      operation: {
        type: "save-web-suggestion",
        title: "Guide",
        url: "https://web.example/guide",
        destination: { type: "category-folder", folderId: "category-1" }
      },
      outcome
    });
    expect(saveWebSuggestion).toHaveBeenCalledTimes(1);
  });
});

function readySearchResponse(input: Readonly<{
  bookmarkResults: Extract<ProviderBookmarkSearchResponse, { status: "ready" }>["bookmarkResults"];
  webSuggestions: readonly ProviderWebSuggestion[];
}>): Extract<ProviderBookmarkSearchResponse, { status: "ready" }> {
  return {
    status: "ready",
    query: "guide",
    baseline: {
      status: "ready",
      query: "guide",
      total: input.bookmarkResults.length,
      window: { offset: 0, limit: 20 },
      results: input.bookmarkResults
    },
    provider: {
      status: "available",
      bookmarkResultCount: input.bookmarkResults.length,
      webSuggestionCount: input.webSuggestions.length,
      droppedBookmarkReferences: 0
    },
    bookmarkResults: input.bookmarkResults,
    webSuggestions: input.webSuggestions
  };
}

function suggestion(title: string, url: string): ProviderWebSuggestion {
  let domain = "";
  try {
    domain = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    domain = "invalid";
  }
  return {
    kind: "web-suggestion",
    title,
    url,
    domain,
    saved: false,
    verified: false
  };
}

function stateHolder(initial: FloatingBookmarkWorkspaceState): { current: FloatingBookmarkWorkspaceState; state(): FloatingBookmarkWorkspaceState } {
  return {
    current: initial,
    state() { return this.current; }
  };
}

function tree(input: Readonly<{
  bookmarks?: readonly SemanticBookmarkNode[];
}> = {}): PlatformTreeProjection {
  const bookmarks = input.bookmarks ?? [];
  const reading = folder("folder-reading", "Reading", bookmarks);
  const home = folder("home", "Category Home", [], { rootRole: "category-home" });
  const root = folder("root", "Root", [home, reading], { rootRole: "root", parentId: undefined });
  return {
    roots: [root],
    categoryHomeIdentity: { status: "supported", rootId: "root", expectedCategoryHomeId: "home", categoryHomeRole: "category-home" }
  };
}

function folder(
  id: string,
  title: string,
  children: readonly SemanticBookmarkNode[] = [],
  overrides: Partial<SemanticBookmarkNode> = {}
): SemanticBookmarkNode {
  const parentId = overrides.parentId ?? (id === "root" ? undefined : "root");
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
