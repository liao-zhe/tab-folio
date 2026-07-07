# Move bookmarks to Uncategorized before deleting non-empty categories

The TabFolio "全部" view is an aggregate view, not a native bookmark folder, so it cannot receive bookmarks during native write-through. When deleting a non-empty category folder, TabFolio creates or reuses a native "未分类" folder in the category home, moves the category's bookmarks there, and then deletes the empty category folder.

## Considered Options

- Delete the category folder with `removeTree`: simplest, but risks deleting many user bookmarks.
- Move bookmarks to the "全部" view: matches user wording, but impossible because "全部" is not a native folder.
- Move bookmarks to a native "未分类" folder: preserves the bookmarks and keeps the browser tree valid.
