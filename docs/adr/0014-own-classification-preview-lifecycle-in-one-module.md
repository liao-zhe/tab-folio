# Own classification preview lifecycle in one module

TabFolio will expose a caller-oriented Classification Preview Module with named generate, revise, apply, clear, subscribe, and dispose behavior. Its implementation uses immutable preview values and an explicit internal lifecycle while subscribing to the Floating Bookmark Workspace for current Native Bookmark Snapshots. This gives the floating UI an intent-in/view-out interface without letting it coordinate provider races, copy snapshots, mutate preview rows, or interpret write outcomes.

## Considered Options

- Return immutable previews from only generate and correct functions: keeps the interface very small, but leaves snapshot reconciliation and apply outcome handling in the caller.
- Expose a generic command-driven state machine: centralizes every transition, but makes simple callers learn actor-style commands and internal lifecycle detail.
- Present named caller operations over an internal state machine: has a slightly wider surface, but concentrates the entire product workflow behind one testable interface.

## Consequences

- Generation captures one ordered, duplicate-free set of existing bookmark ids. Bookmarks added later never enter an already reviewed preview implicitly.
- Each item retains its Classification Basis and Classification Destination. Snapshot changes automatically mark changed items stale, missing items unavailable, deleted ordinary Category Folder targets invalid, and already-satisfied assignments unchanged; a target rename with stable id only updates its display label.
- Missing ordinary targets are never resolved by label or silently replaced. The logical Uncategorized Folder destination is the sole exception because its native folder may be created or reused during apply. Explicit user revision of a stale item reconfirms it against the current snapshot and records a manual proposal.
- Apply submits only applicable items as one Write-through Operation, while the Module's ordered report still contains exactly one result for every preview item. Successful and unchanged items leave the pending set; failed or stale items remain for review.
- An indeterminate result marks submitted items outcome-unknown and prevents reapplication. A later refresh may report the observed native state but cannot claim that the uncertain operation caused it.
- Only one generation is active. Generate-time editing and apply are disabled; cancellation retains the complete local-rule baseline. Previews remain ephemeral to the floating session.
- Disposal cancels unsubmitted provider work and ignores late local results, but cannot cancel a Write-through Operation already accepted by the background.
- Tests exercise the Module interface with delayed provider and in-memory Workspace adapters rather than asserting its internal state-machine helpers.
