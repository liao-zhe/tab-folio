import { hasControlCharacters, hasExactKeys, isRecord } from "../extension/runtimeWireDecoding";
import type { CategoryFolderFact } from "../bookmarks/canonicalTree";
import { readCategoryMetadataEnrichment as readCategoryMetadataEnrichmentFromRepository, type CategoryMetadataEnrichmentResult } from "./categoryMetadata";

export type TabFolioLocalStorageArea = Readonly<{
  get(keys: string | readonly string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | readonly string[]): Promise<void>;
}>;

export type VersionedEnvelope<T> = Readonly<{
  schemaVersion: number;
  revision: number;
  payload: T;
}>;

export type RepositoryReadResult<T> =
  | Readonly<{ status: "missing" }>
  | Readonly<{ status: "available"; revision: number; value: T }>
  | Readonly<{ status: "corrupt"; diagnostic: string }>
  | Readonly<{ status: "incompatible"; storedSchemaVersion: number }>
  | Readonly<{ status: "unavailable"; diagnostic: string }>;

export type PayloadDecodeResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; diagnostic: string }>;

export type VersionedStorageRepository<T> = Readonly<{
  read(): Promise<RepositoryReadResult<T>>;
  write(value: T): Promise<RepositoryReadResult<T>>;
  reset(value: T): Promise<RepositoryReadResult<T>>;
}>;

export type VersionedStorageRepositoryInput<T> = Readonly<{
  storage: TabFolioLocalStorageArea;
  key: string;
  schemaVersion: number;
  decodePayload(input: unknown): PayloadDecodeResult<T>;
}>;

export type TabFolioLocale = "system" | "en" | "zh-CN";
export type TabFolioPreferences = Readonly<{
  locale: TabFolioLocale;
}>;

export type CategoryClassificationProfile = Readonly<{
  description: string;
  keywords: readonly string[];
}>;

export type CategoryPresentationPreferences = Readonly<{
  color?: string;
  icon?: string;
}>;

export type CategoryMetadataRecord = Readonly<{
  classificationProfile?: CategoryClassificationProfile;
  presentation?: CategoryPresentationPreferences;
}>;

export type CategoryMetadata = Readonly<{
  categories: Readonly<Record<string, CategoryMetadataRecord>>;
}>;

export type MigrationLedgerEntry = Readonly<{
  disposition: "migrated" | "discarded" | "invalid";
  sourceSchema?: string;
  reason?: string;
  migratedCount?: number;
  skippedCount?: number;
}>;

export type MigrationLedger = Readonly<{
  entries: Readonly<Record<string, MigrationLedgerEntry>>;
}>;

export type RepositoryCapabilityStatus =
  | Readonly<{ status: "available"; revision: number }>
  | Readonly<{ status: "missing" }>
  | Readonly<{ status: "corrupt"; resetRequired: true }>
  | Readonly<{ status: "incompatible"; resetRequired: true; storedSchemaVersion: number }>
  | Readonly<{ status: "unavailable" }>;

export type CategoryMetadataCapabilityStatus = RepositoryCapabilityStatus & Readonly<{
  enrichment: "available" | "unavailable";
}>;

export type TabFolioStorageCapabilityView = Readonly<{
  preferences: RepositoryCapabilityStatus;
  categoryMetadata: CategoryMetadataCapabilityStatus;
  migrationLedger: RepositoryCapabilityStatus;
}>;

export const UNAVAILABLE_STORAGE_CAPABILITIES: TabFolioStorageCapabilityView = Object.freeze({
  preferences: Object.freeze({ status: "unavailable" }),
  categoryMetadata: Object.freeze({ status: "unavailable", enrichment: "unavailable" }),
  migrationLedger: Object.freeze({ status: "unavailable" })
});

export type StorageCoordinatorInitialization = Readonly<{
  capabilities: TabFolioStorageCapabilityView;
}>;

export type NativeCategoryFolderSummary = Readonly<{
  id: string;
  title: string;
}>;

export type TabFolioStorageCoordinator = Readonly<{
  preferences: VersionedStorageRepository<TabFolioPreferences>;
  categoryMetadata: VersionedStorageRepository<CategoryMetadata>;
  migrationLedger: VersionedStorageRepository<MigrationLedger>;
  readCategoryMetadataEnrichment(categoryFolders: readonly CategoryFolderFact[]): Promise<CategoryMetadataEnrichmentResult>;
  initialize(): Promise<StorageCoordinatorInitialization>;
  readCapabilities(): Promise<TabFolioStorageCapabilityView>;
}>;

export type TabFolioStorageCoordinatorInput = Readonly<{
  localStorage: TabFolioLocalStorageArea;
  readNativeCategoryFolders(): Promise<readonly NativeCategoryFolderSummary[]>;
}>;

export const TABFOLIO_STORAGE_KEYS = Object.freeze({
  preferences: "tabfolio.preferences.v1",
  categoryMetadata: "tabfolio.categoryMetadata.v1",
  migrationLedger: "tabfolio.migrationLedger.v1"
});

export const LEGACY_EXTENSION_STORAGE_KEYS = Object.freeze({
  locale: "tabfolio.locale",
  windowLayout: "tabfolio.windowLayout",
  categories: "tabfolio.categories"
});

export const DEFAULT_PREFERENCES: TabFolioPreferences = Object.freeze({ locale: "system" });
export const DEFAULT_CATEGORY_METADATA: CategoryMetadata = Object.freeze({ categories: Object.freeze({}) });
export const DEFAULT_MIGRATION_LEDGER: MigrationLedger = Object.freeze({ entries: Object.freeze({}) });

export function createVersionedStorageRepository<T>({
  storage,
  key,
  schemaVersion,
  decodePayload
}: VersionedStorageRepositoryInput<T>): VersionedStorageRepository<T> {
  async function read(): Promise<RepositoryReadResult<T>> {
    let values: Record<string, unknown>;
    try {
      values = await storage.get(key);
    } catch (error) {
      return { status: "unavailable", diagnostic: diagnosticOf(error) };
    }
    if (!Object.prototype.hasOwnProperty.call(values, key) || values[key] === undefined) {
      return { status: "missing" };
    }
    return decodeEnvelope(values[key], schemaVersion, decodePayload);
  }

  return {
    read,
    async write(value) {
      const current = await read();
      if (current.status === "corrupt" || current.status === "incompatible" || current.status === "unavailable") {
        return current;
      }
      const revision = current.status === "available" ? current.revision + 1 : 1;
      const envelope: VersionedEnvelope<T> = { schemaVersion, revision, payload: value };
      try {
        await storage.set({ [key]: envelope });
      } catch (error) {
        return { status: "unavailable", diagnostic: diagnosticOf(error) };
      }
      return { status: "available", revision, value };
    },
    async reset(value) {
      const envelope: VersionedEnvelope<T> = { schemaVersion, revision: 1, payload: value };
      try {
        await storage.set({ [key]: envelope });
      } catch (error) {
        return { status: "unavailable", diagnostic: diagnosticOf(error) };
      }
      return { status: "available", revision: 1, value };
    }
  };
}

export function createTabFolioStorageCoordinator({
  localStorage,
  readNativeCategoryFolders
}: TabFolioStorageCoordinatorInput): TabFolioStorageCoordinator {
  const preferences = createVersionedStorageRepository({
    storage: localStorage,
    key: TABFOLIO_STORAGE_KEYS.preferences,
    schemaVersion: 1,
    decodePayload: decodePreferences
  });
  const categoryMetadata = createVersionedStorageRepository({
    storage: localStorage,
    key: TABFOLIO_STORAGE_KEYS.categoryMetadata,
    schemaVersion: 1,
    decodePayload: decodeCategoryMetadata
  });
  const migrationLedger = createVersionedStorageRepository({
    storage: localStorage,
    key: TABFOLIO_STORAGE_KEYS.migrationLedger,
    schemaVersion: 1,
    decodePayload: decodeMigrationLedger
  });
  let initialized: StorageCoordinatorInitialization | undefined;

  async function initialize(): Promise<StorageCoordinatorInitialization> {
    if (initialized) return initialized;
    let ledgerResult = await ensureRepository(migrationLedger, DEFAULT_MIGRATION_LEDGER);
    if (ledgerResult.status === "available") {
      ledgerResult = await migrateLegacyExtensionStorage(ledgerResult.value);
    }
    const preferencesResult = await ensureRepository(preferences, DEFAULT_PREFERENCES);
    const categoryMetadataResult = await ensureRepository(categoryMetadata, DEFAULT_CATEGORY_METADATA);
    const latestLedgerResult = await migrationLedger.read();
    initialized = {
      capabilities: {
        preferences: capabilityFromRead(preferencesResult),
        categoryMetadata: {
          ...capabilityFromRead(categoryMetadataResult),
          enrichment: categoryMetadataResult.status === "available" ? "available" : "unavailable"
        },
        migrationLedger: capabilityFromRead(latestLedgerResult)
      }
    };
    return initialized;
  }

  async function migrateLegacyExtensionStorage(
    ledger: MigrationLedger
  ): Promise<RepositoryReadResult<MigrationLedger>> {
    let currentLedger = ledger;
    const nativeCategories = await readNativeCategoryFolders();
    const legacy = await readLegacyValues(localStorage);

    const commitLedger = async (key: string, entry: MigrationLedgerEntry) => {
      currentLedger = {
        entries: {
          ...currentLedger.entries,
          [key]: entry
        }
      };
      return migrationLedger.write(currentLedger);
    };
    const removeLegacyKey = async (key: string) => {
      try {
        await localStorage.remove(key);
      } catch {
        // Cleanup retries on the next initialization; terminal ledger entries still win.
      }
    };

    if (hasTerminalEntry(currentLedger, LEGACY_EXTENSION_STORAGE_KEYS.locale)) {
      await removeLegacyKey(LEGACY_EXTENSION_STORAGE_KEYS.locale);
    } else if (Object.prototype.hasOwnProperty.call(legacy, LEGACY_EXTENSION_STORAGE_KEYS.locale)) {
      const locale = decodeLegacyLocale(legacy[LEGACY_EXTENSION_STORAGE_KEYS.locale]);
      if (locale.ok) {
        const written = await preferences.write({ locale: locale.value });
        if (written.status === "available" && (await preferences.read()).status === "available") {
          await commitLedger(LEGACY_EXTENSION_STORAGE_KEYS.locale, {
            disposition: "migrated",
            sourceSchema: "legacy-extension-storage"
          });
          await removeLegacyKey(LEGACY_EXTENSION_STORAGE_KEYS.locale);
        }
      } else {
        await commitLedger(LEGACY_EXTENSION_STORAGE_KEYS.locale, {
          disposition: "invalid",
          sourceSchema: "legacy-extension-storage",
          reason: "decode-failed"
        });
        await removeLegacyKey(LEGACY_EXTENSION_STORAGE_KEYS.locale);
      }
    }

    if (hasTerminalEntry(currentLedger, LEGACY_EXTENSION_STORAGE_KEYS.windowLayout)) {
      await removeLegacyKey(LEGACY_EXTENSION_STORAGE_KEYS.windowLayout);
    } else if (Object.prototype.hasOwnProperty.call(legacy, LEGACY_EXTENSION_STORAGE_KEYS.windowLayout)) {
      await commitLedger(LEGACY_EXTENSION_STORAGE_KEYS.windowLayout, {
        disposition: "discarded",
        reason: "not-applicable"
      });
      await removeLegacyKey(LEGACY_EXTENSION_STORAGE_KEYS.windowLayout);
    }

    if (hasTerminalEntry(currentLedger, LEGACY_EXTENSION_STORAGE_KEYS.categories)) {
      await removeLegacyKey(LEGACY_EXTENSION_STORAGE_KEYS.categories);
    } else if (Object.prototype.hasOwnProperty.call(legacy, LEGACY_EXTENSION_STORAGE_KEYS.categories)) {
      const migrated = decodeLegacyCategoryMetadata(
        legacy[LEGACY_EXTENSION_STORAGE_KEYS.categories],
        nativeCategories
      );
      if (migrated.ok) {
        if (Object.keys(migrated.value.categories).length > 0) {
          const written = await categoryMetadata.write(migrated.value);
          if (written.status !== "available") return migrationLedger.read();
          if ((await categoryMetadata.read()).status !== "available") return migrationLedger.read();
        }
        await commitLedger(LEGACY_EXTENSION_STORAGE_KEYS.categories, {
          disposition: "migrated",
          sourceSchema: "legacy-extension-storage",
          migratedCount: migrated.migratedCount,
          skippedCount: migrated.skippedCount
        });
        await removeLegacyKey(LEGACY_EXTENSION_STORAGE_KEYS.categories);
      } else {
        await commitLedger(LEGACY_EXTENSION_STORAGE_KEYS.categories, {
          disposition: "invalid",
          sourceSchema: "legacy-extension-storage",
          reason: "decode-failed"
        });
        await removeLegacyKey(LEGACY_EXTENSION_STORAGE_KEYS.categories);
      }
    }

    return migrationLedger.read();
  }

  return {
    preferences,
    categoryMetadata,
    migrationLedger,
    readCategoryMetadataEnrichment(categoryFolders) {
      return readCategoryMetadataEnrichmentFromRepository(categoryFolders, categoryMetadata);
    },
    initialize,
    async readCapabilities() {
      await initialize();
      const preferencesResult = await preferences.read();
      const categoryMetadataResult = await categoryMetadata.read();
      const ledgerResult = await migrationLedger.read();
      return {
        preferences: capabilityFromRead(preferencesResult),
        categoryMetadata: {
          ...capabilityFromRead(categoryMetadataResult),
          enrichment: categoryMetadataResult.status === "available" ? "available" : "unavailable"
        },
        migrationLedger: capabilityFromRead(ledgerResult)
      };
    }
  };
}

async function ensureRepository<T>(
  repository: VersionedStorageRepository<T>,
  defaultValue: T
): Promise<RepositoryReadResult<T>> {
  const read = await repository.read();
  if (read.status !== "missing") return read;
  return repository.write(defaultValue);
}

function decodeEnvelope<T>(
  input: unknown,
  schemaVersion: number,
  decodePayload: (input: unknown) => PayloadDecodeResult<T>
): RepositoryReadResult<T> {
  if (!hasExactKeys(input, ["schemaVersion", "revision", "payload"])) {
    return { status: "corrupt", diagnostic: "envelope-shape-invalid" };
  }
  if (!Number.isInteger(input.schemaVersion) || Number(input.schemaVersion) < 1) {
    return { status: "corrupt", diagnostic: "schema-version-invalid" };
  }
  if (!Number.isInteger(input.revision) || Number(input.revision) < 1) {
    return { status: "corrupt", diagnostic: "revision-invalid" };
  }
  if (Number(input.schemaVersion) > schemaVersion) {
    return { status: "incompatible", storedSchemaVersion: Number(input.schemaVersion) };
  }
  if (Number(input.schemaVersion) < schemaVersion) {
    return { status: "corrupt", diagnostic: "migration-unavailable" };
  }
  const decoded = decodePayload(input.payload);
  if (!decoded.ok) return { status: "corrupt", diagnostic: decoded.diagnostic };
  return {
    status: "available",
    revision: Number(input.revision),
    value: decoded.value
  };
}

export function decodePreferences(input: unknown): PayloadDecodeResult<TabFolioPreferences> {
  if (!hasExactKeys(input, ["locale"])) return { ok: false, diagnostic: "preferences-shape-invalid" };
  const locale = input.locale;
  return locale === "system" || locale === "en" || locale === "zh-CN"
    ? { ok: true, value: { locale } }
    : { ok: false, diagnostic: "locale-invalid" };
}

export function decodeCategoryMetadata(input: unknown): PayloadDecodeResult<CategoryMetadata> {
  if (!hasExactKeys(input, ["categories"]) || !isRecord(input.categories)) {
    return { ok: false, diagnostic: "category-metadata-shape-invalid" };
  }
  const categories: Record<string, CategoryMetadataRecord> = {};
  for (const [id, value] of Object.entries(input.categories)) {
    if (!isNativeId(id)) return { ok: false, diagnostic: "category-id-invalid" };
    const record = decodeCategoryMetadataRecord(value);
    if (!record.ok) return record;
    categories[id] = record.value;
  }
  return { ok: true, value: { categories } };
}

export function decodeMigrationLedger(input: unknown): PayloadDecodeResult<MigrationLedger> {
  if (!hasExactKeys(input, ["entries"]) || !isRecord(input.entries)) {
    return { ok: false, diagnostic: "migration-ledger-shape-invalid" };
  }
  const entries: Record<string, MigrationLedgerEntry> = {};
  for (const [key, value] of Object.entries(input.entries)) {
    if (!isRecord(value) || typeof value.disposition !== "string") {
      return { ok: false, diagnostic: "migration-entry-invalid" };
    }
    if (!["migrated", "discarded", "invalid"].includes(value.disposition)) {
      return { ok: false, diagnostic: "migration-disposition-invalid" };
    }
    entries[key] = {
      disposition: value.disposition as MigrationLedgerEntry["disposition"],
      ...(typeof value.sourceSchema === "string" ? { sourceSchema: value.sourceSchema } : {}),
      ...(typeof value.reason === "string" ? { reason: value.reason } : {}),
      ...(Number.isInteger(value.migratedCount) ? { migratedCount: Number(value.migratedCount) } : {}),
      ...(Number.isInteger(value.skippedCount) ? { skippedCount: Number(value.skippedCount) } : {})
    };
  }
  return { ok: true, value: { entries } };
}

function decodeCategoryMetadataRecord(input: unknown): PayloadDecodeResult<CategoryMetadataRecord> {
  if (!isRecord(input)) return { ok: false, diagnostic: "category-record-invalid" };
  const allowed = ["classificationProfile", "presentation"];
  if (!Object.keys(input).every((key) => allowed.includes(key))) {
    return { ok: false, diagnostic: "category-record-key-invalid" };
  }
  const output: {
    classificationProfile?: CategoryClassificationProfile;
    presentation?: CategoryPresentationPreferences;
  } = {};
  if (input.classificationProfile !== undefined) {
    const profile = decodeClassificationProfile(input.classificationProfile);
    if (!profile.ok) return profile;
    output.classificationProfile = profile.value;
  }
  if (input.presentation !== undefined) {
    const presentation = decodePresentationPreferences(input.presentation);
    if (!presentation.ok) return presentation;
    output.presentation = presentation.value;
  }
  return { ok: true, value: output };
}

function decodeClassificationProfile(input: unknown): PayloadDecodeResult<CategoryClassificationProfile> {
  if (!hasExactKeys(input, ["description", "keywords"])) {
    return { ok: false, diagnostic: "classification-profile-invalid" };
  }
  if (typeof input.description !== "string" || hasControlCharacters(input.description)) {
    return { ok: false, diagnostic: "classification-description-invalid" };
  }
  if (!Array.isArray(input.keywords) || input.keywords.some((keyword) => (
    typeof keyword !== "string" || keyword.length === 0 || hasControlCharacters(keyword)
  ))) {
    return { ok: false, diagnostic: "classification-keywords-invalid" };
  }
  return { ok: true, value: { description: input.description, keywords: [...input.keywords] } };
}

function decodePresentationPreferences(input: unknown): PayloadDecodeResult<CategoryPresentationPreferences> {
  if (!isRecord(input)) return { ok: false, diagnostic: "presentation-invalid" };
  const allowed = ["color", "icon"];
  if (!Object.keys(input).every((key) => allowed.includes(key))) {
    return { ok: false, diagnostic: "presentation-key-invalid" };
  }
  const output: { color?: string; icon?: string } = {};
  if (input.color !== undefined) {
    if (typeof input.color !== "string" || hasControlCharacters(input.color)) {
      return { ok: false, diagnostic: "presentation-color-invalid" };
    }
    output.color = input.color;
  }
  if (input.icon !== undefined) {
    if (typeof input.icon !== "string" || hasControlCharacters(input.icon)) {
      return { ok: false, diagnostic: "presentation-icon-invalid" };
    }
    output.icon = input.icon;
  }
  return { ok: true, value: output };
}

function capabilityFromRead<T>(result: RepositoryReadResult<T>): RepositoryCapabilityStatus {
  switch (result.status) {
    case "available":
      return { status: "available", revision: result.revision };
    case "missing":
      return { status: "missing" };
    case "corrupt":
      return { status: "corrupt", resetRequired: true };
    case "incompatible":
      return {
        status: "incompatible",
        resetRequired: true,
        storedSchemaVersion: result.storedSchemaVersion
      };
    case "unavailable":
      return { status: "unavailable" };
  }
}

async function readLegacyValues(storage: TabFolioLocalStorageArea): Promise<Record<string, unknown>> {
  try {
    return await storage.get(Object.values(LEGACY_EXTENSION_STORAGE_KEYS));
  } catch {
    return {};
  }
}

function hasTerminalEntry(ledger: MigrationLedger, key: string): boolean {
  return ledger.entries[key] !== undefined;
}

function decodeLegacyLocale(input: unknown): PayloadDecodeResult<TabFolioLocale> {
  return input === "system" || input === "en" || input === "zh-CN"
    ? { ok: true, value: input }
    : { ok: false, diagnostic: "legacy-locale-invalid" };
}

function decodeLegacyCategoryMetadata(
  input: unknown,
  nativeCategories: readonly NativeCategoryFolderSummary[]
): PayloadDecodeResult<CategoryMetadata> & Readonly<{ migratedCount: number; skippedCount: number }> {
  if (!Array.isArray(input)) {
    return { ok: false, diagnostic: "legacy-categories-invalid", migratedCount: 0, skippedCount: 0 };
  }
  const nativeByTitle = new Map<string, NativeCategoryFolderSummary[]>();
  for (const category of nativeCategories) {
    const normalized = normalizeTitle(category.title);
    nativeByTitle.set(normalized, [...(nativeByTitle.get(normalized) ?? []), category]);
  }
  const categories: Record<string, CategoryMetadataRecord> = {};
  let skippedCount = 0;
  for (const item of input) {
    if (!isRecord(item) || typeof item.title !== "string") {
      skippedCount += 1;
      continue;
    }
    const candidates = nativeByTitle.get(normalizeTitle(item.title)) ?? [];
    if (candidates.length !== 1) {
      skippedCount += 1;
      continue;
    }
    const record = legacyCategoryRecord(item);
    if (Object.keys(record).length === 0) {
      skippedCount += 1;
      continue;
    }
    categories[candidates[0]!.id] = record;
  }
  return {
    ok: true,
    value: { categories },
    migratedCount: Object.keys(categories).length,
    skippedCount
  };
}

function legacyCategoryRecord(input: Record<string, unknown>): CategoryMetadataRecord {
  const record: {
    classificationProfile?: CategoryClassificationProfile;
    presentation?: CategoryPresentationPreferences;
  } = {};
  if (isRecord(input.profile)) {
    const description = input.profile.description;
    const keywords = input.profile.keywords;
    if (
      typeof description === "string"
      && !hasControlCharacters(description)
      && Array.isArray(keywords)
      && keywords.every((keyword) => typeof keyword === "string" && keyword.length > 0 && !hasControlCharacters(keyword))
    ) {
      record.classificationProfile = { description, keywords: [...keywords] };
    }
  }
  if (typeof input.color === "string" && !hasControlCharacters(input.color)) {
    record.presentation = { color: input.color };
  }
  return record;
}

function normalizeTitle(title: string): string {
  return title.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function isNativeId(input: string): boolean {
  return input.length > 0 && !hasControlCharacters(input);
}

function diagnosticOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}