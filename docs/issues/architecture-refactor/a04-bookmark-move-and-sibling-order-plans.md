# A04 通过纯 Plan 完成书签移动与同级排序

Labels: ready-for-agent, enhancement, architecture-refactor, bookmarks

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-006
- US-008
- US-013-US-014
- US-066

## Decisions

- [ADR 0006](../../adr/0006-keep-native-bookmark-tree-interpretation-pure.md)
- [ADR 0007](../../adr/0007-serialize-tabfolio-write-through-operations.md)
- [ADR 0025](../../adr/0025-resolve-category-home-from-platform-root-identity.md)
- [ADR 0029](../../adr/0029-replace-automatic-deduplication-with-explicit-review.md)

## What to build

Route drag, directional reorder, and cross-category bookmark moves through Canonical Tree Plans. The complete interaction must start from a visible bookmark intent, validate current native facts, execute an ordered native move through the temporary bridge, and refresh the projection without using a UI tree copy as authority.

## Acceptance criteria

- [ ] Moving an Unassigned Bookmark or a bookmark in a deep native folder into a Category Folder changes its native parent and then refreshes from a fresh tree.
- [ ] Reorder Plans operate only between siblings under one native parent and compute native indices without inventing global All Bookmarks order.
- [ ] Cross-category moves and same-parent upward or downward moves preserve unaffected sibling order.
- [ ] All Bookmarks View, stale folder ids, non-folder destinations, separators, and unavailable Category Home facts reject with zero native calls.
- [ ] Planning is pure and uses the same Canonical Tree facts as rendering; the executor does not repeat title lookup, first-child fallback, or independent tree walking.
- [ ] Hydrate, refresh, legacy import cleanup, and move completion no longer perform automatic duplicate deletion.
- [ ] UI/workflow contracts cover drag, button reorder, cross-parent move, no-op, stale source, and failure refresh behavior.
- [ ] The golden-path fixtures assert exact call order and the final Chromium and Firefox projections.

## Blocked by

- [A02](a02-canonical-tree-platform-root-projection.md)

