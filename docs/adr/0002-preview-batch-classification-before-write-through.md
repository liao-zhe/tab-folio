# Preview batch classification before native write-through

Single manual operations in TabFolio write through to the native bookmark tree immediately, but batch classification from import, AI, or local rules must first produce a preview and only move native bookmarks after the user applies it. This keeps ordinary editing fast while preventing one mistaken batch operation from silently reorganizing a large browser bookmark tree.

## Considered Options

- Write every AI/import suggestion immediately: simpler implementation, but a failed classification can disrupt many folders at once.
- Keep all classification local until export: safest for native bookmarks, but violates the product goal that TabFolio edits should affect browser bookmarks directly.
- Preview batch classification, then apply explicitly: adds one confirmation step for bulk work, but preserves user control while still supporting native write-through.
