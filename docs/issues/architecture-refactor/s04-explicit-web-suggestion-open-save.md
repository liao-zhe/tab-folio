# S04 显式打开或保存未验证 Web Suggestion

Labels: ready-for-agent, enhancement, architecture-refactor, ai-search, bookmarks, security

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-031-US-036
- US-086-US-087

## Decisions

- [ADR 0005](../../adr/0005-do-not-live-verify-ai-web-suggestions.md)
- [ADR 0007](../../adr/0007-serialize-tabfolio-write-through-operations.md)
- [ADR 0009](../../adr/0009-model-write-through-outcomes-explicitly.md)
- [ADR 0024](../../adr/0024-authorize-and-decode-every-runtime-operation.md)
- [ADR 0028](../../adr/0028-persist-recovery-before-native-writes.md)

## What to build

Make Bookmark Results and Web Suggestions actionable without giving the Provider authority. A Bookmark Result can be explicitly opened from its current native URL. A separately labeled Web Suggestion can be explicitly opened or saved to a user-selected Category Destination only after strict URL validation; saving enters the canonical Dispatcher, FIFO queue, Recovery protocol, and Snapshot settle path as a normal native write.

## Acceptance criteria

- [ ] Bookmark Results and Web Suggestions are rendered in visibly distinct saved versus unsaved/unverified groups with separate explicit actions.
- [ ] Opening a Bookmark Result resolves its native id against the current Snapshot and opens only that native URL; model-supplied bookmark URLs are never trusted.
- [ ] Opening a Web Suggestion requires a direct user action and accepts only an absolute HTTP(S) URL without credentials or control characters; invalid suggestions remain non-actionable.
- [ ] Web Suggestion display and open perform no live verification, preflight fetch, redirect following, automatic navigation, or background page-content request.
- [ ] Saving a Web Suggestion requires a direct user action and an explicit Category Destination, and uses a dedicated strict provider-originated URL intent rather than Originating Page Context.
- [ ] Save enters the sole Dispatcher and FIFO queue, plans from a fresh tree, persists Recovery before its first native effect, and checkpoints every browser API call.
- [ ] `completed | partial | rejected` save outcomes install their known fresh Snapshot before subscribers run or the initiating call settles; transport failure remains distinct.
- [ ] An `indeterminate` result, lost response, or transfer failure never triggers automatic retry, replay, compensation, or a second create attempt.
- [ ] Provider output alone can never open or save a suggestion, choose a Category Destination, bypass Runtime validation, or invoke the Native Bookmark Adapter.
- [ ] Interaction and contract tests cover explicit Bookmark Result open, Web Suggestion open and save, invalid URLs, missing destinations, recovery failure, partial and indeterminate outcomes, and exact native-call counts.

## Blocked by

- [A05](a05-single-dispatcher-fifo-manual-writes.md)
- [A11](a11-extension-origin-workspace-cutover.md)
- [S02](s02-background-provider-bookmark-search.md)
