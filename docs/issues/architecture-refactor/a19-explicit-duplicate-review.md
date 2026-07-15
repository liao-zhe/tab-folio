# A19 用 Duplicate Review 显式清理潜在重复项

Labels: ready-for-agent, enhancement, architecture-refactor, duplicates, recovery

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-066-US-075

## Decisions

- [ADR 0018](../../adr/0018-separate-import-identity-from-url-duplicates.md)
- [ADR 0028](../../adr/0028-persist-recovery-before-native-writes.md)
- [ADR 0029](../../adr/0029-replace-automatic-deduplication-with-explicit-review.md)
- [ADR 0036](../../adr/0036-checkpoint-every-native-effect-before-continuing.md)

## What to build

Replace every remaining notion of duplicate cleanup with a dedicated Duplicate Review. The Module derives Potential Duplicate Groups as read-only canonical facts, recommends but does not choose a keeper for the user, reconciles reviewed membership against a fresh Snapshot, and submits only explicitly confirmed deletions through the canonical queue and Recovery protocol.

## Acceptance criteria

- [ ] Hydrate, refresh, Import cleanup, and Preview disposal perform zero duplicate deletions; only an explicitly applied Duplicate Review can remove an existing native bookmark.
- [ ] Generate uses a fresh complete Snapshot to group two or more existing HTTP(S) bookmarks by Canonical Bookmark URL while preserving native id, title, parent, sibling basis, and current location for review.
- [ ] Group membership is presented as potential duplication rather than semantic equality, and bookmarks in different folders or with different titles are never merged, moved, or renamed automatically.
- [ ] Each group recommends the earliest `dateAdded` member as keeper, falling back deterministically to Native Bookmark Tree order when dates are missing or tied; the user can choose another keeper or exclude the group.
- [ ] Every included group retains at least one member, and the UI shows selected native ids, titles, locations, and total deletion count before requiring explicit confirmation.
- [ ] Reconciliation compares id, title, Canonical Bookmark URL, parent, and sibling basis against a fresh Snapshot; changed members become stale and remain excluded until a new review or explicit reconfirmation.
- [ ] Apply submits one ordered delete operation through the sole Dispatcher and FIFO queue only after confirmation, with no independent executor or generic Preview apply interface.
- [ ] The complete destructive Recovery Record is durable before deletion and every native call is checkpointed; unavailable Recovery returns `backup-unavailable` with zero delete calls.
- [ ] Partial and indeterminate outcomes stop without continuation or retry, install any known fresh Snapshot before settle, and expose unresolved recovery only through the accepted Restore Preview rules.
- [ ] Module, Workspace, and fault-injection contracts cover keeper revision, at-least-one retention, stale reconciliation, explicit confirmation, exact deletion calls, restart, partial and indeterminate outcomes, and absence of automatic deletion.

## Blocked by

- [A18](a18-two-read-import-apply.md)
