# A01 建立可执行的书签黄金路径合约门禁

Labels: ready-for-agent, enhancement, architecture-refactor, testing

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-096

## Decisions

- [ADR 0026](../../adr/0026-replace-source-shape-checks-with-interface-contracts.md)
- [ADR 0027](../../adr/0027-refactor-through-seven-single-executor-stages.md)
- [ADR 0031](../../adr/0031-build-separate-artifacts-for-each-browser-family.md)

## What to build

Establish the executable contract harness that every later refactor slice will extend. Drive one narrow bookmark-management path from representative Chromium and Firefox trees through deterministic adapters, hydration, a Category Folder create intent, a native call trace, and the refreshed visible projection. This slice characterizes current production behavior without changing it.

## Acceptance criteria

- [ ] The repository has one documented command that runs type checking and the new architecture contract suite with a failing exit code on any failure.
- [ ] Vitest runs deterministic tests without a live browser, network service, real clock, random native ids, or timing sleeps.
- [ ] In-memory adapters can control native trees, clock, ids, invalidation, persistence failures, Provider responses, Runtime disconnects, and native-call outcomes as later issues need them.
- [ ] Chromium and Firefox fixtures cover valid roots, malformed roots, missing Category Home, deep bookmarks, and Firefox separators.
- [ ] A golden-path contract demonstrates `hydrate -> create Category Folder -> refresh projection` and asserts the ordered native-call trace.
- [ ] An invalid-root contract preserves readable bookmarks and asserts zero native write calls.
- [ ] Existing production behavior and packaging remain unchanged in this slice.
- [ ] No new test asserts source text, private helper names, CSS spelling, or generated-file string shape.

## Blocked by

None - can start immediately.

