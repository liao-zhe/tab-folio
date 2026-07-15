import { describe, expect, it, vi } from "vitest";
import type { PlatformTreeProjection, SemanticBookmarkNode } from "../../../src/bookmarks/categoryHomeLocator";
import {
  MAX_IMPORT_PREVIEW_ITEMS,
  MAX_IMPORT_SOURCE_BYTES,
  createImportPreviewModule,
  parseImportSource,
  type ImportPreviewDispatcher,
  type ImportPreviewWorkspace
} from "../../../src/bookmarks/importPreview";
import type {
  ClassificationProvider,
  ClassificationProviderBatchResult,
  ClassificationProviderCommand
} from "../../../src/classification/classificationPreview";
import type { WriteThroughOutcome } from "../../../src/background/bookmarkOperationDispatcher";

describe("A17 strict Import Preview load", () => {
  it("parses Netscape Bookmark HTML structurally with ordered accepted and rejected anchors", () => {
    const parsed = parseImportSource(`<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
  <DT><H3>Development</H3>
  <DL><p>
    <DT><A HREF="https://docs.example/API?b=2&a=1#frag">API &amp; Docs</A>
    <DT><A HREF="ftp://files.example/archive">FTP Archive</A>
  </DL><p>
  <DT><A HREF="https://outside.example/path">Outside</A>
</DL><p>`);

    expect(parsed.status).toBe("parsed");
    if (parsed.status !== "parsed") return;
    expect(parsed.format).toBe("netscape-bookmark-html");
    expect(parsed.items.map((item) => ({
      inputIndex: item.inputIndex,
      status: item.status,
      title: item.title,
      url: "url" in item ? item.url : undefined,
      canonicalUrl: "canonicalUrl" in item ? item.canonicalUrl : undefined,
      sourcePath: item.sourcePath,
      rejection: "rejection" in item ? item.rejection : undefined
    }))).toEqual([
      {
        inputIndex: 0,
        status: "accepted",
        title: "API & Docs",
        url: "https://docs.example/API?b=2&a=1#frag",
        canonicalUrl: "https://docs.example/API?b=2&a=1",
        sourcePath: ["Development"],
        rejection: undefined
      },
      {
        inputIndex: 1,
        status: "rejected",
        title: "FTP Archive",
        url: undefined,
        canonicalUrl: undefined,
        sourcePath: ["Development"],
        rejection: { code: "unsupported-scheme" }
      },
      {
        inputIndex: 2,
        status: "accepted",
        title: "Outside",
        url: "https://outside.example/path",
        canonicalUrl: "https://outside.example/path",
        sourcePath: [],
        rejection: undefined
      }
    ]);
    expect(parsed.items[0]?.sourcePosition).toMatchObject({ format: "netscape-bookmark-html" });
  });

  it("parses strict URL lines without prose, Markdown, embedded scraping, or arbitrary fields", () => {
    const parsed = parseImportSource([
      "https://one.example/a",
      "Two Docs\thttps://two.example/path?q=1#frag",
      "https://user:secret@credentials.example/path",
      "see https://scrape.example in prose",
      "[Markdown](https://markdown.example)",
      "Too\tMany\thttps://fields.example"
    ].join("\n"));

    expect(parsed.status).toBe("parsed");
    if (parsed.status !== "parsed") return;
    expect(parsed.format).toBe("strict-url-lines");
    expect(parsed.items.map((item) => ({
      inputIndex: item.inputIndex,
      status: item.status,
      title: item.title,
      url: "url" in item ? item.url : undefined,
      canonicalUrl: "canonicalUrl" in item ? item.canonicalUrl : undefined,
      rejection: "rejection" in item ? item.rejection : undefined
    }))).toEqual([
      {
        inputIndex: 0,
        status: "accepted",
        title: "https://one.example/a",
        url: "https://one.example/a",
        canonicalUrl: "https://one.example/a",
        rejection: undefined
      },
      {
        inputIndex: 1,
        status: "accepted",
        title: "Two Docs",
        url: "https://two.example/path?q=1#frag",
        canonicalUrl: "https://two.example/path?q=1",
        rejection: undefined
      },
      { inputIndex: 2, status: "rejected", title: "https://user:secret@credentials.example/path", url: undefined, canonicalUrl: undefined, rejection: { code: "url-credentials-not-allowed" } },
      { inputIndex: 3, status: "rejected", title: "see https://scrape.example in prose", url: undefined, canonicalUrl: undefined, rejection: { code: "text-line-invalid" } },
      { inputIndex: 4, status: "rejected", title: "[Markdown](https://markdown.example)", url: undefined, canonicalUrl: undefined, rejection: { code: "text-line-invalid" } },
      { inputIndex: 5, status: "rejected", title: "Too\tMany\thttps://fields.example", url: undefined, canonicalUrl: undefined, rejection: { code: "text-line-invalid" } }
    ]);
  });

  it("rejects malformed bookmark-like HTML and source or preview limit overflow without fallback or truncation", async () => {
    expect(parseImportSource(`<html><body><a href="https://loose.example">Loose</a></body></html>`)).toEqual({
      status: "rejected",
      code: "malformed-bookmark-html"
    });
    expect(parseImportSource("x".repeat(MAX_IMPORT_SOURCE_BYTES + 1))).toEqual({
      status: "rejected",
      code: "limit-exceeded"
    });

    const module = createImportPreviewModule({ workspace: workspace(tree()), nextToken: () => "limit" });
    const tooMany = await module.load(
      Array.from({ length: MAX_IMPORT_PREVIEW_ITEMS + 1 }, (_, index) => `https://limit.example/${index}`).join("\n")
    );

    expect(tooMany).toEqual({
      status: "rejected",
      code: "limit-exceeded",
      itemCount: MAX_IMPORT_PREVIEW_ITEMS + 1
    });
  });

  it("loads a read-only preview with opaque item ids, local destinations, source and existing duplicates", async () => {
    const module = createImportPreviewModule({
      workspace: workspace(tree({
        bookmarks: [bookmark("native-existing", "Existing", "https://existing.example/path#old", "cat-development")]
      })),
      nextToken: () => "session"
    });

    const loaded = await module.load(`<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p><DT><H3>Development</H3><DL><p>
<DT><A HREF="https://docs.example/path#one">Docs one</A>
<DT><A HREF="https://docs.example/path#two">Docs two</A>
<DT><A HREF="https://existing.example/path#new">Existing again</A>
<DT><A HREF="javascript:alert(1)">Script</A>
</DL></DL>`);

    expect(loaded.status).toBe("ready");
    if (loaded.status !== "ready") return;
    expect(loaded.preview.items.map((item) => ({
      previewId: item.previewId,
      status: item.status,
      sourceUrl: item.source.url,
      canonicalUrl: item.source.canonicalUrl,
      proposal: item.proposal,
      duplicate: item.duplicate,
      rejection: item.rejection
    }))).toEqual([
      {
        previewId: "import:session:0",
        status: "candidate",
        sourceUrl: "https://docs.example/path#one",
        canonicalUrl: "https://docs.example/path",
        proposal: {
          source: "local-rule",
          destination: { type: "category-folder", folderId: "cat-development", title: "Development" },
          reason: "source-path-category-match"
        },
        duplicate: undefined,
        rejection: undefined
      },
      {
        previewId: "import:session:1",
        status: "duplicate-in-source",
        sourceUrl: "https://docs.example/path#two",
        canonicalUrl: "https://docs.example/path",
        proposal: {
          source: "local-rule",
          destination: { type: "category-folder", folderId: "cat-development", title: "Development" },
          reason: "source-path-category-match"
        },
        duplicate: { type: "source", firstPreviewId: "import:session:0", inputIndex: 0 },
        rejection: undefined
      },
      {
        previewId: "import:session:2",
        status: "duplicate-existing",
        sourceUrl: "https://existing.example/path#new",
        canonicalUrl: "https://existing.example/path",
        proposal: {
          source: "local-rule",
          destination: { type: "category-folder", folderId: "cat-development", title: "Development" },
          reason: "source-path-category-match"
        },
        duplicate: { type: "existing", nativeIds: ["native-existing"] },
        rejection: undefined
      },
      {
        previewId: "import:session:3",
        status: "rejected",
        sourceUrl: undefined,
        canonicalUrl: undefined,
        proposal: undefined,
        duplicate: undefined,
        rejection: { code: "unsupported-scheme" }
      }
    ]);
  });

  it("revises destinations and exclusions while keeping source URL and path immutable", async () => {
    const holder = workspace(tree());
    const module = createImportPreviewModule({ workspace: holder, nextToken: () => "revise" });
    const loaded = await module.load("Development Docs\thttps://docs.example/path#frag");
    if (loaded.status !== "ready") throw new Error("preview did not load");
    const id = loaded.preview.items[0]!.previewId;

    const revised = await module.revise(id, { type: "category-folder", folderId: "cat-design", title: "stale-title" });
    expect(revised.items[0]).toMatchObject({
      previewId: id,
      source: { url: "https://docs.example/path#frag", canonicalUrl: "https://docs.example/path", sourcePath: [] },
      proposal: { source: "manual", destination: { type: "category-folder", folderId: "cat-design", title: "Design" } },
      status: "candidate"
    });

    const excluded = await module.exclude(id);
    expect(excluded.items[0]).toMatchObject({ status: "excluded", exclusion: { code: "user-excluded" } });

    holder.current = tree({ categories: [folder("cat-development", "Development"), folder("cat-other", "Design")] });
    const targetInvalid = await module.exclude(id, false);
    expect(targetInvalid.items[0]).toMatchObject({
      status: "target-invalid",
      proposal: { destination: { type: "category-folder", folderId: "cat-design", title: "Design" } }
    });
  });

  it("publishes load lifecycle, clears, disposes, and keeps local baseline on Provider failure", async () => {
    const provider = {
      classify: vi.fn(async (command: ClassificationProviderCommand): Promise<ClassificationProviderBatchResult> => {
        expect(command.items[0]).toMatchObject({
          id: "import:provider:0",
          title: "Design Systems",
          url: { origin: "https://design.example", pathname: "/guide" },
          ancestorPath: []
        });
        return { status: "unavailable", code: "provider-cancelled" };
      })
    } satisfies ClassificationProvider;
    const module = createImportPreviewModule({
      workspace: workspace(tree()),
      provider,
      nextToken: () => "provider"
    });
    const seen: string[] = [];
    module.subscribe((state) => seen.push(state.status));

    const loaded = await module.load("Design Systems\thttps://design.example/guide?secret=query#frag");

    expect(loaded.status).toBe("ready");
    if (loaded.status !== "ready") return;
    expect(loaded.preview.items[0]).toMatchObject({
      proposal: {
        source: "local-rule",
        destination: { type: "category-folder", folderId: "cat-design", title: "Design" },
        reason: "matched-category-title"
      },
      provider: { status: "fallback", code: "provider-cancelled" }
    });
    expect(JSON.stringify(provider.classify.mock.calls)).not.toContain("secret=query");
    expect(JSON.stringify(provider.classify.mock.calls)).not.toContain("frag");
    expect(seen).toEqual(["idle", "loading", "ready"]);

    module.clear();
    expect(module.getState()).toEqual({ status: "idle" });
    module.dispose();
    expect(module.getState()).toEqual({ status: "disposed" });
    await expect(module.load("https://after-dispose.example")).rejects.toThrow("import-preview-disposed");
  });
  it("applies only current writable candidates and merges one ordered result for every preview item", async () => {
    const holder = workspace(tree({
      bookmarks: [bookmark("native-existing", "Existing", "https://existing.example/path", "cat-development")]
    }));
    const dispatch = vi.fn(async (operation): Promise<WriteThroughOutcome> => ({
      status: "completed",
      report: {
        operation: operation.type,
        items: [
          { inputIndex: 0, status: "applied", code: "bookmark-created", nativeId: "created-1" }
        ]
      },
      snapshot: holder.current
    })) satisfies ImportPreviewDispatcher["dispatch"];
    const module = createImportPreviewModule({
      workspace: holder,
      dispatcher: { dispatch },
      nextToken: () => "apply"
    });
    const loaded = await module.load([
      "Development Docs\thttps://docs.example/path",
      "Development Duplicate\thttps://docs.example/path#again",
      "Existing\thttps://existing.example/path#new",
      "javascript:alert(1)",
      "Excluded\thttps://excluded.example/path"
    ].join("\n"));
    if (loaded.status !== "ready") throw new Error("preview did not load");
    await module.exclude(loaded.preview.items[4]!.previewId);

    const applied = await module.apply();

    expect(dispatch).toHaveBeenCalledWith({
      type: "apply-import-preview",
      items: [{
        previewId: "import:apply:0",
        title: "Development Docs",
        url: "https://docs.example/path",
        destination: { type: "category-folder", folderId: "cat-development" }
      }]
    });
    expect(applied.report.items.map((item) => ({ previewId: item.previewId, status: item.status, nativeId: item.nativeId, code: item.code }))).toEqual([
      { previewId: "import:apply:0", status: "created", nativeId: "created-1", code: "bookmark-created" },
      { previewId: "import:apply:1", status: "duplicate-in-source", nativeId: undefined, code: "bookmark-duplicate" },
      { previewId: "import:apply:2", status: "duplicate-existing", nativeId: "native-existing", code: "bookmark-duplicate" },
      { previewId: "import:apply:3", status: "rejected", nativeId: undefined, code: "unsupported-scheme" },
      { previewId: "import:apply:4", status: "excluded", nativeId: undefined, code: "user-excluded" }
    ]);
    const state = module.getState();
    expect(state.status).toBe("ready");
    if (state.status !== "ready") throw new Error("preview was not ready after apply");
    expect(state.preview.items[0]).toMatchObject({ status: "settled" });
  });

  it("reconciles duplicate races and deleted destinations before import apply without rebinding by title", async () => {
    const holder = workspace(tree());
    const dispatch = vi.fn(async (): Promise<WriteThroughOutcome> => {
      throw new Error("no writable candidates should be dispatched");
    }) satisfies ImportPreviewDispatcher["dispatch"];
    const module = createImportPreviewModule({
      workspace: holder,
      dispatcher: { dispatch },
      nextToken: () => "race"
    });
    const loaded = await module.load("Design Guide\thttps://race.example/path");
    if (loaded.status !== "ready") throw new Error("preview did not load");
    await module.revise(loaded.preview.items[0]!.previewId, {
      type: "category-folder",
      folderId: "cat-design",
      title: "Design"
    });
    holder.current = tree({
      categories: [folder("cat-development", "Development"), folder("cat-other-design", "Design")],
      bookmarks: [bookmark("native-race", "Race", "https://race.example/path#external", "cat-development")]
    });

    const applied = await module.apply();

    expect(dispatch).not.toHaveBeenCalled();
    expect(applied.status).toBe("rejected");
    expect(applied.report.items).toEqual([{
      previewId: "import:race:0",
      inputIndex: 0,
      status: "duplicate-existing",
      code: "bookmark-duplicate",
      nativeId: "native-race"
    }]);
  });
});

function workspace(current: PlatformTreeProjection): ImportPreviewWorkspace & { current: PlatformTreeProjection } {
  return {
    current,
    async readSnapshot() { return this.current; }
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
