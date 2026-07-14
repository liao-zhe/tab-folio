import { describe, expect, it, vi } from "vitest";
import type { PlatformTreeProjection, SemanticBookmarkNode } from "../../../src/bookmarks/categoryHomeLocator";
import { projectCanonicalTree } from "../../../src/bookmarks/canonicalTree";
import type { FloatingBookmarkWorkspaceState } from "../../../src/floating/floatingBookmarkWorkspace";
import { createWorkspaceLocalSearch } from "../../../src/floating/workspaceLocalSearch";

describe("S01 Workspace local search", () => {
  it("matches current title, URL/domain, category, and ancestor context with deterministic result context", () => {
    const snapshot = tree({
      categories: [folder("cat-engineering", "Engineering"), folder("cat-design", "Design")],
      bookmarks: [
        bookmark("api", "API Reference", "https://docs.example/api", "guides"),
        bookmark("design", "Design Gallery", "https://design.example/gallery", "cat-design"),
        bookmark("weather", "Weather", "https://weather.example", "folder-reading")
      ],
      extraFolders: [folder("guides", "Guides", [bookmark("api", "API Reference", "https://docs.example/api", "guides")], { parentId: "cat-engineering" })]
    });
    const search = createWorkspaceLocalSearch({ workspace: stateHolder({ status: "current", snapshot }) });

    const result = search.search("api docs engineering");

    expect(result.status).toBe("ready");
    if (result.status !== "ready") throw new Error("expected ready");
    expect(result.total).toBe(1);
    expect(result.results[0]).toMatchObject({
      bookmarkId: "api",
      title: "API Reference",
      domain: "docs.example",
      location: ["Root", "Category Home", "Engineering", "Guides"],
      matchReasons: ["title", "url", "location"]
    });
  });

  it("reuses the installed Snapshot index across query changes and windows visible rows", () => {
    const snapshot = tree({ bookmarks: Array.from({ length: 30 }, (_, index) => bookmark(`b-${index}`, `Guide ${index}`, `https://docs.example/${index}`, "folder-reading")) });
    const projectTree = vi.fn(projectCanonicalTree);
    const search = createWorkspaceLocalSearch({ workspace: stateHolder({ status: "current", snapshot }), projectTree });

    const first = search.search("guide", { offset: 10, limit: 5 });
    const second = search.search("docs", { offset: 0, limit: 3 });

    expect(first).toMatchObject({ status: "ready", total: 30, window: { offset: 10, limit: 5 } });
    if (first.status !== "ready" || second.status !== "ready") throw new Error("expected ready");
    expect(first.results.map((item) => item.bookmarkId)).toEqual(["b-10", "b-11", "b-12", "b-13", "b-14"]);
    expect(second.results).toHaveLength(3);
    expect(projectTree).toHaveBeenCalledTimes(1);
  });

  it("recomputes after Snapshot replacement and opens only the current native URL for a selected id", async () => {
    const opened: string[] = [];
    const holder = stateHolder({ status: "current", snapshot: tree({ bookmarks: [bookmark("target", "Old", "https://old.example", "folder-reading")] }) });
    const search = createWorkspaceLocalSearch({ workspace: holder, openUrl: async (url) => { opened.push(url); } });
    const stale = search.search("old");
    if (stale.status !== "ready") throw new Error("expected ready");

    holder.current = { status: "current", snapshot: tree({ bookmarks: [bookmark("target", "New", "https://new.example/path", "folder-reading")] }) };
    const fresh = search.search("new");
    const openedResult = await search.open(stale.results[0]!.bookmarkId);

    expect(fresh).toMatchObject({ status: "ready", total: 1, results: [{ bookmarkId: "target", title: "New", domain: "new.example" }] });
    expect(openedResult).toEqual({ status: "opened", bookmarkId: "target", url: "https://new.example/path" });
    expect(opened).toEqual(["https://new.example/path"]);
  });

  it("keeps empty, uncertain, unavailable, and stale-result states non-actionable", async () => {
    const opened: string[] = [];
    const holder = stateHolder({ status: "current", snapshot: tree({ bookmarks: [bookmark("target", "Target", "https://target.example", "folder-reading")] }) });
    const search = createWorkspaceLocalSearch({ workspace: holder, openUrl: async (url) => { opened.push(url); } });

    expect(search.search("   ")).toEqual({ status: "empty-query", query: "" });
    holder.current = { status: "uncertain", snapshot: holder.current.snapshot };
    expect(search.search("target")).toMatchObject({ status: "snapshot-not-current", workspaceStatus: "uncertain" });
    await expect(search.open("target")).resolves.toEqual({ status: "unavailable", code: "snapshot-not-current" });

    holder.current = { status: "current", snapshot: tree() };
    await expect(search.open("target")).resolves.toEqual({ status: "unavailable", code: "result-stale" });
    expect(opened).toEqual([]);
  });
});

function stateHolder(initial: FloatingBookmarkWorkspaceState): { current: FloatingBookmarkWorkspaceState; state(): FloatingBookmarkWorkspaceState } {
  return {
    current: initial,
    state() { return this.current; }
  };
}

function tree(input: Readonly<{
  categories?: readonly SemanticBookmarkNode[];
  bookmarks?: readonly SemanticBookmarkNode[];
  extraFolders?: readonly SemanticBookmarkNode[];
}> = {}): PlatformTreeProjection {
  const inputBookmarks = input.bookmarks ?? [];
  const baseCategories = input.categories ?? [folder("cat-reference", "Reference")];
  const categoryIds = new Set(baseCategories.map((category) => category.id));
  const categories = baseCategories.map((category) => folder(
    category.id,
    category.title,
    [
      ...category.children,
      ...(input.extraFolders ?? []).filter((node) => node.parentId === category.id),
      ...inputBookmarks.filter((bookmarkNode) => bookmarkNode.parentId === category.id)
    ]
  ));
  const extraFolderIds = new Set((input.extraFolders ?? []).map((node) => node.id));
  const reading = folder(
    "folder-reading",
    "Reading",
    inputBookmarks.filter((bookmarkNode) => !categoryIds.has(bookmarkNode.parentId ?? "") && !extraFolderIds.has(bookmarkNode.parentId ?? ""))
  );
  const home = folder("home", "Category Home", [...categories], { rootRole: "category-home" });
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
  const parentId = overrides.parentId ?? (id === "root" ? undefined : id === "home" || id === "folder-reading" || id.startsWith("cat-") ? "home" : undefined);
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