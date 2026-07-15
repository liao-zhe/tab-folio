# Keep diagnostics local and user-exported

TabFolio will collect no automatic analytics, telemetry, crash reports, or support uploads. Production diagnostics are a small Background-memory ring of strictly allowlisted structural events, and the only support bundle is an exact locally generated JSON payload that the user explicitly previews and downloads.

For production diagnostics and support export, this decision supersedes the broader diagnostic allowances in ADR 0009, ADR 0023, ADR 0024, and ADR 0034. Raw browser or Runtime messages, raw input, implementation exceptions, provider origin, request ids, HTTP status, and migration dispositions are not production diagnostic fields unless explicitly allowed below. Raw exceptions may exist only in the explicitly non-production developer session described below; Provider configuration, review, and UI disclosure requirements remain unchanged.

## Considered Options

- Upload automatic telemetry and crash reports: improves fleet visibility, but creates a new network service, consent model, identifier policy, and leak surface around highly private bookmark workflows.
- Persist detailed local logs: survives Background restarts, but creates an activity history containing enough context to become sensitive even after obvious fields are redacted.
- Keep only console errors: minimizes architecture, but raw browser exceptions can contain private values and are difficult for users to review before sharing.
- Keep bounded allowlisted memory events and an explicit support export: provides actionable structural evidence without automatic disclosure or durable activity tracking.

## Consequences

- Production artifacts include no analytics SDK, installation identifier, user identifier, remote logging endpoint, automatic crash uploader, or telemetry permission. Diagnostics never initiate a network request.
- Background keeps at most 200 diagnostic events and at most 256 KiB total in a first-in-first-out memory ring. A Background restart clears the ring; TabFolio does not copy it to `storage.local`, `storage.session`, IndexedDB, sync storage, or a web service.
- Diagnostic events are constructed from a field allowlist rather than redacting arbitrary objects. Allowed data is limited to build metadata, Browser Family, protocol and schema versions, capability status, stable error code, bounded counts, coarse elapsed-time buckets, and non-content transfer or queue state.
- Recovery diagnostics contain only counts by lifecycle state. Provider diagnostics contain only configured, permission, and availability states. Neither includes underlying Recovery facts, provider origin, request data, or stored payloads.
- API keys, Authorization values, bookmark titles, URLs, ancestor paths, native ids, search queries, import text, Originating Page Context, provider request or response bodies, raw exceptions, corrupt values, timestamps precise enough to reconstruct activity, and DOM or screenshots are prohibited.
- Production boundaries map browser and implementation failures to stable codes before they reach diagnostics. Raw exception strings may be used in an explicitly non-production developer session, but they are excluded from release artifacts and support bundles.
- Support export is an explicit extension-origin command. The user sees the exact final JSON before download; generating or downloading it does not contact TabFolio, a provider, an analytics service, or another extension.
- The bundle may add current redacted capability and schema summaries to the memory events, but it has no hidden attachment, raw database export, credential backup, bookmark snapshot, or installation fingerprint.
- Contract tests seed every prohibited field with recognizable canaries through runtime, storage, provider, snapshot, migration, and recovery failures and assert that neither the ring nor the exact exported bytes contain them. Size and event-count tests assert deterministic oldest-first eviction.
