# A16 通过一次 Migration Preview 终结旧分类 Override

Labels: ready-for-agent, enhancement, architecture-refactor, migration

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-044
- US-054
- US-079-US-080

## Decisions

- [ADR 0004](../../adr/0004-migrate-legacy-category-overrides-through-preview.md)
- [ADR 0014](../../adr/0014-own-classification-preview-lifecycle-in-one-module.md)
- [ADR 0016](../../adr/0016-keep-category-profiles-separate-from-native-category-facts.md)
- [ADR 0027](../../adr/0027-refactor-through-seven-single-executor-stages.md)
- [ADR 0033](../../adr/0033-migrate-legacy-extension-storage-copy-on-write.md)
- [ADR 0035](../../adr/0035-isolate-storage-failures-by-repository.md)

## What to build

Turn eligible legacy bookmark-category Overrides into one explicit Migration Preview without allowing them to remain Category Assignment truth. A narrow Background reader and Migration Ledger create a bounded, reviewable proposal from extension storage; the user may revise, dismiss, or explicitly Apply protected native moves. Terminal handling records the conclusion before deleting the legacy value and prevents semantic replay after crashes.

## Acceptance criteria

- [ ] With no terminal ledger entry, a bounded strict legacy reader may inspect the supported extension value only to generate Migration Preview; host-page storage is never enumerated or treated as a migration source.
- [ ] Preview generation captures current native bookmarks, Classification Basis, and id-bound Category Destinations, reports invalid or unmatched legacy entries explicitly, and performs zero native effects.
- [ ] Legacy Overrides stop participating in normal Category Assignment as soon as the migration path is installed; no normal read, write, classifier, or UI path treats them as current category truth.
- [ ] The user can revise a destination, exclude a row, dismiss the preview, or explicitly Apply, while ordinary destinations are never rebound by title and logical Uncategorized remains the only destination allowed without a native id.
- [ ] Apply submits current applicable rows as one ordered Recovery-protected operation and reconciles completed, unchanged, failed, stale, rejected, partial, and indeterminate results without automatic retry.
- [ ] Applied, dismissed, empty, and conclusively invalid conclusions become terminal only after the new state or conclusion is durably written and read back; unresolved partial or indeterminate work is not falsely finalized.
- [ ] A terminal Migration Ledger entry is committed before legacy-key deletion, wins over a leftover old value after restart, and permits only cleanup retry rather than preview or native-write replay.
- [ ] Migration Ledger failure stops legacy read, transform, deletion, and replay while leaving verified native bookmark reads and unrelated manual management available.
- [ ] The legacy writer is removed, and the narrow read-only upgrade reader has one documented retirement condition based on supported direct-upgrade versions rather than elapsed time.
- [ ] Deterministic contracts cover apply, dismiss, empty, invalid, ambiguous destinations, stale basis, every copy-on-write crash point, cleanup failure, partial and indeterminate Outcomes, restart, and zero host-page migration access.

## Blocked by

- [A12](a12-versioned-preferences-category-repositories.md)
- [A14](a14-local-classification-preview.md)
