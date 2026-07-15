# A09 原子分帧安装大型 Snapshot 并窗口化显示

Labels: ready-for-agent, enhancement, architecture-refactor, performance

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-002
- US-005
- US-037-US-043
- US-096

## Decisions

- [ADR 0008](../../adr/0008-separate-background-port-from-floating-workspace.md)
- [ADR 0011](../../adr/0011-coalesce-workspace-snapshot-refreshes.md)
- [ADR 0021](../../adr/0021-bound-preview-and-write-through-work.md)
- [ADR 0026](../../adr/0026-replace-source-shape-checks-with-interface-contracts.md)
- [ADR 0038](../../adr/0038-stream-full-snapshots-and-install-them-atomically.md)

## What to build

Extend the authorized Port and sole Workspace so every hydrate, refresh, and known operation result transfers one complete Canonical Snapshot in bounded ordered frames. Assemble and validate a separate candidate, install it atomically, build indexes once, and render large bookmark collections through a bounded visible window without treating pages, events, or truncated data as bookmark truth.

## Acceptance criteria

- [ ] Every transfer starts with a strict header containing Snapshot identity, protocol version, node count, total bytes, frame count, and integrity metadata, followed by ordered frames smaller than 2 MiB each.
- [ ] The Workspace assembles a candidate separately from the installed Snapshot and validates aggregate limits, identity, sequence, duplicates, decoded counts, byte counts, integrity, and canonical schema before installation.
- [ ] Missing, duplicate, malformed, out-of-order, oversized, integrity-failed, or disconnected candidates are discarded without partial installation or event-based repair.
- [ ] A failed refresh retains the previous Snapshot as uncertain read-only state and blocks writes; an initial hydrate failure leaves no installed Snapshot and neither case starts polling or an automatic write retry.
- [ ] A known operation result references the complete transfer, and the Workspace atomically installs it before notifying subscribers or settling the caller; transfer loss after acceptance preserves transport uncertainty and no-replay behavior.
- [ ] Exceeding the complete Snapshot node or byte ceiling returns snapshot-limit-exceeded without truncation, pagination-as-truth, or native effects.
- [ ] Lookup, hierarchy, category, duplicate, and search indexes are built exactly once per installed Snapshot and reused across query and view changes.
- [ ] Large lists render a bounded visible row window while preserving keyboard navigation, selection, native ordering, and accessible result context without constructing the full DOM.
- [ ] Representative Chromium and Firefox measurements establish and document fixed aggregate node and byte ceilings before release; changing a ceiling requires equivalent memory and responsiveness evidence.
- [ ] Contract and UI tests cover boundary frames, interrupted and reordered transfer, old-Snapshot preservation, settle ordering, large-tree search reuse, and bounded rendered rows through public interfaces and visible behavior.

## Blocked by

- [A08](a08-strict-port-workspace-move-tracer.md)
