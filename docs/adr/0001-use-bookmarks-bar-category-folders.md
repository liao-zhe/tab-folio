# Use bookmarks bar folders as TabFolio categories

TabFolio will not create a required native `TabFolio` root folder. User-facing categories such as "开发相关", "设计资源", and "学习资料" are native folders in the browser bookmarks bar, so category creation, renaming, deletion, movement, and ordering can write directly through to the browser-owned bookmark tree instead of being stored as local virtual labels.

## Considered Options

- Create all categories under a `TabFolio` root folder: safer containment, but does not match the user's desired browser toolbar layout.
- Keep local virtual categories: preserves the current UI model, but cannot satisfy native write-through for classification.
- Use bookmarks bar category folders: matches browser-native use and makes write-through operations real, at the cost of needing careful confirmation before bulk moving or deleting bookmarks.
