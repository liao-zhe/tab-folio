# Export bookmarks from native Category Folder structure

Labels: ready-for-agent
User stories covered: 31

## What to build

Update export so bookmarks.html reflects the native Category Folder structure rather than legacy virtual categories. Exported groups should follow the first-level Bookmarks Bar Category Folders and include the bookmarks currently belonging to those folders. All Bookmarks View export should still be possible, but it should group by real Category Folder membership.

## Acceptance criteria

- [ ] Exported bookmarks.html groups bookmarks by native Category Folder membership.
- [ ] Category group order follows native Bookmarks Bar folder order.
- [ ] All Bookmarks View export includes all exportable bookmarks while preserving native category grouping.
- [ ] Visible/current-category export exports only the filtered visible scope but still labels groups by native Category Folder.
- [ ] Export does not use legacy local category overrides as the source of grouping.
- [ ] Bookmarks outside Category Folders are grouped under a clear fallback such as Uncategorized or source location, according to the read model.
- [ ] Tests cover all export scope, visible export scope, category order, and absence of virtual-category grouping.

## Blocked by

#001 Derive Category Folders from the Bookmarks Bar
