# Safely delete Category Folders without losing bookmarks

Labels: ready-for-agent
User stories covered: 6, 7, 8, 28, 29

## What to build

Implement deletion for Category Folders without risking accidental bookmark loss. Empty Category Folders can be deleted after confirmation. Non-empty Category Folders must first move their direct children into the native Uncategorized Folder, creating it if needed, and only then delete the emptied folder. If a moved child is itself a folder, its internal structure must be preserved.

## Acceptance criteria

- [ ] Deleting an empty Category Folder removes the native folder after confirmation and refreshes the UI.
- [ ] Deleting a non-empty Category Folder creates or reuses the native Uncategorized Folder before deleting anything.
- [ ] Direct child bookmarks from the deleted Category Folder are moved into the Uncategorized Folder before the source folder is removed.
- [ ] Direct child folders are moved into the Uncategorized Folder with their nested contents preserved.
- [ ] The implementation does not use a destructive tree delete on a non-empty category before children have been safely moved.
- [ ] Partial failures are reported with enough detail for the user to understand which items moved or failed.
- [ ] Tests cover empty deletion, non-empty transfer, missing Uncategorized Folder creation, nested folder preservation, and failure handling.

## Blocked by

#002 Write through Category Folder create and rename; #003 Write through save-current-page and single bookmark moves
