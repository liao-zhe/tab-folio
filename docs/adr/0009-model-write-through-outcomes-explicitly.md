# Model write-through outcomes explicitly

TabFolio will distinguish a Background Port transport failure from an accepted Write-through Operation outcome. A transport failure produces `RuntimePortFailure` because no reliable refreshed Native Bookmark Snapshot exists; an accepted operation returns a discriminated `completed`, `partial`, `rejected`, or `indeterminate` outcome. This prevents the UI from mistaking a lost response for a safe failure and retrying a native bookmark write that may already have happened.

## Considered Options

- Treat every failure as rejected: keeps callers simple, but duplicates bookmarks when a write succeeds and its response or final refresh is lost.
- Throw for every non-completed operation: follows exception-oriented APIs, but hides expected partial and validation outcomes and gives batch callers no stable item-level contract.
- Return typed operation outcomes and reserve port failure for transport loss: makes uncertainty explicit and lets the workspace install every snapshot known to be current.

## Consequences

- `completed`, `partial`, and Snapshot-known `rejected` outcomes include a refreshed Native Bookmark Snapshot. `rejected: plan-snapshot-unavailable` is the explicit zero-effect exception when the planning read itself fails; it omits the Snapshot and requires a refresh before another current-state decision. `indeterminate` is returned when native writes may have happened but their final state cannot be confirmed; neither outcome may be retried automatically.
- Batch outcomes preserve input order and contain exactly one typed item result per input. Parallel aggregate arrays such as `createdIds`, `duplicateIds`, and `failed` are not part of the new contract.
- Stable typed codes drive control flow and localized UI text. Raw browser and runtime messages are diagnostic details only.
- The Floating Bookmark Workspace installs a known returned snapshot before settling the caller. After `RuntimePortFailure` or `indeterminate`, it must refresh before enabling any decision that depends on current bookmark state.
