# Bound preview and write-through work

TabFolio will enforce one shared capacity contract across preview Modules, the floating UI, and the authoritative background protocol decoder. Import sources are limited to 5 MiB, each Classification Preview or Import Preview and its apply operation is limited to 1,000 ordered items, and serialized runtime write commands are limited to 2 MiB; exceeding a limit returns a typed `limit-exceeded` result before provider or native writes begin, without silent truncation or implicit splitting.

## Considered Options

- Leave work unbounded: accepts every source, but allows source text, runtime payloads, provider latency, and sequential native writes to exhaust extension memory or outlive an MV3 background worker.
- Use UI-only limits or silently truncate: reduces common-case load, but untrusted or stale callers can bypass the limit and users cannot tell which items were omitted.
- Enforce one explicit contract at both caller and background boundaries: gives early feedback while keeping the I/O-owning background authoritative.

## Consequences

- Provider overlays run sequentially in batches of at most 25 items and 64 KiB of serialized input. Each request has a 25-second timeout and one preview generation has a 120-second overall deadline. A deadline stops remaining provider work while retaining the complete deterministic local baseline.
- Import apply is one queued Write-through Operation. It reads one fresh Native Bookmark Tree, builds in-memory node, Category Folder, and Canonical Bookmark URL indexes, performs sequential native writes while updating those indexes, and reads the tree once more for the final outcome. It never rereads or retransmits the full tree per item.
- Capacity checks count every ordered preview item, including rejected and duplicate import items, so item identity and result order cannot change because of a limit.
- Progress is a best-effort, monotonic projection correlated by operation id and never carries a tree payload. Only the final typed outcome is authoritative; lost progress or transport after acceptance cannot justify an automatic retry.
- Bookmark invalidations caused during a TabFolio operation are coalesced. The operation installs its final snapshot first and emits at most one post-operation refresh hint; external invalidation can still make Workspace freshness uncertain.
- These initial limits are product safety bounds rather than browser limits. They may be raised only after representative Chrome and Firefox measurements show acceptable memory, worker lifetime, and native write duration.
