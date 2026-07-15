# Keep native bookmark tree interpretation pure

TabFolio will interpret each freshly read Native Bookmark Tree through one canonical in-process module. The module owns canonical projections and pure plans for Category Folder destinations, category deletion transfers, and Sibling Order, but performs no browser I/O; the Write-through Operation implementation executes those plans, handles partial failure, and refreshes the Native Bookmark Tree. This keeps domain rules local without coupling tree interpretation to runtime or browser adapters.

## Considered Options

- Return facts only: keeps interpretation narrow, but spreads operation planning back across write commands.
- Execute browser writes inside the canonical module: gives callers a smaller interface, but mixes pure interpretation with privileged I/O and failure recovery.
- Return canonical facts and pure plans: keeps the module deterministic while concentrating the rules shared by reads and writes.

## Consequences

- Every canonical model is derived from one fresh Native Bookmark Tree value and holds no cross-read cache.
- Read projection is tolerant when Category Home is missing or ambiguous, so All Bookmarks View remains available; plans that require Category Home fail closed with typed diagnostics.
- The implementation will not silently treat the first root child as Bookmarks Bar when Category Home cannot be identified.
- All Bookmarks View is never represented as a Category Assignment; bookmarks outside a Category Folder have no assignment.
- Browser I/O, retry policy, partial failure, and post-write refresh remain in the Write-through Operation implementation.
- UI decoration, translation, runtime transport, and storage remain outside the canonical module.
