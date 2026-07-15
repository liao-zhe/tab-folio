# TabFolio Context

TabFolio helps users organize browser-native bookmarks from a floating extension window. This glossary names the bookmark concepts that must stay consistent across product, UI, and implementation work.

## Language

**Native Bookmark Tree**:
The browser-owned bookmark hierarchy exposed by the WebExtensions bookmarks API. It is TabFolio's source of truth for bookmark folders, bookmark order, and bookmark membership.
_Avoid_: TabFolio database, local bookmark library

**Native Bookmark Snapshot**:
A point-in-time reading of the Native Bookmark Tree used to present one internally consistent bookmark state. A snapshot is replaceable state, not a second source of truth.
_Avoid_: local bookmark database, mutable tree copy, category cache

**Bookmarks Bar**:
The browser-native folder used as TabFolio's category home. Only first-level folders inside the bookmarks bar become TabFolio category folders.
_Avoid_: all bookmark roots, other bookmarks, nested category source

**All Bookmarks View**:
The TabFolio view that aggregates every bookmark visible to the extension. It is not a native folder and cannot be used as a bookmark move target or global sorting surface.
_Avoid_: all folder, transfer target, category folder

**AI Search**:
An assisted search flow where TabFolio interprets a user's natural-language intent, prioritizes visible browser-native bookmarks, and may also return clearly separated external web suggestions. AI search is read-only and does not change the native bookmark tree.
_Avoid_: opened-tab search, browser history search, automatic bookmark rewrite

**Search Candidate**:
A bookmark result returned by AI Search, including enough title, URL, domain, and category context for the user to decide whether to open it. A search candidate is not opened until the user confirms.
_Avoid_: auto-open result, hidden match, classification preview item

**Bookmark Result**:
A search candidate backed by an existing native bookmark id. Opening a bookmark result uses the URL from the native bookmark tree, not a model-supplied URL.
_Avoid_: invented URL, external recommendation, unsaved web suggestion

**Web Suggestion**:
An AI-suggested external webpage that is not already represented by a visible native bookmark. Web suggestions must be labeled separately from bookmark results and require explicit open confirmation.
_Avoid_: bookmark result, silent save, automatic open

**Search Session**:
The short-lived AI Search interaction that stores the user's current query, previous follow-up queries, and shown search candidates so later queries can refine the result set. A search session is read-only.
_Avoid_: chat history, persistent user profile, bookmark mutation state

**Follow-up Query**:
A natural-language refinement inside a search session, such as narrowing a prior result set or referring to a previous candidate. Follow-up queries can refine previous candidates or trigger a fresh search over visible bookmarks.
_Avoid_: global chat command, automatic open command, classification instruction

**Organizable Bookmark**:
A native bookmark visible to TabFolio that may be moved into a category folder by a manual move or by applying a classification preview, even if it originally lived outside the bookmarks bar or inside a nested folder.
_Avoid_: category-only bookmark, locked source bookmark

**Unassigned Bookmark**:
An organizable bookmark that is not currently inside a category folder. It remains visible in the all-bookmarks view but has no category assignment until it is moved into a category folder.
_Avoid_: all-category bookmark, virtual uncategorized bookmark, unknown-category bookmark

**Category Folder**:
A user-visible native bookmark folder used as a TabFolio category, such as "开发相关", "设计资源", or "学习资料". Category folders are not hidden under a required TabFolio root folder.
_Avoid_: virtual category, local label, TabFolio root child

**Category Home**:
The native bookmark location where TabFolio creates and reorders category folders by default. For the first write-through design, the category home is the browser bookmarks bar.
_Avoid_: TabFolio root folder, hidden managed folder, import-only folder

**Uncategorized Folder**:
The native category folder used as the safe destination when deleting a non-empty category folder or saving a bookmark while the all-bookmarks view is active. If it does not exist in the category home, TabFolio creates it before moving bookmarks.
_Avoid_: all folder, trash folder, lost bookmarks

**Category Assignment**:
The native parent-folder relationship between a bookmark and a category folder. An unassigned bookmark has no category assignment; assigning it means moving it into a category folder in the native bookmark tree.
_Avoid_: all-view assignment, local category override, tag assignment

**Category Classification Profile**:
Optional browser-local description and keyword metadata that helps local rules and providers understand one Category Folder. It is keyed by the native folder id and never defines the folder's identity, title, order, or bookmark membership.
_Avoid_: category definition, virtual category, synced category registry

**Category Presentation Preference**:
Optional browser-local icon and color choices for displaying one Category Folder. Presentation preferences do not affect Classification Proposals or the Native Bookmark Tree.
_Avoid_: category identity, classification profile, native folder metadata

**Sibling Order**:
The native order of bookmarks or folders under the same parent folder. TabFolio sorting only changes sibling order, not a global order across the all-bookmarks view.
_Avoid_: global sort, all-view order

**Write-through Operation**:
An explicit user action that immediately changes the native bookmark tree, such as creating a category folder, moving one bookmark to a category, renaming a category folder, or manually reordering bookmarks.
_Avoid_: preview-only change, local-only save

**Recovery Record**:
A durable, operation-scoped description of affected native bookmark facts captured before a Write-through Operation changes the tree. It supports conflict-aware recovery but is not a second source of truth or an exact browser snapshot.
_Avoid_: backup snapshot, undo stack, local bookmark database

**Restore Preview**:
A proposed set of compensating native actions produced by reconciling a Recovery Record with a fresh Native Bookmark Snapshot. It requires explicit confirmation and may contain conflicts or unavailable items.
_Avoid_: automatic rollback, exact undo, whole-tree reset

**Portable Bookmark Backup**:
A user-exportable Netscape Bookmark HTML file intended for manual browser import. It cannot preserve native bookmark ids or prove the exact state of a prior Write-through Operation.
_Avoid_: recovery record, undo file, exact tree snapshot

**Default Save Destination**:
The category folder used when saving the current page or creating a bookmark without choosing a separate target. It is the active category folder, or the uncategorized folder when the all-bookmarks view is active.
_Avoid_: browser default folder, TabFolio root folder

**Originating Page Context**:
The short-lived binding to the HTTP(S) browser tab from which the user explicitly opened or rebound TabFolio. It is the only source for saving a page from the independent floating window and becomes invalid when that captured page can no longer be verified.
_Avoid_: current popup tab, live active-tab tracker, browsing history

**Classification Preview**:
A proposed set of category assignments for existing Organizable Bookmarks before any batch movement is applied to the Native Bookmark Tree. Its assignments may originate from AI, local rules, migration data, or explicit user correction.
_Avoid_: import preview, automatic rewrite, silent bulk move

**Classification Proposal**:
A suggested Classification Destination for one item before it becomes part of an applied preview. A proposal is advisory and cannot change the Native Bookmark Tree until it has been validated, reviewed, and explicitly applied.
_Avoid_: applied assignment, automatic classification, provider command

**Classification Destination**:
The intended destination of a Classification Proposal: either an existing Category Folder identified by native id or the logical Uncategorized Folder role that will be created or reused during apply. All Bookmarks View and Unassigned Bookmark are not destinations.
_Avoid_: category label, all view, first available category

**Classification Basis**:
The captured bookmark facts used to produce or confirm a Classification Proposal: bookmark identity, title, normalized URL, and native ancestor path. It excludes unrelated tree state such as sibling order.
_Avoid_: tree revision, provider prompt, bookmark snapshot

**Stale Preview Item**:
A Classification Preview item whose Classification Basis no longer matches the current Native Bookmark Snapshot. It must be regenerated or explicitly reconfirmed before it can be applied.
_Avoid_: failed write, automatically updated proposal, missing bookmark

**Import Preview**:
A proposed set of new bookmark creations produced from parsed external bookmark data before anything is written to the Native Bookmark Tree. Each candidate has temporary preview identity and records its destination plus whether it will be created, skipped as a duplicate, or rejected.
_Avoid_: classification preview, imported bookmark folder, automatic import

**Import Candidate**:
One bookmark entry recognized from an Import Source before it has a native bookmark id. It retains source order and folder path even when it is rejected or duplicates another candidate.
_Avoid_: native bookmark, classification preview item, silently extracted link

**Canonical Bookmark URL**:
The normalized HTTP(S) URL used only for bookmark duplicate detection. It removes fragments and standardizes syntax without guessing redirects, deleting query parameters, or merging distinct hosts or schemes.
_Avoid_: display URL, resolved URL, tracking-free URL

**Potential Duplicate Group**:
Two or more existing native bookmarks that share one Canonical Bookmark URL. Membership indicates possible duplication, not that the user intended the bookmarks in different folders or contexts to be interchangeable.
_Avoid_: confirmed duplicates, import duplicates, automatic deletion set

**Duplicate Review**:
An explicitly reviewed proposal that keeps at least one native bookmark from each Potential Duplicate Group and may delete selected remaining members. It never deletes, moves, merges, or renames bookmarks before the user applies it.
_Avoid_: automatic deduplication, import preview, duplicate cleanup job

**Migration Preview**:
A one-time Classification Preview built from legacy local category overrides for existing Organizable Bookmarks. After it is applied or dismissed, legacy overrides stop being a category source of truth.
_Avoid_: silent migration, permanent local category state
