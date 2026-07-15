# A22 产出唯一架构的 Chromium/Firefox 发布候选

Labels: ready-for-agent, enhancement, architecture-refactor, release, testing

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-089-US-093
- US-096

## Decisions

- [ADR 0026](../../adr/0026-replace-source-shape-checks-with-interface-contracts.md)
- [ADR 0027](../../adr/0027-refactor-through-seven-single-executor-stages.md)
- [ADR 0031](../../adr/0031-build-separate-artifacts-for-each-browser-family.md)
- [ADR 0037](../../adr/0037-set-browser-minimums-at-the-shared-capability-floor.md)
- [ADR 0039](../../adr/0039-release-one-architecture-and-forward-fix.md)
- [ADR 0040](../../adr/0040-keep-diagnostics-local-and-user-exported.md)

## What to build

Produce the coordinated Chromium and Firefox release candidate from the completed target architecture. Each artifact fixes Browser Family at build time, carries the browser-appropriate manifest and Background form, contains one Dispatcher, Executor, Native Bookmark Adapter, Workspace Snapshot path, and current Repository schema set, and passes the complete ordered gate as the exact bytes intended for distribution.

## Acceptance criteria

- [ ] One release command produces separately named Chromium and Firefox packages plus checksums from shared core and browser-specific structured manifest overlays without one target overwriting the other.
- [ ] Chromium declares Chrome 102 and an MV3 module service worker; Firefox declares Firefox 115.0 and MV3 module background scripts without copying Chromium's unsupported Background declaration.
- [ ] Browser Family is an allowlisted compile-time constant selected at the composition root, cannot be supplied by Runtime callers, and a mismatched or malformed platform tree fails closed with zero native writes.
- [ ] Each production artifact contains exactly one active extension-origin surface, Dispatcher, FIFO single-writer queue, Native Bookmark Adapter, Workspace Snapshot path, and current Repository schema path, with no legacy Executor, injected UI, mirrored write, dual reader, or runtime architecture flag.
- [ ] The ordered release gate passes type checking, both builds, pure contracts, Background/Workspace and Provider security contracts, packaged integration, visual regression, accessibility, diagnostic canaries, and final smoke before packaging is accepted.
- [ ] Disposable-profile smoke runs independently against the exact candidate package in Chromium and Firefox and covers open/focus, hydrate, create, move, reorder, small Import, reconnect, storage, optional Provider permission, and local support export.
- [ ] Artifact inspection and smoke validate the exact packages later distributed; no rebuild, manifest rewrite, or behavior-changing postprocessing occurs after validation and checksum generation.
- [ ] Chromium and Firefox form one coordinated release: failure of either target, privacy canary, migration contract, or package inspection blocks the shared version rather than publishing one browser family alone.
- [ ] Store phased rollout distributes identical validated bits to every cohort; an incident stops rollout and ships a higher-version forward fix without schema downgrade, reverse dual-write, old-reader shadow, or restoration of a second architecture.
- [ ] Release evidence and notes record minimum versions and irreversible schema transitions, exclude Safari and unsupported older browsers, and rely on executable contracts and packaged behavior rather than source text, CSS spelling, or generated-string checks.

## Blocked by

- [A20](a20-portable-bookmark-backup.md)
- [A21](a21-local-diagnostics-support-bundle.md)
