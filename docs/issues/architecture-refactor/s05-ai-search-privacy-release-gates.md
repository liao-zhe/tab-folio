# S05 建立 AI Search 双浏览器隐私与发布门禁

Labels: ready-for-agent, enhancement, architecture-refactor, ai-search, privacy, testing

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-086-US-092
- US-094
- US-096

## Decisions

- [ADR 0023](../../adr/0023-confine-provider-credentials-and-network-access-to-background.md)
- [ADR 0024](../../adr/0024-authorize-and-decode-every-runtime-operation.md)
- [ADR 0026](../../adr/0026-replace-source-shape-checks-with-interface-contracts.md)
- [ADR 0031](../../adr/0031-build-separate-artifacts-for-each-browser-family.md)
- [ADR 0037](../../adr/0037-set-browser-minimums-at-the-shared-capability-floor.md)
- [ADR 0040](../../adr/0040-keep-diagnostics-local-and-user-exported.md)

## What to build

Turn S01-S04 into a releasable AI Search capability by adding executable privacy, security, interaction, and packaged-browser gates. The same feature behavior must pass in the separately compiled Chromium and Firefox artifacts with their real Background forms, strict Runtime boundary, exact optional Provider permission, local fallback, ephemeral session, and explicit result actions. This issue gates the AI Search capability; A22 remains responsible for the complete product release candidate.

## Acceptance criteria

- [ ] One ordered gate runs type checking, both browser builds, pure Search contracts, Background/Workspace contracts, Provider security integration, UI interaction, accessibility, and packaged-browser AI Search smoke.
- [ ] Provider security integration uses a local mock server and synthetic bookmarks; CI uses no real API key, external Provider, developer browser profile, or uncontrolled network service.
- [ ] Privacy canaries prove that requests exclude page body, cookies, history, unrelated tree state, raw Import Source, and unprojected private fields while credentials never cross into Workspace state.
- [ ] Runtime contracts cover authorized caller handshake, malformed and oversized search input, incompatible protocol, replay ids, disconnect, cancellation, and zero Provider or native calls after rejection.
- [ ] Diagnostic and exact-export canaries follow ADR 0040 and exclude Provider Origin, credentials, Authorization, search queries, bookmark content, native ids, Provider bodies, raw errors, and installation fingerprints.
- [ ] Packaged Chromium and Firefox tests exercise local results, Provider results, permission denial, malformed response fallback, ephemeral follow-up clearing, Bookmark Result open, and explicit Web Suggestion open/save.
- [ ] Each packaged test uses the exact artifact intended for later release, a disposable profile, the compile-time Browser Family, the correct MV3 Background form, and the declared Chrome 102 or Firefox 115.0 capability floor.
- [ ] AI Search is blocked from feature release if either browser target, privacy boundary, local fallback, accessibility flow, or explicit-action invariant fails; Chromium-only smoke is not sufficient evidence.
- [ ] The accepted feature performs no Web Suggestion live verification, automatic result opening/saving, persistent Search history, analytics, telemetry, crash upload, or remote logging.
- [ ] All gates assert public Module, Adapter, Runtime, UI, and packaged behavior; no new gate searches production source text, private helper names, generated strings, CSS spelling, or Safari-specific output.

## Blocked by

- [A15](a15-provider-classification-overlay.md)
- [S01](s01-workspace-local-search.md)
- [S02](s02-background-provider-bookmark-search.md)
- [S03](s03-ephemeral-search-session.md)
- [S04](s04-explicit-web-suggestion-open-save.md)
