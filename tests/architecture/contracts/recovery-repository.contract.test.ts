import { describe, expect, it } from "vitest";
import {
  createRecoveryRepository,
  type RecoveryRepository
} from "../../../src/recovery/recoveryRepository";
import { InMemoryRecoveryRecordStore } from "../support/in-memory-recovery-store";

describe("Recovery Repository contract", () => {
  it("begins a complete active and protected Recovery Record before effects", async () => {
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000
    });

    const begun = await repository.begin({
      id: "operation-1",
      operation: "move-bookmark",
      preOperationFacts: {
        bookmark: { id: "bookmark-1", parentId: "folder-a", index: 0 }
      },
      plan: {
        operation: "move-bookmark",
        steps: [{ id: "step-1", type: "move-node", nodeId: "bookmark-1" }]
      },
      expectedAfterState: {
        bookmark: { id: "bookmark-1", parentId: "folder-b", index: 0 }
      },
      inversePlan: {
        operation: "move-bookmark",
        steps: [{ id: "undo-step-1", type: "move-node", nodeId: "bookmark-1" }]
      },
      effectIds: ["step-1"]
    });

    expect(begun).toMatchObject({
      status: "available",
      value: {
        schemaVersion: 1,
        id: "operation-1",
        revision: 1,
        createdAt: 1_000,
        updatedAt: 1_000,
        operation: "move-bookmark",
        state: "active",
        protection: "protected",
        userPinned: false,
        effects: [{ id: "step-1", state: "pending" }]
      }
    });

    const read = await repository.read("operation-1");
    expect(read).toEqual(begun);
  });

  it("rolls back begin when production readback rejects the persisted record", async () => {
    const store = new InMemoryRecoveryRecordStore();
    store.transformNextPut((value) => ({
      ...(value as Record<string, unknown>),
      unexpected: true
    }));
    const repository = createRecoveryRepository({ store, now: () => 1_000 });

    const begun = await repository.begin({
      id: "operation-corrupt",
      operation: "move-bookmark",
      preOperationFacts: {},
      plan: {},
      expectedAfterState: {},
      effectIds: ["step-1"]
    });

    expect(begun).toEqual({ status: "corrupt", recordId: "operation-corrupt" });
    await expect(repository.read("operation-corrupt")).resolves.toEqual({
      status: "missing",
      recordId: "operation-corrupt"
    });
  });

  it("lists production-decoded Recovery Records newest first", async () => {
    let timestamp = 1_000;
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => timestamp++
    });
    const draft = (id: string) => ({
      id,
      operation: "move-bookmark",
      preOperationFacts: {},
      plan: {},
      expectedAfterState: {},
      effectIds: ["step-1"]
    } as const);

    await repository.begin(draft("older"));
    await repository.begin(draft("newer"));

    const listed = await repository.list();
    expect(listed.status).toBe("available");
    if (listed.status !== "available") return;
    expect(listed.value.map((record) => record.id)).toEqual(["newer", "older"]);
  });

  it("durably advances one effect through attempting, succeeded, and completed revisions", async () => {
    let timestamp = 1_000;
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => timestamp++
    });
    await repository.begin({
      id: "operation-checkpoint",
      operation: "move-bookmark",
      preOperationFacts: {},
      plan: {},
      expectedAfterState: {},
      effectIds: ["step-1"]
    });

    const attempting = await repository.transition({
      type: "effect-attempting",
      recordId: "operation-checkpoint",
      expectedRevision: 1,
      effectId: "step-1"
    });
    expect(attempting).toMatchObject({
      status: "available",
      value: {
        revision: 2,
        updatedAt: 1_001,
        state: "active",
        protection: "protected",
        effects: [{ id: "step-1", state: "attempting" }]
      }
    });

    const succeeded = await repository.transition({
      type: "effect-succeeded",
      recordId: "operation-checkpoint",
      expectedRevision: 2,
      effectId: "step-1",
      output: { nativeId: "bookmark-1" }
    });
    expect(succeeded).toMatchObject({
      status: "available",
      value: {
        revision: 3,
        effects: [
          {
            id: "step-1",
            state: "succeeded",
            output: { nativeId: "bookmark-1" }
          }
        ]
      }
    });

    const completed = await repository.transition({
      type: "settle",
      recordId: "operation-checkpoint",
      expectedRevision: 3,
      state: "completed",
      outcome: { status: "completed" }
    });
    expect(completed).toMatchObject({
      status: "available",
      value: {
        revision: 4,
        state: "completed",
        protection: "evictable",
        outcome: { status: "completed" }
      }
    });
    await expect(repository.read("operation-checkpoint")).resolves.toEqual(completed);
  });

  it("atomically permits only one Recovery Record to claim the same undoOf", async () => {
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000
    });
    const undoDraft = (id: string) => ({
      id,
      operation: "direct-undo",
      undoOf: "original-operation",
      preOperationFacts: {},
      plan: {},
      expectedAfterState: {},
      effectIds: ["undo-step-1"]
    } as const);

    const results = await Promise.all([
      repository.begin(undoDraft("undo-1")),
      repository.begin(undoDraft("undo-2"))
    ]);

    expect(results.map((result) => result.status).sort()).toEqual([
      "available",
      "duplicate-undo"
    ]);
    const duplicate = results.find((result) => result.status === "duplicate-undo");
    expect(duplicate).toEqual({
      status: "duplicate-undo",
      undoOf: "original-operation",
      recordId: "undo-1"
    });
    const listed = await repository.list();
    expect(listed).toMatchObject({ status: "available", value: [{ id: "undo-1" }] });
  });

  it("retains at most 30 records by evicting the oldest evictable record", async () => {
    let timestamp = 0;
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => timestamp
    });
    for (let index = 0; index < 30; index += 1) {
      timestamp = index;
      await completeRecord(repository, `record-${String(index).padStart(2, "0")}`);
    }
    timestamp = 30;

    const begun = await repository.begin(recordDraft("new-record"));

    expect(begun.status).toBe("available");
    const listed = await repository.list();
    expect(listed.status).toBe("available");
    if (listed.status !== "available") return;
    expect(listed.value).toHaveLength(30);
    expect(listed.value.map((record) => record.id)).not.toContain("record-00");
    expect(listed.value.map((record) => record.id)).toContain("new-record");
  });

  it("evicts evictable records older than 30 days while retaining the boundary", async () => {
    const thirtyDays = 30 * 24 * 60 * 60 * 1_000;
    let timestamp = 0;
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => timestamp
    });
    await completeRecord(repository, "expired");
    timestamp = 1;
    await completeRecord(repository, "boundary");
    timestamp = thirtyDays + 1;

    await repository.begin(recordDraft("current"));

    const listed = await repository.list();
    expect(listed.status).toBe("available");
    if (listed.status !== "available") return;
    expect(listed.value.map((record) => record.id)).toEqual([
      "current",
      "boundary"
    ]);
  });

  it("enforces 50 MiB by evicting the oldest evictable records", async () => {
    const mib = 1024 * 1024;
    let timestamp = 0;
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => timestamp,
      measureBytes: (value) => {
        const id = (value as { id?: string }).id;
        if (id === "old-large") return 30 * mib;
        if (id === "recent") return 15 * mib;
        return 20 * mib;
      }
    });
    await completeRecord(repository, "old-large");
    timestamp = 1;
    await completeRecord(repository, "recent");
    timestamp = 2;

    const begun = await repository.begin(recordDraft("new-record"));

    expect(begun.status).toBe("available");
    const listed = await repository.list();
    expect(listed.status).toBe("available");
    if (listed.status !== "available") return;
    expect(listed.value.map((record) => record.id)).toEqual([
      "new-record",
      "recent"
    ]);
  });

  it("reclaims an old evictable record when a durable checkpoint grows past 50 MiB", async () => {
    const mib = 1024 * 1024;
    let timestamp = 0;
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => timestamp,
      measureBytes: (value) => {
        const record = value as { id?: string; effects?: readonly { output?: unknown }[] };
        if (record.id === "old-evictable") return 20 * mib;
        return record.effects?.[0]?.output === undefined ? 10 * mib : 40 * mib;
      }
    });
    await completeRecord(repository, "old-evictable");
    timestamp = 1;
    const begun = await repository.begin(recordDraft("growing-checkpoint"));
    if (begun.status !== "available") throw new Error(`Unable to begin: ${begun.status}`);
    const attempting = await repository.transition({
      type: "effect-attempting",
      recordId: "growing-checkpoint",
      expectedRevision: begun.value.revision,
      effectId: "step-1"
    });
    if (attempting.status !== "available") throw new Error(`Unable to attempt: ${attempting.status}`);

    const succeeded = await repository.transition({
      type: "effect-succeeded",
      recordId: "growing-checkpoint",
      expectedRevision: attempting.value.revision,
      effectId: "step-1",
      output: { nativeId: "bookmark-1" }
    });

    expect(succeeded.status).toBe("available");
    await expect(repository.read("old-evictable")).resolves.toEqual({
      status: "missing",
      recordId: "old-evictable"
    });
  });

  it("atomically reports capacity-blocked when checkpoint growth can only evict protected records", async () => {
    const mib = 1024 * 1024;
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000,
      measureBytes: (value) => {
        const record = value as { id?: string; effects?: readonly { output?: unknown }[] };
        if (record.id === "protected-existing") return 20 * mib;
        return record.effects?.[0]?.output === undefined ? 10 * mib : 35 * mib;
      }
    });
    await repository.begin(recordDraft("protected-existing"));
    const begun = await repository.begin(recordDraft("growing-checkpoint"));
    if (begun.status !== "available") throw new Error(`Unable to begin: ${begun.status}`);
    const attempting = await repository.transition({
      type: "effect-attempting",
      recordId: "growing-checkpoint",
      expectedRevision: begun.value.revision,
      effectId: "step-1"
    });
    if (attempting.status !== "available") throw new Error(`Unable to attempt: ${attempting.status}`);

    const blocked = await repository.transition({
      type: "effect-succeeded",
      recordId: "growing-checkpoint",
      expectedRevision: attempting.value.revision,
      effectId: "step-1",
      output: { nativeId: "bookmark-1" }
    });

    expect(blocked).toEqual({ status: "capacity-blocked" });
    await expect(repository.read("growing-checkpoint")).resolves.toMatchObject({
      status: "available",
      value: {
        revision: attempting.value.revision,
        state: "active",
        effects: [{ id: "step-1", state: "attempting" }]
      }
    });
  });

  it("classifies active records on startup without resuming their effects", async () => {
    const store = new InMemoryRecoveryRecordStore();
    const firstRuntime = createRecoveryRepository({ store, now: () => 1_000 });
    await firstRuntime.begin(recordDraft("not-started"));
    await firstRuntime.begin(recordDraft("attempted"));
    await firstRuntime.transition({
      type: "effect-attempting",
      recordId: "attempted",
      expectedRevision: 1,
      effectId: "step-1"
    });
    const restarted = createRecoveryRepository({ store, now: () => 2_000 });

    const initialized = await restarted.initialize();

    expect(initialized).toEqual({
      status: "available",
      value: {
        interruptedBeforeEffects: ["not-started"],
        interruptedWithEffects: ["attempted"]
      }
    });
    await expect(restarted.read("not-started")).resolves.toMatchObject({
      status: "available",
      value: {
        revision: 2,
        updatedAt: 2_000,
        state: "interrupted-before-effects",
        protection: "evictable",
        effects: [{ id: "step-1", state: "pending" }]
      }
    });
    await expect(restarted.read("attempted")).resolves.toMatchObject({
      status: "available",
      value: {
        revision: 3,
        updatedAt: 2_000,
        state: "interrupted-with-effects",
        protection: "protected",
        effects: [{ id: "step-1", state: "attempting" }]
      }
    });
  });

  it("blocks begin when protected records exhaust the byte allowance", async () => {
    const mib = 1024 * 1024;
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000,
      measureBytes: () => 25 * mib
    });
    await repository.begin(recordDraft("protected-1"));
    await repository.begin(recordDraft("protected-2"));

    const blocked = await repository.begin(recordDraft("blocked"));

    expect(blocked).toEqual({ status: "capacity-blocked" });
    const listed = await repository.list();
    expect(listed.status).toBe("available");
    if (listed.status !== "available") return;
    expect(listed.value.map((record) => record.id).sort()).toEqual([
      "protected-1",
      "protected-2"
    ]);
  });

  it("never evicts active, interrupted-with-effects, indeterminate, active-preview, or pinned records", async () => {
    const mib = 1024 * 1024;
    let timestamp = 0;
    let constrained = false;
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => timestamp++,
      measureBytes: () => constrained ? 8 * mib : 1
    });

    const interrupted = await repository.begin(recordDraft("interrupted"));
    if (interrupted.status !== "available") throw new Error(interrupted.status);
    const attempted = await repository.transition({
      type: "effect-attempting",
      recordId: "interrupted",
      expectedRevision: interrupted.value.revision,
      effectId: "step-1"
    });
    if (attempted.status !== "available") throw new Error(attempted.status);
    const initialized = await repository.initialize();
    if (initialized.status !== "available") throw new Error(initialized.status);

    const indeterminate = await repository.begin(recordDraft("indeterminate"));
    if (indeterminate.status !== "available") throw new Error(indeterminate.status);
    const markedIndeterminate = await repository.transition({
      type: "settle",
      recordId: "indeterminate",
      expectedRevision: indeterminate.value.revision,
      state: "indeterminate"
    });
    if (markedIndeterminate.status !== "available") throw new Error(markedIndeterminate.status);

    const preview = await repository.begin(recordDraft("active-preview"));
    if (preview.status !== "available") throw new Error(preview.status);
    const markedPreview = await repository.transition({
      type: "settle",
      recordId: "active-preview",
      expectedRevision: preview.value.revision,
      state: "active-preview"
    });
    if (markedPreview.status !== "available") throw new Error(markedPreview.status);

    await completeRecord(repository, "pinned");
    const pinned = await repository.read("pinned");
    if (pinned.status !== "available") throw new Error(pinned.status);
    const markedPinned = await repository.transition({
      type: "set-user-pinned",
      recordId: "pinned",
      expectedRevision: pinned.value.revision,
      userPinned: true
    });
    if (markedPinned.status !== "available") throw new Error(markedPinned.status);

    await repository.begin(recordDraft("active"));
    await completeRecord(repository, "evictable");
    constrained = true;

    const admitted = await repository.begin(recordDraft("admitted-after-eviction"));

    expect(admitted.status).toBe("available");
    const listed = await repository.list();
    if (listed.status !== "available") throw new Error(listed.status);
    expect(listed.value.map((record) => record.id)).not.toContain("evictable");
    expect(listed.value).toHaveLength(6);
    expect(listed.value.every((record) => record.protection === "protected")).toBe(true);
    await expect(repository.begin(recordDraft("blocked"))).resolves.toEqual({
      status: "capacity-blocked"
    });
  });

  it("rejects and rolls back a Recovery Record without native effects", async () => {
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000
    });

    const begun = await repository.begin({
      ...recordDraft("empty-plan"),
      effectIds: []
    });

    expect(begun).toEqual({ status: "corrupt", recordId: "empty-plan" });
    await expect(repository.read("empty-plan")).resolves.toEqual({
      status: "missing",
      recordId: "empty-plan"
    });
  });

  it("enforces ordered checkpoint transitions and optimistic revisions", async () => {
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000
    });
    await repository.begin({
      ...recordDraft("ordered"),
      effectIds: ["step-1", "step-2"]
    });

    await expect(repository.transition({
      type: "effect-attempting",
      recordId: "ordered",
      expectedRevision: 1,
      effectId: "step-2"
    })).resolves.toEqual({
      status: "invalid-transition",
      recordId: "ordered",
      effectId: "step-2"
    });

    const firstAttempt = await repository.transition({
      type: "effect-attempting",
      recordId: "ordered",
      expectedRevision: 1,
      effectId: "step-1"
    });
    expect(firstAttempt.status).toBe("available");
    await expect(repository.transition({
      type: "effect-attempting",
      recordId: "ordered",
      expectedRevision: 2,
      effectId: "step-2"
    })).resolves.toMatchObject({ status: "invalid-transition" });

    const failed = await repository.transition({
      type: "effect-failed",
      recordId: "ordered",
      expectedRevision: 2,
      effectId: "step-1",
      failure: { code: "native-move-failed", diagnostic: "controlled failure" }
    });
    expect(failed).toMatchObject({
      status: "available",
      value: {
        revision: 3,
        effects: [
          {
            id: "step-1",
            state: "failed",
            failure: { code: "native-move-failed", diagnostic: "controlled failure" }
          },
          { id: "step-2", state: "pending" }
        ]
      }
    });
    await expect(repository.transition({
      type: "effect-attempting",
      recordId: "ordered",
      expectedRevision: 2,
      effectId: "step-2"
    })).resolves.toEqual({
      status: "revision-conflict",
      recordId: "ordered",
      actualRevision: 3
    });

    const secondAttempt = await repository.transition({
      type: "effect-attempting",
      recordId: "ordered",
      expectedRevision: 3,
      effectId: "step-2"
    });
    expect(secondAttempt.status).toBe("available");
    const secondSuccess = await repository.transition({
      type: "effect-succeeded",
      recordId: "ordered",
      expectedRevision: 4,
      effectId: "step-2"
    });
    expect(secondSuccess.status).toBe("available");
    const partial = await repository.transition({
      type: "settle",
      recordId: "ordered",
      expectedRevision: 5,
      state: "partial"
    });
    expect(partial).toMatchObject({
      status: "available",
      value: { revision: 6, state: "partial", protection: "protected" }
    });
  });

  it("reports a future Recovery Record schema as incompatible", async () => {
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore([
        { schemaVersion: 2, id: "future-record" }
      ])
    });

    await expect(repository.read("future-record")).resolves.toEqual({
      status: "incompatible",
      schemaVersion: 2,
      recordId: "future-record"
    });
  });

  it("maps a raw persistence failure to unavailable without leaving a record", async () => {
    const store = new InMemoryRecoveryRecordStore();
    store.failNext("put", new Error("controlled quota failure"));
    const repository = createRecoveryRepository({ store, now: () => 1_000 });

    const begun = await repository.begin(recordDraft("quota-failure"));

    expect(begun).toEqual({ status: "unavailable" });
    await expect(repository.read("quota-failure")).resolves.toEqual({
      status: "missing",
      recordId: "quota-failure"
    });
  });

  it("rejects a readback whose payload id differs from its raw-store key", async () => {
    const store = new InMemoryRecoveryRecordStore();
    store.transformNextPut((value) => ({
      ...(value as Record<string, unknown>),
      id: "different-id"
    }));
    const repository = createRecoveryRepository({ store, now: () => 1_000 });

    const begun = await repository.begin(recordDraft("expected-id"));

    expect(begun).toEqual({ status: "corrupt", recordId: "expected-id" });
    await expect(repository.read("expected-id")).resolves.toEqual({
      status: "missing",
      recordId: "expected-id"
    });
  });
});

function recordDraft(id: string) {
  return {
    id,
    operation: "move-bookmark",
    preOperationFacts: {},
    plan: {},
    expectedAfterState: {},
    effectIds: ["step-1"]
  } as const;
}

async function completeRecord(repository: RecoveryRepository, id: string): Promise<void> {
  const begun = await repository.begin(recordDraft(id));
  if (begun.status !== "available") throw new Error(`Unable to begin ${id}: ${begun.status}`);
  const attempting = await repository.transition({
    type: "effect-attempting",
    recordId: id,
    expectedRevision: begun.value.revision,
    effectId: "step-1"
  });
  if (attempting.status !== "available") {
    throw new Error(`Unable to checkpoint ${id}: ${attempting.status}`);
  }
  const succeeded = await repository.transition({
    type: "effect-succeeded",
    recordId: id,
    expectedRevision: attempting.value.revision,
    effectId: "step-1"
  });
  if (succeeded.status !== "available") {
    throw new Error(`Unable to complete effect ${id}: ${succeeded.status}`);
  }
  const completed = await repository.transition({
    type: "settle",
    recordId: id,
    expectedRevision: succeeded.value.revision,
    state: "completed"
  });
  if (completed.status !== "available") {
    throw new Error(`Unable to settle ${id}: ${completed.status}`);
  }
}
