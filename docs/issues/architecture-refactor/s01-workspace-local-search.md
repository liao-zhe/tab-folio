# S01 重写 AI Search 本地搜索 MVP

Labels: ready-for-agent, enhancement, architecture-refactor, ai-search, workspace

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-005
- US-042
- US-086-US-087

## Decisions

- [ADR 0008](../../adr/0008-separate-background-port-from-floating-workspace.md)
- [ADR 0011](../../adr/0011-coalesce-workspace-snapshot-refreshes.md)
- [ADR 0022](../../adr/0022-run-the-floating-workspace-in-an-extension-origin-window.md)
- [ADR 0038](../../adr/0038-stream-full-snapshots-and-install-them-atomically.md)

## What to build

Deliver the first complete AI Search path entirely inside the extension-origin Workspace without calling a Provider. A user submits a natural-language query, reviews deterministic Bookmark Results derived from the currently installed Native Bookmark Snapshot, and explicitly opens one result using current native facts. The slice reuses the Snapshot indexes and windowed result rendering rather than creating another bookmark model.

## Acceptance criteria

- [ ] The extension-origin Workspace accepts a non-empty AI Search query and returns Bookmark Results derived only from its currently installed complete Native Bookmark Snapshot.
- [ ] Local matching uses the installed lookup and search indexes across current title, URL/domain, Category Folder, and ancestor-path context with deterministic tie breaking.
- [ ] Every Bookmark Result retains a native bookmark id and presents enough current title, domain, location, and match-reason context for an explicit user choice.
- [ ] Submitting a local search performs no Provider request, credential read, native bookmark write, or creation of a second Snapshot or category registry.
- [ ] Opening a Bookmark Result is an explicit action that resolves the native id against the current installed Snapshot and uses its native URL; a missing or changed result is not opened from stale result data.
- [ ] Installing a newer complete Snapshot invalidates or recomputes affected results, while bookmark events remain refresh hints and never patch Search facts directly.
- [ ] Query changes reuse indexes built once per installed Snapshot and window visible result rows without rebuilding the complete tree projection or full result DOM.
- [ ] Empty-query, no-result, uncertain-Snapshot, and unavailable-result states remain usable and do not enable state-dependent actions when current facts are not known.
- [ ] Deterministic Workspace contracts cover matching, ordering, Snapshot replacement, stale-result open prevention, and bounded rendering without source-text or CSS-shape assertions.

## Blocked by

- [A09](a09-streamed-atomic-snapshot-and-windowing.md)
- [A11](a11-extension-origin-workspace-cutover.md)
