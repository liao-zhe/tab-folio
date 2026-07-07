# Import bookmarks through preview and native write-through

Labels: ready-for-agent
User stories covered: 17, 18, 19, 20, 21, 22, 28

## What to build

Route imported bookmarks through the same preview-first batch write-through model. Pasted bookmarks.html or URL lists should be parsed into an Import Preview, classified against current Category Folders, manually adjustable, and then written into native Category Folders only after the user applies the preview. Duplicate handling should remain visible and should not create unwanted native duplicates.

## Acceptance criteria

- [ ] Imported bookmarks are parsed and shown in preview without immediately creating native bookmarks.
- [ ] Import preview uses current Category Folders as targets and falls back to Uncategorized Folder when needed.
- [ ] Users can adjust target Category Folder per imported item before applying.
- [ ] Applying import creates missing folders if required and creates native bookmarks in the selected Category Folders.
- [ ] Duplicate URLs are detected and skipped or reported according to the existing duplicate policy.
- [ ] Batch import apply shows progress, success counts, skipped duplicates, and failures.
- [ ] After apply, TabFolio refreshes from the Native Bookmark Tree and imported synthetic preview IDs do not become persistent category state.
- [ ] Tests cover parse-only preview, manual adjustment, native create on apply, duplicate skip/reporting, and refreshed native state.

## Blocked by

#006 Apply Classification Preview to native bookmarks
