import { describe, expect, it, vi } from "vitest";
import {
  createLegacyClassificationMigrationPreview,
  LEGACY_BOOKMARK_CATEGORIES_KEY,
  type LegacyClassificationMigrationDispatcher,
  type LegacyClassificationMigrationWorkspace
} from "../../../src/classification/legacyClassificationMigration";
import type { ApplyClassificationPreviewOperation, WriteThroughOutcome } from "../../../src/background/bookmarkOperationDispatcher";
import type { PlatformTreeProjection, SemanticBookmarkNode } from "../../../src/bookmarks/categoryHomeLocator";
import {
  createVersionedStorageRepository,
  decodeMigrationLedger,
  TABFOLIO_STORAGE_KEYS,
  type TabFolioLocalStorageArea
} from "../../../src/storage/tabFolioStorageCoordinator";

describe("A16 Legacy Classification Migration Preview", () => {
  it("generates one explicit preview from extension legacy overrides without native effects", async () => {
    const storage = memoryStorage({
      [LEGACY_BOOKMARK_CATEGORIES_KEY]: {
        "b-dev": "cat-development",
        "b-missing": "cat-design",
        "b-bad-target": "cat-missing",
        "b-done": "cat-development"
      }
    });
    const dispatch = vi.fn();
    const module = createMigrationModule(storage, tree({
      bookmarks: [
        bookmark("b-dev", "Development", "https://example.com/dev", "folder-reading"),
        bookmark("b-bad-target", "Missing target", "https://example.com/missing-target", "folder-reading"),
        bookmark("b-done", "Already done", "https://example.com/done", "cat-development")
      ]
    }), { dispatch });

    const generated = await module.generate();

    expect(generated.status).toBe("ready");
    if (generated.status !== "ready") throw new Error("expected ready");
    expect(generated.preview.items.map((item) => ({ id: item.bookmarkId, status: item.status, destination: item.proposal.destination }))).toEqual([
      { id: "b-dev", status: "applicable", destination: { type: "category-folder", folderId: "cat-development", title: "Development" } },
      { id: "b-missing", status: "unavailable", destination: { type: "category-folder", folderId: "cat-design", title: "Design" } },
      { id: "b-bad-target", status: "target-invalid", destination: { type: "category-folder", folderId: "cat-missing", title: "cat-missing" } },
      { id: "b-done", status: "unchanged", destination: { type: "category-folder", folderId: "cat-development", title: "Development" } }
    ]);
    expect(dispatch).not.toHaveBeenCalled();
    expect(storage.records()).toHaveProperty(LEGACY_BOOKMARK_CATEGORIES_KEY);
    expect(storage.records()[TABFOLIO_STORAGE_KEYS.migrationLedger]).toMatchObject({ payload: { entries: {} } });
  });

  it("allows revise, exclude, and completed Apply before terminal ledger cleanup", async () => {
    const storage = memoryStorage({ [LEGACY_BOOKMARK_CATEGORIES_KEY]: { "b-dev": "cat-development", "b-skip": "cat-design" } });
    const snapshot = tree({
      bookmarks: [
        bookmark("b-dev", "Development", "https://example.com/dev", "folder-reading"),
        bookmark("b-skip", "Skip", "https://example.com/skip", "folder-reading")
      ]
    });
    const dispatch = vi.fn(async (operation: ApplyClassificationPreviewOperation): Promise<WriteThroughOutcome> => ({
      status: "completed",
      report: {
        operation: operation.type,
        items: [{ inputIndex: 0, status: "applied", code: "bookmark-moved", nativeId: "b-dev" }]
      },
      snapshot
    }));
    const module = createMigrationModule(storage, snapshot, { dispatch });
    const generated = await module.generate();
    if (generated.status !== "ready") throw new Error("expected ready");

    await module.revise(generated.preview.items[0]!.previewId, { type: "category-folder", folderId: "cat-design", title: "ignored" });
    await module.exclude(generated.preview.items[1]!.previewId);
    const applied = await module.apply();

    expect(dispatch).toHaveBeenCalledWith({
      type: "apply-classification-preview",
      items: [{ bookmarkId: "b-dev", destination: { type: "category-folder", folderId: "cat-design" } }]
    });
    expect(applied.status).toBe("applied");
    expect(storage.records()).not.toHaveProperty(LEGACY_BOOKMARK_CATEGORIES_KEY);
    expect(storage.records()[TABFOLIO_STORAGE_KEYS.migrationLedger]).toMatchObject({
      payload: { entries: { [LEGACY_BOOKMARK_CATEGORIES_KEY]: { disposition: "migrated", reason: "applied", migratedCount: 1, skippedCount: 1 } } }
    });
  });

  it("does not finalize unresolved partial or indeterminate Apply outcomes", async () => {
    const storage = memoryStorage({ [LEGACY_BOOKMARK_CATEGORIES_KEY]: { "b-dev": "cat-development" } });
    const snapshot = tree({ bookmarks: [bookmark("b-dev", "Development", "https://example.com/dev", "folder-reading")] });
    const dispatch = vi.fn(async (operation: ApplyClassificationPreviewOperation): Promise<WriteThroughOutcome> => ({
      status: "partial",
      report: {
        operation: operation.type,
        items: [{ inputIndex: 0, status: "failed", code: "native-move-failed", nativeId: "b-dev", diagnostic: "failed" }]
      },
      snapshot
    }));
    const module = createMigrationModule(storage, snapshot, { dispatch });
    await module.generate();

    const applied = await module.apply();

    expect(applied.status).toBe("partial");
    expect(storage.records()).toHaveProperty(LEGACY_BOOKMARK_CATEGORIES_KEY);
    expect(storage.records()[TABFOLIO_STORAGE_KEYS.migrationLedger]).toMatchObject({ payload: { entries: {} } });
  });

  it("records dismiss, invalid, and empty conclusions before cleanup, and terminal ledger wins after restart", async () => {
    const dismissedStorage = memoryStorage({ [LEGACY_BOOKMARK_CATEGORIES_KEY]: { "b-dev": "cat-development" } });
    const dismissed = createMigrationModule(dismissedStorage, tree({ bookmarks: [bookmark("b-dev", "Development", "https://example.com/dev", "folder-reading")] }));
    await dismissed.generate();
    await dismissed.dismiss();
    expect(dismissedStorage.records()).not.toHaveProperty(LEGACY_BOOKMARK_CATEGORIES_KEY);
    expect(dismissedStorage.records()[TABFOLIO_STORAGE_KEYS.migrationLedger]).toMatchObject({
      payload: { entries: { [LEGACY_BOOKMARK_CATEGORIES_KEY]: { disposition: "discarded", reason: "dismissed" } } }
    });

    const invalidStorage = memoryStorage({ [LEGACY_BOOKMARK_CATEGORIES_KEY]: ["unsupported"] });
    await expect(createMigrationModule(invalidStorage, tree()).generate()).resolves.toMatchObject({ status: "terminal", entry: { disposition: "invalid" } });
    expect(invalidStorage.records()).not.toHaveProperty(LEGACY_BOOKMARK_CATEGORIES_KEY);

    const terminalStorage = memoryStorage({
      [LEGACY_BOOKMARK_CATEGORIES_KEY]: { "b-dev": "cat-development" },
      [TABFOLIO_STORAGE_KEYS.migrationLedger]: {
        schemaVersion: 1,
        revision: 1,
        payload: { entries: { [LEGACY_BOOKMARK_CATEGORIES_KEY]: { disposition: "discarded", reason: "dismissed" } } }
      }
    });
    const terminalDispatch = vi.fn();
    await expect(createMigrationModule(terminalStorage, tree(), { dispatch: terminalDispatch }).generate()).resolves.toMatchObject({
      status: "terminal",
      entry: { disposition: "discarded", reason: "dismissed" }
    });
    expect(terminalStorage.records()).not.toHaveProperty(LEGACY_BOOKMARK_CATEGORIES_KEY);
    expect(terminalDispatch).not.toHaveBeenCalled();
  });
});

function createMigrationModule(
  storage: TabFolioLocalStorageArea & Readonly<{ records(): Record<string, unknown> }>,
  snapshot: PlatformTreeProjection,
  dispatcher: LegacyClassificationMigrationDispatcher = completedDispatcher(snapshot)
) {
  return createLegacyClassificationMigrationPreview({
    localStorage: storage,
    migrationLedger: createVersionedStorageRepository({
      storage,
      key: TABFOLIO_STORAGE_KEYS.migrationLedger,
      schemaVersion: 1,
      decodePayload: decodeMigrationLedger
    }),
    workspace: { readSnapshot: async () => snapshot },
    dispatcher,
    nextToken: () => "migration"
  });
}

function completedDispatcher(snapshot: PlatformTreeProjection): LegacyClassificationMigrationDispatcher {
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

function memoryStorage(initial: Record<string, unknown> = {}, failure?: Error): TabFolioLocalStorageArea & Readonly<{ records(): Record<string, unknown> }> {
  const records = new Map(Object.entries(initial));
  return {
    async get(keys) {
      if (failure) throw failure;
      const requested = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(requested.flatMap((key) => records.has(key) ? [[key, records.get(key)]] : []));
    },
    async set(items) {
      if (failure) throw failure;
      for (const [key, value] of Object.entries(items)) records.set(key, value);
    },
    async remove(keys) {
      if (failure) throw failure;
      for (const key of Array.isArray(keys) ? keys : [keys]) records.delete(key);
    },
    records: () => Object.fromEntries(records)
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
