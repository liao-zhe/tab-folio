# Write through save-current-page and single bookmark moves

Labels: ready-for-agent
User stories covered: 11, 15, 23, 24, 25, 28

## What to build

Implement the direct write-through path for individual bookmarks. Saving the current page should create a native bookmark in the active Category Folder, or in the Uncategorized Folder when the All Bookmarks View is active. Moving a single bookmark to another category should move the native bookmark into the target Category Folder immediately. The completed slice should prove that TabFolio can modify one real browser bookmark without relying on local category overrides or export/import workflows.

## Acceptance criteria

- [ ] Saving the current page while a Category Folder is active creates a native bookmark inside that folder.
- [ ] Saving the current page while All Bookmarks View is active creates or reuses the native Uncategorized Folder and saves there.
- [ ] Saving a URL that already exists does not create a duplicate bookmark and surfaces the existing-bookmark state to the user.
- [ ] Moving a single bookmark to a target Category Folder calls a native move and refreshes from the Native Bookmark Tree.
- [ ] Bookmarks originally located in deep folders or other roots can be moved into a bookmarks bar Category Folder.
- [ ] Move targets exclude All Bookmarks View and include only valid Category Folders.
- [ ] Tests cover active-category save, All Bookmarks View fallback to Uncategorized Folder, duplicate URL detection, and individual bookmark move write-through.

## Blocked by

#001 Derive Category Folders from the Bookmarks Bar; #002 Write through Category Folder create and rename
