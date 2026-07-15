# Serialize TabFolio write-through operations

TabFolio will execute its own Write-through Operations through a single-writer queue in the background context. Each queued operation reads a fresh Native Bookmark Tree, derives pure plans, performs the complete single or batch write, and returns a refreshed tree; this prevents concurrent TabFolio messages from interleaving plans based on stale snapshots.

## Considered Options

- Allow concurrent writes: maximizes throughput, but operations can read the same tree and then apply conflicting plans.
- Lock each browser write call separately: limits overlap, but still allows one batch operation to interleave with another operation.
- Queue complete Write-through Operations: preserves intent ordering and keeps every batch apply together at the cost of blocking later writes.

## Consequences

- Tree reads used by callers wait for an active queued write to finish, so they do not observe TabFolio's intermediate batch state.
- External browser bookmark changes are not locked; browser failures become typed item-level results and the operation still finishes with a fresh tree read.
- Failed writes are not retried automatically because create and move operations are not safely repeatable without fresh planning.
- The queue belongs to the background Write-through Operation implementation, not the canonical Native Bookmark Tree module or floating runtime adapter.
