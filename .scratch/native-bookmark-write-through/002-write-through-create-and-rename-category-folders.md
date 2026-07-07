# Write through Category Folder create and rename

Labels: ready-for-agent
User stories covered: 4, 5, 22, 33, 34

## What to build

Add the first native write-through path for Category Folders. Creating a category in TabFolio should create a first-level native folder in the Bookmarks Bar. Renaming a category should update the corresponding native folder title. The UI should refresh from the Native Bookmark Tree after each successful write and report item-level failures when the browser rejects a write. This slice should also establish the native bookmark command surface that later slices can reuse and extend.

## Acceptance criteria

- [ ] Creating a category creates a first-level native folder under the Bookmarks Bar.
- [ ] Creating a category reuses or rejects duplicate names consistently instead of creating ambiguous duplicate Category Folders.
- [ ] Renaming a category updates the native folder title and refreshes the visible category card.
- [ ] The All Bookmarks View cannot be renamed or created as a Category Folder.
- [ ] Failed native creates or updates surface a clear error without mutating UI state as if the write succeeded.
- [ ] After create or rename, TabFolio re-reads the Native Bookmark Tree and updates category counts and move targets.
- [ ] Tests verify native create/update commands and refreshed UI behavior through the command-layer seam.

## Blocked by

#001 Derive Category Folders from the Bookmarks Bar
