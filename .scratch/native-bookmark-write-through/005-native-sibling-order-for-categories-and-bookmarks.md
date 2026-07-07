# Write native sibling order for categories and bookmarks

Labels: ready-for-agent
User stories covered: 12, 13, 14, 22, 34

## What to build

Make drag sorting correspond to native Sibling Order. Category card dragging should reorder first-level Bookmarks Bar folders. Bookmark row dragging should reorder bookmarks only within the same native parent folder. Cross-category movement remains a move operation, not a sort operation, and All Bookmarks View must not offer a global reorder path.

## Acceptance criteria

- [ ] Dragging Category Folders changes their native index under the Bookmarks Bar and refreshes the category grid.
- [ ] Dragging bookmarks inside a Category Folder changes native sibling order within one parent folder.
- [ ] Dragging across different native parent folders is handled as a move operation or rejected clearly, not silently treated as global sorting.
- [ ] All Bookmarks View does not expose global drag sorting for bookmark rows.
- [ ] Existing drag responsiveness fixes are preserved while switching from preview-only reorder to native write-through.
- [ ] Failed native move/index updates restore or refresh UI into the actual browser state.
- [ ] Tests cover category sibling order, bookmark sibling order, cross-parent rejection or move behavior, and All Bookmarks View no-global-sort behavior.

## Blocked by

#001 Derive Category Folders from the Bookmarks Bar; #002 Write through Category Folder create and rename
