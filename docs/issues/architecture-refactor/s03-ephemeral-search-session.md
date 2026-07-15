# S03 保持 Search Session 短暂且只读

Labels: ready-for-agent, enhancement, architecture-refactor, ai-search, privacy

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-002
- US-038
- US-086-US-088

## Decisions

- [ADR 0011](../../adr/0011-coalesce-workspace-snapshot-refreshes.md)
- [ADR 0022](../../adr/0022-run-the-floating-workspace-in-an-extension-origin-window.md)
- [ADR 0032](../../adr/0032-let-background-own-versioned-storage-repositories.md)
- [ADR 0040](../../adr/0040-keep-diagnostics-local-and-user-exported.md)

## What to build

Add a short-lived, read-only Search Session above S02 so a user can refine the immediately preceding result set with a Follow-up Query or intentionally start a fresh search. Session context exists only in the live Workspace, is reconciled with each newly installed Snapshot, and sends only the bounded privacy projection needed for the current refinement. It is not chat history, a user profile, or bookmark mutation state.

## Acceptance criteria

- [ ] After a completed search, the Workspace accepts a Follow-up Query that can refine the previous candidates or explicitly start again from the current complete Snapshot.
- [ ] Follow-up context is bounded to the current query, the immediately preceding query, and at most five previously shown candidate references; older turns are not accumulated.
- [ ] Any Provider-bound follow-up reuses request-scoped opaque ids and S02's privacy projection rather than sending credentials, stable native ids, unrelated bookmarks, page context, or a full conversation transcript.
- [ ] Search Session state exists only in live Workspace memory and is never written to `storage.local`, `storage.session`, IndexedDB, sync storage, diagnostics, or a support bundle.
- [ ] Closing the search surface, starting a clean search, closing the floating window, disposing the Workspace, or reloading the extension clears the entire Search Session.
- [ ] A newly installed Snapshot revalidates prior Bookmark Results by native id; missing or changed candidates are unavailable for refinement or opening until current results are produced.
- [ ] Bookmark invalidations only request a coalesced full refresh and never mutate candidates or advance a synthetic Search Session revision.
- [ ] Follow-up generation, cancellation, fallback, and disposal remain read-only and cannot create, move, rename, delete, open, or save any bookmark or Web Suggestion automatically.
- [ ] Deterministic contracts cover refine-previous, fresh-search, five-candidate bounding, Snapshot replacement, every clearing trigger, late Provider results, and absence of persisted query data.

## Blocked by

- [S02](s02-background-provider-bookmark-search.md)
