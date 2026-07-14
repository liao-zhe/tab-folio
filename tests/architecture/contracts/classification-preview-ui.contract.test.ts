import { describe, expect, it, vi } from "vitest";
import {
  createClassificationPreviewModule,
  type ClassificationPreviewDestination,
  type ClassificationPreviewDispatcher,
  type ClassificationPreviewModule,
  type ClassificationPreviewWorkspace
} from "../../../src/classification/classificationPreview";
import type { ApplyClassificationPreviewOperation, WriteThroughOutcome } from "../../../src/background/bookmarkOperationDispatcher";
import type { PlatformTreeProjection, SemanticBookmarkNode } from "../../../src/bookmarks/categoryHomeLocator";

describe("A14 Classification Preview UI contract", () => {
  it("drives review rows through generate, revise, exclude, reconcile, explicit Apply, and ordered merge", async () => {
    const snapshot = tree({
      bookmarks: [
        bookmark("b-dev", "Development handbook", "https://example.com/dev", "folder-reading"),
        bookmark("b-weather", "Weather", "https://example.com/weather", "folder-reading"),
        bookmark("b-manual", "Manual pick", "https://example.com/manual", "folder-reading")
      ]
    });
    const dispatch = vi.fn(async (operation: ApplyClassificationPreviewOperation): Promise<WriteThroughOutcome> => ({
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
    }));
    const surface = createReviewSurface(createModule(snapshot, { dispatch }));

    await surface.generate(["b-dev", "b-weather", "b-manual"]);
    expect(surface.rows().map((row) => ({ id: row.bookmarkId, status: row.status, destination: row.destination.type }))).toEqual([
      { id: "b-dev", status: "applicable", destination: "category-folder" },
      { id: "b-weather", status: "applicable", destination: "uncategorized" },
      { id: "b-manual", status: "applicable", destination: "uncategorized" }
    ]);

    await surface.revise("b-manual", { type: "category-folder", folderId: "cat-design", title: "stale display" });
    await surface.exclude("b-dev");
    await surface.reconcile();
    const applied = await surface.apply();

    expect(dispatch).toHaveBeenCalledWith({
      type: "apply-classification-preview",
      items: [
        { bookmarkId: "b-weather", destination: { type: "uncategorized" } },
        { bookmarkId: "b-manual", destination: { type: "category-folder", folderId: "cat-design" } }
      ]
    });
    expect(applied.report.items.map((item) => ({ id: item.bookmarkId, status: item.status }))).toEqual([
      { id: "b-dev", status: "excluded" },
      { id: "b-weather", status: "settled" },
      { id: "b-manual", status: "settled" }
    ]);
    surface.dispose();
  });

  it("lets the UI cancel generation and dispose after an accepted Apply without publishing late state", async () => {
    const snapshot = tree({ bookmarks: [bookmark("b-dev", "Development", "https://example.com/dev", "folder-reading")] });
    const snapshotDeferred = createDeferred<PlatformTreeProjection>();
    const workspace: ClassificationPreviewWorkspace = { readSnapshot: () => snapshotDeferred.promise };
    const dispatchDeferred = createDeferred<WriteThroughOutcome>();
    const dispatch = vi.fn(() => dispatchDeferred.promise);
    const surface = createReviewSurface(createClassificationPreviewModule({
      workspace,
      dispatcher: { dispatch },
      nextToken: () => "ui"
    }));

    const generating = surface.generate(["b-dev"]);
    surface.cancel();
    snapshotDeferred.resolve(snapshot);
    await expect(generating).rejects.toThrow("classification-preview-cancelled");
    expect(surface.rows()).toEqual([]);

    await surface.generate(["b-dev"]);
    const applying = surface.apply();
    await Promise.resolve();
    expect(dispatch).toHaveBeenCalledOnce();
    surface.dispose();
    dispatchDeferred.resolve({
      status: "completed",
      report: {
        operation: "apply-classification-preview",
        items: [{ inputIndex: 0, status: "applied", code: "bookmark-moved", nativeId: "b-dev" }]
      },
      snapshot
    });

    await expect(applying).resolves.toMatchObject({ status: "applied" });
    expect(surface.rows()).toEqual([]);
  });
});

function createReviewSurface(module: ClassificationPreviewModule) {
  let rows: readonly Readonly<{
    previewId: string;
    bookmarkId: string;
    status: string;
    destination: ClassificationPreviewDestination;
  }>[] = [];
  const unsubscribe = module.subscribe((state) => {
    if (state.status !== "ready" && state.status !== "applying") {
      rows = [];
      return;
    }
    rows = state.preview.items.map((item) => ({
      previewId: item.previewId,
      bookmarkId: item.bookmarkId,
      status: item.status,
      destination: item.proposal.destination
    }));
  });
  const previewIdFor = (bookmarkId: string) => {
    const row = rows.find((candidate) => candidate.bookmarkId === bookmarkId);
    if (!row) throw new Error(`preview row not found: ${bookmarkId}`);
    return row.previewId;
  };
  return {
    rows: () => rows,
    generate: (bookmarkIds: readonly string[]) => module.generate({ bookmarkIds }),
    revise: (bookmarkId: string, destination: ClassificationPreviewDestination) => module.revise(previewIdFor(bookmarkId), destination),
    exclude: (bookmarkId: string) => module.exclude(previewIdFor(bookmarkId)),
    reconcile: () => module.reconcile(),
    apply: () => module.apply(),
    cancel: () => module.cancel(),
    dispose() {
      unsubscribe();
      rows = [];
      module.dispose();
    }
  };
}

function createModule(
  input: PlatformTreeProjection | ClassificationPreviewWorkspace,
  dispatcher: ClassificationPreviewDispatcher
) {
  const workspace = "readSnapshot" in input ? input : { readSnapshot: async () => input };
  return createClassificationPreviewModule({ workspace, dispatcher, nextToken: () => "token" });
}

function tree(input: Readonly<{
  categories?: readonly SemanticBookmarkNode[];
  bookmarks?: readonly SemanticBookmarkNode[];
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
  const home = folder("home", "Category Home", [...categories], { rootRole: "category-home" });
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