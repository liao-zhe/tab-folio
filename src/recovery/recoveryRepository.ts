export const RECOVERY_RECORD_SCHEMA_VERSION = 1 as const;
export const RECOVERY_RETENTION_MAX_RECORDS = 30;
export const RECOVERY_RETENTION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1_000;
export const RECOVERY_RETENTION_MAX_BYTES = 50 * 1024 * 1024;

export type RecoveryJsonValue =
  | null
  | boolean
  | number
  | string
  | readonly RecoveryJsonValue[]
  | Readonly<{ [key: string]: RecoveryJsonValue }>;

export type RecoveryEffectState = "pending" | "attempting" | "succeeded" | "failed";

export type RecoveryRecordState =
  | "active"
  | "completed"
  | "failed"
  | "partial"
  | "indeterminate"
  | "interrupted-before-effects"
  | "interrupted-with-effects"
  | "active-preview"
  | "resolved";

export type RecoveryEffectFailure = Readonly<{
  code: string;
  diagnostic?: string;
}>;

export type RecoveryEffectCheckpoint = Readonly<{
  id: string;
  state: RecoveryEffectState;
  output?: RecoveryJsonValue;
  failure?: RecoveryEffectFailure;
}>;

export type RecoveryReview =
  | Readonly<{
      status: "active-preview";
      preview: RecoveryJsonValue;
      basedOnRevision: number;
    }>
  | Readonly<{
      status: "resolved";
      resolution: RecoveryJsonValue;
    }>;

export type RecoveryEvidenceDisposition = Readonly<{
  status: "exported";
  exportedRevision: number;
}>;

export type RecoveryRecordDraft = Readonly<{
  id: string;
  operation: string;
  preOperationFacts: RecoveryJsonValue;
  plan: RecoveryJsonValue;
  expectedAfterState: RecoveryJsonValue;
  inversePlan?: RecoveryJsonValue;
  effectIds: readonly string[];
  undoOf?: string;
  userPinned?: boolean;
}>;

export type RecoveryRecord = Readonly<{
  schemaVersion: typeof RECOVERY_RECORD_SCHEMA_VERSION;
  id: string;
  revision: number;
  createdAt: number;
  updatedAt: number;
  operation: string;
  state: RecoveryRecordState;
  protection: "protected" | "evictable";
  userPinned: boolean;
  preOperationFacts: RecoveryJsonValue;
  plan: RecoveryJsonValue;
  expectedAfterState: RecoveryJsonValue;
  inversePlan?: RecoveryJsonValue;
  undoOf?: string;
  effects: readonly RecoveryEffectCheckpoint[];
  outcome?: RecoveryJsonValue;
  review?: RecoveryReview;
  evidenceDisposition?: RecoveryEvidenceDisposition;
}>;

export type RawRecoveryRecordTransaction = Readonly<{
  list(): Promise<readonly unknown[]>;
  get(id: string): Promise<unknown | undefined>;
  put(id: string, value: unknown): Promise<void>;
  delete(id: string): Promise<void>;
}>;

export type RawRecoveryRecordStore = Readonly<{
  transaction<T>(
    mode: "readonly" | "readwrite",
    work: (transaction: RawRecoveryRecordTransaction) => Promise<T>
  ): Promise<T>;
}>;

export type RecoveryAvailable<T> = Readonly<{ status: "available"; value: T }>;
export type RecoveryUnavailable = Readonly<{ status: "unavailable" }>;
export type RecoveryCorrupt = Readonly<{ status: "corrupt"; recordId?: string }>;
export type RecoveryIncompatible = Readonly<{
  status: "incompatible";
  schemaVersion: number;
  recordId?: string;
}>;
export type RecoveryMissing = Readonly<{ status: "missing"; recordId: string }>;

export type RecoveryReadResult =
  | RecoveryAvailable<RecoveryRecord>
  | RecoveryMissing
  | RecoveryUnavailable
  | RecoveryCorrupt
  | RecoveryIncompatible;

export type RecoveryBeginResult =
  | RecoveryAvailable<RecoveryRecord>
  | Readonly<{ status: "duplicate-id"; recordId: string }>
  | Readonly<{ status: "duplicate-undo"; undoOf: string; recordId: string }>
  | Readonly<{ status: "capacity-blocked" }>
  | RecoveryUnavailable
  | RecoveryCorrupt
  | RecoveryIncompatible;

export type RecoveryListResult =
  | RecoveryAvailable<readonly RecoveryRecord[]>
  | RecoveryUnavailable
  | RecoveryCorrupt
  | RecoveryIncompatible;

export type RecoverySettleState =
  | "completed"
  | "failed"
  | "partial"
  | "indeterminate"
  | "active-preview"
  | "resolved";

type RecoveryTransitionIdentity = Readonly<{
  recordId: string;
  expectedRevision: number;
}>;

export type RecoveryExportPrepareCommand = RecoveryTransitionIdentity;
export type RecoveryExportReleaseCommand = RecoveryTransitionIdentity;

export type RecoveryExportPrepareResult =
  | Readonly<{
      status: "prepared";
      recordId: string;
      sourceRevision: number;
      bytes: string;
    }>
  | Readonly<{ status: "active-operation"; recordId: string }>
  | RecoveryMissing
  | RecoveryRevisionConflict
  | RecoveryUnavailable
  | RecoveryCorrupt
  | RecoveryIncompatible;

export type RecoveryExportReleaseResult =
  | Readonly<{
      status: "released";
      recordId: string;
      exportedRevision: number;
      releasedRevision: number;
    }>
  | Readonly<{ status: "active-operation"; recordId: string }>
  | RecoveryMissing
  | RecoveryRevisionConflict
  | RecoveryUnavailable
  | RecoveryCorrupt
  | RecoveryIncompatible;

export type RecoveryTransitionCommand =
  | RecoveryTransitionIdentity & Readonly<{
      type: "effect-attempting";
      effectId: string;
    }>
  | RecoveryTransitionIdentity & Readonly<{
      type: "effect-succeeded";
      effectId: string;
      output?: RecoveryJsonValue;
    }>
  | RecoveryTransitionIdentity & Readonly<{
      type: "effect-failed";
      effectId: string;
      failure: RecoveryEffectFailure;
    }>
  | RecoveryTransitionIdentity & Readonly<{
      type: "settle";
      state: RecoverySettleState;
      outcome?: RecoveryJsonValue;
    }>
  | RecoveryTransitionIdentity & Readonly<{
      type: "settle-with-preview";
      state: Exclude<RecoverySettleState, "active-preview" | "resolved">;
      preview: RecoveryJsonValue;
      outcome?: RecoveryJsonValue;
    }>
  | RecoveryTransitionIdentity & Readonly<{
      type: "set-user-pinned";
      userPinned: boolean;
    }>
  | RecoveryTransitionIdentity & Readonly<{
      type: "activate-preview";
      preview: RecoveryJsonValue;
    }>
  | RecoveryTransitionIdentity & Readonly<{
      type: "revise-preview";
      preview: RecoveryJsonValue;
    }>
  | RecoveryTransitionIdentity & Readonly<{
      type: "resolve-preview";
      resolution: RecoveryJsonValue;
    }>;

export type RecoveryRevisionConflict = Readonly<{
  status: "revision-conflict";
  recordId: string;
  actualRevision: number;
}>;

export type RecoveryRemoveCommand = RecoveryTransitionIdentity;

export type RecoveryRemoveResult =
  | Readonly<{ status: "removed"; recordId: string }>
  | Readonly<{ status: "active-operation"; recordId: string }>
  | RecoveryMissing
  | RecoveryRevisionConflict
  | RecoveryUnavailable
  | RecoveryCorrupt
  | RecoveryIncompatible;

export type RecoveryInvalidTransition = Readonly<{
  status: "invalid-transition";
  recordId: string;
  effectId?: string;
}>;

export type RecoveryTransitionResult =
  | RecoveryAvailable<RecoveryRecord>
  | RecoveryMissing
  | RecoveryRevisionConflict
  | RecoveryInvalidTransition
  | Readonly<{ status: "capacity-blocked" }>
  | RecoveryUnavailable
  | RecoveryCorrupt
  | RecoveryIncompatible;

export type RecoveryStartupClassification = Readonly<{
  interruptedBeforeEffects: readonly string[];
  interruptedWithEffects: readonly string[];
}>;

export type RecoveryInitializeResult =
  | RecoveryAvailable<RecoveryStartupClassification>
  | RecoveryUnavailable
  | RecoveryCorrupt
  | RecoveryIncompatible;

export type RecoveryRepository = Readonly<{
  initialize(): Promise<RecoveryInitializeResult>;
  begin(draft: RecoveryRecordDraft): Promise<RecoveryBeginResult>;
  read(id: string): Promise<RecoveryReadResult>;
  prepareExport(command: RecoveryExportPrepareCommand): Promise<RecoveryExportPrepareResult>;
  confirmExportRelease(command: RecoveryExportReleaseCommand): Promise<RecoveryExportReleaseResult>;
  remove(command: RecoveryRemoveCommand): Promise<RecoveryRemoveResult>;
  list(): Promise<RecoveryListResult>;
  transition(command: RecoveryTransitionCommand): Promise<RecoveryTransitionResult>;
}>;

type RecoveryRepositoryDependencies = Readonly<{
  store: RawRecoveryRecordStore;
  now?: () => number;
  measureBytes?: (value: unknown) => number;
}>;

type DecodeResult =
  | RecoveryAvailable<RecoveryRecord>
  | RecoveryCorrupt
  | RecoveryIncompatible;

class RecoveryTransactionAbort extends Error {
  constructor(readonly result: RecoveryCorrupt | RecoveryIncompatible) {
    super("Recovery transaction aborted");
  }
}

export function createRecoveryRepository({
  store,
  now = Date.now,
  measureBytes = measureJsonBytes
}: RecoveryRepositoryDependencies): RecoveryRepository {
  return {
    async initialize() {
      try {
        return await store.transaction("readwrite", async (transaction) => {
          const records: RecoveryRecord[] = [];
          for (const raw of await transaction.list()) {
            const decoded = decodeRecoveryRecord(raw, rawRecordId(raw));
            if (decoded.status !== "available") return decoded;
            records.push(decoded.value);
          }
          const active = records
            .filter((record) => record.state === "active")
            .sort(compareOldestFirst);
          const interruptedBeforeEffects: string[] = [];
          const interruptedWithEffects: string[] = [];
          const timestamp = active.length > 0 ? now() : undefined;

          for (const record of active) {
            const beforeEffects = record.effects.every((effect) => effect.state === "pending");
            const state: RecoveryRecordState = beforeEffects
              ? "interrupted-before-effects"
              : "interrupted-with-effects";
            const updated: RecoveryRecord = {
              ...record,
              revision: record.revision + 1,
              updatedAt: Math.max(timestamp ?? record.updatedAt, record.updatedAt),
              state,
              protection: protectionFor(
                state,
                record.userPinned,
                record.review,
                record.evidenceDisposition
              )
            };
            await transaction.put(updated.id, updated);
            const persisted = await transaction.get(updated.id);
            const readback = decodeRecoveryRecord(persisted, updated.id);
            if (readback.status !== "available") throw new RecoveryTransactionAbort(readback);
            (beforeEffects ? interruptedBeforeEffects : interruptedWithEffects).push(updated.id);
          }

          return {
            status: "available",
            value: { interruptedBeforeEffects, interruptedWithEffects }
          };
        });
      } catch (error) {
        if (error instanceof RecoveryTransactionAbort) return error.result;
        return { status: "unavailable" };
      }
    },

    async begin(draft) {
      try {
        return await store.transaction("readwrite", async (transaction) => {
          const existing: RecoveryRecord[] = [];
          for (const raw of await transaction.list()) {
            const decoded = decodeRecoveryRecord(raw, rawRecordId(raw));
            if (decoded.status !== "available") return decoded;
            existing.push(decoded.value);
          }
          if (existing.some((candidate) => candidate.id === draft.id)) {
            return { status: "duplicate-id", recordId: draft.id };
          }
          if (draft.undoOf !== undefined) {
            const priorUndo = existing.find((candidate) => candidate.undoOf === draft.undoOf);
            if (priorUndo) {
              return {
                status: "duplicate-undo",
                undoOf: draft.undoOf,
                recordId: priorUndo.id
              };
            }
          }
          const timestamp = now();
          const record: RecoveryRecord = {
            schemaVersion: RECOVERY_RECORD_SCHEMA_VERSION,
            id: draft.id,
            revision: 1,
            createdAt: timestamp,
            updatedAt: timestamp,
            operation: draft.operation,
            state: "active",
            protection: "protected",
            userPinned: draft.userPinned ?? false,
            preOperationFacts: clone(draft.preOperationFacts),
            plan: clone(draft.plan),
            expectedAfterState: clone(draft.expectedAfterState),
            ...(draft.inversePlan === undefined ? {} : { inversePlan: clone(draft.inversePlan) }),
            ...(draft.undoOf === undefined ? {} : { undoOf: draft.undoOf }),
            effects: draft.effectIds.map((id) => ({ id, state: "pending" }))
          };
          const evictedIds = retentionEvictions(
            [...existing, record],
            timestamp,
            record.id,
            measureBytes
          );
          if (!evictedIds) return { status: "capacity-blocked" };
          for (const id of evictedIds) await transaction.delete(id);
          await transaction.put(record.id, record);
          const persisted = await transaction.get(record.id);
          const decoded = decodeRecoveryRecord(persisted, record.id);
          if (decoded.status !== "available") throw new RecoveryTransactionAbort(decoded);
          return decoded;
        });
      } catch (error) {
        if (error instanceof RecoveryTransactionAbort) return error.result;
        return { status: "unavailable" };
      }
    },

    async read(id) {
      try {
        return await store.transaction("readonly", async (transaction) => {
          const raw = await transaction.get(id);
          if (raw === undefined) return { status: "missing", recordId: id };
          return decodeRecoveryRecord(raw, id);
        });
      } catch {
        return { status: "unavailable" };
      }
    },

    async prepareExport(command) {
      try {
        return await store.transaction("readonly", async (transaction) => {
          const raw = await transaction.get(command.recordId);
          if (raw === undefined) {
            return { status: "missing", recordId: command.recordId };
          }
          const decoded = decodeRecoveryRecord(raw, command.recordId);
          if (decoded.status !== "available") return decoded;
          if (decoded.value.revision !== command.expectedRevision) {
            return {
              status: "revision-conflict",
              recordId: command.recordId,
              actualRevision: decoded.value.revision
            };
          }
          if (decoded.value.state === "active") {
            return { status: "active-operation", recordId: command.recordId };
          }

          const bytes = JSON.stringify(decoded.value, null, 2);
          if (bytes === undefined) throw new Error("Recovery Record export serialization failed");
          return {
            status: "prepared",
            recordId: decoded.value.id,
            sourceRevision: decoded.value.revision,
            bytes
          };
        });
      } catch {
        return { status: "unavailable" };
      }
    },

    async confirmExportRelease(command) {
      try {
        return await store.transaction("readwrite", async (transaction) => {
          const raw = await transaction.get(command.recordId);
          if (raw === undefined) {
            return { status: "missing", recordId: command.recordId };
          }
          const decoded = decodeRecoveryRecord(raw, command.recordId);
          if (decoded.status !== "available") return decoded;
          if (decoded.value.revision !== command.expectedRevision) {
            return {
              status: "revision-conflict",
              recordId: command.recordId,
              actualRevision: decoded.value.revision
            };
          }
          if (decoded.value.state === "active") {
            return { status: "active-operation", recordId: command.recordId };
          }

          const evidenceDisposition: RecoveryEvidenceDisposition = {
            status: "exported",
            exportedRevision: decoded.value.revision
          };
          const released: RecoveryRecord = {
            ...decoded.value,
            revision: decoded.value.revision + 1,
            updatedAt: Math.max(now(), decoded.value.updatedAt),
            protection: protectionFor(
              decoded.value.state,
              false,
              decoded.value.review,
              evidenceDisposition
            ),
            userPinned: false,
            evidenceDisposition
          };
          await transaction.put(released.id, released);
          const persisted = await transaction.get(released.id);
          const readback = decodeRecoveryRecord(persisted, released.id);
          if (readback.status !== "available") throw new RecoveryTransactionAbort(readback);
          return {
            status: "released",
            recordId: decoded.value.id,
            exportedRevision: decoded.value.revision,
            releasedRevision: readback.value.revision
          };
        });
      } catch (error) {
        if (error instanceof RecoveryTransactionAbort) return error.result;
        return { status: "unavailable" };
      }
    },

    async remove(command) {
      try {
        return await store.transaction("readwrite", async (transaction) => {
          const raw = await transaction.get(command.recordId);
          if (raw === undefined) {
            return { status: "missing", recordId: command.recordId };
          }
          const decoded = decodeRecoveryRecord(raw, command.recordId);
          if (decoded.status !== "available") return decoded;
          if (decoded.value.revision !== command.expectedRevision) {
            return {
              status: "revision-conflict",
              recordId: command.recordId,
              actualRevision: decoded.value.revision
            };
          }
          if (decoded.value.state === "active") {
            return { status: "active-operation", recordId: command.recordId };
          }
          await transaction.delete(command.recordId);
          if (await transaction.get(command.recordId) !== undefined) {
            throw new Error("Recovery Record removal did not persist");
          }
          return { status: "removed", recordId: command.recordId };
        });
      } catch {
        return { status: "unavailable" };
      }
    },

    async list() {
      try {
        return await store.transaction("readonly", async (transaction) => {
          const records: RecoveryRecord[] = [];
          for (const raw of await transaction.list()) {
            const decoded = decodeRecoveryRecord(raw, rawRecordId(raw));
            if (decoded.status !== "available") return decoded;
            records.push(decoded.value);
          }
          records.sort((left, right) =>
            right.createdAt - left.createdAt || right.id.localeCompare(left.id)
          );
          return { status: "available", value: records };
        });
      } catch {
        return { status: "unavailable" };
      }
    },

    async transition(command) {
      try {
        return await store.transaction("readwrite", async (transaction) => {
          const raw = await transaction.get(command.recordId);
          if (raw === undefined) {
            return { status: "missing", recordId: command.recordId };
          }
          const decoded = decodeRecoveryRecord(raw, command.recordId);
          if (decoded.status !== "available") return decoded;
          if (decoded.value.revision !== command.expectedRevision) {
            return {
              status: "revision-conflict",
              recordId: command.recordId,
              actualRevision: decoded.value.revision
            };
          }
          const changed = applyTransition(decoded.value, command);
          if (!changed) {
            return {
              status: "invalid-transition",
              recordId: command.recordId,
              ...(transitionEffectId(command) ? { effectId: transitionEffectId(command) } : {})
            };
          }
          const updated: RecoveryRecord = {
            ...changed,
            revision: changed.revision + 1,
            updatedAt: Math.max(now(), changed.updatedAt)
          };
          const records: RecoveryRecord[] = [];
          for (const listedRaw of await transaction.list()) {
            const listed = decodeRecoveryRecord(listedRaw, rawRecordId(listedRaw));
            if (listed.status !== "available") return listed;
            records.push(listed.value.id === updated.id ? updated : listed.value);
          }
          const evictedIds = retentionEvictions(
            records,
            updated.updatedAt,
            updated.id,
            measureBytes
          );
          const lowersProtection = decoded.value.protection === "protected"
            && updated.protection === "evictable";
          if (!evictedIds && !lowersProtection) return { status: "capacity-blocked" };
          for (const id of evictedIds ?? []) await transaction.delete(id);
          await transaction.put(updated.id, updated);
          const persisted = await transaction.get(updated.id);
          const readback = decodeRecoveryRecord(persisted, updated.id);
          if (readback.status !== "available") throw new RecoveryTransactionAbort(readback);
          return readback;
        });
      } catch (error) {
        if (error instanceof RecoveryTransactionAbort) return error.result;
        return { status: "unavailable" };
      }
    }
  };
}

function compareOldestFirst(left: RecoveryRecord, right: RecoveryRecord): number {
  return left.createdAt - right.createdAt || left.id.localeCompare(right.id);
}

function retentionEvictions(
  records: readonly RecoveryRecord[],
  timestamp: number,
  retainedMutationId: string,
  measureBytes: (value: unknown) => number
): Set<string> | undefined {
  const evictedIds = new Set(
    records
      .filter((candidate) =>
        candidate.id !== retainedMutationId
        && candidate.protection === "evictable"
        && candidate.createdAt < timestamp - RECOVERY_RETENTION_MAX_AGE_MS
      )
      .map((candidate) => candidate.id)
  );
  const retained = records.filter((candidate) => !evictedIds.has(candidate.id));
  if (retained.some((candidate) =>
    candidate.protection === "protected"
    && candidate.createdAt < timestamp - RECOVERY_RETENTION_MAX_AGE_MS
  )) return undefined;
  const oldestEvictable = retained
    .filter((candidate) =>
      candidate.id !== retainedMutationId && candidate.protection === "evictable"
    )
    .sort(compareOldestFirst);
  const sizesById = new Map(
    retained.map((candidate) => [candidate.id, validMeasuredBytes(measureBytes(candidate))])
  );
  let retainedCount = retained.length;
  let retainedBytes = [...sizesById.values()].reduce((total, size) => total + size, 0);

  while (retainedCount > RECOVERY_RETENTION_MAX_RECORDS
    || retainedBytes > RECOVERY_RETENTION_MAX_BYTES) {
    const candidate = oldestEvictable.shift();
    if (!candidate) return undefined;
    evictedIds.add(candidate.id);
    retainedCount -= 1;
    retainedBytes -= sizesById.get(candidate.id) ?? 0;
  }
  return evictedIds;
}

function validMeasuredBytes(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid Recovery Record size");
  return value;
}

function measureJsonBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function applyTransition(
  record: RecoveryRecord,
  command: RecoveryTransitionCommand
): RecoveryRecord | undefined {
  if (record.evidenceDisposition?.status === "exported") return undefined;

  if (command.type === "activate-preview") {
    if (record.review?.status === "active-preview" || !isRecoveryJsonValue(command.preview)) {
      return undefined;
    }
    const review: RecoveryReview = {
      status: "active-preview",
      preview: clone(command.preview),
      basedOnRevision: record.revision
    };
    return {
      ...record,
      review,
      protection: protectionFor(
        record.state,
        record.userPinned,
        review,
        record.evidenceDisposition
      )
    };
  }

  if (command.type === "revise-preview") {
    if (record.review?.status !== "active-preview" || !isRecoveryJsonValue(command.preview)) {
      return undefined;
    }
    const review: RecoveryReview = {
      ...record.review,
      preview: clone(command.preview)
    };
    return {
      ...record,
      review,
      protection: protectionFor(
        record.state,
        record.userPinned,
        review,
        record.evidenceDisposition
      )
    };
  }

  if (command.type === "resolve-preview") {
    if (record.review?.status !== "active-preview" || !isRecoveryJsonValue(command.resolution)) {
      return undefined;
    }
    const review: RecoveryReview = {
      status: "resolved",
      resolution: clone(command.resolution)
    };
    return {
      ...record,
      review,
      protection: protectionFor(
        record.state,
        record.userPinned,
        review,
        record.evidenceDisposition
      )
    };
  }

  if (command.type === "settle-with-preview") {
    if (!canSettle(record, command.state)
      || !isRecoveryJsonValue(command.preview)
      || (command.outcome !== undefined && !isRecoveryJsonValue(command.outcome))) {
      return undefined;
    }
    const review: RecoveryReview = {
      status: "active-preview",
      preview: clone(command.preview),
      basedOnRevision: record.revision + 1
    };
    return {
      ...record,
      state: command.state,
      review,
      protection: protectionFor(
        command.state,
        record.userPinned,
        review,
        record.evidenceDisposition
      ),
      ...(command.outcome === undefined ? {} : { outcome: clone(command.outcome) })
    };
  }

  if (command.type === "set-user-pinned") {
    return {
      ...record,
      userPinned: command.userPinned,
      protection: protectionFor(
        record.state,
        command.userPinned,
        record.review,
        record.evidenceDisposition
      )
    };
  }

  if (command.type === "settle") {
    if (!canSettle(record, command.state)) return undefined;
    if (command.outcome !== undefined && !isRecoveryJsonValue(command.outcome)) return undefined;
    return {
      ...record,
      state: command.state,
      protection: protectionFor(
        command.state,
        record.userPinned,
        record.review,
        record.evidenceDisposition
      ),
      ...(command.outcome === undefined ? {} : { outcome: clone(command.outcome) })
    };
  }

  if (record.state !== "active") return undefined;
  const effectIndex = record.effects.findIndex((effect) => effect.id === command.effectId);
  if (effectIndex < 0) return undefined;
  const effect = record.effects[effectIndex];
  const effects = [...record.effects];

  if (command.type === "effect-attempting") {
    const precedingSettled = effects
      .slice(0, effectIndex)
      .every((candidate) => candidate.state === "succeeded" || candidate.state === "failed");
    if (effect.state !== "pending" || !precedingSettled
      || effects.some((candidate) => candidate.state === "attempting")) return undefined;
    effects[effectIndex] = { id: effect.id, state: "attempting" };
  } else if (command.type === "effect-succeeded") {
    if (effect.state !== "attempting") return undefined;
    if (command.output !== undefined && !isRecoveryJsonValue(command.output)) return undefined;
    effects[effectIndex] = {
      id: effect.id,
      state: "succeeded",
      ...(command.output === undefined ? {} : { output: clone(command.output) })
    };
  } else {
    if (effect.state !== "attempting" || !isRecoveryEffectFailure(command.failure)) return undefined;
    effects[effectIndex] = {
      id: effect.id,
      state: "failed",
      failure: clone(command.failure)
    };
  }

  return { ...record, effects };
}

function canSettle(record: RecoveryRecord, state: RecoverySettleState): boolean {
  const states = record.effects.map((effect) => effect.state);
  if (state === "resolved") {
    return !states.some((effect) => effect === "attempting")
      && (
        record.state === "active-preview"
        || record.state === "indeterminate"
        || record.state === "interrupted-with-effects"
      );
  }
  if (record.state !== "active") return false;
  if (state === "completed") return states.every((effect) => effect === "succeeded");
  if (state === "failed") {
    return states.some((effect) => effect === "failed")
      && !states.some((effect) => effect === "succeeded" || effect === "attempting");
  }
  if (state === "partial") {
    return states.some((effect) => effect === "succeeded")
      && !states.every((effect) => effect === "succeeded")
      && !states.some((effect) => effect === "attempting");
  }
  if (state === "indeterminate") return true;
  return !states.some((effect) => effect === "attempting");
}

function transitionEffectId(command: RecoveryTransitionCommand): string | undefined {
  return command.type === "effect-attempting"
    || command.type === "effect-succeeded"
    || command.type === "effect-failed"
    ? command.effectId
    : undefined;
}

function protectionFor(
  state: RecoveryRecordState,
  userPinned: boolean,
  review?: RecoveryReview,
  evidenceDisposition?: RecoveryEvidenceDisposition
): "protected" | "evictable" {
  if (evidenceDisposition?.status === "exported") return "evictable";
  if (userPinned || review?.status === "active-preview") return "protected";
  return state === "active"
    || state === "partial"
    || state === "indeterminate"
    || state === "interrupted-with-effects"
    || state === "active-preview"
    ? "protected"
    : "evictable";
}

function decodeRecoveryRecord(raw: unknown, recordId?: string): DecodeResult {
  if (!isPlainObject(raw)) return corrupt(recordId);
  const schemaVersion = raw.schemaVersion;
  if (typeof schemaVersion === "number" && Number.isSafeInteger(schemaVersion) && schemaVersion !== 1) {
    return { status: "incompatible", schemaVersion, ...(recordId ? { recordId } : {}) };
  }
  if (schemaVersion !== RECOVERY_RECORD_SCHEMA_VERSION) return corrupt(recordId);
  if (!hasExactKeys(raw, [
    "schemaVersion",
    "id",
    "revision",
    "createdAt",
    "updatedAt",
    "operation",
    "state",
    "protection",
    "userPinned",
    "preOperationFacts",
    "plan",
    "expectedAfterState",
    "effects"
  ], ["inversePlan", "undoOf", "outcome", "review", "evidenceDisposition"])) {
    return corrupt(recordId);
  }
  if (!isNonEmptyString(raw.id)
    || (recordId !== undefined && raw.id !== recordId)
    || !isPositiveSafeInteger(raw.revision)) return corrupt(recordId);
  if (!isTimestamp(raw.createdAt) || !isTimestamp(raw.updatedAt) || raw.updatedAt < raw.createdAt) {
    return corrupt(recordId);
  }
  if (!isNonEmptyString(raw.operation) || !isRecoveryRecordState(raw.state)) return corrupt(recordId);
  if (typeof raw.userPinned !== "boolean") return corrupt(recordId);
  if ("review" in raw && !isRecoveryReview(raw.review)) return corrupt(recordId);
  const review = raw.review === undefined ? undefined : clone(raw.review as RecoveryReview);
  if ("evidenceDisposition" in raw
    && !isRecoveryEvidenceDisposition(raw.evidenceDisposition, raw.revision)) {
    return corrupt(recordId);
  }
  const evidenceDisposition = raw.evidenceDisposition === undefined
    ? undefined
    : clone(raw.evidenceDisposition as RecoveryEvidenceDisposition);
  const protection = protectionFor(raw.state, raw.userPinned, review, evidenceDisposition);
  if (raw.protection !== protection) return corrupt(recordId);
  if (!isRecoveryJsonValue(raw.preOperationFacts)
    || !isRecoveryJsonValue(raw.plan)
    || !isRecoveryJsonValue(raw.expectedAfterState)
    || ("inversePlan" in raw && !isRecoveryJsonValue(raw.inversePlan))
    || ("outcome" in raw && !isRecoveryJsonValue(raw.outcome))) {
    return corrupt(recordId);
  }
  if ("undoOf" in raw && !isNonEmptyString(raw.undoOf)) return corrupt(recordId);
  if (!Array.isArray(raw.effects) || raw.effects.length === 0) return corrupt(recordId);
  const effects: RecoveryEffectCheckpoint[] = [];
  const effectIds = new Set<string>();
  for (const effect of raw.effects) {
    if (!isPlainObject(effect) || !isNonEmptyString(effect.id) || effectIds.has(effect.id)) {
      return corrupt(recordId);
    }
    effectIds.add(effect.id);
    if (effect.state === "pending" || effect.state === "attempting") {
      if (!hasExactKeys(effect, ["id", "state"])) return corrupt(recordId);
      effects.push({ id: effect.id, state: effect.state });
    } else if (effect.state === "succeeded") {
      if (!hasExactKeys(effect, ["id", "state"], ["output"])) return corrupt(recordId);
      if ("output" in effect && !isRecoveryJsonValue(effect.output)) return corrupt(recordId);
      effects.push({
        id: effect.id,
        state: "succeeded",
        ...(effect.output === undefined ? {} : { output: clone(effect.output as RecoveryJsonValue) })
      });
    } else if (effect.state === "failed") {
      if (!hasExactKeys(effect, ["id", "state", "failure"])) return corrupt(recordId);
      if (!isRecoveryEffectFailure(effect.failure)) return corrupt(recordId);
      effects.push({ id: effect.id, state: "failed", failure: clone(effect.failure) });
    } else {
      return corrupt(recordId);
    }
  }
  if (!hasLegalEffectOrdering(effects) || !hasStateConsistentEffects(raw.state, effects)) {
    return corrupt(recordId);
  }

  return {
    status: "available",
    value: {
      schemaVersion: RECOVERY_RECORD_SCHEMA_VERSION,
      id: raw.id,
      revision: raw.revision,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
      operation: raw.operation,
      state: raw.state,
      protection,
      userPinned: raw.userPinned,
      preOperationFacts: clone(raw.preOperationFacts),
      plan: clone(raw.plan),
      expectedAfterState: clone(raw.expectedAfterState),
      ...(raw.inversePlan === undefined
        ? {}
        : { inversePlan: clone(raw.inversePlan as RecoveryJsonValue) }),
      ...(raw.undoOf === undefined ? {} : { undoOf: raw.undoOf as string }),
      effects,
      ...(raw.outcome === undefined ? {} : { outcome: clone(raw.outcome as RecoveryJsonValue) }),
      ...(review === undefined ? {} : { review }),
      ...(evidenceDisposition === undefined ? {} : { evidenceDisposition })
    }
  };
}

function isRecoveryRecordState(value: unknown): value is RecoveryRecordState {
  return value === "active"
    || value === "completed"
    || value === "failed"
    || value === "partial"
    || value === "indeterminate"
    || value === "interrupted-before-effects"
    || value === "interrupted-with-effects"
    || value === "active-preview"
    || value === "resolved";
}

function isRecoveryEffectFailure(value: unknown): value is RecoveryEffectFailure {
  return isPlainObject(value)
    && hasExactKeys(value, ["code"], ["diagnostic"])
    && isNonEmptyString(value.code)
    && (value.diagnostic === undefined || typeof value.diagnostic === "string");
}

function isRecoveryReview(value: unknown): value is RecoveryReview {
  if (!isPlainObject(value)) return false;
  if (value.status === "active-preview") {
    return hasExactKeys(value, ["status", "preview", "basedOnRevision"])
      && isRecoveryJsonValue(value.preview)
      && isPositiveSafeInteger(value.basedOnRevision);
  }
  return value.status === "resolved"
    && hasExactKeys(value, ["status", "resolution"])
    && isRecoveryJsonValue(value.resolution);
}

function isRecoveryEvidenceDisposition(
  value: unknown,
  recordRevision: number
): value is RecoveryEvidenceDisposition {
  return isPlainObject(value)
    && hasExactKeys(value, ["status", "exportedRevision"])
    && value.status === "exported"
    && isPositiveSafeInteger(value.exportedRevision)
    && value.exportedRevision < recordRevision;
}

function hasLegalEffectOrdering(effects: readonly RecoveryEffectCheckpoint[]): boolean {
  let phase: "terminal" | "attempting" | "pending" = "terminal";
  for (const effect of effects) {
    if (effect.state === "succeeded" || effect.state === "failed") {
      if (phase !== "terminal") return false;
    } else if (effect.state === "attempting") {
      if (phase !== "terminal") return false;
      phase = "attempting";
    } else {
      phase = "pending";
    }
  }
  return true;
}

function hasStateConsistentEffects(
  state: RecoveryRecordState,
  effects: readonly RecoveryEffectCheckpoint[]
): boolean {
  const states = effects.map((effect) => effect.state);
  if (state === "completed") return states.every((effect) => effect === "succeeded");
  if (state === "failed") {
    return states.some((effect) => effect === "failed")
      && !states.some((effect) => effect === "succeeded" || effect === "attempting");
  }
  if (state === "partial") {
    return states.some((effect) => effect === "succeeded")
      && !states.every((effect) => effect === "succeeded")
      && !states.some((effect) => effect === "attempting");
  }
  if (state === "interrupted-before-effects") {
    return states.every((effect) => effect === "pending");
  }
  if (state === "interrupted-with-effects") {
    return states.some((effect) => effect !== "pending");
  }
  if (state === "resolved") return !states.some((effect) => effect === "attempting");
  return true;
}

function corrupt(recordId?: string): RecoveryCorrupt {
  return { status: "corrupt", ...(recordId ? { recordId } : {}) };
}

function rawRecordId(value: unknown): string | undefined {
  if (!isPlainObject(value)) return undefined;
  return typeof value.id === "string" ? value.id : undefined;
}

function hasExactKeys(
  value: Readonly<Record<string, unknown>>,
  required: readonly string[],
  optional: readonly string[] = []
): boolean {
  const keys = Object.keys(value);
  return required.every((key) => Object.prototype.hasOwnProperty.call(value, key))
    && keys.every((key) => required.includes(key) || optional.includes(key));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isRecoveryJsonValue(value: unknown): value is RecoveryJsonValue {
  if (value === null || typeof value === "boolean" || typeof value === "string") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isRecoveryJsonValue);
  if (!isPlainObject(value)) return false;
  return Object.values(value).every(isRecoveryJsonValue);
}

function clone<T>(value: T): T {
  return structuredClone(value);
}
