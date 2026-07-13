import { describe, expect, it } from "vitest";
import { createBookmarkOperationDispatcher } from "../../../src/background/bookmarkOperationDispatcher";
import {
  createRecoveryRepository,
  type RecoveryRecord,
  type RecoveryRepository
} from "../../../src/recovery/recoveryRepository";
import {
  adaptChromiumBookmarkTree,
  type ChromiumBookmarkNode
} from "../../../src/bookmarks/platformBookmarkAdapters";
import type { BookmarkNode } from "../../../src/shared/types";
import { createChromiumBookmarkTreeFixture } from "../fixtures/bookmark-trees";
import { InMemoryNativeBookmarkAdapter } from "../support/in-memory-native-bookmark-adapter";
import { InMemoryRecoveryRecordStore } from "../support/in-memory-recovery-store";

describe("durable import Recovery through the Bookmark Operation Dispatcher", () => {
  it("binds each symbolic source-effect-output to its checkpointed native id", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 19_900
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-import-bound-outputs" }
    });

    const outcome = await dispatcher.dispatch({
      type: "apply-import-preview-compatibility",
      items: [
        {
          previewId: "loose",
          title: "Loose",
          url: "https://loose.example/",
          destination: { type: "uncategorized" }
        }
      ]
    });

    expect(outcome).toMatchObject({
      status: "completed",
      recovery: { recordId: "recovery-import-bound-outputs" },
      report: {
        items: [
          {
            inputIndex: 0,
            status: "applied",
            code: "bookmark-created",
            nativeId: "native-2"
          }
        ]
      }
    });
    expect(await onlyRecord(repository)).toMatchObject({
      effects: [
        { id: "step-1", state: "succeeded", output: { nativeId: "native-1" } },
        {
          id: "step-2",
          state: "succeeded",
          output: { nativeId: "native-2", parentId: "native-1" }
        }
      ]
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "create",
        input: { parentId: "chromium-bar", title: "\u672a\u5206\u7c7b" }
      },
      {
        operation: "create",
        input: {
          parentId: "native-1",
          title: "Loose",
          url: "https://loose.example/"
        }
      },
      { operation: "getTree" }
    ]);
  });

  it("persists the complete pinned import Plan before the first native create", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 20_000
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-import-complete" }
    });
    const heldCreate = adapter.holdNext("create");

    const pending = dispatcher.dispatch({
      type: "apply-import-preview-compatibility",
      items: [
        {
          previewId: "loose",
          title: "Loose",
          url: "https://loose.example/",
          destination: { type: "uncategorized" }
        },
        {
          previewId: "categorized",
          title: "Category child",
          url: "https://category-child.example/path#first",
          destination: { type: "category-folder", folderId: "chromium-development" }
        },
        {
          previewId: "source-duplicate",
          title: "Category duplicate",
          url: "https://category-child.example/path#second",
          destination: { type: "category-folder", folderId: "chromium-development" }
        },
        {
          previewId: "invalid",
          title: "Invalid",
          url: "javascript:alert(1)",
          destination: { type: "uncategorized" }
        }
      ]
    });
    await heldCreate.entered;

    try {
      expect(await onlyRecord(repository)).toMatchObject({
        id: "recovery-import-complete",
        operation: "apply-import-preview-compatibility",
        state: "active",
        protection: "protected",
        userPinned: false,
        preOperationFacts: {
          parents: [
            { id: "chromium-bar", childIds: ["chromium-development"] },
            { id: "chromium-development", childIds: ["chromium-reference"] }
          ],
          restoreItems: [
            {
              itemId: "import-create:step-2",
              inputIndex: 0,
              sourceEffectIds: ["step-2"]
            },
            {
              itemId: "import-create:step-3",
              inputIndex: 1,
              sourceEffectIds: ["step-3"]
            },
            {
              itemId: "import-create:step-1",
              inputIndex: 0,
              sourceEffectIds: ["step-1"],
              dependsOnItemIds: ["import-create:step-2"]
            }
          ]
        },
        plan: {
          operation: "apply-import-preview-compatibility",
          items: [
            { inputIndex: 0, status: "planned", stepId: "step-2" },
            { inputIndex: 1, status: "planned", stepId: "step-3" },
            {
              inputIndex: 2,
              status: "unchanged",
              duplicate: { type: "source-input", inputIndex: 1 }
            },
            { inputIndex: 3, status: "rejected", code: "bookmark-url-invalid" }
          ],
          steps: [
            {
              id: "step-1",
              type: "create-folder",
              parent: { type: "native-id", id: "chromium-bar" }
            },
            {
              id: "step-2",
              type: "create-bookmark",
              inputIndex: 0,
              parent: { type: "step-output", stepId: "step-1" }
            },
            {
              id: "step-3",
              type: "create-bookmark",
              inputIndex: 1,
              parent: { type: "native-id", id: "chromium-development" }
            }
          ]
        },
        expectedAfterState: {
          nodes: [
            { id: { type: "source-effect-output", effectId: "step-2" } },
            { id: { type: "source-effect-output", effectId: "step-3" } },
            { id: { type: "source-effect-output", effectId: "step-1" } }
          ],
          parents: expect.arrayContaining([
            {
              id: { type: "native-id", id: "chromium-bar" },
              childIds: expect.arrayContaining([
                { type: "source-effect-output", effectId: "step-1" }
              ])
            }
          ])
        },
        inversePlan: {
          effects: [
            { node: { type: "source-effect-output", effectId: "step-3" } },
            { node: { type: "source-effect-output", effectId: "step-2" } },
            { node: { type: "source-effect-output", effectId: "step-1" } }
          ]
        },
        effects: [
          { id: "step-1", state: "attempting" },
          { id: "step-2", state: "pending" },
          { id: "step-3", state: "pending" }
        ]
      });
      expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "create"]);
    } finally {
      heldCreate.release();
      await pending;
    }
  });

  it("stops before the second import effect when the first success checkpoint is unavailable", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const durableRepository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 20_100
    });
    const repository = failNthTransition(durableRepository, "effect-succeeded", 1);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-import-first-boundary" }
    });

    const outcome = await dispatcher.dispatch({
      type: "apply-import-preview-compatibility",
      items: [
        importToDevelopment("One", "https://one.example/"),
        importToDevelopment("Two", "https://two.example/"),
        importToDevelopment("Three", "https://three.example/")
      ]
    });

    expect(outcome).toMatchObject({
      status: "indeterminate",
      code: "recovery-checkpoint-unavailable",
      recovery: {
        recordId: "recovery-import-first-boundary",
        restorePreview: expect.any(Object)
      }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual([
      "getTree",
      "create",
      "getTree"
    ]);
    expect(await onlyRecord(durableRepository)).toMatchObject({
      state: "indeterminate",
      protection: "protected",
      effects: [
        { id: "step-1", state: "attempting" },
        { id: "step-2", state: "pending" },
        { id: "step-3", state: "pending" }
      ],
      review: { status: "active-preview" }
    });
  });

  it("stops before the third import effect when the second success checkpoint is unavailable", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const durableRepository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 20_200
    });
    const repository = failNthTransition(durableRepository, "effect-succeeded", 2);
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-import-second-boundary" }
    });

    const outcome = await dispatcher.dispatch({
      type: "apply-import-preview-compatibility",
      items: [
        importToDevelopment("One", "https://one.example/"),
        importToDevelopment("Two", "https://two.example/"),
        importToDevelopment("Three", "https://three.example/")
      ]
    });

    expect(outcome).toMatchObject({
      status: "indeterminate",
      code: "recovery-checkpoint-unavailable",
      recovery: {
        recordId: "recovery-import-second-boundary",
        restorePreview: expect.any(Object)
      }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual([
      "getTree",
      "create",
      "create",
      "getTree"
    ]);
    expect(await onlyRecord(durableRepository)).toMatchObject({
      state: "indeterminate",
      protection: "protected",
      effects: [
        { id: "step-1", state: "succeeded", output: { nativeId: "native-1" } },
        { id: "step-2", state: "attempting" },
        { id: "step-3", state: "pending" }
      ],
      review: { status: "active-preview" }
    });
  });
});

async function onlyRecord(
  repository: ReturnType<typeof createRecoveryRepository>
): Promise<RecoveryRecord> {
  const result = await repository.list();
  if (result.status !== "available" || result.value.length !== 1) {
    throw new Error(`Expected one Recovery Record, received ${result.status}`);
  }
  return result.value[0];
}

function failNthTransition(
  repository: RecoveryRepository,
  transitionType: Parameters<RecoveryRepository["transition"]>[0]["type"],
  ordinal: number
): RecoveryRepository {
  let matches = 0;
  return {
    ...repository,
    transition: async (command) => {
      if (command.type === transitionType && ++matches === ordinal) {
        return { status: "unavailable" };
      }
      return repository.transition(command);
    }
  };
}

function importToDevelopment(title: string, url: string) {
  return {
    title,
    url,
    destination: { type: "category-folder" as const, folderId: "chromium-development" }
  };
}
