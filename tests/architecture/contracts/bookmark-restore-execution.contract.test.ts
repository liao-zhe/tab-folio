import { describe, expect, it } from "vitest";
import {
  executeBookmarkRestoreApplication
} from "../../../src/background/bookmarkOperationExecution";
import type {
  NativeBookmarkCreateInput,
  NativeBookmarkMoveDestination,
  NativeBookmarkWriteApi
} from "../../../src/bookmarks/nativeBookmarkAdapter";
import type { RestoreApplicationPlan } from "../../../src/bookmarks/bookmarkRestorePreview";
import {
  RecoveryAfterEffectCheckpointError,
  RecoveryBeforeEffectCheckpointError
} from "../../../src/recovery/recoveryCheckpointErrors";
import type { BookmarkNode } from "../../../src/shared/types";

describe("Bookmark Restore Apply execution", () => {
  it("executes the ordered effects once and binds recreated native ids", async () => {
    const native = new RecordingNativeBookmarkWriteApi([
      node("recreated-folder", "Recovered"),
      node("recreated-bookmark", "Recovered link", "https://recovered.example/")
    ]);
    const plan = applicationPlan([
      {
        id: "create-folder",
        itemId: "folder-item",
        type: "create-node",
        kind: "folder",
        title: "Recovered",
        parent: { type: "native-id", id: "root" },
        index: 2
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
      },
      {
        id: "update-bookmark",
        itemId: "bookmark-item",
        type: "update-node",
        node: { type: "restore-effect-output", effectId: "create-bookmark" },
        title: "Original title",
        url: "https://original.example/"
      },
      {
        id: "move-bookmark",
        itemId: "bookmark-item",
        type: "move-node",
        node: { type: "restore-effect-output", effectId: "create-bookmark" },
        parent: { type: "native-id", id: "archive" },
        index: 4
      },
      {
        id: "remove-folder",
        itemId: "folder-item",
        type: "remove-node",
        node: { type: "restore-effect-output", effectId: "create-folder" }
      }
    ]);

    await expect(executeBookmarkRestoreApplication(native, plan)).resolves.toEqual({
      status: "completed",
      operation: "restore-apply",
      sourceRecoveryId: "source-recovery",
      sourceRevision: 7,
      previewToken: "preview-token",
      effects: [
        { effectId: "create-folder", itemId: "folder-item", status: "applied" },
        { effectId: "create-bookmark", itemId: "bookmark-item", status: "applied" },
        { effectId: "update-bookmark", itemId: "bookmark-item", status: "applied" },
        { effectId: "move-bookmark", itemId: "bookmark-item", status: "applied" },
        { effectId: "remove-folder", itemId: "folder-item", status: "applied" }
      ],
      outputBindings: [
        { effectId: "create-folder", nativeId: "recreated-folder" },
        { effectId: "create-bookmark", nativeId: "recreated-bookmark" }
      ]
    });
    expect(native.calls).toEqual([
      {
        operation: "create",
        input: { parentId: "root", title: "Recovered", index: 2 }
      },
      {
        operation: "create",
        input: {
          parentId: "recreated-folder",
          title: "Recovered link",
          url: "https://recovered.example/",
          index: 0
        }
      },
      {
        operation: "update",
        id: "recreated-bookmark",
        changes: { title: "Original title", url: "https://original.example/" }
      },
      {
        operation: "move",
        id: "recreated-bookmark",
        destination: { parentId: "archive", index: 4 }
      },
      { operation: "remove", id: "recreated-folder" }
    ]);
  });

  it("fails an unresolved output reference without guessing by title", async () => {
    const native = new RecordingNativeBookmarkWriteApi();
    const plan = applicationPlan([
      {
        id: "update-missing-output",
        itemId: "bookmark-item",
        type: "update-node",
        node: { type: "restore-effect-output", effectId: "later-create" },
        title: "Do not search for this title"
      },
      {
        id: "later-create",
        itemId: "bookmark-item",
        type: "create-node",
        kind: "bookmark",
        title: "Do not search for this title",
        url: "https://example.test/",
        parent: { type: "native-id", id: "root" }
      }
    ]);

    const result = await executeBookmarkRestoreApplication(native, plan);

    expect(result).toMatchObject({
      status: "partial",
      effects: [
        {
          effectId: "update-missing-output",
          status: "failed",
          error: "Restore effect output is unavailable: later-create"
        },
        {
          effectId: "later-create",
          status: "not-attempted",
          code: "application-stopped"
        }
      ],
      outputBindings: []
    });
    expect(native.calls).toEqual([]);
  });

  it("stops all later effects after an ordinary native failure", async () => {
    const native = new RecordingNativeBookmarkWriteApi([
      node("new-folder", "Recovered")
    ]);
    native.failNext("move", new Error("destination disappeared"));
    const plan = applicationPlan([
      {
        id: "create-folder",
        itemId: "folder-item",
        type: "create-node",
        kind: "folder",
        title: "Recovered",
        parent: { type: "native-id", id: "root" }
      },
      {
        id: "move-node",
        itemId: "bookmark-item",
        type: "move-node",
        node: { type: "native-id", id: "bookmark" },
        parent: { type: "restore-effect-output", effectId: "create-folder" }
      },
      {
        id: "remove-node",
        itemId: "other-item",
        type: "remove-node",
        node: { type: "native-id", id: "obsolete" }
      }
    ]);

    await expect(executeBookmarkRestoreApplication(native, plan)).resolves.toMatchObject({
      status: "partial",
      effects: [
        { effectId: "create-folder", status: "applied" },
        { effectId: "move-node", status: "failed", error: "destination disappeared" },
        { effectId: "remove-node", status: "not-attempted", code: "application-stopped" }
      ],
      outputBindings: [{ effectId: "create-folder", nativeId: "new-folder" }]
    });
    expect(native.calls.map((call) => call.operation)).toEqual(["create", "move"]);
  });

  it.each([
    new RecoveryBeforeEffectCheckpointError("restore-recovery", "before unavailable"),
    new RecoveryAfterEffectCheckpointError("restore-recovery", "after unavailable")
  ])("propagates checkpoint barriers and never starts a later effect: %s", async (barrier) => {
    const native = new RecordingNativeBookmarkWriteApi();
    native.failNext("update", barrier);
    const plan = applicationPlan([
      {
        id: "update-node",
        itemId: "bookmark-item",
        type: "update-node",
        node: { type: "native-id", id: "bookmark" },
        title: "Recovered title"
      },
      {
        id: "remove-node",
        itemId: "bookmark-item",
        type: "remove-node",
        node: { type: "native-id", id: "obsolete" }
      }
    ]);

    await expect(executeBookmarkRestoreApplication(native, plan)).rejects.toBe(barrier);
    expect(native.calls.map((call) => call.operation)).toEqual(["update"]);
  });
});

type RecordingCall =
  | Readonly<{ operation: "getTree" }>
  | Readonly<{ operation: "create"; input: NativeBookmarkCreateInput }>
  | Readonly<{ operation: "update"; id: string; changes: { title?: string; url?: string } }>
  | Readonly<{ operation: "move"; id: string; destination: NativeBookmarkMoveDestination }>
  | Readonly<{ operation: "remove"; id: string }>;

class RecordingNativeBookmarkWriteApi implements NativeBookmarkWriteApi {
  readonly calls: RecordingCall[] = [];
  private readonly createOutputs: BookmarkNode[];
  private readonly failures = new Map<RecordingCall["operation"], Error[]>();

  constructor(createOutputs: BookmarkNode[] = []) {
    this.createOutputs = [...createOutputs];
  }

  failNext(operation: RecordingCall["operation"], error: Error): void {
    const failures = this.failures.get(operation) ?? [];
    failures.push(error);
    this.failures.set(operation, failures);
  }

  async getTree(): Promise<BookmarkNode[]> {
    this.record({ operation: "getTree" });
    return [];
  }

  async create(input: NativeBookmarkCreateInput): Promise<BookmarkNode> {
    this.record({ operation: "create", input });
    const output = this.createOutputs.shift();
    if (!output) throw new Error("No configured create output");
    return output;
  }

  async update(id: string, changes: { title?: string; url?: string }): Promise<BookmarkNode> {
    this.record({ operation: "update", id, changes });
    return node(id, changes.title ?? "Updated", changes.url);
  }

  async move(id: string, destination: NativeBookmarkMoveDestination): Promise<BookmarkNode> {
    this.record({ operation: "move", id, destination });
    return node(id, "Moved");
  }

  async remove(id: string): Promise<void> {
    this.record({ operation: "remove", id });
  }

  private record(call: RecordingCall): void {
    this.calls.push(structuredClone(call));
    const failures = this.failures.get(call.operation);
    const failure = failures?.shift();
    if (failure) throw failure;
  }
}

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

function node(id: string, title: string, url?: string): BookmarkNode {
  return {
    id,
    title,
    ...(url === undefined ? {} : { url })
  };
}
