import { describe, expect, it } from "vitest";
import type { CategoryFolderFact } from "../../../src/bookmarks/canonicalTree";
import { enrichCategoryFoldersWithMetadata, readCategoryMetadataEnrichment } from "../../../src/storage/categoryMetadata";
import {
  createVersionedStorageRepository,
  decodeCategoryMetadata,
  type TabFolioLocalStorageArea
} from "../../../src/storage/tabFolioStorageCoordinator";

describe("A20 Category Metadata enrichment", () => {
  it("enriches only current native Category Folder ids and never rebinds by same title", () => {
    const folders: readonly CategoryFolderFact[] = [
      { id: "dev-stable-id", title: "Development renamed", parentId: "home", index: 0 },
      { id: "design-new-id", title: "Design", parentId: "home", index: 1 }
    ];

    const result = enrichCategoryFoldersWithMetadata(folders, {
      status: "available",
      revision: 3,
      value: {
        categories: {
          "dev-stable-id": {
            classificationProfile: { description: "Code references", keywords: ["typescript", "docs"] },
            presentation: { color: "#3366ff", icon: "code" }
          },
          "design-old-id": {
            classificationProfile: { description: "Old Design folder", keywords: ["figma"] },
            presentation: { color: "#ff00aa" }
          },
          "deleted-id": {
            presentation: { icon: "archive" }
          }
        }
      }
    });

    expect(result.status).toBe("available");
    if (result.status !== "available") throw new Error("metadata enrichment unexpectedly unavailable");
    expect(result.categories).toEqual([
      {
        id: "dev-stable-id",
        title: "Development renamed",
        parentId: "home",
        index: 0,
        classificationProfile: { description: "Code references", keywords: ["typescript", "docs"] },
        presentation: { color: "#3366ff", icon: "code" }
      },
      { id: "design-new-id", title: "Design", parentId: "home", index: 1 }
    ]);
    expect(result.ignoredMetadataIds).toEqual(["design-old-id", "deleted-id"]);
    expect(result.cleanup).toEqual({
      removedCategoryIds: ["design-old-id", "deleted-id"],
      value: {
        categories: {
          "dev-stable-id": {
            classificationProfile: { description: "Code references", keywords: ["typescript", "docs"] },
            presentation: { color: "#3366ff", icon: "code" }
          }
        }
      }
    });
  });

  it("preserves native viewing and manual operations when metadata is missing, corrupt, incompatible, or unavailable", () => {
    const folders: readonly CategoryFolderFact[] = [
      { id: "native-folder", title: "Native", parentId: "home", index: 0 }
    ];

    expect(enrichCategoryFoldersWithMetadata(folders, { status: "missing" })).toEqual({
      status: "metadata-missing",
      categories: folders,
      fallback: "native-only"
    });
    expect(enrichCategoryFoldersWithMetadata(folders, { status: "corrupt", diagnostic: "bad-payload" })).toEqual({
      status: "metadata-corrupt",
      categories: folders,
      fallback: "native-only",
      diagnostic: "bad-payload"
    });
    expect(enrichCategoryFoldersWithMetadata(folders, { status: "incompatible", storedSchemaVersion: 99 })).toEqual({
      status: "metadata-incompatible",
      categories: folders,
      fallback: "native-only",
      storedSchemaVersion: 99
    });
    expect(enrichCategoryFoldersWithMetadata(folders, { status: "unavailable", diagnostic: "quota" })).toEqual({
      status: "metadata-unavailable",
      categories: folders,
      fallback: "native-only",
      diagnostic: "quota"
    });
  });


  it("cleans deleted or unknown metadata ids lazily while preserving the native-only view", async () => {
    const repository = createVersionedStorageRepository({
      storage: memoryStorage({
        metadata: {
          schemaVersion: 1,
          revision: 1,
          payload: {
            categories: {
              "current-id": { presentation: { icon: "folder" } },
              "deleted-id": { presentation: { icon: "archive" } }
            }
          }
        }
      }),
      key: "metadata",
      schemaVersion: 1,
      decodePayload: decodeCategoryMetadata
    });

    const result = await readCategoryMetadataEnrichment([
      { id: "current-id", title: "Current", parentId: "home", index: 0 }
    ], repository);

    expect(result).toMatchObject({
      status: "available",
      ignoredMetadataIds: ["deleted-id"],
      categories: [{ id: "current-id", title: "Current", presentation: { icon: "folder" } }]
    });
    await expect(repository.read()).resolves.toEqual({
      status: "available",
      revision: 2,
      value: { categories: { "current-id": { presentation: { icon: "folder" } } } }
    });
  });
  it("rejects metadata that tries to define native identity, hierarchy, order, membership, or assignment", async () => {
    const repository = createVersionedStorageRepository({
      storage: memoryStorage({
        metadata: {
          schemaVersion: 1,
          revision: 1,
          payload: {
            categories: {
              "native-id": {
                title: "Must stay native",
                classificationProfile: { description: "ok", keywords: ["ok"] }
              }
            }
          }
        }
      }),
      key: "metadata",
      schemaVersion: 1,
      decodePayload: decodeCategoryMetadata
    });

    await expect(repository.read()).resolves.toEqual({
      status: "corrupt",
      diagnostic: "category-record-key-invalid"
    });
  });
});

function memoryStorage(initial: Record<string, unknown> = {}): TabFolioLocalStorageArea {
  const records = new Map(Object.entries(initial));
  return {
    async get(keys) {
      const requested = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(requested.flatMap((key) => (
        records.has(key) ? [[key, records.get(key)]] : []
      )));
    },
    async set(items) {
      for (const [key, value] of Object.entries(items)) records.set(key, value);
    },
    async remove(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) records.delete(key);
    }
  };
}