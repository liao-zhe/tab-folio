import type { CategoryFolderFact } from "../bookmarks/canonicalTree";
import type {
  CategoryClassificationProfile,
  CategoryMetadata,
  CategoryMetadataRecord,
  CategoryPresentationPreferences,
  RepositoryReadResult,
  VersionedStorageRepository
} from "./tabFolioStorageCoordinator";

export type EnrichedCategoryFolder = CategoryFolderFact & Readonly<{
  classificationProfile?: CategoryClassificationProfile;
  presentation?: CategoryPresentationPreferences;
}>;

export type CategoryMetadataEnrichmentResult =
  | Readonly<{
      status: "available";
      categories: readonly EnrichedCategoryFolder[];
      ignoredMetadataIds: readonly string[];
      cleanup?: CategoryMetadataCleanup;
    }>
  | Readonly<{
      status: "metadata-missing" | "metadata-corrupt" | "metadata-incompatible" | "metadata-unavailable";
      categories: readonly EnrichedCategoryFolder[];
      fallback: "native-only";
      diagnostic?: string;
      storedSchemaVersion?: number;
    }>;

export type CategoryMetadataCleanup = Readonly<{
  removedCategoryIds: readonly string[];
  value: CategoryMetadata;
}>;

export type CategoryMetadataEnrichmentRepository = Pick<
  VersionedStorageRepository<CategoryMetadata>,
  "read" | "write"
>;

export async function readCategoryMetadataEnrichment(
  categoryFolders: readonly CategoryFolderFact[],
  repository: CategoryMetadataEnrichmentRepository
): Promise<CategoryMetadataEnrichmentResult> {
  const result = enrichCategoryFoldersWithMetadata(categoryFolders, await repository.read());
  if (result.status === "available" && result.cleanup !== undefined) {
    await repository.write(result.cleanup.value);
  }
  return result;
}

export function enrichCategoryFoldersWithMetadata(
  categoryFolders: readonly CategoryFolderFact[],
  metadata: RepositoryReadResult<CategoryMetadata>
): CategoryMetadataEnrichmentResult {
  const nativeOnly = categoryFolders.map((folder) => ({ ...folder }));
  if (metadata.status === "missing") {
    return { status: "metadata-missing", categories: nativeOnly, fallback: "native-only" };
  }
  if (metadata.status === "corrupt") {
    return { status: "metadata-corrupt", categories: nativeOnly, fallback: "native-only", diagnostic: metadata.diagnostic };
  }
  if (metadata.status === "incompatible") {
    return {
      status: "metadata-incompatible",
      categories: nativeOnly,
      fallback: "native-only",
      storedSchemaVersion: metadata.storedSchemaVersion
    };
  }
  if (metadata.status === "unavailable") {
    return { status: "metadata-unavailable", categories: nativeOnly, fallback: "native-only", diagnostic: metadata.diagnostic };
  }

  const nativeIds = new Set(categoryFolders.map((folder) => folder.id));
  const categories = categoryFolders.map((folder): EnrichedCategoryFolder => ({
    ...folder,
    ...metadataRecordFor(folder.id, metadata.value.categories)
  }));
  const ignoredMetadataIds = Object.keys(metadata.value.categories).filter((id) => !nativeIds.has(id));
  return {
    status: "available",
    categories,
    ignoredMetadataIds,
    ...(ignoredMetadataIds.length === 0 ? {} : { cleanup: cleanupCategoryMetadata(metadata.value, nativeIds, ignoredMetadataIds) })
  };
}

export function cleanupCategoryMetadata(
  metadata: CategoryMetadata,
  currentNativeIds: ReadonlySet<string>,
  removedCategoryIds = Object.keys(metadata.categories).filter((id) => !currentNativeIds.has(id))
): CategoryMetadataCleanup {
  const categories: Record<string, CategoryMetadataRecord> = {};
  for (const [id, record] of Object.entries(metadata.categories)) {
    if (currentNativeIds.has(id)) categories[id] = record;
  }
  return { removedCategoryIds, value: { categories } };
}

function metadataRecordFor(
  id: string,
  records: Readonly<Record<string, CategoryMetadataRecord>>
): Pick<EnrichedCategoryFolder, "classificationProfile" | "presentation"> {
  const record = records[id];
  if (record === undefined) return {};
  return {
    ...(record.classificationProfile === undefined ? {} : { classificationProfile: record.classificationProfile }),
    ...(record.presentation === undefined ? {} : { presentation: record.presentation })
  };
}