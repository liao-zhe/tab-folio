# Stream full snapshots and install them atomically

TabFolio will transfer each complete Native Bookmark Snapshot over the authorized long-lived Port as a bounded sequence of frames and install it in the Floating Bookmark Workspace only after full validation. Large trees must not require one unbounded runtime response, but pagination or bookmark events must not turn partial data into a second source of truth.

## Considered Options

- Send the whole tree in one runtime response: is simple, but ADR 0021 bounds only write commands and leaves response memory and browser message limits undefined.
- Load and install pages independently: bounds each response, but makes search, category projection, and write freshness operate over an incomplete tree.
- Patch the Workspace directly from bookmark events: reduces full reads, but browser events are not a durable ordered revision stream and cannot prove snapshot completeness.
- Stream one full candidate and install it atomically: bounds frames while preserving one internally consistent Workspace snapshot.

## Consequences

- A hydrate, refresh, or Write-through Operation with a known `completed`, `partial`, or `rejected` result reads or retains one known-fresh Native Bookmark Tree and produces one compact immutable canonical snapshot. Background may hold the transfer candidate while encoding it, but does not retain a mutable snapshot cache after transfer.
- The transfer begins with a strict header containing snapshot id, protocol version, node count, total serialized bytes, frame count, and integrity metadata. Ordered frames carry that snapshot id and sequence number and each serialize to less than 2 MiB under the common cross-browser measurement.
- The existing 2 MiB runtime write-command limit is unchanged. Snapshot framing is not permission to split or replay an oversized command or to smuggle domain operations through transfer messages.
- Workspace assembles a candidate separately from its installed snapshot and validates the header, aggregate limits, exact frame sequence, duplicates, decoded node count, byte count, integrity value, and canonical schema. Only a complete valid candidate replaces the installed snapshot in one notification step.
- Missing, duplicate, malformed, out-of-order, oversized, or disconnected transfers are discarded. Workspace retains its previous snapshot for read-only display, marks it uncertain, and blocks writes until a later complete refresh; initial hydrate failure leaves no installed snapshot.
- A known `completed`, `partial`, or `rejected` Write-through Operation outcome references its snapshot transfer instead of embedding another full tree. Workspace installs the complete snapshot before notifying subscribers or settling the caller. An `indeterminate` outcome has no authoritative snapshot transfer; `indeterminate` and transfer loss after write acceptance require a later complete refresh before state-dependent decisions and preserve the no-automatic-retry rule.
- Bookmark change events remain coalesced invalidation hints under ADR 0011. They never carry nodes, patch the installed snapshot, advance a synthetic revision, or bypass a full canonical refresh.
- Workspace builds immutable lookup, hierarchy, category, duplicate, and search indexes once per installed snapshot. Query changes reuse those indexes; visible lists use pagination or windowing and do not rebuild the full projection or DOM for each keystroke.
- The complete decoded snapshot has an aggregate node and byte ceiling in addition to the frame bound. Representative Chrome and Firefox measurements determine and document the initial fixed values before release under ADR 0021; raising them requires the same performance evidence.
- Exceeding the aggregate ceiling returns typed `snapshot-limit-exceeded` without truncation, partial installation, or native writes. Tests cover boundary frames, interrupted assembly, reordered and duplicate frames, integrity mismatch, old-snapshot preservation, operation settlement ordering, large-tree indexing, and bounded rendered-row count.
