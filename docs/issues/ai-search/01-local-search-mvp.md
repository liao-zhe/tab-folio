# AI Search local-search MVP

Labels: ready-for-agent, enhancement, ai-search

## Parent

PRD: ../../prd/ai-search-prd.md

## What to build

Build the first complete AI Search path without calling an AI provider. The floating TabFolio window should gain a separate AI Search tool entry. A user can open the panel, type a natural-language query, search saved browser-native bookmarks using local metadata matching, review at most five Bookmark Results, and explicitly open a chosen saved bookmark.

This slice should keep the existing top keyword search as an immediate local filter. AI Search is a separate request-response tool panel. Results are read-only until the user clicks an explicit Open action.

## Acceptance criteria

- [ ] The bottom action dock includes an AI Search entry that opens a covering tool panel inside the floating window.
- [ ] The top keyword search keeps its existing local filtering behavior and does not call AI Search.
- [ ] The AI Search panel accepts a natural-language query and searches saved browser-native bookmarks by title, URL, domain, category label, category id, and folder path.
- [ ] Results show at most five saved Bookmark Results with title, domain, category context, and a short match reason.
- [ ] Results use current bookmark-tree data and open the saved bookmark URL only after an explicit user click.
- [ ] The panel has a useful empty-query, loading, no-match, and local-search result state.
- [ ] Active category context gives local results from the current category a ranking boost without hiding other relevant bookmarks.
- [ ] A pure workflow test covers local matching, result ordering, max-result capping, and no-match behavior.
- [ ] A UI/static verification confirms AI Search is separate from the top keyword search.
- [ ] The TypeScript build passes.

## Blocked by

None - can start immediately.
