# A05 让手工写入进入唯一 Dispatcher 与 FIFO 队列

Labels: ready-for-agent, enhancement, architecture-refactor, runtime

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-031-US-036

## Decisions

- [ADR 0007](../../adr/0007-serialize-tabfolio-write-through-operations.md)
- [ADR 0009](../../adr/0009-model-write-through-outcomes-explicitly.md)
- [ADR 0011](../../adr/0011-coalesce-workspace-snapshot-refreshes.md)
- [ADR 0027](../../adr/0027-refactor-through-seven-single-executor-stages.md)

## What to build

Create the Background operation union, canonical Dispatcher, full-operation FIFO single-writer queue, and sole Native Bookmark Adapter. Move every manual Category Folder and bookmark write behind this path while temporary callers only translate intents and dispatch them.

## Acceptance criteria

- [ ] Create, rename, delete, move, reorder, and manual save operations enter one closed operation union and one FIFO queue.
- [ ] An operation reads one fresh tree for its Plan, executes its effects sequentially, and prevents reads that require current facts from overtaking an active write.
- [ ] Only one Native Bookmark Adapter can call the browser bookmarks API; no handler or UI caller retains a direct native-write path.
- [ ] Results distinguish `completed | partial | rejected | indeterminate`, while Runtime transport failure remains a separate type.
- [ ] Batch-capable operations preserve input order and return exactly one typed item result per input.
- [ ] A known final result includes a fresh post-operation Snapshot; its consumer installs that Snapshot before notifying subscribers or settling the initiating call.
- [ ] Neither rejected, partial, indeterminate, nor disconnected operations are automatically retried, continued, or replayed.
- [ ] Queue contracts use controlled delays and failures to prove FIFO order, no interleaving, write priority, and exact native-call counts without sleeps.
- [ ] Every compatibility entry is documented as a translator into this Dispatcher with a named removal issue; none interprets or executes a Plan independently.

## Blocked by

- [A03](a03-category-folder-lifecycle-plans.md)
- [A04](a04-bookmark-move-and-sibling-order-plans.md)

