# Checkpoint every native effect before continuing

TabFolio will durably checkpoint each native bookmark effect before and after its single browser API call. The single-writer executor may advance to the next planned effect only after the current result is stored successfully; this bounds uncertainty to one attempted effect and prevents a storage failure or Background termination from producing an unjournaled remainder of a batch.

## Considered Options

- Persist only one pre-operation record and one final outcome: minimizes storage writes, but loses per-item created ids and cannot locate uncertainty after an interrupted batch.
- Checkpoint periodically: improves throughput, but permits several native effects to escape durable recovery evidence together.
- Continue after a checkpoint failure and reconcile later: completes more work, but knowingly expands an operation after its recovery guarantee has failed.
- Checkpoint before and after every effect: adds storage latency, but makes the recovery boundary explicit before any subsequent mutation.

## Consequences

- Before the first native call, Background persists and production-decodes the complete Recovery Record with pre-operation facts, the ordered pure Plan, every step `pending`, and record state `active/protected`.
- Immediately before one browser API call, the executor durably changes only that step to `attempting`. If this checkpoint fails, that call is not made.
- The executor invokes the native API exactly once. After it settles, Background durably records `succeeded` or `failed`, stable diagnostics, and any returned native id or recovery fact needed for that effect.
- No later step may begin until the post-call checkpoint commits. A checkpoint failure after a native call stops the operation immediately; the executor does not continue, retry, compensate, or start the next queued write.
- If persistence fails before any native call, the operation is `rejected` with `backup-unavailable` and zero native writes. If any native call may already have occurred, the operation is `indeterminate`, the record remains protected, and the Workspace must refresh before further state-dependent choices.
- A Background restart never resumes an unfinished Plan. A durable record proving that every step remained `pending` may settle as interrupted before write; known completed steps remain recorded, and any `attempting` step is treated as uncertain regardless of whether the fresh tree appears to match the intent.
- Restart recovery reads a fresh Native Bookmark Snapshot and exposes conflict-aware recovery choices. It does not automatically retry, undo, attribute a matching node to the interrupted operation, or mark the operation successful from observed state.
- `active`, interrupted-with-effects, and `indeterminate` records are protected from retention eviction until the user resolves, exports, or explicitly removes them under ADR 0028.
- IndexedDB structure upgrades run only in the database `versionchange` transaction. Upgrade failure preserves the previous database, reports the Recovery Repository as unavailable or incompatible, and blocks native writes; TabFolio never responds by deleting and recreating the database.
- Contract tests inject termination and persistence failure before attempt, after attempt, after native success, after native failure, between batch items, and during database upgrade. Every trace asserts the exact native call count and that no queued successor starts across the failed checkpoint.
