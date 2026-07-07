# Derive Category Folders from the Bookmarks Bar

Labels: ready-for-agent
User stories covered: 2, 3, 9, 10, 14, 22, 35

## What to build

Replace the long-lived local category model with a Native Bookmark Tree read model. TabFolio should treat only first-level folders inside the Bookmarks Bar as Category Folders, keep the All Bookmarks View as an aggregate view, and derive bookmark category membership from native parent folders instead of local category overrides. The completed slice should be demoable by loading a native bookmark tree, seeing category cards that match the bookmarks bar folders, opening a category, searching across All Bookmarks View, and reloading without losing the same native-derived categorization.

## Acceptance criteria

- [ ] Category cards are derived from first-level folders under the Bookmarks Bar only.
- [ ] Deep folders and other bookmark roots do not become top-level Category Folders automatically.
- [ ] Bookmarks inside a Category Folder, including nested descendants, are counted and listed under that category.
- [ ] All Bookmarks View aggregates every visible bookmark but is not rendered as a native move target or sorting target.
- [ ] Normal category calculation no longer depends on legacy local category overrides.
- [ ] Reloading the extension reconstructs the same categories and bookmark membership from the Native Bookmark Tree.
- [ ] Behavior-level tests cover bookmarks bar category derivation, All Bookmarks View behavior, and the absence of global sorting in All Bookmarks View.

## Blocked by

None - can start immediately
