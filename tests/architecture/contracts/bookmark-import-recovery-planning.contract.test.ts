import { describe, expect, it } from "vitest";
import { projectCanonicalTree } from "../../../src/bookmarks/canonicalTree";
import { planBookmarkImportRecoveryBatch } from "../../../src/bookmarks/bookmarkImportRecoveryPlanning";
import { adaptChromiumBookmarkTree } from "../../../src/bookmarks/platformBookmarkAdapters";
import {
  createChromiumBookmarkTreeFixture,
  type PlatformBookmarkNode
} from "../fixtures/bookmark-trees";

describe("Bookmark import Recovery planning", () => {
  it("preserves one result per input while building one ordered symbolic native-effect Plan", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const canonical = projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree));
    const originalTree = JSON.stringify(fixture.tree);

    const plan = planBookmarkImportRecoveryBatch({
      canonical,
      items: [
        {
          previewId: "categorized",
          title: "One",
          url: "https://one.example/path#fragment",
          destination: { type: "category-folder", folderId: "chromium-development" }
        },
        {
          previewId: "uncategorized",
          title: "Two",
          url: "https://two.example/",
          destination: { type: "uncategorized" }
        },
        {
          previewId: "source-duplicate",
          title: "One again",
          url: "https://one.example/path",
          destination: { type: "category-folder", folderId: "chromium-development" }
        },
        {
          previewId: "missing-destination",
          title: "Missing destination",
          url: "https://missing.example/",
          destination: { type: "category-folder", folderId: "missing-folder" }
        },
        {
          previewId: "invalid-url",
          title: "Invalid",
          url: "javascript:alert(1)",
          destination: { type: "uncategorized" }
        },
        {
          previewId: "native-duplicate",
          title: "Already present",
          url: "https://www.typescriptlang.org/docs/#ignored",
          destination: { type: "category-folder", folderId: "chromium-development" }
        }
      ]
    });

    expect(plan.items).toEqual([
      {
        inputIndex: 0,
        previewId: "categorized",
        status: "planned",
        stepId: "step-2"
      },
      {
        inputIndex: 1,
        previewId: "uncategorized",
        status: "planned",
        stepId: "step-3"
      },
      {
        inputIndex: 2,
        previewId: "source-duplicate",
        status: "unchanged",
        code: "bookmark-duplicate",
        duplicate: { type: "source-input", inputIndex: 0, previewId: "categorized" }
      },
      {
        inputIndex: 3,
        previewId: "missing-destination",
        status: "rejected",
        code: "category-folder-not-found",
        relatedIds: ["missing-folder"]
      },
      {
        inputIndex: 4,
        previewId: "invalid-url",
        status: "rejected",
        code: "bookmark-url-invalid",
        relatedIds: []
      },
      {
        inputIndex: 5,
        previewId: "native-duplicate",
        status: "unchanged",
        code: "bookmark-duplicate",
        duplicate: { type: "native-id", id: "chromium-deep-bookmark" }
      }
    ]);
    expect(plan.steps).toEqual([
      {
        id: "step-1",
        type: "create-folder",
        parent: { type: "native-id", id: "chromium-bar" },
        title: "\u672a\u5206\u7c7b",
        bindAs: "uncategorized-folder"
      },
      {
        id: "step-2",
        type: "create-bookmark",
        inputIndex: 0,
        previewId: "categorized",
        parent: { type: "native-id", id: "chromium-development" },
        title: "One",
        url: "https://one.example/path#fragment",
        bindAs: "bookmark"
      },
      {
        id: "step-3",
        type: "create-bookmark",
        inputIndex: 1,
        previewId: "uncategorized",
        parent: { type: "step-output", stepId: "step-1" },
        title: "Two",
        url: "https://two.example/",
        bindAs: "bookmark"
      }
    ]);
    expect(JSON.stringify(fixture.tree)).toBe(originalTree);
    expect(canonical.node("missing-folder")).toBeUndefined();
  });

  it("marks a source duplicate as no-effect without depending on the first create result", () => {
    const plan = planBookmarkImportRecoveryBatch({
      canonical: canonicalFixture(),
      items: [
        {
          title: "First",
          url: "https://duplicate.example/a#one",
          destination: { type: "category-folder", folderId: "chromium-development" }
        },
        {
          title: "Second",
          url: "https://duplicate.example/a#two",
          destination: { type: "uncategorized" }
        }
      ]
    });

    expect(plan.items).toEqual([
      { inputIndex: 0, status: "planned", stepId: "step-1" },
      {
        inputIndex: 1,
        status: "unchanged",
        code: "bookmark-duplicate",
        duplicate: { type: "source-input", inputIndex: 0 }
      }
    ]);
    expect(plan.steps).toHaveLength(1);
  });

  it("reuses exactly one existing Uncategorized folder by native id and rejects ambiguity", () => {
    const singleFixture = createChromiumBookmarkTreeFixture();
    categoryHome(singleFixture.tree).children?.push({
      id: "uncategorized-native",
      parentId: "chromium-bar",
      index: 1,
      title: "\u672a\u5206\u7c7b",
      children: []
    });
    const single = planBookmarkImportRecoveryBatch({
      canonical: projectCanonicalTree(adaptChromiumBookmarkTree(singleFixture.tree)),
      items: [importToUncategorized("https://one.example/"), importToUncategorized("https://two.example/")]
    });

    expect(single.steps).toMatchObject([
      { type: "create-bookmark", parent: { type: "native-id", id: "uncategorized-native" } },
      { type: "create-bookmark", parent: { type: "native-id", id: "uncategorized-native" } }
    ]);
    expect(single.steps.some((step) => step.type === "create-folder")).toBe(false);

    const ambiguousFixture = createChromiumBookmarkTreeFixture();
    categoryHome(ambiguousFixture.tree).children?.push(
      {
        id: "uncategorized-one",
        parentId: "chromium-bar",
        index: 1,
        title: "\u672a\u5206\u7c7b",
        children: []
      },
      {
        id: "uncategorized-two",
        parentId: "chromium-bar",
        index: 2,
        title: " \u672a\u5206\u7c7b ",
        children: []
      }
    );
    const ambiguous = planBookmarkImportRecoveryBatch({
      canonical: projectCanonicalTree(adaptChromiumBookmarkTree(ambiguousFixture.tree)),
      items: [importToUncategorized("https://ambiguous.example/")]
    });

    expect(ambiguous.items).toEqual([
      {
        inputIndex: 0,
        status: "rejected",
        code: "uncategorized-folder-ambiguous",
        relatedIds: ["uncategorized-one", "uncategorized-two"]
      }
    ]);
    expect(ambiguous.steps).toEqual([]);
  });

  it("captures complete touched-parent facts and symbolic Restore evidence for every create", () => {
    const plan = planBookmarkImportRecoveryBatch({
      canonical: canonicalFixture(),
      items: [
        {
          previewId: "category",
          title: "Category child",
          url: "https://category-child.example/",
          destination: { type: "category-folder", folderId: "chromium-development" }
        },
        {
          previewId: "loose-one",
          title: "Loose one",
          url: "https://loose-one.example/",
          destination: { type: "uncategorized" }
        },
        {
          previewId: "loose-two",
          title: "Loose two",
          url: "https://loose-two.example/",
          destination: { type: "uncategorized" }
        }
      ]
    });

    expect(plan.recovery.preOperationParents).toEqual([
      {
        id: "chromium-bar",
        title: "\u4efb\u610f\u672c\u5730\u5316\u6807\u9898",
        childIds: ["chromium-development"]
      },
      {
        id: "chromium-development",
        title: "Development",
        childIds: ["chromium-reference"]
      }
    ]);
    expect(plan.recovery.expectedAfterParents).toEqual([
      {
        id: { type: "native-id", id: "chromium-bar" },
        childIds: [
          { type: "native-id", id: "chromium-development" },
          { type: "source-effect-output", effectId: "step-1" }
        ]
      },
      {
        id: { type: "native-id", id: "chromium-development" },
        childIds: [
          { type: "native-id", id: "chromium-reference" },
          { type: "source-effect-output", effectId: "step-2" }
        ]
      },
      {
        id: { type: "source-effect-output", effectId: "step-1" },
        childIds: [
          { type: "source-effect-output", effectId: "step-3" },
          { type: "source-effect-output", effectId: "step-4" }
        ]
      }
    ]);
    expect(plan.recovery.restoreEvidenceTemplates.map((item) => ({
      itemId: item.itemId,
      inputIndex: item.inputIndex,
      sourceEffectIds: item.sourceEffectIds,
      dependsOnItemIds: item.dependsOnItemIds,
      nodeId: item.after.node?.id,
      parentId: item.after.node?.parentId,
      compensation: item.applicationEffects
    }))).toEqual([
      {
        itemId: "import-create:step-2",
        inputIndex: 0,
        sourceEffectIds: ["step-2"],
        dependsOnItemIds: [],
        nodeId: { type: "source-effect-output", effectId: "step-2" },
        parentId: { type: "native-id", id: "chromium-development" },
        compensation: [
          {
            id: "restore-remove:step-2",
            type: "remove-node",
            node: { type: "source-effect-output", effectId: "step-2" }
          }
        ]
      },
      {
        itemId: "import-create:step-3",
        inputIndex: 1,
        sourceEffectIds: ["step-3"],
        dependsOnItemIds: [],
        nodeId: { type: "source-effect-output", effectId: "step-3" },
        parentId: { type: "source-effect-output", effectId: "step-1" },
        compensation: [
          {
            id: "restore-remove:step-3",
            type: "remove-node",
            node: { type: "source-effect-output", effectId: "step-3" }
          }
        ]
      },
      {
        itemId: "import-create:step-4",
        inputIndex: 2,
        sourceEffectIds: ["step-4"],
        dependsOnItemIds: [],
        nodeId: { type: "source-effect-output", effectId: "step-4" },
        parentId: { type: "source-effect-output", effectId: "step-1" },
        compensation: [
          {
            id: "restore-remove:step-4",
            type: "remove-node",
            node: { type: "source-effect-output", effectId: "step-4" }
          }
        ]
      },
      {
        itemId: "import-create:step-1",
        inputIndex: 1,
        sourceEffectIds: ["step-1"],
        dependsOnItemIds: ["import-create:step-3", "import-create:step-4"],
        nodeId: { type: "source-effect-output", effectId: "step-1" },
        parentId: { type: "native-id", id: "chromium-bar" },
        compensation: [
          {
            id: "restore-remove:step-1",
            type: "remove-node",
            node: { type: "source-effect-output", effectId: "step-1" }
          }
        ]
      }
    ]);
    expect(plan.recovery.inverseEffects.map((effect) => effect.node)).toEqual([
      { type: "source-effect-output", effectId: "step-4" },
      { type: "source-effect-output", effectId: "step-3" },
      { type: "source-effect-output", effectId: "step-2" },
      { type: "source-effect-output", effectId: "step-1" }
    ]);
  });

  it("never rebinds a missing destination to a same-title replacement folder", () => {
    const plan = planBookmarkImportRecoveryBatch({
      canonical: canonicalFixture(),
      items: [
        {
          title: "No title authority",
          url: "https://no-title-authority.example/",
          destination: { type: "category-folder", folderId: "removed-development-id" }
        }
      ]
    });

    expect(plan.items).toEqual([
      {
        inputIndex: 0,
        status: "rejected",
        code: "category-folder-not-found",
        relatedIds: ["removed-development-id"]
      }
    ]);
    expect(plan.steps).toEqual([]);
  });
});

function canonicalFixture() {
  const fixture = createChromiumBookmarkTreeFixture();
  return projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree));
}

function categoryHome(nodes: PlatformBookmarkNode[]): PlatformBookmarkNode {
  const home = nodes
    .flatMap((node) => [node, ...(node.children ?? [])])
    .find((node) => node.id === "chromium-bar");
  if (!home) throw new Error("Fixture Category Home is missing");
  return home;
}

function importToUncategorized(url: string) {
  return {
    title: url,
    url,
    destination: { type: "uncategorized" as const }
  };
}
