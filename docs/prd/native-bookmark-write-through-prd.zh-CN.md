# PRD: 原生书签树写回模型

## Problem Statement

TabFolio 当前已经能读取浏览器原生书签树，并在浮窗中展示、搜索、AI 预分类和本地整理。但用户在 TabFolio 里进行的很多整理动作仍然停留在本地状态或内存预览中，重新加载扩展后容易出现分类结果和浏览器原生书签树不一致的问题。

用户真正需要的是一个更好用的浏览器原生书签整理台：在 TabFolio 中新增、删除、排序、移动分类、重命名分类、移动书签和保存当前页后，浏览器书签栏和书签管理器里的原生结构也同步变化。用户不希望每次整理完再导出 bookmarks.html、再手动导入浏览器。

## Solution

TabFolio 将浏览器原生书签树作为分类和书签归属的唯一主数据源。TabFolio 分类不再是长期本地虚拟标签，而是浏览器书签栏的一级 Category Folder，例如“开发相关”“设计资源”“学习资料”。用户在 TabFolio 里执行的单个手动整理动作会成为 Write-through Operation，立即写回原生书签树。

AI 整理、导入书签、本地规则整理和旧本地分类数据迁移仍然先生成 Classification Preview 或 Migration Preview。用户确认后，TabFolio 才批量创建缺失的 Category Folder 并移动书签。这样可以避免一次错误的智能分类静默重排用户的大量原生书签。

“全部”保留为 All Bookmarks View，只用于聚合查看和筛选，不是原生文件夹，不能作为移动目标或全局排序面。删除非空 Category Folder 时，TabFolio 会创建或复用书签栏一级“未分类”文件夹，先把书签移动过去，再删除空文件夹。

## User Stories

1. As a bookmark-heavy browser user, I want TabFolio edits to affect my browser bookmarks directly, so that I do not need to export and import files after organizing.
2. As a user, I want each TabFolio category to appear as a first-level bookmarks bar folder, so that my toolbar matches the organization I see in TabFolio.
3. As a user, I want TabFolio to reuse existing bookmarks bar folders as categories, so that it does not create duplicate folders for the same concept.
4. As a user, I want to create a category in TabFolio, so that a matching native folder appears in the bookmarks bar.
5. As a user, I want to rename a category in TabFolio, so that the native bookmarks bar folder is renamed too.
6. As a user, I want to delete an empty category in TabFolio, so that the matching empty native folder is removed.
7. As a user, I want deleting a non-empty category to preserve its bookmarks, so that I do not lose saved pages by mistake.
8. As a user, I want bookmarks from a deleted non-empty category to move into “未分类”, so that I can find and reclassify them later.
9. As a user, I want “全部” to show every bookmark TabFolio can see, so that I can search across my complete bookmark set.
10. As a user, I want “全部” to remain a view rather than a folder, so that TabFolio does not invent a confusing native folder named “全部”.
11. As a user, I want to move one bookmark to a category from a row dropdown, so that the bookmark immediately moves to that native folder.
12. As a user, I want to drag a bookmark within a category to reorder it, so that the native folder order changes in the browser.
13. As a user, I want category card drag ordering to reorder bookmarks bar folders, so that the toolbar folder order matches my preference.
14. As a user, I want global sorting to be unavailable in “全部”, so that TabFolio does not pretend there is one native order across different folders.
15. As a user, I want bookmarks from deep folders or “其他书签” to be organizable, so that scattered bookmarks can be moved into the bookmarks bar categories.
16. As a user, I want AI整理 to show a preview before moving bookmarks, so that I can catch wrong suggestions before native write-through.
17. As a user, I want imported bookmarks to show a preview before being written, so that imported noise does not immediately pollute my bookmarks bar.
18. As a user, I want to adjust AI/import suggestions before applying them, so that I remain in control of the final native folder placement.
19. As a user, I want an “应用到浏览器书签” action for batch previews, so that I can clearly distinguish suggestions from real native changes.
20. As a user, I want batch apply progress to be visible, so that I know whether a large write-through operation is still running.
21. As a user, I want failed moves or creates to be reported per item, so that I can recover without guessing what changed.
22. As a user, I want TabFolio to refresh from the native bookmark tree after each write-through operation, so that the UI reflects the browser’s actual state.
23. As a user, I want saving the current page from a category to create the bookmark in that category folder, so that save location follows my current workspace.
24. As a user, I want saving the current page from “全部” to use “未分类”, so that new bookmarks have a valid native destination.
25. As a user, I want duplicate current-page saves to be detected, so that TabFolio does not create duplicate bookmarks for an already-saved page.
26. As a returning user, I want old local TabFolio category assignments to appear as a one-time migration preview, so that I can decide whether to apply them to the native bookmark tree.
27. As a returning user, I want legacy local category data to stop driving normal UI after migration, so that TabFolio does not drift away from the browser’s true bookmark structure.
28. As a user, I want “未分类” to be created only when needed, so that my bookmarks bar is not changed before a write-through operation requires it.
29. As a user, I want folder children to be preserved when moving a non-empty category’s contents to “未分类”, so that nested structures are not flattened accidentally.
30. As a user, I want undo or recovery information for recent write-through operations, so that I have a path back if I moved the wrong item.
31. As a user, I want export to preserve the current native category structure, so that bookmarks.html backups match my real browser organization.
32. As an extension user across Chrome, Edge, Firefox, and Safari-targeted builds, I want the write-through model to use standard WebExtensions bookmark operations, so that behavior is portable.
33. As a maintainer, I want one clear command layer for native bookmark writes, so that UI changes do not duplicate browser API logic.
34. As a maintainer, I want tests to verify external browser-tree behavior, so that refactors do not preserve local state while breaking native write-through.
35. As a maintainer, I want category derivation to come from native parent folders, so that reloading the extension always reconstructs the same state from the browser.

## Implementation Decisions

- The Native Bookmark Tree is the source of truth for category membership, folder order, and bookmark order.
- A Category Folder is a first-level folder under the browser Bookmarks Bar. TabFolio must not create a required native `TabFolio` root folder.
- Only first-level folders inside the Bookmarks Bar become category cards. Deep folders remain visible through search and the All Bookmarks View, but do not become top-level categories automatically.
- The All Bookmarks View is an aggregate view. It is not a move target and does not support global sorting.
- “未分类” is the safe native fallback Category Folder. It is created or reused when saving from the All Bookmarks View, applying low-confidence classification, or deleting a non-empty category.
- Creating a category maps to creating a native bookmarks bar folder.
- Renaming a category maps to updating the native folder title.
- Deleting an empty category maps to deleting the native folder after confirmation.
- Deleting a non-empty category must not remove the folder tree directly. The implementation must move its direct children into “未分类” first, preserving any nested children under moved folders, then delete the emptied folder.
- Moving one bookmark to a category maps to moving that native bookmark to the target Category Folder.
- Sorting categories maps to changing sibling order among bookmarks bar first-level folders.
- Sorting bookmarks maps to changing sibling order inside one native parent folder only.
- Cross-category drag is a move operation, not a sort operation.
- Saving the current page writes to the active Category Folder. If the All Bookmarks View is active, it writes to “未分类”. Existing URL duplicates should not create a second bookmark.
- Import, AI整理, local-rule classification, and legacy migration produce preview state first. Native writes happen only after the user applies the preview.
- Legacy local category overrides become a one-time Migration Preview input. They must not continue as normal category source of truth after the native write-through model lands.
- The background side should expose a small native bookmark command surface for creating folders, creating bookmarks, updating titles, moving nodes, removing nodes, and reading the refreshed tree.
- The floating UI should use a runtime category-to-folder mapping derived from the latest native tree instead of a long-lived bookmark-to-category local override map.
- After every write-through operation, TabFolio should re-read the native tree and refresh category counts, active list contents, and move targets.
- Errors from native bookmark operations should be surfaced with enough item-level detail to recover manually.
- Browser API behavior should remain WebExtensions-compatible and avoid Chrome-only assumptions where possible.

## Testing Decisions

- Tests should verify external behavior: given a native bookmark tree and a user action, the expected native bookmark command is issued and the refreshed tree reflects the intended browser structure.
- The highest-value seam is the native bookmark write command layer. It should be tested with a mock bookmarks API that records create, update, move, remove, and tree-read calls.
- UI tests should stay at the behavior boundary: user actions such as create category, rename category, move bookmark, save current page, and apply preview should result in the correct command-layer calls and visible refreshed state.
- Sorting tests should cover only valid sibling-order scenarios and should verify that the All Bookmarks View does not attempt a global reorder.
- Delete-category tests should cover empty category deletion, non-empty category transfer to “未分类”, creation of missing “未分类”, and preservation of nested folders while moving direct children.
- Batch preview tests should verify that AI/import/migration previews do not mutate the native tree until the user applies them.
- Legacy migration tests should verify that old local overrides create a preview once and are not used as ongoing category truth after migration is applied or dismissed.
- Save-current-page tests should verify active-category saves, All Bookmarks View fallback to “未分类”, and duplicate URL detection.
- Existing verification scripts for content reinjection, export HTML, dedupe, bookmark reorder, floating scroll layout, and compact row layout provide useful prior art for behavior-level checks. The new tests should follow that style where possible rather than asserting private helper internals.
- Build verification should still run the TypeScript/Vite build because message contracts and shared bookmark types are easy to break during this change.

## Out of Scope

- Cloud sync or a TabFolio-hosted bookmark database.
- A required native `TabFolio` root folder.
- Treating “全部” as a real native folder.
- Global ordering across multiple native folders.
- Automatic native write-through for AI/import suggestions before user confirmation.
- Crawling webpage body content for classification.
- Multi-device account sync beyond whatever the browser already provides.
- Full Safari packaging and store submission work.
- A management backend or admin panel.

## Further Notes

The confirmed design is intentionally browser-native: TabFolio becomes a better control surface for the bookmark tree users already have. The highest risk is destructive native mutation, especially category deletion and bulk AI/import apply. The implementation should therefore keep single manual writes direct and fast, while keeping batch operations preview-first with clear progress and item-level failure reporting.

This PRD follows the existing domain glossary and ADRs for Category Folder, Category Home, All Bookmarks View, Uncategorized Folder, Write-through Operation, Classification Preview, and Migration Preview.