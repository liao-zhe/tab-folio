# A18 用两次树读取应用 Import Preview

Labels: ready-for-agent, enhancement, architecture-refactor, import, runtime, recovery

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-031-US-036
- US-053
- US-061
- US-064-US-065
- US-069-US-073

## Decisions

- [ADR 0009](../../adr/0009-model-write-through-outcomes-explicitly.md)
- [ADR 0018](../../adr/0018-separate-import-identity-from-url-duplicates.md)
- [ADR 0020](../../adr/0020-own-import-preview-lifecycle-separately.md)
- [ADR 0021](../../adr/0021-bound-preview-and-write-through-work.md)
- [ADR 0028](../../adr/0028-persist-recovery-before-native-writes.md)
- [ADR 0036](../../adr/0036-checkpoint-every-native-effect-before-continuing.md)

## What to build

Complete Import Preview with one authoritative queued Apply operation. Background revalidates the reviewed candidates against one fresh tree, creates eligible bookmarks sequentially while updating in-memory node, destination, and Canonical Bookmark URL indexes, then performs exactly one final full tree read. The Module installs the known final Snapshot and merges one ordered result for every reviewed candidate without retrying uncertainty.

## Acceptance criteria

- [ ] Apply accepts only explicitly confirmed, currently writable candidates from one Import Preview and submits at most 1,000 ordered items as one FIFO Write-through Operation.
- [ ] The operation performs exactly two full Native Bookmark Tree reads: one before reconciliation and planning and one after all attempted effects for the final known outcome.
- [ ] Between the two reads, sequential creates update in-memory native-id, Category Folder, sibling, and Canonical Bookmark URL indexes; the operation never rereads or retransmits the complete tree per item.
- [ ] Fresh reconciliation catches bookmarks added after preview and preserves the exact ordered item-result union `created | duplicate-in-source | duplicate-existing | excluded | rejected | failed`, with one result for every Preview item.
- [ ] An existing Category Destination remains bound by native id, logical Uncategorized is created or reused only during Apply, and missing ordinary targets are rejected without title-based rebinding.
- [ ] Before the first create, Background durably persists the complete Recovery Record; every browser API call is checkpointed `pending -> attempting -> succeeded|failed` before the next effect begins.
- [ ] Recovery persistence, capacity, or pre-call checkpoint failure returns `rejected: backup-unavailable` with zero unprotected native calls; post-call checkpoint failure stops immediately as `indeterminate`.
- [ ] `completed | partial | rejected` outcomes carry the final fresh Snapshot, which the Workspace installs before subscribers run or Apply settles; ordered Module state retains only work that remains reviewable.
- [ ] An indeterminate submitted item becomes outcome-unknown and cannot be retried from the same Preview; after refresh, continuing requires a newly generated Preview rather than inferred attribution.
- [ ] Deterministic contracts assert the exact two-read count, item order, duplicate races, destination deletion, sequential index updates, native-call counts, disconnect, worker restart, partial failure, and no automatic replay.

## Blocked by

- [A17](a17-strict-import-preview-load.md)
