# A14 用本地规则完成 Classification Preview 全流程

Labels: ready-for-agent, enhancement, architecture-refactor, classification

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-044-US-045
- US-047-US-053

## Decisions

- [ADR 0002](../../adr/0002-preview-batch-classification-before-write-through.md)
- [ADR 0013](../../adr/0013-separate-classification-preview-from-provider-access.md)
- [ADR 0014](../../adr/0014-own-classification-preview-lifecycle-in-one-module.md)
- [ADR 0015](../../adr/0015-allow-a-logical-uncategorized-classification-destination.md)
- [ADR 0016](../../adr/0016-keep-category-profiles-separate-from-native-category-facts.md)
- [ADR 0021](../../adr/0021-bound-preview-and-write-through-work.md)

## What to build

Deliver the caller-oriented Classification Preview Module and its complete local-rule workflow: generate a deterministic proposal for every selected native bookmark, revise or exclude rows, reconcile against sole-Workspace Snapshots, explicitly Apply applicable moves through the protected Dispatcher, and merge ordered Outcomes back into the review. This slice performs no Provider network work; A15 adds the optional overlay without changing the lifecycle.

## Acceptance criteria

- [ ] Generate captures one stable, ordered, duplicate-free set of at most 1,000 existing native bookmark ids and gives every item a complete deterministic local proposal before editing begins.
- [ ] Each item retains Classification Basis sufficient to detect changes in native identity, title, URL, parent, and ancestor path without copying or mutating the Workspace Snapshot.
- [ ] A destination is either one existing Category Folder native id or logical Uncategorized; ordinary targets are never rebound by title, and preview generation creates no native folder or bookmark.
- [ ] The user can revise a destination or exclude an item, with a manual revision reconfirming the item against the current Snapshot rather than silently accepting stale facts.
- [ ] Snapshot reconciliation marks changed items stale, missing bookmarks unavailable, deleted targets invalid, and already-satisfied assignments unchanged; a target rename with stable id updates display only.
- [ ] Apply submits only currently applicable rows as one Recovery-protected queued operation while preserving exactly one ordered report result for every preview item.
- [ ] Completed and unchanged rows settle, known failed or stale rows remain reviewable, and a rejected operation preserves the preview without claiming native change.
- [ ] An indeterminate submitted row becomes outcome-unknown and cannot be reapplied from the same preview; a later observed match cannot be attributed to the uncertain operation.
- [ ] Only one generation or Apply is active; lifecycle behavior for generate, revise, apply, clear, subscribe, cancel, and dispose ignores late local work but never cancels an already accepted write.
- [ ] Module and UI contracts demonstrate generate, revise, reconciliation, explicit Apply, ordered merging, cancellation, disposal, and logical Uncategorized using deterministic Workspace and local-rule adapters with no Provider, Storage, Runtime, DOM, or browser I/O inside the Module.

## Blocked by

- [A07](a07-restore-preview-and-legacy-executor-removal.md)
- [A11](a11-extension-origin-workspace-cutover.md)
