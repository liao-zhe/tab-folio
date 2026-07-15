# A02 以平台根身份投影原生书签事实

Labels: ready-for-agent, enhancement, architecture-refactor, bookmarks

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-001-US-008
- US-015-US-017
- US-066
- US-089-US-091

## Decisions

- [ADR 0001](../../adr/0001-use-bookmarks-bar-category-folders.md)
- [ADR 0006](../../adr/0006-keep-native-bookmark-tree-interpretation-pure.md)
- [ADR 0016](../../adr/0016-keep-category-profiles-separate-from-native-category-facts.md)
- [ADR 0025](../../adr/0025-resolve-category-home-from-platform-root-identity.md)
- [ADR 0031](../../adr/0031-build-separate-artifacts-for-each-browser-family.md)

## What to build

Introduce the pure Canonical Tree read path and use it to feed the existing visible bookmark surface. One fresh native tree must produce semantic node facts, Category Home resolution, Category Folder and All Bookmarks projections, Unassigned Bookmark facts, duplicate facts, and reusable indexes without browser, Runtime, Storage, Provider, or DOM access.

## Acceptance criteria

- [ ] Platform adapters preserve `bookmark`, `folder`, `separator`, and root-role semantics instead of inferring kind from title or child shape.
- [ ] Chromium resolves the bookmarks bar from its accepted role or validated `0 -> 1` identity; Firefox resolves `root________ -> toolbar_____` and preserves separators.
- [ ] Category Home resolution returns `resolved | missing | ambiguous | malformed | unsupported-platform` and never falls back to a localized title, first child, or caller-selected platform.
- [ ] Only direct Category Home folders become Category Folders; All Bookmarks View aggregates every readable bookmark and is never represented as a native folder.
- [ ] Bookmarks outside Category Folders remain visible as Unassigned Bookmarks, including bookmarks in deep or non-toolbar folders.
- [ ] Missing or malformed Category Home leaves All Bookmarks readable, produces an empty Category Folder projection, and exposes a typed reason that later Plans can reject.
- [ ] Lookup, hierarchy, category, duplicate, and search inputs are derived from the same fresh tree with deterministic ordering.
- [ ] Hydration and refresh perform zero native writes and never delete a Potential Duplicate Group.
- [ ] Pure contracts cover both platform fixtures and cross-family negative fixtures; the module imports no browser, Runtime, Storage, Provider, or UI API.

## Blocked by

- [A01](a01-bookmark-golden-path-contract-gate.md)

