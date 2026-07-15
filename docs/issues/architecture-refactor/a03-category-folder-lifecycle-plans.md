# A03 通过纯 Plan 完成分类文件夹生命周期

Labels: ready-for-agent, enhancement, architecture-refactor, bookmarks

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-009-US-012
- US-015-US-016

## Decisions

- [ADR 0001](../../adr/0001-use-bookmarks-bar-category-folders.md)
- [ADR 0003](../../adr/0003-move-bookmarks-to-uncategorized-before-deleting-categories.md)
- [ADR 0006](../../adr/0006-keep-native-bookmark-tree-interpretation-pure.md)
- [ADR 0015](../../adr/0015-allow-a-logical-uncategorized-classification-destination.md)
- [ADR 0025](../../adr/0025-resolve-category-home-from-platform-root-identity.md)

## What to build

Route the existing Category Folder create, rename, sibling reorder, and delete interactions through pure Plans derived from a fresh Canonical Tree. Keep the current execution bridge temporarily, but make it interpret the ordered Plan rather than rediscovering tree semantics.

## Acceptance criteria

- [ ] Create, rename, reorder, and delete intents produce deterministic ordered Plans with no browser I/O during planning.
- [ ] Creating or renaming a Category Folder targets only a resolved Category Home and preserves native folder identity.
- [ ] Category order is expressed only as sibling order under Category Home.
- [ ] Deleting an empty Category Folder removes only that folder.
- [ ] Deleting a non-empty Category Folder creates or reuses Uncategorized only when Apply requires it, moves contained bookmarks first, and removes the folder only after it is empty.
- [ ] All Bookmarks View is never accepted as a destination or deletion fallback.
- [ ] Missing, ambiguous, malformed, or cross-family Category Home facts reject before the temporary executor makes any native call.
- [ ] The visible Category Folder interactions complete through Plan execution and a fresh projected result.
- [ ] Contracts cover no-op, stale id, same-name folders, native partial failure, and exact ordered call traces.

## Blocked by

- [A02](a02-canonical-tree-platform-root-projection.md)

