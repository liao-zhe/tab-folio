# A11 原子切换到 extension-origin 单窗口

Labels: ready-for-agent, enhancement, architecture-refactor, security

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-019-US-022
- US-039
- US-080
- US-093

## Decisions

- [ADR 0022](../../adr/0022-run-the-floating-workspace-in-an-extension-origin-window.md)
- [ADR 0024](../../adr/0024-authorize-and-decode-every-runtime-operation.md)
- [ADR 0027](../../adr/0027-refactor-through-seven-single-executor-stages.md)
- [ADR 0030](../../adr/0030-bind-page-saving-to-an-explicit-originating-context.md)
- [ADR 0037](../../adr/0037-set-browser-minimums-at-the-shared-capability-floor.md)
- [ADR 0039](../../adr/0039-release-one-architecture-and-forward-fix.md)

## What to build

Promote the internal tracer into the only production Workspace and move every currently supported visible workflow into one singleton extension-origin window. Complete Stage 4 as an atomic security cutover: once the new surface passes its contracts, remove host-page rendering, page-storage fallback, tab broadcast, legacy Runtime entry points, injected controls and styles, and the permissions retained only for injection. No production artifact may contain both surfaces.

## Acceptance criteria

- [ ] Clicking the browser Action opens or focuses exactly one extension-origin Workspace window across normal browser windows, and closing it disposes its Workspace and short-lived page context.
- [ ] The extension-origin surface preserves every currently supported bookmark-management workflow and uses the sole Port, Workspace Snapshot, Dispatcher, queue, Recovery path, and Native Bookmark Adapter.
- [ ] Bookmark management remains available when page saving is unsupported or its Originating Page Context is invalid, with Save clearly unavailable rather than guessed.
- [ ] Host pages receive no Native Bookmark Snapshot, Preview state, Provider state, storage fallback, invalidation broadcast, native command, or rendered bookmark-management controls after cutover.
- [ ] The packaged manifests require only `activeTab`, `bookmarks`, and `storage` for core behavior, plus separately requested optional Provider origins; `tabs`, `scripting`, `<all_urls>`, and page-storage authority are absent.
- [ ] The former host-page UI, page-storage bridge, injected overlay lifecycle, tab broadcast path, legacy message execution path, and injection-only build and styling assets are removed in the same accepted cutover.
- [ ] Structured artifact and behavior checks prove that each production package contains one active Workspace surface and cannot select, revive, or mirror writes to a legacy surface.
- [ ] Chromium and Firefox internal packaged tests cover open, focus, cross-window rebind, hydrate, manual move, page-context Save, reconnect, close, unsupported page, and authorized top-level connection behavior.
- [ ] UI tests cover real interaction, responsive sizing, keyboard navigation, focus management, accessibility, and untrusted bookmark text rendering within the extension-origin boundary.
- [ ] No intermediate Stage 4 artifact is released; a failure stops the cutover until a corrected single-path artifact passes the same contracts.

## Blocked by

- [A09](a09-streamed-atomic-snapshot-and-windowing.md)
- [A10](a10-originating-page-context-save.md)
