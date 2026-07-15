# Separate the background port from the floating bookmark workspace

TabFolio will use a stateless Background Port at the runtime seam and a stateful Floating Bookmark Workspace above it. The Port exposes read, execute, and invalidation subscription through production and in-memory adapters; the Workspace is the sole front-end owner of the current Native Bookmark Snapshot and installs every refreshed snapshot before an operation settles.

## Considered Options

- Expose only a stateless Port: keeps the runtime interface small, but leaves snapshot installation, refresh coalescing, and stale front-end state in every caller.
- Make the runtime Port stateful: simplifies callers, but mixes transport concerns with floating-window state ownership.
- Separate a stateless Port and stateful Workspace: keeps the runtime seam deep while concentrating front-end snapshot consistency in one module.

## Consequences

- Floating UI state does not own or mutate a separate Native Bookmark Tree copy.
- Runtime message strings, wire envelopes, protocol versioning, and `chrome.runtime.lastError` remain inside the production adapter.
- The in-memory adapter satisfies the same Background Port interface and reaches the same explicit background dispatcher and single-writer queue.
- Invalidation events are refresh hints only; the Workspace coalesces them and obtains state through a Port read.
- A known Write-through Operation outcome includes a refreshed snapshot; a transport failure cannot pretend that an old snapshot is current.
