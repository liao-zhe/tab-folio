# A08 用内部 popup tracer 贯通严格 Port、Workspace 与一次移动

Labels: ready-for-agent, enhancement, architecture-refactor, runtime

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-031-US-040

## Decisions

- [ADR 0008](../../adr/0008-separate-background-port-from-floating-workspace.md)
- [ADR 0009](../../adr/0009-model-write-through-outcomes-explicitly.md)
- [ADR 0010](../../adr/0010-reject-incompatible-runtime-protocols.md)
- [ADR 0011](../../adr/0011-coalesce-workspace-snapshot-refreshes.md)
- [ADR 0024](../../adr/0024-authorize-and-decode-every-runtime-operation.md)
- [ADR 0027](../../adr/0027-refactor-through-seven-single-executor-stages.md)

## What to build

Introduce the strict, stateless Background Port and the sole stateful Floating Bookmark Workspace through an internal extension-origin popup tracer. Demonstrate one complete bookmark move from visible intent through authorization, decoding, the canonical Dispatcher and queue, Recovery-protected execution, refreshed Snapshot installation, and settled UI state. Keep the current production surface in place until A11; this tracer is an internal migration path, not a second Executor or releasable competing Workspace.

## Acceptance criteria

- [ ] A named long-lived connection accepts only the same extension's authorized top-level Workspace document after a versioned handshake containing protocol major, client build, and session identity.
- [ ] Every request carries a session-unique request id, known operation, and strictly decoded input; incompatible, replayed, malformed, extra-field, or oversized requests fail before domain dispatch, with native ids capped at 256 characters, titles at 512 characters, URLs at 8 KiB, paths at 32 segments and 128 characters per segment or 2 KiB total, ordered items at 1,000, and serialized commands at 2 MiB.
- [ ] The production Port contains wire envelopes, protocol negotiation, Runtime errors, and connection lifecycle, while a deterministic in-memory Port reaches the same Dispatcher and FIFO queue through the same public contract.
- [ ] The internal tracer has one Floating Bookmark Workspace as its only installed front-end Snapshot owner; view state neither mutates nor authorizes writes from another tree copy.
- [ ] Workspace hydrate, refresh, and execute work share one synchronization lane; invalidation bursts coalesce into refresh hints and an accepted user write cannot be starved by refresh work.
- [ ] A visible move interaction completes end to end through fresh planning, queued protected execution, a typed Outcome, and installation of the known refreshed Snapshot before subscribers run or the initiating call settles.
- [ ] Connection loss after write acceptance never triggers request replay or automatic retry; the Workspace reconnects with a new session and completes a fresh refresh before enabling state-dependent writes.
- [ ] Forbidden callers and every protocol or input failure return stable boundary codes with zero domain dispatches and zero native calls.
- [ ] Deterministic contracts cover caller authorization, handshake mismatch, request replay, response ordering, invalidation during execution, disconnect before and after acceptance, and exact native-call counts.
- [ ] The tracer remains internal-only, and every temporary production caller is only a documented translator into the same Port, Workspace, Dispatcher, queue, and removal in A11.

## Blocked by

- [A07](a07-restore-preview-and-legacy-executor-removal.md)
