import { describe, expect, it } from "vitest";
import { createBookmarkOperationDispatcher } from "../../../src/background/bookmarkOperationDispatcher";
import { projectCanonicalTree } from "../../../src/bookmarks/canonicalTree";
import { planBookmarkRestore } from "../../../src/bookmarks/bookmarkRestorePreview";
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

describe("durable recovery through the Bookmark Operation Dispatcher", () => {
  it("protects a bookmark deletion with ordered reconstruction evidence before remove", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 900
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-delete-1" }
    });
    const heldRemove = adapter.holdNext("remove");

    const pending = dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId]
    });
    await heldRemove.entered;

    expect(await onlyRecord(repository)).toMatchObject({
      id: "recovery-delete-1",
      operation: "delete-bookmarks",
      state: "active",
      protection: "protected",
      userPinned: false,
      preOperationFacts: {
        nodes: [
          {
            id: fixture.readableBookmarkId,
            kind: "bookmark",
            title: "TypeScript",
            url: "https://www.typescriptlang.org/docs/",
            parentId: "chromium-reference",
            index: 0
          }
        ],
        parents: [
          { id: "chromium-reference", title: "Reference", childIds: [fixture.readableBookmarkId] }
        ]
      },
      plan: {
        operation: "delete-bookmarks",
        items: [
          {
            inputIndex: 0,
            status: "planned",
            bookmarkId: fixture.readableBookmarkId,
            step: { type: "remove-bookmark", bookmarkId: fixture.readableBookmarkId }
          }
        ]
      },
      expectedAfterState: {
        nodes: [],
        parents: [{ id: "chromium-reference", childIds: [] }]
      },
      effects: [{ id: "delete-step-1", state: "attempting" }]
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "remove"]);

    heldRemove.release();
    const outcome = await pending;

    expect(outcome).toMatchObject({
      status: "completed",
      recovery: { recordId: "recovery-delete-1" }
    });
    expect(outcome.recovery).not.toHaveProperty("directUndo");
    const completedRecord = await onlyRecord(repository);
    expect(completedRecord).toMatchObject({
      state: "completed",
      protection: "protected",
      effects: [
        {
          id: "delete-step-1",
          state: "succeeded",
          output: { nativeId: fixture.readableBookmarkId }
        }
      ]
    });
    if (!("snapshot" in outcome)) throw new Error("Deletion did not return its final Snapshot");
    expect(planBookmarkRestore({
      record: completedRecord,
      canonical: projectCanonicalTree(outcome.snapshot)
    })).toMatchObject({
      status: "planned",
      preview: {
        items: [{
          itemId: "delete-bookmark:0",
          inputIndex: 0,
          status: "restore"
        }]
      },
      application: {
        effects: [{
          id: "restore-bookmark:0",
          type: "create-node",
          parent: { type: "native-id", id: "chromium-reference" }
        }]
      }
    });
  });

  it("stops a delete batch before the next remove when the first success checkpoint fails", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    const development = categoryHome?.children?.find(
      (node) => node.id === "chromium-development"
    );
    development?.children?.push({
      id: "second-bookmark",
      parentId: "chromium-development",
      title: "Second",
      url: "https://second.example/"
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const durableRepository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 950
    });
    const repository = failNextTransition(durableRepository, "effect-succeeded");
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-delete-boundary" }
    });

    const outcome = await dispatcher.dispatch({
      type: "delete-bookmarks",
      bookmarkIds: [fixture.readableBookmarkId, "second-bookmark"]
    });

    expect(outcome).toMatchObject({
      status: "indeterminate",
      code: "recovery-checkpoint-unavailable",
      recovery: {
        recordId: "recovery-delete-boundary",
        restorePreview: expect.any(Object)
      }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "remove", "getTree"]);
    expect(await onlyRecord(durableRepository)).toMatchObject({
      state: "indeterminate",
      effects: [
        { id: "delete-step-1", state: "attempting" },
        { id: "delete-step-2", state: "pending" }
      ],
      review: { status: "active-preview" }
    });
  });

  it("stops Category Folder deletion when a child-move checkpoint becomes indeterminate", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    categoryHome?.children?.push({
      id: "chromium-uncategorized",
      parentId: fixture.categoryHomeId,
      title: "\u672a\u5206\u7c7b",
      children: []
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const durableRepository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 975
    });
    const repository = failNextTransition(durableRepository, "effect-succeeded");
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-category-delete" }
    });

    const outcome = await dispatcher.dispatch({
      type: "delete-category-folder",
      folderId: "chromium-development"
    });

    expect(outcome).toMatchObject({
      status: "indeterminate",
      code: "recovery-checkpoint-unavailable",
      recovery: {
        recordId: "recovery-category-delete",
        restorePreview: expect.any(Object)
      }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "move", "getTree"]);
    expect(await onlyRecord(durableRepository)).toMatchObject({
      operation: "delete-category-folder",
      userPinned: false,
      state: "indeterminate",
      effects: [
        { id: "step-1", state: "attempting" },
        { id: "step-2", state: "pending" }
      ],
      review: { status: "active-preview" }
    });
  });

  it("persists the complete move Plan and attempting checkpoint before the native effect", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: {
        repository,
        nextId: () => "recovery-1"
      }
    });
    const heldMove = adapter.holdNext("move");

    const pending = dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: {
        type: "category-folder",
        folderId: "chromium-development"
      }
    });
    await heldMove.entered;

    const attempting = await onlyRecord(repository);
    expect(attempting).toMatchObject({
      id: "recovery-1",
      revision: 2,
      operation: "move-bookmark",
      state: "active",
      protection: "protected",
      preOperationFacts: {
        nodes: [
          {
            id: fixture.readableBookmarkId,
            kind: "bookmark",
            title: "TypeScript",
            url: "https://www.typescriptlang.org/docs/",
            parentId: "chromium-reference",
            index: 0
          }
        ],
        parents: [
          { id: "chromium-reference", childIds: [fixture.readableBookmarkId] },
          { id: "chromium-development", childIds: ["chromium-reference"] }
        ]
      },
      plan: {
        operation: "move-bookmark",
        categoryHomeId: "chromium-bar",
        steps: [
          {
            id: "step-1",
            type: "move-node",
            nodeId: fixture.readableBookmarkId,
            parent: { type: "native-id", id: "chromium-development" }
          }
        ]
      },
      expectedAfterState: {
        nodes: [
          {
            id: fixture.readableBookmarkId,
            kind: "bookmark",
            title: "TypeScript",
            url: "https://www.typescriptlang.org/docs/",
            parentId: "chromium-development",
            index: 1
          }
        ],
        parents: [
          { id: "chromium-reference", childIds: [] },
          {
            id: "chromium-development",
            childIds: ["chromium-reference", fixture.readableBookmarkId]
          }
        ]
      },
      inversePlan: {
        effects: [
          {
            id: "undo-step-1",
            type: "move-node",
            nodeId: fixture.readableBookmarkId,
            parent: { type: "native-id", id: "chromium-reference" },
            index: 0
          }
        ]
      },
      effects: [{ id: "step-1", state: "attempting" }]
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "move"]);

    heldMove.release();
    const outcome = await pending;

    expect(outcome).toMatchObject({
      status: "completed",
      recovery: {
        recordId: "recovery-1",
        directUndo: { type: "direct-undo", recoveryId: "recovery-1" }
      }
    });
    expect(await onlyRecord(repository)).toMatchObject({
      revision: 4,
      state: "completed",
      protection: "evictable",
      effects: [
        {
          id: "step-1",
          state: "succeeded",
          output: {
            nativeId: fixture.readableBookmarkId,
            parentId: "chromium-development",
            index: 1
          }
        }
      ]
    });
  });

  it("persists a complete protected manual move batch before its first native effect", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    const development = categoryHome?.children?.find(
      (node) => node.id === "chromium-development"
    );
    const reference = development?.children?.find(
      (node) => node.id === "chromium-reference"
    );
    reference?.children?.push({
      id: "second-bookmark",
      parentId: "chromium-reference",
      title: "Second",
      url: "https://second.example/"
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_100
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-move-batch" }
    });
    const heldMove = adapter.holdNext("move");

    const pending = dispatcher.dispatch({
      type: "move-bookmarks",
      items: [fixture.readableBookmarkId, "second-bookmark"].map((bookmarkId) => ({
        bookmarkId,
        destination: { type: "category-folder" as const, folderId: "chromium-development" }
      }))
    });
    await heldMove.entered;

    expect(await onlyRecord(repository)).toMatchObject({
      id: "recovery-move-batch",
      operation: "move-bookmarks",
      state: "active",
      protection: "protected",
      userPinned: false,
      preOperationFacts: {
        nodes: [
          {
            id: fixture.readableBookmarkId,
            parentId: "chromium-reference",
            index: 0
          },
          {
            id: "second-bookmark",
            parentId: "chromium-reference"
          }
        ],
        parents: [
          {
            id: "chromium-reference",
            title: "Reference",
            childIds: [fixture.readableBookmarkId, "second-bookmark"]
          },
          {
            id: "chromium-development",
            title: "Development",
            childIds: ["chromium-reference"]
          }
        ]
      },
      plan: {
        operation: "move-bookmarks",
        mode: "manual",
        items: [
          {
            inputIndex: 0,
            status: "planned",
            bookmarkId: fixture.readableBookmarkId,
            stepId: "step-1"
          },
          {
            inputIndex: 1,
            status: "planned",
            bookmarkId: "second-bookmark",
            stepId: "step-2"
          }
        ],
        steps: [
          {
            id: "step-1",
            type: "move-bookmark",
            inputIndex: 0,
            bookmarkId: fixture.readableBookmarkId,
            parent: { type: "native-id", id: "chromium-development" }
          },
          {
            id: "step-2",
            type: "move-bookmark",
            inputIndex: 1,
            bookmarkId: "second-bookmark",
            parent: { type: "native-id", id: "chromium-development" }
          }
        ]
      },
      effects: [
        { id: "step-1", state: "attempting" },
        { id: "step-2", state: "pending" }
      ]
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "move"]);

    heldMove.release();
    const outcome = await pending;
    expect(outcome).toMatchObject({
      status: "completed",
      recovery: { recordId: "recovery-move-batch" }
    });
    const completedRecord = await onlyRecord(repository);
    expect(completedRecord.effects).toMatchObject([
      { id: "step-1", state: "succeeded" },
      { id: "step-2", state: "succeeded" }
    ]);
    if (!("snapshot" in outcome)) throw new Error("Move batch did not return its final Snapshot");
    expect(planBookmarkRestore({
      record: completedRecord,
      canonical: projectCanonicalTree(outcome.snapshot)
    })).toMatchObject({
      status: "planned",
      preview: {
        items: [
          { itemId: "move-bookmark:0", inputIndex: 0, status: "restore" },
          { itemId: "move-bookmark:1", inputIndex: 1, status: "restore" }
        ]
      },
      application: {
        effects: [
          { id: "restore-move:0", type: "move-node" },
          { id: "restore-move:1", type: "move-node" }
        ]
      }
    });
  });

  it("stops a move batch before the next native effect when a success checkpoint fails", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    const development = categoryHome?.children?.find(
      (node) => node.id === "chromium-development"
    );
    const reference = development?.children?.find(
      (node) => node.id === "chromium-reference"
    );
    reference?.children?.push({
      id: "second-bookmark",
      parentId: "chromium-reference",
      title: "Second",
      url: "https://second.example/"
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const durableRepository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_125
    });
    const repository = failNextTransition(durableRepository, "effect-succeeded");
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-move-boundary" }
    });

    const outcome = await dispatcher.dispatch({
      type: "move-bookmarks",
      items: [fixture.readableBookmarkId, "second-bookmark"].map((bookmarkId) => ({
        bookmarkId,
        destination: { type: "category-folder" as const, folderId: "chromium-development" }
      }))
    });

    expect(outcome).toMatchObject({
      status: "indeterminate",
      code: "recovery-checkpoint-unavailable",
      recovery: {
        recordId: "recovery-move-boundary",
        restorePreview: expect.any(Object)
      }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "move", "getTree"]);
    expect(await onlyRecord(durableRepository)).toMatchObject({
      state: "indeterminate",
      effects: [
        { id: "step-1", state: "attempting" },
        { id: "step-2", state: "pending" }
      ],
      review: { status: "active-preview" }
    });
  });

  it("does not start a later batch move when its attempting checkpoint fails", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    const development = categoryHome?.children?.find(
      (node) => node.id === "chromium-development"
    );
    const reference = development?.children?.find(
      (node) => node.id === "chromium-reference"
    );
    reference?.children?.push({
      id: "second-bookmark",
      parentId: "chromium-reference",
      title: "Second",
      url: "https://second.example/"
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const durableRepository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_140
    });
    let attemptingCount = 0;
    const repository: RecoveryRepository = {
      ...durableRepository,
      transition: async (command) => {
        if (command.type === "effect-attempting" && ++attemptingCount === 2) {
          return { status: "unavailable" };
        }
        return durableRepository.transition(command);
      }
    };
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-move-attempting" }
    });

    const outcome = await dispatcher.dispatch({
      type: "move-bookmarks",
      items: [fixture.readableBookmarkId, "second-bookmark"].map((bookmarkId) => ({
        bookmarkId,
        destination: { type: "category-folder" as const, folderId: "chromium-development" }
      }))
    });

    expect(outcome).toMatchObject({
      status: "indeterminate",
      code: "recovery-checkpoint-unavailable",
      recovery: { restorePreview: expect.any(Object) }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "move", "getTree"]);
    expect(await onlyRecord(durableRepository)).toMatchObject({
      state: "partial",
      effects: [
        { id: "step-1", state: "succeeded" },
        { id: "step-2", state: "pending" }
      ],
      review: { status: "active-preview" }
    });
  });

  it("skips unavailable symbolic moves and continues later independent classification effects", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    const development = categoryHome?.children?.find(
      (node) => node.id === "chromium-development"
    );
    const reference = development?.children?.find(
      (node) => node.id === "chromium-reference"
    );
    reference?.children?.push({
      id: "second-bookmark",
      parentId: "chromium-reference",
      title: "Second",
      url: "https://second.example/"
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failAt(2, new Error("controlled Uncategorized Folder create failure"));
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_150
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-classification-shared" }
    });

    const outcome = await dispatcher.dispatch({
      type: "apply-classification-preview-compatibility",
      items: [
        { bookmarkId: fixture.readableBookmarkId, destination: { type: "uncategorized" } },
        { bookmarkId: "second-bookmark", destination: { type: "uncategorized" } },
        {
          bookmarkId: fixture.readableBookmarkId,
          destination: { type: "category-folder", folderId: "chromium-development" }
        }
      ]
    });

    expect(outcome).toMatchObject({
      status: "partial",
      recovery: { recordId: "recovery-classification-shared" },
      report: {
        items: [
          {
            inputIndex: 0,
            status: "failed",
            code: "native-create-failed",
            nativeId: fixture.readableBookmarkId
          },
          {
            inputIndex: 1,
            status: "not-attempted",
            code: "uncategorized-folder-unavailable",
            nativeId: "second-bookmark"
          },
          {
            inputIndex: 2,
            status: "applied",
            code: "bookmark-moved",
            nativeId: fixture.readableBookmarkId
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "create",
        input: { parentId: "chromium-bar", title: "\u672a\u5206\u7c7b" }
      },
      {
        operation: "move",
        id: fixture.readableBookmarkId,
        destination: { parentId: "chromium-development" }
      },
      { operation: "getTree" }
    ]);
    expect(await onlyRecord(repository)).toMatchObject({
      protection: "protected",
      userPinned: false,
      plan: {
        operation: "apply-classification-preview-compatibility",
        mode: "classification",
        steps: [
          {
            id: "step-1",
            type: "create-folder",
            forInputIndex: 0,
            parent: { type: "native-id", id: "chromium-bar" }
          },
          {
            id: "step-2",
            type: "move-bookmark",
            inputIndex: 0,
            parent: { type: "step-output", stepId: "step-1" }
          },
          {
            id: "step-3",
            type: "move-bookmark",
            inputIndex: 1,
            parent: { type: "step-output", stepId: "step-1" }
          },
          {
            id: "step-4",
            type: "move-bookmark",
            inputIndex: 2,
            parent: { type: "native-id", id: "chromium-development" }
          }
        ]
      },
      effects: [
        {
          id: "step-1",
          state: "failed",
          failure: { code: "native-create-failed" }
        },
        {
          id: "step-2",
          state: "failed",
          failure: { code: "prerequisite-unavailable" }
        },
        {
          id: "step-3",
          state: "failed",
          failure: { code: "prerequisite-unavailable" }
        },
        { id: "step-4", state: "succeeded" }
      ]
    });
  });

  it("stops classification when a skipped dependency cannot persist its failed checkpoint", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failAt(2, new Error("controlled Uncategorized Folder create failure"));
    const durableRepository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_160
    });
    let failedCount = 0;
    const repository: RecoveryRepository = {
      ...durableRepository,
      transition: async (command) => {
        if (command.type === "effect-failed" && ++failedCount === 2) {
          return { status: "unavailable" };
        }
        return durableRepository.transition(command);
      }
    };
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-classification-skip-boundary" }
    });

    const outcome = await dispatcher.dispatch({
      type: "apply-classification-preview-compatibility",
      items: [
        { bookmarkId: fixture.readableBookmarkId, destination: { type: "uncategorized" } },
        {
          bookmarkId: fixture.readableBookmarkId,
          destination: { type: "category-folder", folderId: "chromium-development" }
        }
      ]
    });

    expect(outcome).toMatchObject({
      status: "indeterminate",
      code: "recovery-checkpoint-unavailable",
      recovery: {
        recordId: "recovery-classification-skip-boundary",
        restorePreview: expect.any(Object)
      }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "create", "getTree"]);
    expect(await onlyRecord(durableRepository)).toMatchObject({
      state: "indeterminate",
      effects: [
        { id: "step-1", state: "failed" },
        { id: "step-2", state: "attempting" },
        { id: "step-3", state: "pending" }
      ],
      review: { status: "active-preview" }
    });
  });

  it("does not expose Direct Undo when the final fresh tree already drifted", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const native = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_250
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter: {
        getTree: () => native.getTree(),
        create: (input) => native.create(input),
        update: (id, changes) => native.update(id, changes),
        async move(id, destination) {
          const moved = await native.move(id, destination);
          await native.update(id, { title: "Changed outside TabFolio" });
          return moved;
        },
        remove: (id) => native.remove(id)
      },
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-final-drift" }
    });

    const outcome = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: { type: "category-folder", folderId: "chromium-development" }
    });

    expect(outcome).toMatchObject({
      status: "completed",
      recovery: { recordId: "recovery-final-drift" }
    });
    expect(outcome.recovery?.directUndo).toBeUndefined();
    expect(native.calls.map((call) => call.operation)).toEqual([
      "getTree",
      "move",
      "update",
      "getTree"
    ]);
    expect(await onlyRecord(repository)).toMatchObject({ state: "completed" });
  });

  it("rejects with backup-unavailable and zero native effects when the initial record cannot persist", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const storedRepository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000
    });
    const unavailableRepository: RecoveryRepository = {
      ...storedRepository,
      begin: async () => ({ status: "unavailable" })
    };
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: {
        repository: unavailableRepository,
        nextId: () => "recovery-unavailable"
      }
    });

    const outcome = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: {
        type: "category-folder",
        folderId: "chromium-development"
      }
    });

    expect(outcome).toMatchObject({
      status: "rejected",
      code: "backup-unavailable",
      report: {
        operation: "move-bookmark",
        items: [
          {
            status: "not-attempted",
            code: "backup-unavailable",
            nativeId: fixture.readableBookmarkId
          }
        ]
      }
    });
    expect(adapter.calls).toEqual([{ operation: "getTree" }]);
    const records = await storedRepository.list();
    expect(records).toEqual({ status: "available", value: [] });
  });

  it("rejects with backup-unavailable before the native call when attempting cannot persist", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const storedRepository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: {
        repository: failTransition(storedRepository, "effect-attempting"),
        nextId: () => "recovery-attempt-unavailable"
      }
    });

    const outcome = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: {
        type: "category-folder",
        folderId: "chromium-development"
      }
    });

    expect(outcome).toMatchObject({
      status: "rejected",
      code: "backup-unavailable",
      report: { items: [{ status: "not-attempted", code: "backup-unavailable" }] }
    });
    expect(adapter.calls).toEqual([{ operation: "getTree" }]);
    expect(await onlyRecord(storedRepository)).toMatchObject({
      revision: 1,
      state: "active",
      effects: [{ id: "step-1", state: "pending" }]
    });
  });

  it("refreshes before review when the success checkpoint cannot persist", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const storedRepository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: {
        repository: failTransition(storedRepository, "effect-succeeded"),
        nextId: () => "recovery-success-unavailable"
      }
    });

    const outcome = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: {
        type: "category-folder",
        folderId: "chromium-development"
      }
    });

    expect(outcome).toMatchObject({
      status: "indeterminate",
      code: "recovery-checkpoint-unavailable",
      recovery: {
        recordId: "recovery-success-unavailable",
        restorePreview: expect.any(Object)
      },
      report: { items: [{ status: "indeterminate", code: "native-outcome-unknown" }] }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "move",
        id: fixture.readableBookmarkId,
        destination: { parentId: "chromium-development" }
      },
      { operation: "getTree" }
    ]);
    expect(await onlyRecord(storedRepository)).toMatchObject({
      state: "indeterminate",
      protection: "protected",
      effects: [{ id: "step-1", state: "attempting" }],
      review: { status: "active-preview" }
    });
  });

  it("stops indeterminate when the failed native call cannot be checkpointed", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failNext("move", new Error("native move failed"));
    const storedRepository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: {
        repository: failTransition(storedRepository, "effect-failed"),
        nextId: () => "recovery-failure-unavailable"
      }
    });

    const outcome = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: {
        type: "category-folder",
        folderId: "chromium-development"
      }
    });

    expect(outcome).toMatchObject({
      status: "indeterminate",
      code: "recovery-checkpoint-unavailable",
      recovery: {
        recordId: "recovery-failure-unavailable",
        restorePreview: expect.any(Object)
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "move",
        id: fixture.readableBookmarkId,
        destination: { parentId: "chromium-development" }
      },
      { operation: "getTree" }
    ]);
    expect(await onlyRecord(storedRepository)).toMatchObject({
      state: "indeterminate",
      effects: [{ id: "step-1", state: "attempting" }],
      review: { status: "active-preview" }
    });
  });

  it("settles a durably checkpointed native failure before returning the fresh Snapshot", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failNext("move", new Error("native move failed"));
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 3_500
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-native-failed" }
    });

    const outcome = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: { type: "category-folder", folderId: "chromium-development" }
    });

    expect(outcome).toMatchObject({
      status: "partial",
      report: {
        operation: "move-bookmark",
        items: [{ status: "failed", code: "native-move-failed" }]
      },
      recovery: { recordId: "recovery-native-failed" }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "move", "getTree"]);
    expect(await onlyRecord(repository)).toMatchObject({
      state: "failed",
      effects: [{
        id: "step-1",
        state: "failed",
        failure: { code: "native-move-failed", diagnostic: "native move failed" }
      }],
      outcome: {
        items: [{ code: "native-move-failed", diagnostic: "native move failed" }]
      }
    });
  });

  it("settles an effect with an unavailable final Snapshot as indeterminate", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failAt(3, new Error("final tree unavailable"));
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 3_750
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-final-read" }
    });

    const outcome = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: { type: "category-folder", folderId: "chromium-development" }
    });

    expect(outcome).toMatchObject({
      status: "indeterminate",
      code: "final-snapshot-unavailable",
      recovery: { recordId: "recovery-final-read" }
    });
    expect(outcome.recovery?.directUndo).toBeUndefined();
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "move", "getTree"]);
    expect(await onlyRecord(repository)).toMatchObject({
      state: "indeterminate",
      protection: "protected",
      effects: [{ id: "step-1", state: "succeeded" }]
    });
  });

  it("blocks an already queued successor after a post-call checkpoint failure", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    if (!categoryHome) throw new Error("Chromium Category Home fixture is missing");
    categoryHome.children?.push({
      id: "chromium-design",
      parentId: categoryHome.id,
      index: categoryHome.children.length,
      title: "Design",
      children: []
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const storedRepository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000
    });
    let id = 0;
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: {
        repository: failNextTransition(storedRepository, "effect-succeeded"),
        nextId: () => `recovery-queued-${++id}`
      }
    });

    const first = dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: { type: "category-folder", folderId: "chromium-development" }
    });
    const second = dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: { type: "category-folder", folderId: "chromium-design" }
    });

    await expect(first).resolves.toMatchObject({
      status: "indeterminate",
      code: "recovery-checkpoint-unavailable"
    });
    await expect(second).resolves.toMatchObject({
      status: "rejected",
      code: "backup-unavailable"
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "move", "getTree"]);
  });

  it("settles a failed Category Folder create with durable terminal evidence", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failNext("create", new Error("controlled create failure"));
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_800
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-create-failed" }
    });

    const outcome = await dispatcher.dispatch({
      type: "create-category-folder",
      title: "Design"
    });

    expect(outcome).toMatchObject({
      status: "partial",
      report: {
        operation: "create-category-folder",
        items: [{
          status: "failed",
          code: "native-create-failed",
          diagnostic: "controlled create failure"
        }]
      },
      recovery: { recordId: "recovery-create-failed", revision: 4 }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "create", "getTree"]);
    expect(await onlyRecord(repository)).toMatchObject({
      state: "failed",
      protection: "evictable",
      effects: [{
        id: "step-1",
        state: "failed",
        failure: {
          code: "native-create-failed",
          diagnostic: "controlled create failure"
        }
      }],
      outcome: {
        status: "partial",
        items: [{
          status: "failed",
          code: "native-create-failed",
          diagnostic: "controlled create failure"
        }]
      }
    });
  });

  it("settles a failed Category Folder rename with durable terminal evidence", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    adapter.failNext("update", new Error("controlled update failure"));
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_900
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-update-failed" }
    });

    const outcome = await dispatcher.dispatch({
      type: "rename-category-folder",
      folderId: "chromium-development",
      title: "Engineering"
    });

    expect(outcome).toMatchObject({
      status: "partial",
      report: {
        operation: "rename-category-folder",
        items: [{
          status: "failed",
          code: "native-update-failed",
          nativeId: "chromium-development",
          diagnostic: "controlled update failure"
        }]
      },
      recovery: { recordId: "recovery-update-failed", revision: 4 }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "update", "getTree"]);
    expect(await onlyRecord(repository)).toMatchObject({
      state: "failed",
      protection: "evictable",
      effects: [{
        id: "step-1",
        state: "failed",
        failure: {
          code: "native-update-failed",
          diagnostic: "controlled update failure"
        }
      }],
      outcome: {
        status: "partial",
        items: [{
          status: "failed",
          code: "native-update-failed",
          nativeId: "chromium-development",
          diagnostic: "controlled update failure"
        }]
      }
    });
  });

  it("protects a Category Folder rename with its exact title inverse", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 2_000
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: {
        repository,
        nextId: () => "recovery-rename"
      }
    });

    const outcome = await dispatcher.dispatch({
      type: "rename-category-folder",
      folderId: "chromium-development",
      title: "Engineering"
    });

    expect(outcome).toMatchObject({
      status: "completed",
      recovery: {
        recordId: "recovery-rename",
        directUndo: { type: "direct-undo", recoveryId: "recovery-rename" }
      }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "update", "getTree"]);
    expect(await onlyRecord(repository)).toMatchObject({
      operation: "rename-category-folder",
      state: "completed",
      preOperationFacts: {
        nodes: [
          {
            id: "chromium-development",
            kind: "folder",
            title: "Development",
            parentId: "chromium-bar",
            index: 0
          }
        ]
      },
      expectedAfterState: {
        nodes: [
          {
            id: "chromium-development",
            kind: "folder",
            title: "Engineering",
            parentId: "chromium-bar",
            index: 0
          }
        ]
      },
      inversePlan: {
        effects: [
          {
            id: "undo-step-1",
            type: "update-node",
            nodeId: "chromium-development",
            title: "Development"
          }
        ]
      },
      effects: [{ id: "step-1", state: "succeeded" }]
    });
  });

  it("protects Category Folder creation with a symbolic created-id inverse", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 3_000
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-create-folder" }
    });

    const outcome = await dispatcher.dispatch({
      type: "create-category-folder",
      title: "Design"
    });

    expect(outcome).toMatchObject({
      status: "completed",
      recovery: {
        recordId: "recovery-create-folder",
        directUndo: { type: "direct-undo", recoveryId: "recovery-create-folder" }
      }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "create", "getTree"]);
    expect(await onlyRecord(repository)).toMatchObject({
      operation: "create-category-folder",
      state: "completed",
      preOperationFacts: {
        parents: [{ id: "chromium-bar", childIds: ["chromium-development"] }]
      },
      expectedAfterState: {
        nodes: [
          {
            id: { type: "step-output", stepId: "step-1" },
            kind: "folder",
            title: "Design",
            parentId: "chromium-bar",
            index: 1
          }
        ]
      },
      inversePlan: {
        effects: [
          {
            id: "undo-step-1",
            type: "remove-node",
            nodeId: { type: "step-output", stepId: "step-1" }
          }
        ]
      },
      effects: [
        {
          id: "step-1",
          state: "succeeded",
          output: { nativeId: "native-1", parentId: "chromium-bar", index: 1 }
        }
      ]
    });
  });

  it("protects Category Folder sibling reorder with the original index inverse", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    if (!categoryHome) throw new Error("Chromium Category Home fixture is missing");
    categoryHome.children?.push({
      id: "chromium-design",
      parentId: categoryHome.id,
      index: categoryHome.children.length,
      title: "Design",
      children: []
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 4_000
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-reorder-folder" }
    });

    const outcome = await dispatcher.dispatch({
      type: "reorder-category-folder",
      sourceFolderId: "chromium-design",
      targetFolderId: "chromium-development",
      placement: "before"
    });

    expect(outcome).toMatchObject({
      status: "completed",
      recovery: { recordId: "recovery-reorder-folder" }
    });
    expect(await onlyRecord(repository)).toMatchObject({
      preOperationFacts: {
        parents: [
          {
            id: "chromium-bar",
            childIds: ["chromium-development", "chromium-design"]
          }
        ]
      },
      expectedAfterState: {
        parents: [
          {
            id: "chromium-bar",
            childIds: ["chromium-design", "chromium-development"]
          }
        ]
      },
      inversePlan: {
        effects: [
          {
            id: "undo-step-1",
            type: "move-node",
            nodeId: "chromium-design",
            parent: { type: "native-id", id: "chromium-bar" },
            index: 1
          }
        ]
      }
    });
  });

  it("protects bookmark sibling reorder with the original index inverse", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const categoryHome = fixture.tree[0]?.children?.find(
      (node) => node.id === fixture.categoryHomeId
    );
    const reference = categoryHome?.children?.[0]?.children?.[0];
    if (!reference) throw new Error("Chromium Reference fixture is missing");
    reference.children?.push({
      id: "chromium-second-bookmark",
      parentId: reference.id,
      index: reference.children.length,
      title: "ECMAScript",
      url: "https://tc39.es/ecma262/"
    });
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 5_000
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-reorder-bookmark" }
    });

    const outcome = await dispatcher.dispatch({
      type: "reorder-bookmark",
      sourceBookmarkId: "chromium-second-bookmark",
      targetBookmarkId: fixture.readableBookmarkId,
      placement: "before",
      scope: { type: "category-folder", folderId: "chromium-development" }
    });

    expect(outcome).toMatchObject({
      status: "completed",
      recovery: { recordId: "recovery-reorder-bookmark" }
    });
    expect(await onlyRecord(repository)).toMatchObject({
      preOperationFacts: {
        parents: [
          {
            id: "chromium-reference",
            childIds: [fixture.readableBookmarkId, "chromium-second-bookmark"]
          }
        ]
      },
      expectedAfterState: {
        parents: [
          {
            id: "chromium-reference",
            childIds: ["chromium-second-bookmark", fixture.readableBookmarkId]
          }
        ]
      },
      inversePlan: {
        effects: [
          {
            nodeId: "chromium-second-bookmark",
            parent: { type: "native-id", id: "chromium-reference" },
            index: 1
          }
        ]
      }
    });
  });

  it("protects saving into an existing Category Folder with a created bookmark inverse", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 6_000
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-save-bookmark" }
    });

    const outcome = await dispatcher.dispatch({
      type: "save-bookmark",
      title: "Vite",
      url: "https://vite.dev/guide/",
      destination: { type: "category-folder", folderId: "chromium-development" }
    });

    expect(outcome).toMatchObject({
      status: "completed",
      recovery: {
        recordId: "recovery-save-bookmark",
        directUndo: { type: "direct-undo", recoveryId: "recovery-save-bookmark" }
      }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "create", "getTree"]);
    expect(await onlyRecord(repository)).toMatchObject({
      operation: "save-bookmark",
      state: "completed",
      preOperationFacts: {
        parents: [{ id: "chromium-development", childIds: ["chromium-reference"] }]
      },
      expectedAfterState: {
        nodes: [
          {
            id: { type: "step-output", stepId: "step-1" },
            kind: "bookmark",
            title: "Vite",
            url: "https://vite.dev/guide/",
            parentId: "chromium-development",
            index: 1
          }
        ]
      },
      inversePlan: {
        effects: [
          {
            id: "undo-step-1",
            type: "remove-node",
            nodeId: { type: "step-output", stepId: "step-1" }
          }
        ]
      },
      effects: [{ id: "step-1", state: "succeeded", output: { nativeId: "native-1" } }]
    });
  });

  it("checkpoints both creates before exposing exact Undo for a new Uncategorized Folder", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 7_000
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-save-uncategorized" }
    });

    const outcome = await dispatcher.dispatch({
      type: "save-bookmark",
      title: "Vite",
      url: "https://vite.dev/guide/",
      destination: { type: "uncategorized" }
    });

    expect(outcome).toMatchObject({
      status: "completed",
      recovery: {
        recordId: "recovery-save-uncategorized",
        directUndo: { type: "direct-undo", recoveryId: "recovery-save-uncategorized" }
      }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual([
      "getTree",
      "create",
      "create",
      "getTree"
    ]);
    expect(await onlyRecord(repository)).toMatchObject({
      expectedAfterState: {
        nodes: [
          {
            id: { type: "step-output", stepId: "step-1" },
            kind: "folder",
            title: "\u672a\u5206\u7c7b",
            parentId: "chromium-bar"
          },
          {
            id: { type: "step-output", stepId: "step-2" },
            kind: "bookmark",
            parentId: { type: "step-output", stepId: "step-1" }
          }
        ],
        parents: [
          {
            id: "chromium-bar",
            childIds: [
              "chromium-development",
              { type: "step-output", stepId: "step-1" }
            ]
          },
          {
            id: { type: "step-output", stepId: "step-1" },
            childIds: [{ type: "step-output", stepId: "step-2" }]
          }
        ]
      },
      inversePlan: {
        effects: [
          {
            id: "undo-step-1",
            type: "remove-node",
            nodeId: { type: "step-output", stepId: "step-2" }
          },
          {
            id: "undo-step-2",
            type: "remove-node",
            nodeId: { type: "step-output", stepId: "step-1" }
          }
        ]
      },
      effects: [
        { id: "step-1", state: "succeeded", output: { nativeId: "native-1" } },
        { id: "step-2", state: "succeeded", output: { nativeId: "native-2" } }
      ]
    });
  });

  it("refreshes and exposes review when the folder success checkpoint fails", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const storedRepository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 8_000
    });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: {
        repository: failNextTransition(storedRepository, "effect-succeeded"),
        nextId: () => "recovery-save-stopped"
      }
    });

    const outcome = await dispatcher.dispatch({
      type: "save-bookmark",
      title: "Vite",
      url: "https://vite.dev/guide/",
      destination: { type: "uncategorized" }
    });

    expect(outcome).toMatchObject({
      status: "indeterminate",
      code: "recovery-checkpoint-unavailable",
      recovery: {
        recordId: "recovery-save-stopped",
        restorePreview: expect.any(Object)
      }
    });
    expect(outcome.recovery?.restorePreview?.items).toContainEqual(expect.objectContaining({
      itemId: "save-bookmark:uncategorized-folder",
      status: "unavailable",
      reason: "uncertain-effect",
      target: { node: null, parents: [] }
    }));
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "create", "getTree"]);
    expect(await onlyRecord(storedRepository)).toMatchObject({
      state: "indeterminate",
      protection: "protected",
      effects: [
        { id: "step-1", state: "attempting" },
        { id: "step-2", state: "pending" }
      ],
      review: { status: "active-preview" }
    });
  });

  it("stops indeterminate after a later pre-call checkpoint fails without starting that native effect", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const storedRepository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 8_500
    });
    let attemptingCount = 0;
    const repository: RecoveryRepository = {
      ...storedRepository,
      transition: async (command) => {
        if (command.type === "effect-attempting" && ++attemptingCount === 2) {
          return { status: "unavailable" };
        }
        return storedRepository.transition(command);
      }
    };
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "recovery-save-partial" }
    });

    const outcome = await dispatcher.dispatch({
      type: "save-bookmark",
      title: "Vite",
      url: "https://vite.dev/guide/",
      destination: { type: "uncategorized" }
    });

    expect(outcome).toMatchObject({
      status: "indeterminate",
      code: "recovery-checkpoint-unavailable",
      report: {
        operation: "save-bookmark",
        items: [{ status: "indeterminate", code: "native-outcome-unknown" }]
      },
      recovery: {
        recordId: "recovery-save-partial",
        restorePreview: expect.any(Object)
      }
    });
    expect(outcome.recovery?.directUndo).toBeUndefined();
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "create", "getTree"]);
    expect(await onlyRecord(storedRepository)).toMatchObject({
      state: "partial",
      protection: "protected",
      effects: [
        { id: "step-1", state: "succeeded" },
        { id: "step-2", state: "pending" }
      ],
      review: { status: "active-preview" }
    });
  });

  it("runs exact Direct Undo as a new protected FIFO operation", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 9_000
    });
    let id = 0;
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => `recovery-direct-${++id}` }
    });

    const moved = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: { type: "category-folder", folderId: "chromium-development" }
    });
    if (!moved.recovery?.directUndo) throw new Error("The completed move did not expose Direct Undo");

    const undone = await dispatcher.dispatch(moved.recovery.directUndo);

    expect(undone).toMatchObject({
      status: "completed",
      report: {
        operation: "direct-undo",
        items: [
          {
            status: "applied",
            code: "bookmark-moved",
            nativeId: fixture.readableBookmarkId
          }
        ]
      },
      recovery: { recordId: "recovery-direct-2" }
    });
    expect(undone.recovery?.directUndo).toBeUndefined();
    expect(adapter.calls.map((call) => call.operation)).toEqual([
      "getTree",
      "move",
      "getTree",
      "getTree",
      "move",
      "getTree"
    ]);
    if (!("snapshot" in undone)) throw new Error("Direct Undo did not return a fresh Snapshot");
    expect(
      projectCanonicalTree(undone.snapshot).node(fixture.readableBookmarkId)
    ).toMatchObject({ parentId: "chromium-reference", index: 0 });

    const records = await repository.list();
    if (records.status !== "available") throw new Error("Recovery records are unavailable");
    expect(records.value.find((record) => record.id === "recovery-direct-2")).toMatchObject({
      operation: "direct-undo",
      state: "completed",
      undoOf: "recovery-direct-1",
      effects: [{ id: "undo-step-1", state: "succeeded" }]
    });
  });

  it("rejects Direct Undo after exporting its evidence without touching native state", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 9_100
    });
    let id = 0;
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => `recovery-exported-direct-${++id}` }
    });
    const moved = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: { type: "category-folder", folderId: "chromium-development" }
    });
    const recovery = moved.recovery;
    if (!recovery?.directUndo || recovery.revision === undefined) {
      throw new Error("The completed move did not expose versioned Direct Undo");
    }
    const prepared = await dispatcher.prepareRecoveryExport({
      recordId: recovery.recordId,
      expectedRevision: recovery.revision
    });
    if (prepared.status !== "prepared") throw new Error(prepared.status);
    await expect(dispatcher.confirmRecoveryExportRelease({
      recordId: prepared.recordId,
      expectedRevision: prepared.sourceRevision
    })).resolves.toMatchObject({ status: "released" });
    const nativeCallsBeforeUndo = adapter.calls.length;

    await expect(dispatcher.dispatch(recovery.directUndo)).resolves.toMatchObject({
      status: "rejected",
      code: "direct-undo-unavailable",
      report: {
        operation: "direct-undo",
        items: [{ status: "rejected", code: "direct-undo-unavailable" }]
      }
    });
    expect(adapter.calls).toHaveLength(nativeCallsBeforeUndo);
  });

  it("records the removed Category Folder's empty children in fresh Direct Undo evidence", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 9_500
    });
    let id = 0;
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => `recovery-folder-undo-${++id}` }
    });

    const created = await dispatcher.dispatch({
      type: "create-category-folder",
      title: "Design"
    });
    if (!created.recovery?.directUndo) throw new Error("Folder creation did not expose Direct Undo");

    const undone = await dispatcher.dispatch(created.recovery.directUndo);

    expect(undone).toMatchObject({
      status: "completed",
      recovery: { recordId: "recovery-folder-undo-2" }
    });
    const records = await repository.list();
    if (records.status !== "available") throw new Error("Recovery records are unavailable");
    expect(records.value.find((record) => record.id === "recovery-folder-undo-2")).toMatchObject({
      operation: "direct-undo",
      undoOf: "recovery-folder-undo-1",
      preOperationFacts: {
        nodes: [{ id: "native-1", kind: "folder", title: "Design" }],
        parents: [
          { id: "chromium-bar", childIds: ["chromium-development", "native-1"] },
          { id: "native-1", childIds: [] }
        ]
      },
      expectedAfterState: {
        nodes: [],
        parents: [{ id: "chromium-bar", childIds: ["chromium-development"] }]
      }
    });
  });

  it("rejects drifted Direct Undo and activates its conflict-aware Restore Preview", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 10_000
    });
    let id = 0;
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => `recovery-drift-${++id}` }
    });

    const moved = await dispatcher.dispatch({
      type: "move-bookmark",
      bookmarkId: fixture.readableBookmarkId,
      destination: { type: "category-folder", folderId: "chromium-development" }
    });
    if (!moved.recovery?.directUndo) throw new Error("The completed move did not expose Direct Undo");
    await adapter.update(fixture.readableBookmarkId, { title: "Changed outside TabFolio" });
    const callsBeforeUndo = adapter.calls.length;

    const outcome = await dispatcher.dispatch(moved.recovery.directUndo);

    expect(outcome).toMatchObject({
      status: "rejected",
      code: "direct-undo-drifted",
      report: {
        operation: "direct-undo",
        items: [{ status: "rejected", code: "direct-undo-drifted" }]
      },
      recovery: {
        recordId: "recovery-drift-1",
        revision: 5,
        restorePreview: {
          items: [{
            itemId: "move-bookmark:0",
            status: "conflict",
            reason: "current-state-drifted"
          }]
        }
      }
    });
    expect(adapter.calls.slice(callsBeforeUndo).map((call) => call.operation)).toEqual(["getTree"]);
    const records = await repository.list();
    expect(records).toMatchObject({
      status: "available",
      value: [{ id: "recovery-drift-1" }]
    });
    expect(records).toMatchObject({
      status: "available",
      value: [{
        id: "recovery-drift-1",
        protection: "protected",
        review: {
          status: "active-preview",
          preview: {
            items: [{
              itemId: "move-bookmark:0",
              status: "conflict",
              reason: "current-state-drifted"
            }]
          }
        }
      }]
    });
  });

  it("undoes a compound Uncategorized save by removing the bookmark before its folder", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 11_000
    });
    let id = 0;
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => `recovery-compound-${++id}` }
    });

    const saved = await dispatcher.dispatch({
      type: "save-bookmark",
      title: "Vite",
      url: "https://vite.dev/guide/",
      destination: { type: "uncategorized" }
    });
    if (!saved.recovery?.directUndo) throw new Error("The completed save did not expose Direct Undo");

    const undone = await dispatcher.dispatch(saved.recovery.directUndo);

    expect(undone).toMatchObject({
      status: "completed",
      report: {
        operation: "direct-undo",
        items: [
          { status: "applied", code: "bookmark-deleted", nativeId: "native-2" },
          { status: "applied", code: "category-folder-deleted", nativeId: "native-1" }
        ]
      },
      recovery: { recordId: "recovery-compound-2" }
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual([
      "getTree",
      "create",
      "create",
      "getTree",
      "getTree",
      "remove",
      "remove",
      "getTree"
    ]);
    if (!("snapshot" in undone)) throw new Error("Direct Undo did not return a fresh Snapshot");
    const canonical = projectCanonicalTree(undone.snapshot);
    expect(canonical.node("native-1")).toBeUndefined();
    expect(canonical.node("native-2")).toBeUndefined();
    const records = await repository.list();
    if (records.status !== "available") throw new Error("Recovery records are unavailable");
    const undoRecord = records.value.find((record) => record.id === "recovery-compound-2");
    expect(undoRecord).toMatchObject({
      operation: "direct-undo",
      state: "completed",
      undoOf: "recovery-compound-1",
      preOperationFacts: {
        nodes: [
          { id: "native-2", kind: "bookmark", parentId: "native-1" },
          { id: "native-1", kind: "folder", parentId: "chromium-bar" }
        ]
      },
      expectedAfterState: {
        nodes: [],
        parents: [{ id: "chromium-bar", childIds: ["chromium-development"] }]
      },
      effects: [
        { id: "undo-step-1", state: "succeeded" },
        { id: "undo-step-2", state: "succeeded" }
      ]
    });
    expect(JSON.stringify(undoRecord)).not.toContain("step-output");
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

function failTransition(
  repository: RecoveryRepository,
  transitionType: Parameters<RecoveryRepository["transition"]>[0]["type"]
): RecoveryRepository {
  return {
    ...repository,
    transition: async (command) => command.type === transitionType
      ? { status: "unavailable" }
      : repository.transition(command)
  };
}

function failNextTransition(
  repository: RecoveryRepository,
  transitionType: Parameters<RecoveryRepository["transition"]>[0]["type"]
): RecoveryRepository {
  let failed = false;
  return {
    ...repository,
    transition: async (command) => {
      if (!failed && command.type === transitionType) {
        failed = true;
        return { status: "unavailable" };
      }
      return repository.transition(command);
    }
  };
}
