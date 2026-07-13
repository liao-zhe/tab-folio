import type { NativeBookmarkWriteApi } from "../bookmarks/nativeBookmarkAdapter";
import type { BookmarkNode } from "../shared/types";
import type {
  RecoveryEffectFailure,
  RecoveryJsonValue,
  RecoveryRecord,
  RecoveryRepository
} from "../recovery/recoveryRepository";
import {
  RecoveryAfterEffectCheckpointError,
  RecoveryBeforeEffectCheckpointError
} from "../recovery/recoveryCheckpointErrors";

export type ProtectedNativeEffect = Readonly<{
  id: string;
  kind: "create" | "update" | "move" | "remove";
}>;

export function createProtectedNativeBookmarkAdapter(input: {
  native: NativeBookmarkWriteApi;
  repository: RecoveryRepository;
  record: RecoveryRecord;
  effects: readonly ProtectedNativeEffect[];
}): Readonly<{
  adapter: NativeBookmarkWriteApi;
  record(): RecoveryRecord;
  skip(kind: ProtectedNativeEffect["kind"], failure: RecoveryEffectFailure): Promise<void>;
}> {
  let record = input.record;
  let nextEffectIndex = 0;

  async function beginEffect(kind: ProtectedNativeEffect["kind"]): Promise<ProtectedNativeEffect> {
    const effect = input.effects[nextEffectIndex];
    if (!effect || effect.kind !== kind) {
      throw new RecoveryBeforeEffectCheckpointError(record.id, "native effect does not match the persisted Plan");
    }

    const attempting = await input.repository.transition({
      type: "effect-attempting",
      recordId: record.id,
      expectedRevision: record.revision,
      effectId: effect.id
    });
    if (attempting.status !== "available") {
      throw new RecoveryBeforeEffectCheckpointError(record.id, attempting.status);
    }
    record = attempting.value;
    return effect;
  }

  async function failEffect(
    effect: ProtectedNativeEffect,
    failure: RecoveryEffectFailure
  ): Promise<void> {
    const failed = await input.repository.transition({
      type: "effect-failed",
      recordId: record.id,
      expectedRevision: record.revision,
      effectId: effect.id,
      failure
    });
    if (failed.status !== "available") {
      throw new RecoveryAfterEffectCheckpointError(record.id, failed.status);
    }
    record = failed.value;
    nextEffectIndex += 1;
  }

  async function execute<T>(
    kind: ProtectedNativeEffect["kind"],
    invoke: () => Promise<T>,
    output: (value: T) => RecoveryJsonValue
  ): Promise<T> {
    const effect = await beginEffect(kind);

    let value: T;
    try {
      value = await invoke();
    } catch (error) {
      await failEffect(effect, {
        code: nativeFailureCode(kind),
        diagnostic: formatError(error)
      });
      throw error;
    }

    const succeeded = await input.repository.transition({
      type: "effect-succeeded",
      recordId: record.id,
      expectedRevision: record.revision,
      effectId: effect.id,
      output: output(value)
    });
    if (succeeded.status !== "available") {
      throw new RecoveryAfterEffectCheckpointError(record.id, succeeded.status);
    }
    record = succeeded.value;
    nextEffectIndex += 1;
    return value;
  }

  return {
    adapter: {
      getTree: () => input.native.getTree(),
      create: (createInput) => execute(
        "create",
        () => input.native.create(createInput),
        nativeNodeOutput
      ),
      update: (id, changes) => execute(
        "update",
        () => input.native.update(id, changes),
        nativeNodeOutput
      ),
      move: (id, destination) => execute(
        "move",
        () => input.native.move(id, destination),
        nativeNodeOutput
      ),
      remove: (id) => execute(
        "remove",
        () => input.native.remove(id),
        () => ({ nativeId: id })
      )
    },
    record: () => record,
    skip: async (kind, failure) => {
      const effect = await beginEffect(kind);
      await failEffect(effect, failure);
    }
  };
}

function nativeNodeOutput(node: BookmarkNode): RecoveryJsonValue {
  return {
    nativeId: node.id,
    ...(node.parentId === undefined ? {} : { parentId: node.parentId }),
    ...(node.index === undefined ? {} : { index: node.index }),
    title: node.title,
    ...(node.url === undefined ? {} : { url: node.url })
  };
}

function nativeFailureCode(kind: ProtectedNativeEffect["kind"]): string {
  if (kind === "create") return "native-create-failed";
  if (kind === "update") return "native-update-failed";
  if (kind === "move") return "native-move-failed";
  return "native-remove-failed";
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
