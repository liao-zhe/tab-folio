import { describe, expect, it, vi } from "vitest";
import {
  createClassificationPreviewModule,
  type ClassificationProvider,
  type ClassificationProviderBatchResult,
  type ClassificationProviderCommand,
  type ClassificationPreviewDispatcher,
  type ClassificationPreviewWorkspace
} from "../../../src/classification/classificationPreview";
import type { WriteThroughOutcome } from "../../../src/background/bookmarkOperationDispatcher";
import { createDeferred } from "../support/deferred";
import type { PlatformTreeProjection, SemanticBookmarkNode } from "../../../src/bookmarks/categoryHomeLocator";

describe("A15 Classification Provider overlay", () => {
  it("builds a complete local baseline before sequential bounded Provider overlay replaces valid rows", async () => {
    const snapshot = tree({
      bookmarks: Array.from({ length: 26 }, (_, index) => bookmark(
        `b-${index}`,
        index === 0 ? "Design handbook" : `Development ${index}`,
        `https://example.com/path/${index}?secret=query#frag`,
        "folder-reading"
      ))
    });
    const calls: ClassificationProviderCommand[] = [];
    const provider: ClassificationProvider = {
      async classify(command) {
        calls.push(command);
        expect(command.items.length).toBeLessThanOrEqual(25);
        if (calls.length === 1) {
          return {
            status: "available",
            proposals: [{
              itemId: command.items[0]!.id,
              destination: { type: "category-folder", folderId: "cat-design" },
              reason: "provider chose design",
              confidence: 0.9
            }]
          };
        }
        return { status: "available", proposals: [] };
      }
    };
    const states: string[] = [];
    const module = createModule(snapshot, provider);
    module.subscribe((state) => states.push(state.status === "generating" && state.preview ? "generating-with-baseline" : state.status));

    const preview = await module.generate({ bookmarkIds: Array.from({ length: 26 }, (_, index) => `b-${index}`) });

    expect(calls.map((call) => call.items.length)).toEqual([25, 1]);
    expect(states).toContain("generating-with-baseline");
    expect(calls[0]!.items[0]).toMatchObject({
      title: "Design handbook",
      url: { origin: "https://example.com", pathname: "/path/0" },
      ancestorPath: ["Root", "Reading"]
    });
    expect(calls[0]!.items[0]!.id).not.toContain("b-0");
    expect(JSON.stringify(calls[0])).not.toContain("secret=query");
    expect(JSON.stringify(calls[0])).not.toContain("frag");
    expect(calls[0]!.categories).toEqual([
      { folderId: "cat-development", title: "Development" },
      { folderId: "cat-design", title: "Design" }
    ]);
    expect(preview.items[0]).toMatchObject({
      proposal: {
        source: "provider",
        destination: { type: "category-folder", folderId: "cat-design", title: "Design" },
        reason: "provider chose design"
      },
      provider: { status: "accepted", confidence: 0.9 },
      status: "applicable"
    });
    expect(preview.items[1]).toMatchObject({
      proposal: { source: "local-rule", destination: { type: "category-folder", folderId: "cat-development", title: "Development" } },
      provider: { status: "fallback", code: "provider-result-missing" }
    });
  });

  it("retains local proposals with typed fallback state for duplicate, malformed, unknown, out-of-batch, and invalid Provider rows", async () => {
    const snapshot = tree({
      bookmarks: [
        bookmark("b-duplicate", "Development", "https://example.com/dup", "folder-reading"),
        bookmark("b-invalid", "Development", "https://example.com/invalid", "folder-reading"),
        bookmark("b-malformed", "Development", "https://example.com/malformed", "folder-reading"),
        bookmark("b-out-of-batch", "Development", "https://example.com/out-of-batch", "folder-reading"),
        bookmark("b-missing", "Weather", "https://example.com/missing", "folder-reading")
      ]
    });
    const provider: ClassificationProvider = {
      async classify(command): Promise<ClassificationProviderBatchResult> {
        if (command.items[0]?.id !== "provider:token:0") return { status: "available", proposals: [] };
        return {
          status: "available",
          proposals: [
            { itemId: command.items[0]!.id, destination: { type: "category-folder", folderId: "cat-design" }, reason: "first" },
            { itemId: command.items[0]!.id, destination: { type: "category-folder", folderId: "cat-design" }, reason: "duplicate" },
            { itemId: command.items[1]!.id, destination: { type: "category-folder", folderId: "cat-missing" }, reason: "bad destination" },
            { itemId: command.items[2]!.id, destination: { type: "category-folder", folderId: "cat-design" }, reason: "bad\u0000reason" },
            { itemId: "provider:token:3", destination: { type: "category-folder", folderId: "cat-design" }, reason: "future batch" },
            { itemId: "opaque-unknown", destination: { type: "category-folder", folderId: "cat-design" }, reason: "unknown" }
          ]
        };
      }
    };
    const module = createModule(snapshot, provider, { providerBatchItemLimit: 3 });

    const preview = await module.generate({ bookmarkIds: ["b-duplicate", "b-invalid", "b-malformed", "b-out-of-batch", "b-missing"] });

    expect(preview.items.map((item) => ({ id: item.bookmarkId, source: item.proposal.source, provider: item.provider }))).toEqual([
      { id: "b-duplicate", source: "local-rule", provider: { status: "fallback", code: "provider-result-duplicate" } },
      { id: "b-invalid", source: "local-rule", provider: { status: "fallback", code: "provider-destination-invalid" } },
      { id: "b-malformed", source: "local-rule", provider: { status: "fallback", code: "provider-result-malformed" } },
      { id: "b-out-of-batch", source: "local-rule", provider: { status: "fallback", code: "provider-result-out-of-batch" } },
      { id: "b-missing", source: "local-rule", provider: { status: "fallback", code: "provider-result-missing" } }
    ]);
  });

  it("retains the baseline for whole-request failure, total deadline, and generation cancellation", async () => {
    const snapshot = tree({ bookmarks: [bookmark("b-weather", "Weather", "https://example.com/weather", "folder-reading")] });
    const failing = createModule(snapshot, {
      classify: vi.fn(async (): Promise<ClassificationProviderBatchResult> => ({ status: "unavailable", code: "provider-permission-required" }))
    });

    const failed = await failing.generate({ bookmarkIds: ["b-weather"] });

    expect(failed.items[0]).toMatchObject({
      proposal: { source: "local-rule", destination: { type: "uncategorized" } },
      provider: { status: "fallback", code: "provider-permission-required" }
    });

    let now = 0;
    const deadline = createModule(snapshot, {
      classify: vi.fn(async (): Promise<ClassificationProviderBatchResult> => {
        now = 2;
        return { status: "available", proposals: [] };
      })
    }, { now: () => now, providerGenerationDeadlineMs: 1 });
    const timedOut = await deadline.generate({ bookmarkIds: ["b-weather"] });
    expect(timedOut.items[0]?.provider).toEqual({ status: "fallback", code: "provider-generation-deadline" });

    const providerDeferred = createDeferred<ClassificationProviderBatchResult>();
    const cancellable = createModule(snapshot, {
      classify(command) {
        command.signal.addEventListener("abort", () => providerDeferred.resolve({ status: "unavailable", code: "provider-cancelled" }), { once: true });
        return providerDeferred.promise;
      }
    });
    const generating = cancellable.generate({ bookmarkIds: ["b-weather"] });
    await Promise.resolve();
    cancellable.cancel();

    await expect(generating).resolves.toMatchObject({ items: [{ proposal: { source: "local-rule" } }] });
    expect(cancellable.getState()).toMatchObject({ status: "ready", preview: { items: [{ proposal: { source: "local-rule" } }] } });
  });
});

function createModule(
  snapshot: PlatformTreeProjection,
  provider: ClassificationProvider,
  options: Partial<Parameters<typeof createClassificationPreviewModule>[0]> = {}
) {
  return createClassificationPreviewModule({
    workspace: { readSnapshot: async () => snapshot },
    dispatcher: completedDispatcher(snapshot),
    provider,
    nextToken: () => "token",
    ...options
  });
}

function completedDispatcher(snapshot: PlatformTreeProjection): ClassificationPreviewDispatcher {
  return {
    async dispatch(operation): Promise<WriteThroughOutcome> {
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
