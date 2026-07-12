import { describe, expect, it } from "vitest";
import { resolveCategoryRenameInteraction } from "../../../src/bookmarks/categoryFolderInteraction";

const categories = [
  { id: "all", label: "全部" },
  {
    id: "native-development",
    folderId: "native-folder-42",
    label: "Development",
    native: true
  },
  { id: "stale-conflict", label: "Design" }
] as const;

describe("visible Category Folder workflow", () => {
  it("does not downgrade native writes when display metadata has not hydrated", () => {
    expect(
      resolveCategoryRenameInteraction({
        source: "native",
        categoryId: "development",
        label: "Engineering",
        categories: [{ id: "development", label: "Development" }],
        allBookmarksCategoryId: "all",
        allBookmarksLabels: ["all", "全部"]
      })
    ).toEqual({
      status: "submit-native",
      previousLabel: "Development",
      intent: {
        type: "rename-category-folder",
        folderId: "development",
        title: "Engineering"
      }
    });
  });

  it("submits native rename intent even when the installed UI projection has a stale duplicate", () => {
    expect(
      resolveCategoryRenameInteraction({
        source: "native",
        categoryId: "native-development",
        label: "Design",
        categories,
        allBookmarksCategoryId: "all",
        allBookmarksLabels: ["all", "全部"]
      })
    ).toEqual({
      status: "submit-native",
      previousLabel: "Development",
      intent: {
        type: "rename-category-folder",
        folderId: "native-folder-42",
        title: "Design"
      }
    });
  });

  it("keeps duplicate-label arbitration in the local interaction", () => {
    expect(
      resolveCategoryRenameInteraction({
        source: "local",
        categoryId: "native-development",
        label: "design",
        categories,
        allBookmarksCategoryId: "all",
        allBookmarksLabels: ["all", "全部"]
      })
    ).toEqual({
      status: "rejected",
      code: "duplicate-label",
      conflict: { id: "stale-conflict", label: "Design" }
    });
  });

  it("returns the local update without mutating the installed categories", () => {
    expect(
      resolveCategoryRenameInteraction({
        source: "local",
        categoryId: "native-development",
        label: "Engineering",
        categories,
        allBookmarksCategoryId: "all",
        allBookmarksLabels: ["all", "全部"]
      })
    ).toEqual({
      status: "update-local",
      categoryId: "native-development",
      previousLabel: "Development",
      label: "Engineering"
    });
    expect(categories[1].label).toBe("Development");
  });

  it.each([
    {
      name: "an empty label",
      categoryId: "native-development",
      label: "  ",
      code: "empty-label"
    },
    {
      name: "the All Bookmarks category",
      categoryId: "all",
      label: "Everything",
      code: "all-bookmarks-view"
    },
    {
      name: "an All Bookmarks label",
      categoryId: "native-development",
      label: "全部",
      code: "all-bookmarks-view"
    },
    {
      name: "a missing category id",
      categoryId: "stale-id",
      label: "Engineering",
      code: "category-not-found"
    }
  ])("rejects $name through a typed outcome", ({ categoryId, label, code }) => {
    expect(
      resolveCategoryRenameInteraction({
        source: "native",
        categoryId,
        label,
        categories,
        allBookmarksCategoryId: "all",
        allBookmarksLabels: ["all", "全部"]
      })
    ).toEqual({ status: "rejected", code });
  });
});
