# Separate classification preview from provider access

TabFolio will generate Classification Preview through a runtime-independent orchestrator backed by a domain-shaped Classification Provider. The orchestrator captures the selected native bookmarks, creates a complete deterministic local-rule baseline, batches provider work, validates and merges Classification Proposals, reports progress, and applies explicit user corrections. It performs no network, storage, runtime, DOM, or native bookmark I/O.

## Considered Options

- Keep provider calls in the floating UI: is direct, but duplicates prompt, timeout, parsing, fallback, and credential behavior and leaves cross-origin networking in a content script.
- Move the whole preview workflow into the background: centralizes I/O, but couples preview editing, progress, and snapshot-derived selection to the runtime boundary.
- Keep pure orchestration near the Workspace and place provider I/O behind a background adapter: preserves a deep preview module while giving network and credential policy one implementation.

## Consequences

- The Classification Provider accepts only domain-shaped bookmark and Category Folder metadata plus an abort signal. It does not expose OpenAI message objects, HTTP responses, or raw runtime envelopes.
- The production adapter performs provider networking in the background context and owns OpenAI-compatible prompting, authentication, per-origin permission, timeout, structural response decoding, and typed provider failures. An in-memory adapter supports deterministic tests.
- Provider requests are read-only and do not enter the native bookmark single-writer queue.
- Provider credentials are loaded by the background adapter rather than copied into every floating classification request.
- Requests contain only the minimum classification metadata: item identity, title, URL, original folder path, and allowed category identity and description. They exclude page bodies, history, cookies, and unrelated browser state.
- Every input first receives a local-rule proposal. Only semantically valid provider results may replace it; missing or duplicate item ids, unknown category ids, invalid confidence, malformed responses, and whole-request failures retain typed fallback diagnostics and a complete local preview.
- The duplicate classification networking currently present in `src/ai/classifier.ts` and the floating content script is deleted as callers move to this seam.
