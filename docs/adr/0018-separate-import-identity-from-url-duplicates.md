# Separate import identity from URL duplicates

Each Import Candidate will have an opaque temporary item id derived from its Import Preview session and source position, while duplicate detection uses a separate Canonical Bookmark URL. Identity therefore preserves every ordered source occurrence even when several candidates refer to the same URL, and every apply result can correlate to exactly one reviewed row.

## Considered Options

- Use normalized URL as the item id: is compact, but collapses source duplicates and makes repeated entries impossible to report independently.
- Generate a native-looking id from URL content: avoids collisions in common cases, but falsely suggests persistence or idempotency before a browser bookmark exists.
- Use session-local item identity and a separate duplicate key: introduces two explicit concepts, but gives both stable result correlation and correct duplicate semantics.

## Consequences

- An Import Item id is temporary, required, unique within its preview, and never treated as a native bookmark id or an idempotency key.
- Canonical Bookmark URL accepts only HTTP(S), uses the platform URL parser, removes fragments, and retains scheme, host distinction, path case, query content, and query ordering. It does not remove tracking parameters, merge `www`, or follow redirects. URLs containing credentials are rejected.
- Later source occurrences with the same key remain visible as `duplicate-in-source` and refer to the first Import Item id. Candidates matching the current Native Bookmark Snapshot are `duplicate-existing` and may reference the matching native bookmark ids.
- Duplicate candidates are excluded from writes in the first version with no force-create override.
- Apply rereads the Native Bookmark Tree, checks duplicates again, and tracks URLs created earlier in the same ordered operation. A bookmark added externally after preview therefore becomes a duplicate result rather than a second creation.
- Import duplicate handling never moves, renames, or reclassifies the existing native bookmark.
- Module-level ordered results cover every Preview item with `created`, `duplicate-in-source`, `duplicate-existing`, `excluded`, `rejected`, or `failed`. The old parallel created-id, duplicate-id, and failed arrays are removed.
