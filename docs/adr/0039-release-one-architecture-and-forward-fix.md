# Release one architecture and forward-fix

TabFolio will ship exactly one executable architecture in each production artifact. Store rollout may phase distribution of the already validated bits, but it cannot select between old and new Executors, Snapshots, runtime protocols, or storage schemas; after user data has migrated, incidents are handled by stopping rollout and releasing a forward fix rather than downgrading to code that cannot safely interpret the new state.

## Considered Options

- Keep remote or runtime architecture flags: enables fast switching, but requires both implementations and schemas to remain production-ready and creates an unreviewed remote control path.
- Dual-write old and new models during rollout: appears rollback-friendly, but introduces conflicting facts and violates the single-executor and single-snapshot invariants.
- Roll the store back after migration: restores older code, but cannot restore deleted legacy keys, downgrade IndexedDB, or make old semantics understand new records.
- Release one gated path and forward-fix incidents: gives up instant architectural rollback while keeping every installed artifact coherent and testable.

## Consequences

- A production package contains one Dispatcher, one single-writer queue, one Native Bookmark Adapter for its Browser Family, one Workspace Snapshot path, and one current Repository schema set. No remote configuration or runtime feature flag can activate legacy implementations.
- During Stage 4 development, a build-time surface selector may produce separate internal legacy or extension-window test artifacts. No artifact contains both active surfaces, neither artifact mirrors writes, and the selector and legacy path are deleted at the accepted popup cutover.
- Store phased rollout distributes the exact signed zip that passed artifact inspection and packaged-browser smoke. Cohorts differ only in whether they have received that same version, not in behavior fetched from a server.
- If a release fails, maintainers stop further rollout and issue a higher-version forward fix. The fix may fail closed an optional provider or mutation entry point, but it cannot restore a second Executor, legacy category authority, page storage fallback, old runtime protocol, or old storage schema.
- Once a new storage migration has committed for any user, installing an older architecture is unsupported. Forward migrators preserve readable current state; TabFolio does not maintain downgrade migrators, reverse dual-writes, or an old-reader compatibility shadow.
- Source-level revert remains valid for changes that have not been released and have not migrated user data. After release, reverting code is safe only when delivered as a new forward version that still honors every current persisted and runtime contract.
- Release notes identify irreversible schema transitions and the minimum compatible version. Migration and Browser Family markers make an accidental old or mismatched artifact fail closed rather than improvising a fallback.
