# A06 为精确单项操作提供持久恢复与 Direct Undo

Labels: ready-for-agent, enhancement, architecture-refactor, recovery

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-069-US-073
- US-074-US-075

## Decisions

- [ADR 0028](../../adr/0028-persist-recovery-before-native-writes.md)
- [ADR 0035](../../adr/0035-isolate-storage-failures-by-repository.md)
- [ADR 0036](../../adr/0036-checkpoint-every-native-effect-before-continuing.md)

## What to build

Protect exact, single-item manual operations with a versioned Recovery Repository and durable per-effect checkpoints. Expose Direct Undo only for completed operations with an exact inverse and a still-matching after-state; run Undo as a new protected queued operation.

## Acceptance criteria

- [ ] The same fresh tree used for planning supplies the pre-operation facts, ordered Plan, and expected after-state written to the Recovery Record.
- [ ] A complete Recovery Record is persisted, read back through the production decoder, and marked active/protected before the first native effect.
- [ ] Each native call is preceded by a durable `attempting` checkpoint and followed by a durable `succeeded` or `failed` checkpoint before another effect may start.
- [ ] Failure to persist or decode the initial record, satisfy protected-record capacity, or persist the pre-call checkpoint returns `rejected: backup-unavailable` with zero native calls.
- [ ] Failure to persist the post-call checkpoint stops immediately as `indeterminate`; the operation neither retries the call nor starts another effect.
- [ ] Recovery retention enforces 30 records, 30 days, and 50 MiB while protecting active, interrupted-with-effects, indeterminate, active-preview, and user-pinned records; protected exhaustion blocks later native writes.
- [ ] Direct Undo appears only for a known `completed` operation whose exact inverse is representable and whose expected after-state still matches a fresh tree.
- [ ] Undo is dispatched through the same FIFO queue, creates its own Recovery Record, and yields the normal typed Outcome and fresh Snapshot.
- [ ] Fault-injection contracts cover every checkpoint boundary, repository quota/unavailable states, after-state drift, and exact native-call counts.

## Blocked by

- [A05](a05-single-dispatcher-fifo-manual-writes.md)
