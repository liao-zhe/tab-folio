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

  it("activates a durable Restore Preview without replacing the operation outcome", async () => {
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000
    });
    await completeRecord(repository, "previewed-operation");
    const completed = await repository.read("previewed-operation");
    if (completed.status !== "available") throw new Error(completed.status);

    const activated = await repository.transition({
      type: "activate-preview",
      recordId: "previewed-operation",
      expectedRevision: completed.value.revision,
      preview: {
        items: [{ id: "bookmark-1", classification: "restore" }]
      }
    });

    expect(activated).toMatchObject({
      status: "available",
      value: {
        revision: completed.value.revision + 1,
        state: "completed",
        protection: "protected",
        review: {
          status: "active-preview",
          basedOnRevision: completed.value.revision,
          preview: {
            items: [{ id: "bookmark-1", classification: "restore" }]
          }
        }
      }
    });
  });

  it("atomically settles destructive work with an active protected Restore Preview", async () => {
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_200
    });
    const begun = await repository.begin(recordDraft("settled-preview"));
    if (begun.status !== "available") throw new Error(begun.status);
    const attempting = await repository.transition({
      type: "effect-attempting",
      recordId: begun.value.id,
      expectedRevision: begun.value.revision,
      effectId: "step-1"
    });
    if (attempting.status !== "available") throw new Error(attempting.status);
    const succeeded = await repository.transition({
      type: "effect-succeeded",
      recordId: begun.value.id,
      expectedRevision: attempting.value.revision,
      effectId: "step-1",
      output: { nativeId: "deleted-bookmark" }
    });
    if (succeeded.status !== "available") throw new Error(succeeded.status);

    const settled = await repository.transition({
      type: "settle-with-preview",
      recordId: begun.value.id,
      expectedRevision: succeeded.value.revision,
      state: "completed",
      outcome: { status: "completed" },
      preview: { sourceRecoveryId: begun.value.id, items: [] }
    });

    expect(settled).toMatchObject({
      status: "available",
      value: {
        revision: 4,
        state: "completed",
        protection: "protected",
        userPinned: false,
        outcome: { status: "completed" },
        review: {
          status: "active-preview",
          basedOnRevision: 4,
          preview: { sourceRecoveryId: begun.value.id, items: [] }
        }
      }
    });
    await expect(repository.read(begun.value.id)).resolves.toEqual(settled);
  });

  it("optimistically revises and resolves an active Restore Preview", async () => {
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000
    });
    await completeRecord(repository, "review-lifecycle");
    const completed = await repository.read("review-lifecycle");
    if (completed.status !== "available") throw new Error(completed.status);
    const activated = await repository.transition({
      type: "activate-preview",
      recordId: "review-lifecycle",
      expectedRevision: completed.value.revision,
      preview: { excluded: [] }
    });
    if (activated.status !== "available") throw new Error(activated.status);

    await expect(repository.transition({
      type: "revise-preview",
      recordId: "review-lifecycle",
      expectedRevision: completed.value.revision,
      preview: { excluded: ["bookmark-1"] }
    })).resolves.toEqual({
      status: "revision-conflict",
      recordId: "review-lifecycle",
      actualRevision: activated.value.revision
    });

    const revised = await repository.transition({
      type: "revise-preview",
      recordId: "review-lifecycle",
      expectedRevision: activated.value.revision,
      preview: { excluded: ["bookmark-1"] }
    });
    expect(revised).toMatchObject({
      status: "available",
      value: {
        review: {
          status: "active-preview",
          basedOnRevision: completed.value.revision,
          preview: { excluded: ["bookmark-1"] }
        }
      }
    });
    if (revised.status !== "available") throw new Error(revised.status);

    const resolved = await repository.transition({
      type: "resolve-preview",
      recordId: "review-lifecycle",
      expectedRevision: revised.value.revision,
      resolution: { status: "removed-by-user" }
    });

    expect(resolved).toMatchObject({
      status: "available",
      value: {
        state: "completed",
        protection: "evictable",
        review: {
          status: "resolved",
          resolution: { status: "removed-by-user" }
        }
      }
    });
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

  it("blocks new records when protected evidence exceeds the 30-day boundary", async () => {
    const thirtyDays = 30 * 24 * 60 * 60 * 1_000;
    let timestamp = 0;
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => timestamp
    });
    await repository.begin(recordDraft("old-protected"));

    timestamp = thirtyDays;
    await expect(repository.begin(recordDraft("at-boundary"))).resolves.toMatchObject({
      status: "available",
      value: { id: "at-boundary" }
    });

    timestamp = thirtyDays + 1;
    await expect(repository.begin(recordDraft("beyond-boundary"))).resolves.toEqual({
      status: "capacity-blocked"
    });
    await expect(repository.read("beyond-boundary")).resolves.toEqual({
      status: "missing",
      recordId: "beyond-boundary"
    });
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

  it("permits resolving a preview while its protected record is over capacity", async () => {
    const mib = 1024 * 1024;
    let constrained = false;
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000,
      measureBytes: () => constrained ? 60 * mib : 1
    });
    await completeRecord(repository, "oversized-preview");
    const completed = await repository.read("oversized-preview");
    if (completed.status !== "available") throw new Error(completed.status);
    const activated = await repository.transition({
      type: "activate-preview",
      recordId: "oversized-preview",
      expectedRevision: completed.value.revision,
      preview: { items: [] }
    });
    if (activated.status !== "available") throw new Error(activated.status);
    constrained = true;

    const resolved = await repository.transition({
      type: "resolve-preview",
      recordId: "oversized-preview",
      expectedRevision: activated.value.revision,
      resolution: { status: "dismissed" }
    });

    expect(resolved).toMatchObject({
      status: "available",
      value: { protection: "evictable", review: { status: "resolved" } }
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

  it("never resolves an interrupted attempting checkpoint through the legacy state transition", async () => {
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 2_500
    });
    const begun = await repository.begin(recordDraft("uncertain-restart"));
    if (begun.status !== "available") throw new Error(begun.status);
    const attempting = await repository.transition({
      type: "effect-attempting",
      recordId: begun.value.id,
      expectedRevision: begun.value.revision,
      effectId: "step-1"
    });
    if (attempting.status !== "available") throw new Error(attempting.status);
    await repository.initialize();
    const interrupted = await repository.read(begun.value.id);
    if (interrupted.status !== "available") throw new Error(interrupted.status);

    await expect(repository.transition({
      type: "settle",
      recordId: interrupted.value.id,
      expectedRevision: interrupted.value.revision,
      state: "resolved"
    })).resolves.toEqual({
      status: "invalid-transition",
      recordId: interrupted.value.id
    });
    await expect(repository.read(interrupted.value.id)).resolves.toEqual(interrupted);
  });

  it("prepares complete evidence read-only and releases capacity only after confirmation", async () => {
    const mib = 1024 * 1024;
    const store = new InMemoryRecoveryRecordStore();
    const repository = createRecoveryRepository({
      store,
      now: () => 1_000,
      measureBytes: () => 25 * mib
    });
    const first = await repository.begin({
      ...recordDraft("protected-export-1"),
      userPinned: true
    });
    if (first.status !== "available") throw new Error(first.status);
    const protectedFirst = await repository.transition({
      type: "settle",
      recordId: first.value.id,
      expectedRevision: first.value.revision,
      state: "indeterminate"
    });
    if (protectedFirst.status !== "available") throw new Error(protectedFirst.status);
    const second = await repository.begin(recordDraft("protected-export-2"));
    if (second.status !== "available") throw new Error(second.status);
    const protectedSecond = await repository.transition({
      type: "settle",
      recordId: second.value.id,
      expectedRevision: second.value.revision,
      state: "indeterminate"
    });
    if (protectedSecond.status !== "available") throw new Error(protectedSecond.status);
    const callsBeforeExport = store.calls.length;

    const prepared = await repository.prepareExport({
      recordId: protectedFirst.value.id,
      expectedRevision: protectedFirst.value.revision
    });

    expect(prepared).toMatchObject({
      status: "prepared",
      recordId: "protected-export-1",
      sourceRevision: protectedFirst.value.revision
    });
    if (prepared.status !== "prepared") throw new Error(prepared.status);
    expect(JSON.parse(prepared.bytes)).toMatchObject({
      id: "protected-export-1",
      revision: protectedFirst.value.revision,
      state: "indeterminate",
      protection: "protected",
      userPinned: true,
      effects: [{ id: "step-1", state: "pending" }]
    });
    expect(store.calls.slice(callsBeforeExport)).toEqual([
      { operation: "transaction", mode: "readonly" },
      { operation: "get", id: "protected-export-1" }
    ]);
    await expect(repository.read("protected-export-1")).resolves.toEqual(protectedFirst);
    await expect(repository.begin(recordDraft("still-blocked-before-confirm"))).resolves.toEqual({
      status: "capacity-blocked"
    });

    const released = await repository.confirmExportRelease({
      recordId: prepared.recordId,
      expectedRevision: prepared.sourceRevision
    });

    expect(released).toEqual({
      status: "released",
      recordId: "protected-export-1",
      exportedRevision: protectedFirst.value.revision,
      releasedRevision: protectedFirst.value.revision + 1
    });
    await expect(repository.read("protected-export-1")).resolves.toMatchObject({
      status: "available",
      value: {
        revision: protectedFirst.value.revision + 1,
        state: "indeterminate",
        protection: "evictable",
        userPinned: false,
        evidenceDisposition: {
          status: "exported",
          exportedRevision: protectedFirst.value.revision
        }
      }
    });
    await expect(repository.begin(recordDraft("admitted-after-export"))).resolves.toMatchObject({
      status: "available",
      value: { id: "admitted-after-export" }
    });
  });

  it("records export independently without rewriting an active Restore Preview", async () => {
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000
    });
    const begun = await repository.begin({
      ...recordDraft("preview-export"),
      userPinned: true
    });
    if (begun.status !== "available") throw new Error(begun.status);
    const preview = {
      sourceRecoveryId: begun.value.id,
      token: "preview-token",
      items: [{ itemId: "restore-item", status: "restore" }]
    };
    const protectedRecord = await repository.transition({
      type: "settle-with-preview",
      recordId: begun.value.id,
      expectedRevision: begun.value.revision,
      state: "indeterminate",
      preview
    });
    if (protectedRecord.status !== "available") throw new Error(protectedRecord.status);
    const prepared = await repository.prepareExport({
      recordId: protectedRecord.value.id,
      expectedRevision: protectedRecord.value.revision
    });
    if (prepared.status !== "prepared") throw new Error(prepared.status);

    const released = await repository.confirmExportRelease({
      recordId: prepared.recordId,
      expectedRevision: prepared.sourceRevision
    });
    expect(released).toMatchObject({
      status: "released",
      recordId: protectedRecord.value.id
    });
    if (released.status !== "released") throw new Error(released.status);
    await expect(repository.read(protectedRecord.value.id)).resolves.toMatchObject({
      status: "available",
      value: {
        state: "indeterminate",
        protection: "evictable",
        userPinned: false,
        review: {
          status: "active-preview",
          preview,
          basedOnRevision: protectedRecord.value.review?.status === "active-preview"
            ? protectedRecord.value.review.basedOnRevision
            : undefined
        },
        evidenceDisposition: {
          status: "exported",
          exportedRevision: prepared.sourceRevision
        }
      }
    });
    await expect(repository.transition({
      type: "revise-preview",
      recordId: protectedRecord.value.id,
      expectedRevision: released.releasedRevision,
      preview: { ...preview, token: "must-not-revise" }
    })).resolves.toEqual({
      status: "invalid-transition",
      recordId: protectedRecord.value.id
    });
  });

  it("revision-checks prepare and confirmation without releasing stale evidence", async () => {
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000
    });
    const begun = await repository.begin(recordDraft("stale-export"));
    if (begun.status !== "available") throw new Error(begun.status);
    const protectedRecord = await repository.transition({
      type: "settle",
      recordId: begun.value.id,
      expectedRevision: begun.value.revision,
      state: "indeterminate"
    });
    if (protectedRecord.status !== "available") throw new Error(protectedRecord.status);

    await expect(repository.prepareExport({
      recordId: protectedRecord.value.id,
      expectedRevision: begun.value.revision
    })).resolves.toEqual({
      status: "revision-conflict",
      recordId: protectedRecord.value.id,
      actualRevision: protectedRecord.value.revision
    });
    await expect(repository.read(protectedRecord.value.id)).resolves.toEqual(protectedRecord);

    const prepared = await repository.prepareExport({
      recordId: protectedRecord.value.id,
      expectedRevision: protectedRecord.value.revision
    });
    if (prepared.status !== "prepared") throw new Error(prepared.status);
    const revised = await repository.transition({
      type: "set-user-pinned",
      recordId: protectedRecord.value.id,
      expectedRevision: protectedRecord.value.revision,
      userPinned: true
    });
    if (revised.status !== "available") throw new Error(revised.status);

    await expect(repository.confirmExportRelease({
      recordId: prepared.recordId,
      expectedRevision: prepared.sourceRevision
    })).resolves.toEqual({
      status: "revision-conflict",
      recordId: revised.value.id,
      actualRevision: revised.value.revision
    });
    await expect(repository.read(revised.value.id)).resolves.toEqual(revised);
  });

  it("never prepares or releases an active operation", async () => {
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000
    });
    const begun = await repository.begin(recordDraft("active-export"));
    if (begun.status !== "available") throw new Error(begun.status);
    const attempting = await repository.transition({
      type: "effect-attempting",
      recordId: begun.value.id,
      expectedRevision: begun.value.revision,
      effectId: "step-1"
    });
    if (attempting.status !== "available") throw new Error(attempting.status);

    await expect(repository.prepareExport({
      recordId: attempting.value.id,
      expectedRevision: attempting.value.revision
    })).resolves.toEqual({
      status: "active-operation",
      recordId: attempting.value.id
    });
    await expect(repository.confirmExportRelease({
      recordId: attempting.value.id,
      expectedRevision: attempting.value.revision
    })).resolves.toEqual({
      status: "active-operation",
      recordId: attempting.value.id
    });
    await expect(repository.read(attempting.value.id)).resolves.toEqual(attempting);
  });

  it.each([
    "indeterminate",
    "interrupted-with-effects"
  ] as const)("releases %s evidence without rewriting an attempting checkpoint", async (state) => {
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000
    });
    const begun = await repository.begin({
      ...recordDraft(`attempting-${state}`),
      userPinned: true
    });
    if (begun.status !== "available") throw new Error(begun.status);
    const attempting = await repository.transition({
      type: "effect-attempting",
      recordId: begun.value.id,
      expectedRevision: begun.value.revision,
      effectId: "step-1"
    });
    if (attempting.status !== "available") throw new Error(attempting.status);
    if (state === "indeterminate") {
      const settled = await repository.transition({
        type: "settle",
        recordId: attempting.value.id,
        expectedRevision: attempting.value.revision,
        state
      });
      if (settled.status !== "available") throw new Error(settled.status);
    } else {
      await repository.initialize();
    }
    const source = await repository.read(attempting.value.id);
    if (source.status !== "available") throw new Error(source.status);
    expect(source.value).toMatchObject({
      state,
      protection: "protected",
      userPinned: true,
      effects: [{ id: "step-1", state: "attempting" }]
    });
    const prepared = await repository.prepareExport({
      recordId: source.value.id,
      expectedRevision: source.value.revision
    });
    if (prepared.status !== "prepared") throw new Error(prepared.status);

    await expect(repository.confirmExportRelease({
      recordId: prepared.recordId,
      expectedRevision: prepared.sourceRevision
    })).resolves.toEqual({
      status: "released",
      recordId: source.value.id,
      exportedRevision: source.value.revision,
      releasedRevision: source.value.revision + 1
    });
    await expect(repository.read(source.value.id)).resolves.toMatchObject({
      status: "available",
      value: {
        state,
        protection: "evictable",
        userPinned: false,
        effects: [{ id: "step-1", state: "attempting" }],
        evidenceDisposition: {
          status: "exported",
          exportedRevision: source.value.revision
        }
      }
    });
  });

  it("keeps prepared evidence protected when confirmation cannot be persisted", async () => {
    const store = new InMemoryRecoveryRecordStore();
    const repository = createRecoveryRepository({ store, now: () => 1_000 });
    const begun = await repository.begin({
      ...recordDraft("failed-export"),
      userPinned: true
    });
    if (begun.status !== "available") throw new Error(begun.status);
    const protectedRecord = await repository.transition({
      type: "settle",
      recordId: begun.value.id,
      expectedRevision: begun.value.revision,
      state: "indeterminate"
    });
    if (protectedRecord.status !== "available") throw new Error(protectedRecord.status);
    const prepared = await repository.prepareExport({
      recordId: protectedRecord.value.id,
      expectedRevision: protectedRecord.value.revision
    });
    if (prepared.status !== "prepared") throw new Error(prepared.status);
    store.failNext("put", new Error("controlled export confirmation failure"));

    await expect(repository.confirmExportRelease({
      recordId: prepared.recordId,
      expectedRevision: prepared.sourceRevision
    })).resolves.toEqual({ status: "unavailable" });
    await expect(repository.read(protectedRecord.value.id)).resolves.toEqual(protectedRecord);
  });

  it("revision-checks explicit removal and never removes an active operation", async () => {
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000
    });
    const begun = await repository.begin(recordDraft("explicit-removal"));
    if (begun.status !== "available") throw new Error(begun.status);

    await expect(repository.remove({
      recordId: "explicit-removal",
      expectedRevision: begun.value.revision
    })).resolves.toEqual({
      status: "active-operation",
      recordId: "explicit-removal"
    });

    const indeterminate = await repository.transition({
      type: "settle",
      recordId: "explicit-removal",
      expectedRevision: begun.value.revision,
      state: "indeterminate"
    });
    if (indeterminate.status !== "available") throw new Error(indeterminate.status);
    await expect(repository.remove({
      recordId: "explicit-removal",
      expectedRevision: begun.value.revision
    })).resolves.toEqual({
      status: "revision-conflict",
      recordId: "explicit-removal",
      actualRevision: indeterminate.value.revision
    });

    await expect(repository.remove({
      recordId: "explicit-removal",
      expectedRevision: indeterminate.value.revision
    })).resolves.toEqual({
      status: "removed",
      recordId: "explicit-removal"
    });
    await expect(repository.read("explicit-removal")).resolves.toEqual({
      status: "missing",
      recordId: "explicit-removal"
    });
  });

  it("releases protected capacity only after successful explicit removal", async () => {
    const mib = 1024 * 1024;
    const repository = createRecoveryRepository({
      store: new InMemoryRecoveryRecordStore(),
      now: () => 1_000,
      measureBytes: () => 25 * mib
    });
    const protect = async (id: string) => {
      const begun = await repository.begin(recordDraft(id));
      if (begun.status !== "available") throw new Error(begun.status);
      const settled = await repository.transition({
        type: "settle",
        recordId: id,
        expectedRevision: begun.value.revision,
        state: "indeterminate"
      });
      if (settled.status !== "available") throw new Error(settled.status);
      return settled.value;
    };
    const first = await protect("capacity-release-1");
    await protect("capacity-release-2");
    await expect(repository.begin(recordDraft("blocked-before-removal"))).resolves.toEqual({
      status: "capacity-blocked"
    });

    await expect(repository.remove({
      recordId: first.id,
      expectedRevision: first.revision
    })).resolves.toEqual({ status: "removed", recordId: first.id });

    await expect(repository.begin(recordDraft("admitted-after-removal"))).resolves.toMatchObject({
      status: "available",
      value: { id: "admitted-after-removal" }
    });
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
