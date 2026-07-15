# A15 用 Background Provider 增强 Classification Preview

Labels: ready-for-agent, enhancement, architecture-refactor, classification, provider

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-045-US-046
- US-081
- US-083
- US-085
- US-088

## Decisions

- [ADR 0013](../../adr/0013-separate-classification-preview-from-provider-access.md)
- [ADR 0014](../../adr/0014-own-classification-preview-lifecycle-in-one-module.md)
- [ADR 0021](../../adr/0021-bound-preview-and-write-through-work.md)
- [ADR 0023](../../adr/0023-confine-provider-credentials-and-network-access-to-background.md)
- [ADR 0040](../../adr/0040-keep-diagnostics-local-and-user-exported.md)

## What to build

Connect the Background Provider Adapter to Classification Preview through the narrow domain-shaped Classification Provider interface. Preserve A14's complete deterministic local baseline, add bounded sequential Provider overlay work, accept only semantically valid proposals, and keep review and Apply usable when permission, cancellation, timeout, transport, or response validation fails.

## Acceptance criteria

- [ ] Every selected item receives its complete local proposal before any Provider result can replace it, and no Provider failure can remove or leave a gap in that baseline.
- [ ] The Classification Preview Module exchanges only domain-shaped items, allowed destinations, progress, cancellation, and typed failures; it never receives credentials, HTTP responses, Runtime envelopes, or Provider-specific message objects.
- [ ] Provider work runs sequentially in batches of at most 25 items and 64 KiB, with a 25-second request timeout and a 120-second total generation deadline, without implicit splitting beyond the approved preview.
- [ ] Response validation correlates opaque item identity and accepts only one proposal per known item with an allowed native Category Folder id or logical Uncategorized and valid bounded review fields.
- [ ] Missing, duplicate, unknown, malformed, out-of-batch, invalid-destination, timeout, cancellation, permission, and whole-request failures retain the affected local proposals with typed fallback state.
- [ ] Provider projection contains only necessary title, URL origin and pathname, ancestor path, and allowed Category metadata; it excludes page body, cookies, history, unrelated bookmarks, raw Import Source, credentials, and full browser context.
- [ ] Provider progress is monotonic and best effort, while the final preview state is authoritative; editing and Apply remain disabled only while generation owns the lifecycle transition.
- [ ] The user can review, revise, exclude, and Apply the merged preview through A14's existing workflow, and Provider code performs no native bookmark write or queue operation itself.
- [ ] Permission denial, Provider Configuration failure, cancellation, timeout, malformed response, and diagnostic recording expose no credential, Provider Origin, request id, HTTP status, migration disposition, payload, or raw error outside the explicit non-secret settings view.
- [ ] Deterministic delayed-adapter and local mock-server contracts cover valid overlay, partial response, every fallback class, deadline and cancellation races, privacy canaries, explicit permission, and absence of real credentials or external services in CI.

## Blocked by

- [A13](a13-provider-configuration-origin-permission.md)
- [A14](a14-local-classification-preview.md)
