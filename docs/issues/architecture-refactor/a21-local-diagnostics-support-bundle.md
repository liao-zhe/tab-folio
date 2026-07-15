# A21 提供本地诊断与用户主动 Support Bundle

Labels: ready-for-agent, enhancement, architecture-refactor, diagnostics, privacy

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-094-US-095

## Decisions

- [ADR 0035](../../adr/0035-isolate-storage-failures-by-repository.md)
- [ADR 0040](../../adr/0040-keep-diagnostics-local-and-user-exported.md)

## What to build

Provide bounded, allowlisted production diagnostics that exist only in Background memory and an exact support JSON that the user explicitly previews before downloading. ADR 0040 is authoritative over earlier Provider diagnostic allowances: neither the memory ring nor the bundle may contain Provider Origin. Diagnostics help explain structural state without becoming persistent activity history, automatic telemetry, or a hidden support upload.

## Acceptance criteria

- [ ] Background maintains a FIFO diagnostic ring of at most 200 events and 256 KiB total, with deterministic oldest-first eviction and complete clearing on Background restart.
- [ ] The ring is memory-only and is never copied to local, session, sync, IndexedDB, page storage, a Provider, an analytics service, or any remote endpoint.
- [ ] Events are constructed from an allowlist limited to build metadata, Browser Family, protocol and schema versions, capability state, stable error code, bounded counts, coarse elapsed-time buckets, and non-content queue or transfer state.
- [ ] Credentials, Authorization, Provider Origin, bookmark titles, URLs, paths, native ids, search queries, Import Source, Originating Page Context, Provider bodies, raw exceptions, corrupt payloads, precise activity timestamps, DOM, and screenshots are rejected at event construction.
- [ ] Provider diagnostics expose only configured, permission, and availability states, while Recovery diagnostics expose only counts by lifecycle state and never underlying facts or stored payloads.
- [ ] Production boundaries map browser and implementation failures to stable codes before recording them; raw exception text is absent from release diagnostics and support output.
- [ ] Support export is an explicit extension-origin command that shows the exact final JSON before a separate explicit download action, and neither generation nor download initiates a network request.
- [ ] The exact bundle contains no hidden attachment, raw Repository export, bookmark Snapshot, credential backup, installation or user identifier, fingerprint, or content omitted from the preview.
- [ ] Canary contracts inject prohibited values through Runtime, Storage, Provider, Snapshot, Migration, Recovery, and Search failures and assert their absence from both ring events and exact exported bytes, including Provider Origin.
- [ ] Release verification proves there is no analytics SDK, automatic telemetry, crash uploader, remote logging endpoint, installation id, or diagnostics permission, without relying on production source-string assertions.

## Blocked by

- [A19](a19-explicit-duplicate-review.md)
- [S05](s05-ai-search-privacy-release-gates.md)
