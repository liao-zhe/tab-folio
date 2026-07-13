import { describe, expect, it } from "vitest";
import { projectCanonicalTree } from "../../../src/bookmarks/canonicalTree";
import {
  createBookmarkRestoreRecoveryDraft
} from "../../../src/bookmarks/bookmarkRestoreRecoveryPlanning";
import type { RestoreApplicationPlan } from "../../../src/bookmarks/bookmarkRestorePreview";
import { adaptChromiumBookmarkTree } from "../../../src/bookmarks/platformBookmarkAdapters";
import { createChromiumBookmarkTreeFixture } from "../fixtures/bookmark-trees";

describe("Bookmark Restore Apply Recovery planning", () => {
  it("keeps create effects FIFO while persisting symbolic outputs and reverse compensation", () => {
    const result = createBookmarkRestoreRecoveryDraft({
      id: "restore-recovery",
      canonical: canonicalFixture(),
      plan: applicationPlan([
        {
          id: "create-folder",
          itemId: "folder-item",
          type: "create-node",
          kind: "folder",
          title: "Recovered",
          parent: { type: "native-id", id: "chromium-development" },
          index: 1
        },
        {
          id: "create-bookmark",
          itemId: "bookmark-item",
          type: "create-node",
          kind: "bookmark",
          title: "Recovered link",
          url: "https://recovered.example/",
          parent: { type: "restore-effect-output", effectId: "create-folder" },
          index: 0
        }
      ])
    });

    expect(result.effects).toEqual([
      { id: "create-folder", kind: "create" },
      { id: "create-bookmark", kind: "create" }
    ]);
    expect(result.draft).toMatchObject({
      id: "restore-recovery",
      operation: "restore-apply",
      effectIds: ["create-folder", "create-bookmark"],
      expectedAfterState: {
        nodes: [
          {
            id: { type: "source-effect-output", effectId: "create-folder" },
            kind: "folder",
            title: "Recovered",
            parentId: { type: "native-id", id: "chromium-development" },
            index: 1
          },
          {
            id: { type: "source-effect-output", effectId: "create-bookmark" },
            kind: "bookmark",
            title: "Recovered link",
            url: "https://recovered.example/",
            parentId: { type: "source-effect-output", effectId: "create-folder" },
            index: 0
          }
        ],
        parents: [
          {
            id: { type: "native-id", id: "chromium-development" },
            childIds: [
              { type: "native-id", id: "chromium-reference" },
              { type: "source-effect-output", effectId: "create-folder" }
            ]
          },
          {
            id: { type: "source-effect-output", effectId: "create-folder" },
            childIds: [{ type: "source-effect-output", effectId: "create-bookmark" }]
          }
        ]
      },
      inversePlan: {
        effects: [
          {
            id: "restore-inverse:create-bookmark",
            type: "remove-node",
            node: { type: "source-effect-output", effectId: "create-bookmark" }
          },
          {
            id: "restore-inverse:create-folder",
            type: "remove-node",
            node: { type: "source-effect-output", effectId: "create-folder" }
          }
        ]
      }
    });
    expect(result.draft.undoOf).toBeUndefined();
    expect(result.draft.preOperationFacts).toMatchObject({
      nodes: [],
      parents: [
        {
          id: { type: "native-id", id: "chromium-development" },
          childIds: [{ type: "native-id", id: "chromium-reference" }]
        }
      ],
      restoreItems: [
        {
          itemId: "restore-apply:create-bookmark",
          inputIndex: 0,
          sourceEffectIds: ["create-bookmark"],
          dependsOnItemIds: [],
          before: { node: null, parents: [] },
          applicationEffects: [
            {
              id: "restore-inverse:create-bookmark",
              type: "remove-node",
              node: { type: "source-effect-output", effectId: "create-bookmark" }
            }
          ]
        },
        {
          itemId: "restore-apply:create-folder",
          inputIndex: 1,
          sourceEffectIds: ["create-folder"],
          dependsOnItemIds: ["restore-apply:create-bookmark"],
          before: { node: null, parents: [] },
          applicationEffects: [
            {
              id: "restore-inverse:create-folder",
              type: "remove-node",
              node: { type: "source-effect-output", effectId: "create-folder" }
            }
          ]
        }
      ]
    });
  });

  it("captures exact move and update facts by native id", () => {
    const canonical = canonicalFixture();
    const move = createBookmarkRestoreRecoveryDraft({
      id: "move-recovery",
      canonical,
      plan: applicationPlan([
        {
          id: "move-bookmark",
          itemId: "bookmark-item",
          type: "move-node",
          node: { type: "native-id", id: "chromium-deep-bookmark" },
          parent: { type: "native-id", id: "chromium-development" },
          index: 0
        }
      ])
    });

    expect(move.draft.preOperationFacts).toMatchObject({
      nodes: [{
        id: { type: "native-id", id: "chromium-deep-bookmark" },
        kind: "bookmark",
        title: "TypeScript",
        url: "https://www.typescriptlang.org/docs/",
        parentId: { type: "native-id", id: "chromium-reference" },
        index: 0
      }],
      parents: [
        {
          id: { type: "native-id", id: "chromium-reference" },
          childIds: [{ type: "native-id", id: "chromium-deep-bookmark" }]
        },
        {
          id: { type: "native-id", id: "chromium-development" },
          childIds: [{ type: "native-id", id: "chromium-reference" }]
        }
      ]
    });
    expect(move.draft.expectedAfterState).toEqual({
      nodes: [{
        id: { type: "native-id", id: "chromium-deep-bookmark" },
        kind: "bookmark",
        title: "TypeScript",
        url: "https://www.typescriptlang.org/docs/",
        parentId: { type: "native-id", id: "chromium-development" },
        index: 0
      }],
      parents: [
        { id: { type: "native-id", id: "chromium-reference" }, childIds: [] },
        {
          id: { type: "native-id", id: "chromium-development" },
          childIds: [
            { type: "native-id", id: "chromium-deep-bookmark" },
            { type: "native-id", id: "chromium-reference" }
          ]
        }
      ]
    });
    expect(move.draft.inversePlan).toEqual({
      effects: [{
        id: "restore-inverse:move-bookmark",
        type: "move-node",
        node: { type: "native-id", id: "chromium-deep-bookmark" },
        parent: { type: "native-id", id: "chromium-reference" },
        index: 0
      }]
    });

    const update = createBookmarkRestoreRecoveryDraft({
      id: "update-recovery",
      canonical,
      plan: applicationPlan([
        {
          id: "update-bookmark",
          itemId: "bookmark-item",
          type: "update-node",
          node: { type: "native-id", id: "chromium-deep-bookmark" },
          title: "Recovered TypeScript",
          url: "https://recovered.example/"
        }
      ])
    });
    expect(update.draft.expectedAfterState).toMatchObject({
      nodes: [{
        id: { type: "native-id", id: "chromium-deep-bookmark" },
        title: "Recovered TypeScript",
        url: "https://recovered.example/"
      }]
    });
    expect(update.draft.inversePlan).toEqual({
      effects: [{
        id: "restore-inverse:update-bookmark",
        type: "update-node",
        node: { type: "native-id", id: "chromium-deep-bookmark" },
        title: "TypeScript",
        url: "https://www.typescriptlang.org/docs/"
      }]
    });
  });

  it("captures a removed bookmark as a recreatable inverse without preserving its native id", () => {
    const result = createBookmarkRestoreRecoveryDraft({
      id: "remove-recovery",
      canonical: canonicalFixture(),
      plan: applicationPlan([
        {
          id: "remove-bookmark",
          itemId: "bookmark-item",
          type: "remove-node",
          node: { type: "native-id", id: "chromium-deep-bookmark" }
        }
      ])
    });

    expect(result.draft.expectedAfterState).toEqual({
      nodes: [],
      parents: [{ id: { type: "native-id", id: "chromium-reference" }, childIds: [] }]
    });
    expect(result.draft.inversePlan).toEqual({
      effects: [{
        id: "restore-inverse:remove-bookmark",
        type: "create-node",
        kind: "bookmark",
        title: "TypeScript",
        url: "https://www.typescriptlang.org/docs/",
        parent: { type: "native-id", id: "chromium-reference" },
        index: 0
      }]
    });
    expect(result.draft.preOperationFacts).toMatchObject({
      restoreItems: [{
        before: {
          node: {
            id: { type: "native-id", id: "chromium-deep-bookmark" },
            title: "TypeScript"
          }
        },
        after: { node: null },
        applicationEffects: [{
          id: "restore-inverse:remove-bookmark",
          type: "create-node",
          title: "TypeScript",
          parent: { type: "native-id", id: "chromium-reference" }
        }]
      }]
    });
  });

  it("rejects missing native ids instead of rebinding a same-title node", () => {
    expect(() => createBookmarkRestoreRecoveryDraft({
      id: "missing-recovery",
      canonical: canonicalFixture(),
      plan: applicationPlan([
        {
          id: "update-missing",
          itemId: "bookmark-item",
          type: "update-node",
          node: { type: "native-id", id: "missing-native-id" },
          title: "TypeScript"
        }
      ])
    })).toThrow("Restore Apply native node is unavailable: missing-native-id");
  });
});

function applicationPlan(
  effects: RestoreApplicationPlan["effects"]
): RestoreApplicationPlan {
  return {
    operation: "restore-apply",
    sourceRecoveryId: "source-recovery",
    sourceRevision: 7,
    previewToken: "preview-token",
    effects
  };
}

function canonicalFixture() {
  const fixture = createChromiumBookmarkTreeFixture();
  return projectCanonicalTree(adaptChromiumBookmarkTree(fixture.tree));
}
