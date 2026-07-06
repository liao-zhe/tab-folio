export type DedupeBookmarkItem = {
  id: string;
  title: string;
  url?: string;
};

export type DuplicateBookmarkGroup<T extends DedupeBookmarkItem = DedupeBookmarkItem> = {
  normalizedUrl: string;
  keep: T;
  duplicates: T[];
};

export function findDuplicateBookmarkGroups<T extends DedupeBookmarkItem>(items: T[]): DuplicateBookmarkGroup<T>[] {
  const seen = new Map<string, T>();
  const groups = new Map<string, DuplicateBookmarkGroup<T>>();

  items.forEach((item) => {
    const normalizedUrl = normalizeDedupeUrl(item.url);
    if (!normalizedUrl) return;

    const existing = seen.get(normalizedUrl);
    if (!existing) {
      seen.set(normalizedUrl, item);
      return;
    }

    const group = groups.get(normalizedUrl) ?? { normalizedUrl, keep: existing, duplicates: [] };
    group.duplicates.push(item);
    groups.set(normalizedUrl, group);
  });

  return [...groups.values()];
}

export function duplicateBookmarkIds<T extends DedupeBookmarkItem>(items: T[]): string[] {
  return findDuplicateBookmarkGroups(items).flatMap((group) => group.duplicates.map((item) => item.id));
}

function normalizeDedupeUrl(value?: string) {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;

  try {
    return new URL(trimmed).toString();
  } catch {
    return trimmed;
  }
}