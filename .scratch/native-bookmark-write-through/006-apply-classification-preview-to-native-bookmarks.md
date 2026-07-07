# Apply Classification Preview to native bookmarks

Labels: ready-for-agent
User stories covered: 16, 18, 19, 20, 21, 22, 28

## What to build

Convert AI organize and local-rule classification from immediate local category mutation into a preview-first batch workflow. The preview should show proposed Category Folder assignments, allow manual correction, and only move native bookmarks after the user applies the preview to browser bookmarks. Applying should create missing Category Folders when needed, move bookmarks in batches, show progress, report failures, and refresh from the Native Bookmark Tree.

## Acceptance criteria

- [ ] AI organize and local-rule classification generate a Classification Preview without mutating the Native Bookmark Tree immediately.
- [ ] The preview shows target Category Folder, affected item counts, and enough item detail to review suggestions.
- [ ] Users can adjust suggested target categories before applying the preview.
- [ ] Applying the preview creates missing Category Folders as needed and moves native bookmarks into target folders.
- [ ] Bookmarks with no reliable category can be assigned to the native Uncategorized Folder.
- [ ] Batch apply displays progress and item-level failures.
- [ ] After apply, TabFolio refreshes from the Native Bookmark Tree and no longer depends on local category override state for the applied items.
- [ ] Tests verify preview does not mutate the browser tree before apply, apply performs native writes, progress/failure states are visible, and refreshed state comes from the native tree.

## Blocked by

#001 Derive Category Folders from the Bookmarks Bar; #003 Write through save-current-page and single bookmark moves
