# A07 为破坏性操作提供 Restore Preview 并移除旧执行器

Labels: ready-for-agent, enhancement, architecture-refactor, recovery

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-033-US-034
- US-072-US-075

## Decisions

- [ADR 0009](../../adr/0009-model-write-through-outcomes-explicitly.md)
- [ADR 0027](../../adr/0027-refactor-through-seven-single-executor-stages.md)
- [ADR 0028](../../adr/0028-persist-recovery-before-native-writes.md)
- [ADR 0036](../../adr/0036-checkpoint-every-native-effect-before-continuing.md)

## What to build

Complete the recovery workflow for delete, batch, partial, drifted, and indeterminate operations. Generate a conflict-aware Restore Preview from durable evidence and current native facts, let the user revise and explicitly Apply compensating work, then remove the last legacy Executor and native-write bypass.

## Acceptance criteria

- [ ] Eligible Recovery Records generate ordered Restore Preview items classified as `restore | already-restored | conflict | unavailable | excluded` from a fresh tree.
- [ ] Delete, batch, partial, drifted, and indeterminate operations never offer unsafe Direct Undo and instead expose the appropriate review state.
- [ ] The user can exclude an item, inspect conflicts and changed locations, and explicitly confirm Apply; no restore effect runs during preview generation.
- [ ] Restore Apply is a new FIFO operation protected by a new Recovery Record, and recreated nodes are allowed to receive new native ids.
- [ ] Missing parents and same-name replacement folders are not rebound by title; conflicted or unavailable items remain unresolved.
- [ ] Background restart never resumes an unfinished Plan. Any persisted `attempting` step remains uncertain even if a fresh tree appears to match the old intent.
- [ ] Protected-record retention and user removal/export behavior keep later writes blocked while recovery evidence exceeds the configured budget.
- [ ] Fault-injection contracts cover restart and every batch boundary, proving no replay, compensation, or next effect after an indeterminate checkpoint.
- [ ] The legacy independent Executor and every native-write bypass are deleted; repository-wide verification proves all native effects enter the canonical Dispatcher, queue, Recovery protocol, and sole Native Bookmark Adapter.

## Blocked by

- [A06](a06-durable-recovery-and-direct-undo.md)

