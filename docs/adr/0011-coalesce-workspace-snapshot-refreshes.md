# Coalesce workspace snapshot refreshes

The Floating Bookmark Workspace will serialize its snapshot-producing `hydrate`, `refresh`, and `execute` work through one local synchronization lane. Native bookmark invalidations are best-effort hints: they set a pending refresh instead of carrying domain state or starting parallel reads. This prevents a slow old read from replacing a newer write result and turns notification bursts into bounded work.

## Considered Options

- Refresh immediately for every invalidation: is direct, but produces overlapping tree reads and permits out-of-order snapshot installation.
- Give the Native Bookmark Tree a synthetic revision: could suppress more reads, but the browser API exposes no authoritative revision and a local counter would imply guarantees it cannot provide across external changes or background restarts.
- Serialize snapshot-producing work and coalesce pending invalidations: may perform a conservative follow-up read after a known write result, but has simple and testable freshness behavior.

## Consequences

- At most one Workspace refresh read is active. Invalidations received while the lane is busy remain pending and cause one follow-up refresh; further bursts coalesce in the same way.
- Explicit user writes take priority over low-priority invalidation refreshes so continuous external bookmark activity cannot starve an accepted user intent. The background still validates every write against a fresh tree.
- A known operation outcome is installed atomically before subscribers run and before the caller's promise settles. An invalidation observed during that operation remains pending, favoring a redundant read over an incorrectly current snapshot.
- A refresh failure preserves the last snapshot for read-only display but marks it uncertain and blocks writes until a refresh succeeds. There is no polling and no automatic write retry.
- Opening, restoring, or replacing the floating instance requests a coalesced refresh because invalidation delivery is not durable.
- Disposing a Workspace unsubscribes and ignores late local results, but does not cancel a Write-through Operation already accepted by the background.
- Delayed-port tests cover response ordering, invalidation bursts, invalidation during writes, refresh failure and recovery, operation priority, and disposal during an accepted write.
