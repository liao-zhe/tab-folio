import { describe, expect, it } from "vitest";
import {
  planBookmarkRestore,
  type RestoreItemEvidence
} from "../../../src/bookmarks/bookmarkRestorePreview";
import { planBookmarkImportRecoveryBatch } from "../../../src/bookmarks/bookmarkImportRecoveryPlanning";
import { projectCanonicalTree } from "../../../src/bookmarks/canonicalTree";
import { adaptChromiumBookmarkTree } from "../../../src/bookmarks/platformBookmarkAdapters";
import type {
  RecoveryEffectState,
  RecoveryJsonValue,
  RecoveryRecord,
  RecoveryRecordState
} from "../../../src/recovery/recoveryRepository";
import {
  createChromiumBookmarkTreeFixture,
  type PlatformBookmarkNode
} from "../fixtures/bookmark-trees";

describe("Restore Preview", () => {
  it("resolves a succeeded import create from its checkpointed native id", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const canonicalBefore = projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree));
    const importPlan = planBookmarkImportRecoveryBatch({
      canonical: canonicalBefore,
      items: [{
        title: "Created by import",
        url: "https://created-by-import.example/",
        destination: { type: "category-folder", folderId: "chromium-development" }
      }]
    });
    const parent = requireNode(fixture.tree, "chromium-development");
    parent.children?.push({
      id: "checkpoint-created-bookmark",
      parentId: parent.id,
      index: 1,
      title: "Created by import",
      url: "https://created-by-import.example/"
    });

    const result = planBookmarkRestore({
      record: importRecoveryRecord(importPlan.recovery.restoreEvidenceTemplates, [
        {
          id: "step-1",
          state: "succeeded",
          output: { nativeId: "checkpoint-created-bookmark" }
        }
      ]),
      canonical: projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree))
    });

    expect(result).toMatchObject({
      status: "planned",
      preview: {
        items: [{ itemId: "import-create:step-1", status: "restore" }]
      },
      application: {
        effects: [{
          itemId: "import-create:step-1",
          type: "remove-node",
          node: { type: "native-id", id: "checkpoint-created-bookmark" }
        }]
      }
    });
  });

  it("treats a failed import create with no resolved node as already restored", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const canonical = projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree));
    const importPlan = planBookmarkImportRecoveryBatch({
      canonical,
      items: [{
        title: "Never created",
        url: "https://never-created.example/",
        destination: { type: "category-folder", folderId: "chromium-development" }
      }]
    });

    const result = planBookmarkRestore({
      record: importRecoveryRecord(importPlan.recovery.restoreEvidenceTemplates, [
        { id: "step-1", state: "failed", failure: { code: "native-create-failed" } }
      ]),
      canonical
    });

    expect(result).toMatchObject({
      status: "planned",
      preview: {
        items: [{ itemId: "import-create:step-1", status: "already-restored" }]
      },
      application: { effects: [] }
    });
  });

  it("does not infer a pending import create from a same-title node", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const canonicalBefore = projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree));
    const importPlan = planBookmarkImportRecoveryBatch({
      canonical: canonicalBefore,
      items: [{
        title: "Identity comes from the checkpoint",
        url: "https://identity.example/",
        destination: { type: "category-folder", folderId: "chromium-development" }
      }]
    });
    const parent = requireNode(fixture.tree, "chromium-development");
    parent.children?.push({
      id: "unrelated-same-title-bookmark",
      parentId: parent.id,
      index: 1,
      title: "Identity comes from the checkpoint",
      url: "https://identity.example/"
    });

    const result = planBookmarkRestore({
      record: importRecoveryRecord(importPlan.recovery.restoreEvidenceTemplates, [
        { id: "step-1", state: "pending" }
      ]),
      canonical: projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree))
    });

    expect(result).toMatchObject({
      status: "planned",
      preview: {
        items: [{ itemId: "import-create:step-1", status: "already-restored" }]
      },
      application: { effects: [] }
    });
  });

  it("keeps an attempting import create unavailable even when it carries an output", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const canonicalBefore = projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree));
    const importPlan = planBookmarkImportRecoveryBatch({
      canonical: canonicalBefore,
      items: [{
        title: "Uncertain create",
        url: "https://uncertain-create.example/",
        destination: { type: "category-folder", folderId: "chromium-development" }
      }]
    });
    const parent = requireNode(fixture.tree, "chromium-development");
    parent.children?.push({
      id: "uncheckpointed-output",
      parentId: parent.id,
      index: 1,
      title: "Uncertain create",
      url: "https://uncertain-create.example/"
    });

    const result = planBookmarkRestore({
      record: {
        ...importRecoveryRecord(importPlan.recovery.restoreEvidenceTemplates, [{
          id: "step-1",
          state: "attempting",
          output: { nativeId: "uncheckpointed-output" }
        }]),
        state: "indeterminate"
      },
      canonical: projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree))
    });

    expect(result).toMatchObject({
      status: "planned",
      preview: {
        items: [{
          itemId: "import-create:step-1",
          status: "unavailable",
          reason: "uncertain-effect"
        }]
      },
      application: { effects: [] }
    });
  });

  it("keeps unresolved later import siblings out of a succeeded item's evidence", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const canonicalBefore = projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree));
    const importPlan = planBookmarkImportRecoveryBatch({
      canonical: canonicalBefore,
      items: [
        {
          title: "Checkpointed first create",
          url: "https://checkpointed-first.example/",
          destination: { type: "category-folder", folderId: "chromium-development" }
        },
        {
          title: "Uncertain second create",
          url: "https://uncertain-second.example/",
          destination: { type: "category-folder", folderId: "chromium-development" }
        },
        {
          title: "Pending third create",
          url: "https://pending-third.example/",
          destination: { type: "category-folder", folderId: "chromium-development" }
        }
      ]
    });
    const parent = requireNode(fixture.tree, "chromium-development");
    const firstIndex = parent.children?.length ?? 0;
    parent.children?.push(
      {
        id: "checkpointed-first-native-id",
        parentId: parent.id,
        index: firstIndex,
        title: "Checkpointed first create",
        url: "https://checkpointed-first.example/"
      },
      {
        id: "uncheckpointed-second-native-id",
        parentId: parent.id,
        index: firstIndex + 1,
        title: "Uncertain second create",
        url: "https://uncertain-second.example/"
      }
    );

    const result = planBookmarkRestore({
      record: {
        ...importRecoveryRecord(importPlan.recovery.restoreEvidenceTemplates, [
          {
            id: "step-1",
            state: "succeeded",
            output: { nativeId: "checkpointed-first-native-id" }
          },
          { id: "step-2", state: "attempting" },
          { id: "step-3", state: "pending" }
        ]),
        state: "indeterminate"
      },
      canonical: projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree))
    });

    expect(result).toMatchObject({
      status: "planned",
      preview: {
        items: [
          { itemId: "import-create:step-1" },
          {
            itemId: "import-create:step-2",
            status: "unavailable",
            reason: "uncertain-effect",
            target: { node: null, parents: [] }
          },
          { itemId: "import-create:step-3", status: "already-restored" }
        ]
      }
    });
    if (result.status !== "planned") throw new Error("Restore Preview is unavailable");
    expect(result.application.effects).not.toContainEqual(expect.objectContaining({
      itemId: "import-create:step-2"
    }));
    expect(result.application.effects).not.toContainEqual(expect.objectContaining({
      node: { type: "native-id", id: "uncheckpointed-second-native-id" }
    }));
  });

  it("rejects succeeded symbolic evidence when its checkpoint output is missing", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const canonical = projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree));
    const importPlan = planBookmarkImportRecoveryBatch({
      canonical,
      items: [{
        title: "Missing checkpoint output",
        url: "https://missing-checkpoint-output.example/",
        destination: { type: "category-folder", folderId: "chromium-development" }
      }]
    });

    const result = planBookmarkRestore({
      record: importRecoveryRecord(importPlan.recovery.restoreEvidenceTemplates, [
        { id: "step-1", state: "succeeded" }
      ]),
      canonical
    });

    expect(result).toEqual({ status: "rejected", reason: "evidence-unavailable" });
  });

  it("plans an ordered recreation without changing the fresh tree", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const parent = requireNode(fixture.tree, "chromium-reference");
    const deleted = requireNode(fixture.tree, "chromium-deep-bookmark");
    const evidence = deletedBookmarkEvidence(deleted, parent);
    parent.children = [];
    const canonical = projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree));

    const before = JSON.stringify(fixture.tree);
    const first = planBookmarkRestore({
      record: recoveryRecord([evidence]),
      canonical
    });
    const second = planBookmarkRestore({
      record: recoveryRecord([evidence]),
      canonical
    });

    expect(first).toMatchObject({
      status: "planned",
      preview: {
        sourceRecoveryId: "recovery-delete-1",
        sourceRevision: 4,
        items: [
          {
            itemId: "bookmark-0",
            inputIndex: 0,
            status: "restore",
            target: {
              node: {
                id: "chromium-deep-bookmark",
                kind: "bookmark",
                title: "TypeScript",
                url: "https://www.typescriptlang.org/docs/",
                parentId: "chromium-reference",
                index: 0
              }
            }
          }
        ]
      },
      application: {
        operation: "restore-apply",
        sourceRecoveryId: "recovery-delete-1",
        sourceRevision: 4,
        effects: [
          {
            id: "restore-bookmark-0",
            itemId: "bookmark-0",
            type: "create-node",
            kind: "bookmark",
            title: "TypeScript",
            url: "https://www.typescriptlang.org/docs/",
            parent: { type: "native-id", id: "chromium-reference" },
            index: 0
          }
        ]
      }
    });
    expect(second).toEqual(first);
    expect(JSON.stringify(fixture.tree)).toBe(before);
    if (first.status === "planned") {
      expect(first.preview.token).toBe(first.application.previewToken);
    }
  });

  it("keeps a user-excluded item visible while removing its application effects", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const parent = requireNode(fixture.tree, "chromium-reference");
    const deleted = requireNode(fixture.tree, "chromium-deep-bookmark");
    const evidence = deletedBookmarkEvidence(deleted, parent);
    parent.children = [];

    const result = planBookmarkRestore({
      record: recoveryRecord([evidence]),
      canonical: projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree)),
      excludedItemIds: [evidence.itemId]
    });

    expect(result).toMatchObject({
      status: "planned",
      preview: {
        items: [{
          itemId: "bookmark-0",
          status: "excluded",
          reason: "user-excluded"
        }]
      },
      application: { effects: [] }
    });
  });

  it("recognizes an exact recreation with a new native id as already restored", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const parent = requireNode(fixture.tree, "chromium-reference");
    const bookmark = requireNode(fixture.tree, "chromium-deep-bookmark");
    const evidence = deletedBookmarkEvidence(bookmark, parent);
    bookmark.id = "manually-restored-bookmark";

    const result = planBookmarkRestore({
      record: recoveryRecord([evidence]),
      canonical: projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree)),
      excludedItemIds: [evidence.itemId]
    });

    expect(result).toMatchObject({
      status: "planned",
      preview: {
        items: [{
          itemId: "bookmark-0",
          status: "already-restored",
          current: {
            node: {
              id: "manually-restored-bookmark",
              parentId: "chromium-reference",
              index: 0
            }
          }
        }]
      },
      application: { effects: [] }
    });
  });

  it("reports content and changed location when the original id has drifted", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const originalParent = requireNode(fixture.tree, "chromium-reference");
    const changedParent = requireNode(fixture.tree, "chromium-development");
    const bookmark = requireNode(fixture.tree, "chromium-deep-bookmark");
    const evidence = deletedBookmarkEvidence(bookmark, originalParent);
    originalParent.children = [];
    bookmark.parentId = changedParent.id;
    bookmark.index = 1;
    changedParent.children?.push(bookmark);

    const result = planBookmarkRestore({
      record: recoveryRecord([evidence]),
      canonical: projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree)),
      excludedItemIds: [evidence.itemId]
    });

    expect(result).toMatchObject({
      status: "planned",
      preview: {
        items: [{
          status: "conflict",
          reason: "current-state-drifted",
          current: {
            node: {
              id: "chromium-deep-bookmark",
              parentId: "chromium-development",
              index: 1
            }
          },
          changedLocation: {
            expectedParentId: "chromium-reference",
            expectedIndex: 0,
            actualParentId: "chromium-development",
            actualIndex: 1
          }
        }]
      },
      application: { effects: [] }
    });
  });

  it("makes recreation unavailable when the original parent is missing", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const parent = requireNode(fixture.tree, "chromium-reference");
    const development = requireNode(fixture.tree, "chromium-development");
    const bookmark = requireNode(fixture.tree, "chromium-deep-bookmark");
    const evidence = deletedBookmarkEvidence(bookmark, parent);
    development.children = [];

    const result = planBookmarkRestore({
      record: recoveryRecord([evidence]),
      canonical: projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree))
    });

    expect(result).toMatchObject({
      status: "planned",
      preview: {
        items: [{
          itemId: "bookmark-0",
          status: "unavailable",
          reason: "target-parent-missing"
        }]
      },
      application: { effects: [] }
    });
  });

  it("does not rebind a missing parent to a same-title replacement folder", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const parent = requireNode(fixture.tree, "chromium-reference");
    const bookmark = requireNode(fixture.tree, "chromium-deep-bookmark");
    const evidence = deletedBookmarkEvidence(bookmark, parent);
    parent.id = "same-title-replacement";
    parent.children = [];

    const result = planBookmarkRestore({
      record: recoveryRecord([evidence]),
      canonical: projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree))
    });

    expect(result).toMatchObject({
      status: "planned",
      preview: {
        items: [{
          status: "unavailable",
          reason: "target-parent-missing",
          target: { node: { parentId: "chromium-reference" } }
        }]
      },
      application: { effects: [] }
    });
  });

  it("keeps attempting evidence unavailable and orders ties by durable evidence order", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const parent = requireNode(fixture.tree, "chromium-reference");
    const bookmark = requireNode(fixture.tree, "chromium-deep-bookmark");
    const last = deletedBookmarkEvidence(bookmark, parent, 2);
    const first = withEvidenceIdentity(deletedBookmarkEvidence(bookmark, parent), "first", "attempt-first");
    const second = withEvidenceIdentity(deletedBookmarkEvidence(bookmark, parent), "second", "attempt-second");

    const result = planBookmarkRestore({
      record: recoveryRecord([last, first, second], {
        state: "indeterminate",
        effectState: "attempting"
      }),
      canonical: projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree)),
      excludedItemIds: [last.itemId, first.itemId, second.itemId]
    });

    expect(result).toMatchObject({
      status: "planned",
      preview: {
        items: [
          { itemId: "first", inputIndex: 0, status: "unavailable", reason: "uncertain-effect" },
          { itemId: "second", inputIndex: 0, status: "unavailable", reason: "uncertain-effect" },
          { itemId: "bookmark-2", inputIndex: 2, status: "unavailable", reason: "uncertain-effect" }
        ]
      },
      application: { effects: [] }
    });
  });

  it("does not attribute an after-state match to a pending source effect", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const parent = requireNode(fixture.tree, "chromium-reference");
    const bookmark = requireNode(fixture.tree, "chromium-deep-bookmark");
    const evidence = deletedBookmarkEvidence(bookmark, parent);
    parent.children = [];

    const result = planBookmarkRestore({
      record: recoveryRecord([evidence], {
        state: "interrupted-before-effects",
        effectState: "pending"
      }),
      canonical: projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree)),
      excludedItemIds: [evidence.itemId]
    });

    expect(result).toMatchObject({
      status: "planned",
      preview: {
        items: [{
          itemId: "bookmark-0",
          status: "conflict",
          reason: "current-state-drifted"
        }]
      },
      application: { effects: [] }
    });
  });

  it("keeps the preview token on its durable evidence revision while review revisions advance", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const parent = requireNode(fixture.tree, "chromium-reference");
    const deleted = requireNode(fixture.tree, "chromium-deep-bookmark");
    const evidence = deletedBookmarkEvidence(deleted, parent);
    parent.children = [];
    const canonical = projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree));
    const original = recoveryRecord([evidence]);
    const reviewed: RecoveryRecord = {
      ...original,
      revision: 9,
      review: {
        status: "active-preview",
        basedOnRevision: original.revision,
        preview: { excludedItemIds: [] }
      }
    };

    const beforeReview = planBookmarkRestore({ record: original, canonical });
    const afterReview = planBookmarkRestore({ record: reviewed, canonical });

    expect(afterReview).toEqual(beforeReview);
    expect(afterReview).toMatchObject({
      status: "planned",
      preview: { sourceRevision: 4 },
      application: { sourceRevision: 4 }
    });
  });

  it("classifies a partial delete batch in input order without treating sibling reindex as drift", () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const parent = requireNode(fixture.tree, "chromium-reference");
    const first = requireNode(fixture.tree, "chromium-deep-bookmark");
    const second: PlatformBookmarkNode = {
      id: "second-bookmark",
      parentId: parent.id,
      index: 1,
      title: "Second",
      url: "https://second.example/"
    };
    parent.children?.push(second);
    const firstEvidence = deletedBookmarkEvidence(first, parent, 0);
    const secondEvidence = deletedBookmarkEvidence(second, parent, 1);
    parent.children = [second];
    second.index = 0;
    const base = recoveryRecord([firstEvidence, secondEvidence], { state: "partial" });
    const record: RecoveryRecord = {
      ...base,
      effects: [
        { id: "delete-0", state: "succeeded", output: { nativeId: first.id } },
        {
          id: "delete-1",
          state: "failed",
          failure: { code: "native-remove-failed" }
        }
      ]
    };

    const result = planBookmarkRestore({
      record,
      canonical: projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree))
    });

    expect(result).toMatchObject({
      status: "planned",
      preview: {
        items: [
          { itemId: "bookmark-0", inputIndex: 0, status: "restore" },
          { itemId: "bookmark-1", inputIndex: 1, status: "already-restored" }
        ]
      },
      application: {
        effects: [{ itemId: "bookmark-0", type: "create-node" }]
      }
    });
  });
});

function deletedBookmarkEvidence(
  bookmark: PlatformBookmarkNode,
  parent: PlatformBookmarkNode,
  inputIndex = 0
): RestoreItemEvidence {
  if (!bookmark.url || bookmark.parentId === undefined || bookmark.index === undefined) {
    throw new Error("Deleted bookmark fixture is incomplete");
  }
  return {
    itemId: `bookmark-${inputIndex}`,
    inputIndex,
    sourceEffectIds: [`delete-${inputIndex}`],
    dependsOnItemIds: [],
    before: {
      node: {
        id: bookmark.id,
        kind: "bookmark",
        title: bookmark.title,
        url: bookmark.url,
        parentId: bookmark.parentId,
        index: bookmark.index
      },
      parents: [{ id: parent.id, childIds: (parent.children ?? []).map((child) => child.id) }]
    },
    after: {
      node: null,
      parents: [{
        id: parent.id,
        childIds: (parent.children ?? []).filter((child) => child.id !== bookmark.id).map((child) => child.id)
      }]
    },
    applicationEffects: [
      {
        id: `restore-bookmark-${inputIndex}`,
        type: "create-node",
        kind: "bookmark",
        title: bookmark.title,
        url: bookmark.url,
        parent: { type: "native-id", id: bookmark.parentId },
        index: bookmark.index
      }
    ]
  };
}

function recoveryRecord(
  restoreItems: readonly RestoreItemEvidence[],
  options: Readonly<{
    state?: RecoveryRecordState;
    effectState?: RecoveryEffectState;
  }> = {}
): RecoveryRecord {
  const effectState = options.effectState ?? "succeeded";
  const effectIds = [...new Set(restoreItems.flatMap((item) => item.sourceEffectIds))];
  return {
    schemaVersion: 1,
    id: "recovery-delete-1",
    revision: 4,
    createdAt: 100,
    updatedAt: 200,
    operation: "delete-bookmarks",
    state: options.state ?? "completed",
    protection: "protected",
    userPinned: false,
    preOperationFacts: json({ restoreItems }),
    plan: {},
    expectedAfterState: {},
    effects: effectIds.map((id) => ({ id, state: effectState }))
  };
}

function importRecoveryRecord(
  restoreItems: unknown,
  effects: RecoveryRecord["effects"]
): RecoveryRecord {
  return {
    schemaVersion: 1,
    id: "recovery-import-1",
    revision: 4,
    createdAt: 100,
    updatedAt: 200,
    operation: "apply-import-preview-compatibility",
    state: "completed",
    protection: "protected",
    userPinned: false,
    preOperationFacts: json({ restoreItems }),
    plan: {},
    expectedAfterState: {},
    effects
  };
}

function withEvidenceIdentity(
  evidence: RestoreItemEvidence,
  itemId: string,
  effectId: string
): RestoreItemEvidence {
  return {
    ...evidence,
    itemId,
    sourceEffectIds: [effectId],
    applicationEffects: evidence.applicationEffects.map((effect) => ({
      ...effect,
      id: `restore-${itemId}`
    }))
  };
}

function requireNode(nodes: PlatformBookmarkNode[], id: string): PlatformBookmarkNode {
  for (const node of nodes) {
    if (node.id === id) return node;
    const nested = requireOptionalNode(node.children ?? [], id);
    if (nested) return nested;
  }
  throw new Error(`Fixture node ${id} is missing`);
}

function requireOptionalNode(
  nodes: PlatformBookmarkNode[],
  id: string
): PlatformBookmarkNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const nested = requireOptionalNode(node.children ?? [], id);
    if (nested) return nested;
  }
  return undefined;
}

function json(value: unknown): RecoveryJsonValue {
  return JSON.parse(JSON.stringify(value)) as RecoveryJsonValue;
}
