# S02 重写 Provider Bookmark Search 与安全 fallback

Labels: ready-for-agent, enhancement, architecture-refactor, ai-search, provider, security

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-081
- US-083
- US-085-US-088

## Decisions

- [ADR 0005](../../adr/0005-do-not-live-verify-ai-web-suggestions.md)
- [ADR 0013](../../adr/0013-separate-classification-preview-from-provider-access.md)
- [ADR 0023](../../adr/0023-confine-provider-credentials-and-network-access-to-background.md)
- [ADR 0024](../../adr/0024-authorize-and-decode-every-runtime-operation.md)
- [ADR 0040](../../adr/0040-keep-diagnostics-local-and-user-exported.md)

## What to build

Add Provider-assisted bookmark search through the Background-owned Provider boundary while preserving S01 as a complete local baseline. The Workspace submits a strict search intent, Background applies the configured credential, exact permission, privacy projection, timeout, and response decoder, and the UI receives validated Bookmark Results plus clearly separate unverified Web Suggestions. Any unavailable, denied, cancelled, timed-out, or malformed Provider path returns the local results instead of disabling search.

## Acceptance criteria

- [ ] Provider-assisted search is accepted only through an authorized, version-compatible Workspace operation and executes in Background without entering the native bookmark write queue.
- [ ] The Workspace and Runtime responses expose only redacted Provider status; the stored credential and Authorization value are never returned to UI state, search state, results, or diagnostics.
- [ ] A Provider request is sent only when configuration is enabled, the credential is present, and the exact normalized Origin permission is granted; every failed precondition sends zero requests and preserves local results.
- [ ] The request uses request-scoped opaque item ids and the minimum query, title, URL projection, ancestor-path, and allowed Category Folder context needed for search, excluding page body, cookies, history, unrelated tree state, raw Import Source, and stable native ids.
- [ ] Background strictly decodes Provider output, resolves Bookmark Result ids against current native facts, removes unknown or duplicate references, and never accepts a model-supplied URL for a saved Bookmark Result.
- [ ] Provider failure, cancellation, timeout, malformed output, permission denial, or disconnect produces a typed status while retaining the complete deterministic S01 result baseline.
- [ ] External recommendations are represented only as separately labeled unsaved and unverified Web Suggestions; this slice performs no live verification, automatic open, automatic save, or native write.
- [ ] Provider diagnostics follow ADR 0040's stricter contract: they expose only configured, permission, and availability states and never include Provider Origin, query, request/response content, bookmark content, or credentials.
- [ ] Contracts use a local mock Provider and synthetic bookmarks to cover valid results, unknown and duplicate ids, malformed output, permission denial, cancellation, timeout, fallback, and zero unauthorized network calls.

## Blocked by

- [A13](a13-provider-configuration-origin-permission.md)
- [S01](s01-workspace-local-search.md)
