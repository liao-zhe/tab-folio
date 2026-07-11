import type { CategoryFolderMutationIntent } from "./canonicalTree";

export type CategoryRenameCandidate = Readonly<{
  id: string;
  label: string;
  native?: boolean;
  folderId?: string;
}>;

export type CategoryRenameInteractionResult =
  | {
      status: "submit-native";
      previousLabel: string;
      intent: Extract<CategoryFolderMutationIntent, { type: "rename-category-folder" }>;
    }
  | {
      status: "update-local";
      categoryId: string;
      previousLabel: string;
      label: string;
    }
  | {
      status: "rejected";
      code: "empty-label" | "all-bookmarks-view" | "category-not-found";
    }
  | {
      status: "rejected";
      code: "duplicate-label";
      conflict: { id: string; label: string };
    };

// Final consumer: legacy host-page Category Folder rename flow. Delete with A11.
export function resolveCategoryRenameInteraction(input: {
  source: "native" | "local";
  categoryId: string;
  label: string;
  categories: readonly CategoryRenameCandidate[];
  allBookmarksCategoryId: string;
  allBookmarksLabels: readonly string[];
}): CategoryRenameInteractionResult {
  const label = input.label.trim();
  if (!label) return { status: "rejected", code: "empty-label" };

  const normalizedLabel = normalizeForComparison(label);
  const targetsAllBookmarks = input.categoryId === input.allBookmarksCategoryId
    || input.allBookmarksLabels.some((candidate) => normalizeForComparison(candidate) === normalizedLabel);
  if (targetsAllBookmarks) return { status: "rejected", code: "all-bookmarks-view" };

  const category = input.categories.find((candidate) => candidate.id === input.categoryId);
  if (!category) return { status: "rejected", code: "category-not-found" };

  if (input.source === "native" && category.native) {
    return {
      status: "submit-native",
      previousLabel: category.label,
      intent: {
        type: "rename-category-folder",
        folderId: category.folderId ?? category.id,
        title: label
      }
    };
  }

  const duplicate = input.categories.find(
    (candidate) => candidate.id !== category.id && normalizeForComparison(candidate.label) === normalizedLabel
  );
  if (duplicate) {
    return {
      status: "rejected",
      code: "duplicate-label",
      conflict: { id: duplicate.id, label: duplicate.label }
    };
  }

  return {
    status: "update-local",
    categoryId: category.id,
    previousLabel: category.label,
    label
  };
}

function normalizeForComparison(value: string) {
  return value.trim().toLowerCase();
}
