# A13 安全配置和迁移 Provider，并按 Origin 授权

Labels: ready-for-agent, enhancement, architecture-refactor, provider

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-081-US-084
- US-088

## Decisions

- [ADR 0023](../../adr/0023-confine-provider-credentials-and-network-access-to-background.md)
- [ADR 0032](../../adr/0032-let-background-own-versioned-storage-repositories.md)
- [ADR 0033](../../adr/0033-migrate-legacy-extension-storage-copy-on-write.md)
- [ADR 0034](../../adr/0034-require-review-before-enabling-a-migrated-provider.md)
- [ADR 0035](../../adr/0035-isolate-storage-failures-by-repository.md)
- [ADR 0040](../../adr/0040-keep-diagnostics-local-and-user-exported.md)

## What to build

Create the Background-owned Provider Configuration Repository, credential boundary, exact-Origin permission flow, and Provider Adapter consumed by later classification and search slices. The extension-origin settings UI may display the normalized configured Origin and non-secret status, but never the credential. Migrate a valid legacy configuration only into a disabled pending-review state, requiring explicit disclosure review, exact permission grant, and enablement before any Provider request.

## Acceptance criteria

- [ ] Provider credentials are stored and consumed only in Background; the public configuration view exposes credential-present status and non-secret settings but never returns, logs, or renders the API key.
- [ ] Credential commands are explicitly unchanged, replace, or clear; changing the normalized Origin requires replacement, and an existing key is never redirected silently.
- [ ] Provider URLs normalize to one HTTPS Origin and endpoint base, with HTTP allowed only for the exact hosts `localhost`, `127.0.0.1`, and `::1`; unsupported schemes, user information, query, fragment, credentials, and cross-Origin redirects are rejected.
- [ ] Exact optional host permission is requested only from an explicit extension-origin settings action; denial, revocation, or missing permission produces a typed state and sends zero Provider requests.
- [ ] A valid legacy configuration is strictly decoded and copied into a disabled pending-review record, while invalid or insecure legacy data preserves no credential; no migrated Provider runs before review, permission, and explicit enablement all succeed.
- [ ] Provider requests omit browser credentials, cache, and referrer data, reject redirects, use bounded timeout and cancellation, and expose typed failures rather than raw transport details.
- [ ] The Provider projection uses request-scoped opaque item identities and only necessary bookmark and category fields; it excludes page bodies, cookies, history, unrelated tree state, raw Import Source, and other browser context.
- [ ] The settings UI may show the configured normalized Origin, but production diagnostics and support output exclude Provider Origin, request ids, HTTP status, migration disposition, credentials, payloads, response bodies, and raw errors; ADR 0040 governs wherever earlier Provider or migration decisions are broader.
- [ ] Corrupt, incompatible, unavailable, quota-failed, or permission-blocked Provider Configuration disables Provider execution without blocking the complete local classification baseline or verified native bookmark reads.
- [ ] Deterministic Repository and local mock-server contracts cover migration crash points, Origin replacement, permission grant and revocation, redirect rejection, timeout, cancellation, malformed responses, privacy canaries, and zero use of real credentials or external services.

## Blocked by

- [A12](a12-versioned-preferences-category-repositories.md)
