import { describe, expect, it, vi } from "vitest";
import {
  createClassificationPreviewModule,
  type ClassificationPreviewDispatcher,
  type ClassificationPreviewWorkspace
} from "../../../src/classification/classificationPreview";
import type { ApplyClassificationPreviewOperation, WriteThroughOutcome } from "../../../src/background/bookmarkOperationDispatcher";
import type { PlatformTreeProjection, SemanticBookmarkNode } from "../../../src/bookmarks/categoryHomeLocator";

describe("A14 Classification Preview Module", () => {
  it("generates one ordered duplicate-free local-rule proposal for every selected existing bookmark", async () => {
    const snapshot = tree({
      bookmarks: [
        bookmark("b-dev", "Development handbook", "https://example.com/typescript", "folder-reading"),
        bookmark("b-random", "Weather", "https://example.com/weather", "folder-reading")
      ]
    });
    const module = createModule(snapshot);

    const preview = await module.generate({ bookmarkIds: ["b-dev", "b-random", "b-dev", "missing"] });

    expect(preview.items.map((item) => item.bookmarkId)).toEqual(["b-dev", "b-random"]);
    expect(preview.items[0]).toMatchObject({
      inputIndex: 0,
      basis: {
        bookmarkId: "b-dev",
        title: "Development handbook",
        url: "https://example.com/typescript",
        parentId: "folder-reading"
      },
      proposal: {
        source: "local-rule",
        destination: { type: "category-folder", folderId: "cat-development", title: "Development" },
        reason: "matched-category-title"
      },
      status: "applicable"
    });
    expect(preview.items[1]).toMatchObject({
      inputIndex: 1,
      proposal: {
        source: "local-rule",
        destination: { type: "uncategorized", title: "未分类" },
        reason: "no-local-category-match"
      },
      status: "applicable"
    });
    expect(preview.items[0]?.basis.ancestorPath).toEqual(["Root", "Reading"]);
  });

  it("reconfirms manual revision and exclusion against the current snapshot", async () => {
    const workspace = mutableWorkspace(tree({
      bookmarks: [bookmark("b-dev", "Original", "https://example.com/original", "folder-reading")]
    }));
    const module = createModule(workspace);
    const preview = await module.generate({ bookmarkIds: ["b-dev"] });
    workspace.current = tree({
      bookmarks: [bookmark("b-dev", "Updated title", "https://example.com/updated", "folder-reading")]
    });

    const revised = await module.revise(preview.items[0]!.previewId, {
      type: "category-folder",
      folderId: "cat-design",
      title: "ignored stale display"
    });

    expect(revised.items[0]).toMatchObject({
      basis: { title: "Updated title", url: "https://example.com/updated" },
      proposal: { source: "manual", destination: { type: "category-folder", folderId: "cat-design", title: "Design" } },
      status: "applicable"
    });
    const excluded = await module.exclude(preview.items[0]!.previewId);
    expect(excluded.items[0]).toMatchObject({ status: "excluded", result: { status: "excluded", code: "user-excluded" } });
  });

  it("treats unrelated ancestor-path changes above a stable target as stale", async () => {
    const workspace = mutableWorkspace(tree({
      bookmarks: [bookmark("b-home-renamed", "Development", "https://example.com/done", "cat-development")]
    }));
    const module = createModule(workspace);
    await module.generate({ bookmarkIds: ["b-home-renamed"] });
    workspace.current = tree({
      homeTitle: "Renamed Category Home",
      bookmarks: [bookmark("b-home-renamed", "Development", "https://example.com/done", "cat-development")]
    });

    const reconciled = await module.reconcile();

    expect(reconciled.items[0]).toMatchObject({
      bookmarkId: "b-home-renamed",
      status: "stale",
      result: { status: "stale", code: "classification-basis-stale" }
    });
  });
  it("reconciles changed basis, missing bookmarks, deleted targets, stable target renames, and already-satisfied assignments", async () => {
    const workspace = mutableWorkspace(tree({
      bookmarks: [
        bookmark("b-stale", "Development", "https://example.com/ts", "folder-reading"),
        bookmark("b-missing", "Design", "https://example.com/design", "folder-reading"),
        bookmark("b-target", "Design systems", "https://example.com/system", "folder-reading"),
        bookmark("b-unchanged", "Development", "https://example.com/done", "cat-development")
      ]
    }));
    const module = createModule(workspace);
    const preview = await module.generate({ bookmarkIds: ["b-stale", "b-missing", "b-target", "b-unchanged"] });
    await module.revise(preview.items[2]!.previewId, { type: "category-folder", folderId: "cat-design", title: "Design" });

    workspace.current = tree({
      categories: [folder("cat-development", "Development Renamed"), folder("cat-orphan", "Other")],
      bookmarks: [
        bookmark("b-stale", "Changed", "https://example.com/ts", "folder-reading"),
        bookmark("b-target", "Design systems", "https://example.com/system", "folder-reading"),
        bookmark("b-unchanged", "Development", "https://example.com/done", "cat-development")
      ]
    });

    const reconciled = await module.reconcile();

    expect(reconciled.items.map((item) => ({ id: item.bookmarkId, status: item.status }))).toEqual([
      { id: "b-stale", status: "stale" },
      { id: "b-missing", status: "unavailable" },
      { id: "b-target", status: "target-invalid" },
      { id: "b-unchanged", status: "unchanged" }
    ]);
    expect(reconciled.items[3]?.proposal.destination).toEqual({
      type: "category-folder",
      folderId: "cat-development",
      title: "Development Renamed"
    });
  });

  it("applies only applicable rows and merges one ordered result per preview item", async () => {
    const snapshot = tree({
      bookmarks: [
        bookmark("b-apply", "Development", "https://example.com/ts", "folder-reading"),
        bookmark("b-unchanged", "Development", "https://example.com/done", "cat-development"),
        bookmark("b-excluded", "Design", "https://example.com/design", "folder-reading")
      ]
    });
    const dispatch = vi.fn(async (operation: ApplyClassificationPreviewOperation): Promise<WriteThroughOutcome> => ({
      status: "completed",
      report: {
        operation: operation.type,
        items: [{ inputIndex: 0, status: "applied", code: "bookmark-moved", nativeId: "b-apply" }]
      },
      snapshot
    }));
    const module = createModule(snapshot, { dispatch });
    const preview = await module.generate({ bookmarkIds: ["b-apply", "b-unchanged", "b-excluded"] });
    await module.exclude(preview.items[2]!.previewId);

    const applied = await module.apply();

    expect(dispatch).toHaveBeenCalledWith({
      type: "apply-classification-preview",
      items: [{ bookmarkId: "b-apply", destination: { type: "category-folder", folderId: "cat-development" } }]
    });
    expect(applied.report.items.map((item) => ({ id: item.bookmarkId, status: item.status }))).toEqual([
      { id: "b-apply", status: "settled" },
      { id: "b-unchanged", status: "unchanged" },
      { id: "b-excluded", status: "excluded" }
    ]);
  });

  it("marks indeterminate submitted rows outcome-unknown and prevents reapply from the same preview", async () => {
    const snapshot = tree({ bookmarks: [bookmark("b-apply", "Development", "https://example.com/ts", "folder-reading")] });
    const dispatch = vi.fn(async (operation: ApplyClassificationPreviewOperation): Promise<WriteThroughOutcome> => ({
      status: "indeterminate",
      code: "recovery-checkpoint-unavailable",
      report: {
        operation: operation.type,
        items: [{ inputIndex: 0, status: "indeterminate", code: "native-outcome-unknown", nativeId: "b-apply", diagnostic: "unknown" }]
      },
      snapshot
    }));
    const module = createModule(snapshot, { dispatch });
    await module.generate({ bookmarkIds: ["b-apply"] });

    const first = await module.apply();
    const second = await module.apply();

    expect(first.report.items[0]).toMatchObject({ bookmarkId: "b-apply", status: "outcome-unknown" });
    expect(second.status).toBe("rejected");
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it("serializes generation, supports cancellation, clear, subscription, and ignores dispose after an accepted write", async () => {
    const deferred = createDeferred<PlatformTreeProjection>();
    const workspace: ClassificationPreviewWorkspace = { readSnapshot: () => deferred.promise };
    const dispatchDeferred = createDeferred<WriteThroughOutcome>();
    const dispatch = vi.fn(() => dispatchDeferred.promise);
    const module = createClassificationPreviewModule({ workspace, dispatcher: { dispatch }, nextToken: () => "life" });
    const seen: string[] = [];
    module.subscribe((state) => seen.push(state.status));

    const generating = module.generate({ bookmarkIds: ["b-apply"] });
    expect(() => module.clear()).not.toThrow();
    module.cancel();
    deferred.resolve(tree({ bookmarks: [bookmark("b-apply", "Development", "https://example.com/ts", "folder-reading")] }));
    await expect(generating).rejects.toThrow("classification-preview-cancelled");
    expect(seen).toContain("generating");
    expect(module.getState()).toEqual({ status: "idle" });

    const ready = await module.generate({ bookmarkIds: ["b-apply"] });
    const applying = module.apply();
    await Promise.resolve();
    expect(dispatch).toHaveBeenCalledOnce();
    module.dispose();
    dispatchDeferred.resolve({
      status: "completed",
      report: {
        operation: "apply-classification-preview",
        items: [{ inputIndex: 0, status: "applied", code: "bookmark-moved", nativeId: "b-apply" }]
      },
      snapshot: tree({ bookmarks: [bookmark("b-apply", "Development", "https://example.com/ts", "cat-development")] })
    });

    await expect(applying).resolves.toMatchObject({ status: "applied", preview: { token: ready.token } });
    expect(module.getState()).toEqual({ status: "disposed" });
  });
});

function createModule(
  input: PlatformTreeProjection | ClassificationPreviewWorkspace,
  dispatcher: ClassificationPreviewDispatcher = completedDispatcher(input)
) {
  const workspace = "readSnapshot" in input ? input : { readSnapshot: async () => input };
  return createClassificationPreviewModule({ workspace, dispatcher, nextToken: () => "token" });
}

function completedDispatcher(input: PlatformTreeProjection | ClassificationPreviewWorkspace): ClassificationPreviewDispatcher {
  return {
    async dispatch(operation) {
      const snapshot = "readSnapshot" in input ? await input.readSnapshot() : input;
      return {
        status: "completed",
        report: {
          operation: operation.type,
          items: operation.items.map((item, inputIndex) => ({
            inputIndex,
            status: "applied" as const,
            code: "bookmark-moved" as const,
            nativeId: item.bookmarkId
          }))
        },
        snapshot
      };
    }
  };
}

function mutableWorkspace(current: PlatformTreeProjection): ClassificationPreviewWorkspace & { current: PlatformTreeProjection } {
  return {
    current,
    async readSnapshot() { return this.current; }
  };
}

function tree(input: Readonly<{
  categories?: readonly SemanticBookmarkNode[];
  bookmarks?: readonly SemanticBookmarkNode[];
  homeTitle?: string;
}> = {}): PlatformTreeProjection {
  const inputBookmarks = input.bookmarks ?? [];
  const baseCategories = input.categories ?? [folder("cat-development", "Development"), folder("cat-design", "Design")];
  const categoryIds = new Set(baseCategories.map((category) => category.id));
  const categories = baseCategories.map((category) => folder(
    category.id,
    category.title,
    [
      ...category.children,
      ...inputBookmarks.filter((bookmarkNode) => bookmarkNode.parentId === category.id)
    ]
  ));
  const reading = folder(
    "folder-reading",
    "Reading",
    inputBookmarks.filter((bookmarkNode) => !categoryIds.has(bookmarkNode.parentId ?? ""))
  );
  const home = folder("home", input.homeTitle ?? "任意本地化标题", [...categories], { rootRole: "category-home" });
  const root = folder("root", "Root", [home, reading], { rootRole: "root", parentId: undefined });
  return {
    roots: [root],
    categoryHomeIdentity: {
      status: "supported",
      rootId: "root",
      expectedCategoryHomeId: "home",
      categoryHomeRole: "category-home"
    }
  };
}
function folder(
  id: string,
  title: string,
  children: readonly SemanticBookmarkNode[] = [],
  overrides: Partial<SemanticBookmarkNode> = {}
): SemanticBookmarkNode {
  const parentId = overrides.parentId ?? (id === "root" ? undefined : id.startsWith("cat-") || id === "folder-reading" ? "home" : undefined);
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

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
