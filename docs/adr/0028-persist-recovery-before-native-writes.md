# Persist recovery before native writes

TabFolio will provide durable, conflict-aware best-effort recovery rather than claiming exact browser undo. Every plan with native effects must persist an operation-scoped Recovery Record from the same fresh Native Bookmark Tree used for planning before its first native write. A persistence or capacity failure returns typed `backup-unavailable` with zero native write calls.

## Considered Options

- Keep the latest backup as in-memory Netscape HTML: is easy to export, but disappears with the window and loses native ids, arbitrary hierarchy, sibling anchors, separators, and operation outcomes.
- Automatically roll back or reset the whole tree after failure: appears transactional, but browser bookmark APIs provide no transaction or id restoration and the rollback can overwrite external changes or fail partially itself.
- Persist scoped inverse facts and require conflict-aware recovery: adds a local journal and recovery workflow while keeping native browser state authoritative.

## Consequences

- Queue execution is fresh tree read, pure plan, durable Recovery Record, sequential native writes, final tree read, then typed outcome. A rejected or no-op plan performs no recovery write unless a diagnostic record is required.
- Single create, rename, move, and same-parent reorder operations store lightweight inverse facts. Deletes, deduplication, batch moves, Classification Preview, Migration Preview, Import Preview, and recovery operations store affected nodes, touched parents, and sibling order sufficient for scoped reconstruction.
- The background exclusively owns a versioned Recovery Repository backed by extension-origin IndexedDB. Recovery data is not kept only in UI memory and is never written to page storage or sync storage.
- Known created ids and ordered item outcomes are checkpointed or finalized in the operation record. A native id is recovery evidence, not a recreatable identity.
- The repository retains at most 30 records, 30 days, and 50 MiB, evicting the oldest settled unpinned records when any bound is crossed. Indeterminate, active Restore Preview, and user-pinned records are not evicted automatically; if they consume the allowance, protected writes remain blocked until the user resolves, exports, or removes records.
- Portable Bookmark Backup remains an optional Netscape HTML export for manual browser import. It is not the authoritative Recovery Record and does not promise ids, timestamps, or exact tree placement.
- Direct Undo is an explicit new Write-through Operation and is offered only after a known `completed` outcome when the inverse is exact and a fresh snapshot still matches the original operation's expected after-state.
- Deletes, batches, `partial` outcomes, drifted state, and `indeterminate` outcomes use Restore Preview. Items settle as restore, already restored, conflict, unavailable, or excluded before the user explicitly applies compensating work.
- An indeterminate record is pinned immediately. TabFolio does not automatically undo, restore, retry, or attribute observed matching state to the uncertain operation; the Workspace refreshes before recovery choices are produced.
- Recreated nodes receive new native ids. Missing original parents are never rebound by title, and recovery reports the limitation or requires an explicit alternative destination.
- Applying a Restore Preview is itself queued and protected by a new Recovery Record, because compensating work can also become partial or indeterminate.
