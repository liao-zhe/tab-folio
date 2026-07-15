# Own import preview lifecycle separately

TabFolio will give Import Preview its own caller-oriented Module with load, revise, apply, clear, subscribe, and dispose behavior. The Module owns parse outcomes, validation, URL duplicates, Category Destination proposals, optional provider fallback, progress, Native Bookmark Snapshot reconciliation, and apply-result merging. It shares narrow value types with classification but does not inherit a generic preview lifecycle or apply interface.

## Considered Options

- Reuse the Classification Preview Module through generic type parameters: reduces method duplication, but makes parsing, candidate identity, duplicate transitions, and bookmark creation conditional branches in one interface.
- Leave import lifecycle in the UI: avoids another Module, but forces callers to coordinate source changes, provider work, snapshots, duplicate races, and partial writes.
- Use a dedicated Import Preview Module: repeats a small set of caller verbs while keeping substantially different invariants local and directly testable.

## Consequences

- Loading a new source or modifying source text invalidates the previous preview. Generation and provider work block apply; cancelling provider work retains the complete local proposal baseline.
- The Module obtains current snapshots through the Floating Bookmark Workspace and never owns a second Native Bookmark Tree copy.
- Snapshot reconciliation makes a newly duplicated writable candidate non-writable. If a prior duplicate disappears, the candidate remains excluded until the user explicitly confirms it as writable.
- A destination rename with stable native id updates display only; deletion makes the item invalid.
- Apply submits one ordered Write-through Operation containing only confirmed, currently writable candidates. Created, duplicate, excluded, and rejected items settle; known item failures remain for explicit review after refresh.
- A rejected operation preserves the preview. A partial known outcome installs its snapshot before retaining only unresolved work.
- Indeterminate submitted items become outcome-unknown and cannot be retried from the same preview. After a successful refresh, the Module may report observed duplicate state but continuing requires a newly generated preview.
- Import Preview is ephemeral and does not survive floating-window closure or extension reload. Disposal cancels unsubmitted provider work but not a background-accepted write.
- Tests cross this Module interface with delayed provider and in-memory Workspace adapters; Import does not implement or test through a generic `BasePreview` abstraction.
