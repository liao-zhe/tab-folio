# Replace automatic deduplication with explicit review

TabFolio will never delete native bookmarks during hydration, refresh, or import cleanup. Canonical URL indexing may identify Potential Duplicate Groups as a read-only fact, but deletion happens only through an explicitly generated, revised, confirmed, and applied Duplicate Review.

## Considered Options

- Continue automatic deduplication: keeps the tree compact, but treats intentional cross-folder saves as mistakes and performs destructive writes before the user sees them.
- Let Import Preview clean existing duplicates: puts cleanup near URL parsing, but allows an import of new data to delete unrelated native bookmarks.
- Use a dedicated Duplicate Review: adds another focused lifecycle while separating possible equality from destructive intent.

## Consequences

- The existing startup and import-time calls that delete duplicate ids are removed before the broader UI refactor. Hydration may build a Canonical Bookmark URL multimap and show a count, but performs no native writes.
- A Potential Duplicate Group contains existing HTTP(S) native bookmarks sharing one Canonical Bookmark URL. It does not imply that bookmarks saved in different folders, with different titles, or for different purposes are semantically redundant.
- The dedicated caller-oriented Module owns generate, revise, reconcile, apply, clear, subscribe, and dispose behavior. It does not inherit a generic preview base or share Classification or Import apply interfaces.
- Each group recommends the earliest `dateAdded` member as keeper, falling back to Native Bookmark Tree order when dates are unavailable or tied. The recommendation is advisory; the user can select another keeper or exclude the group.
- At least one member of every included group must remain. Duplicate Review never merges metadata, moves members, renames them, or silently selects every member for deletion.
- Before confirmation, the UI shows each selected native id, title, current location, and total deletion count. Apply submits one ordered delete operation only after explicit confirmation.
- Reconciliation compares native id, title, Canonical Bookmark URL, parent, and sibling basis against a fresh Native Bookmark Snapshot. Changed members become stale and are excluded from deletion until a new review or explicit reconfirmation.
- Duplicate deletion requires the full Recovery Record from ADR 0028. Partial and indeterminate outcomes never continue or retry automatically and are recovered only through the accepted Restore Preview rules.
- Import duplicates remain ordered Import Candidate results and can be skipped, but Import Preview never includes existing native bookmarks in a deletion operation.
