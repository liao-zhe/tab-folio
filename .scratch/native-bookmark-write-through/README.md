# Native Bookmark Write-through Issues

Source PRD: ../../docs/prd/native-bookmark-write-through-prd.zh-CN.md

These local issue files are ready-for-agent drafts for the TabFolio native bookmark write-through model. Publish them in dependency order if moving them into GitHub Issues.

1. [Derive Category Folders from the Bookmarks Bar](./001-derive-category-folders-from-bookmarks-bar.md) - Blocked by: None - can start immediately
2. [Write through Category Folder create and rename](./002-write-through-create-and-rename-category-folders.md) - Blocked by: #001 Derive Category Folders from the Bookmarks Bar
3. [Write through save-current-page and single bookmark moves](./003-write-through-save-current-page-and-move-bookmark.md) - Blocked by: #001 Derive Category Folders from the Bookmarks Bar; #002 Write through Category Folder create and rename
4. [Safely delete Category Folders without losing bookmarks](./004-safe-delete-category-folders.md) - Blocked by: #002 Write through Category Folder create and rename; #003 Write through save-current-page and single bookmark moves
5. [Write native sibling order for categories and bookmarks](./005-native-sibling-order-for-categories-and-bookmarks.md) - Blocked by: #001 Derive Category Folders from the Bookmarks Bar; #002 Write through Category Folder create and rename
6. [Apply Classification Preview to native bookmarks](./006-apply-classification-preview-to-native-bookmarks.md) - Blocked by: #001 Derive Category Folders from the Bookmarks Bar; #003 Write through save-current-page and single bookmark moves
7. [Import bookmarks through preview and native write-through](./007-import-bookmarks-preview-and-native-write-through.md) - Blocked by: #006 Apply Classification Preview to native bookmarks
8. [Offer a Migration Preview for legacy categoryOverrides](./008-legacy-category-overrides-migration-preview.md) - Blocked by: #006 Apply Classification Preview to native bookmarks
9. [Export bookmarks from native Category Folder structure](./009-export-bookmarks-from-native-category-structure.md) - Blocked by: #001 Derive Category Folders from the Bookmarks Bar
