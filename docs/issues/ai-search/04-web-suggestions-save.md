# Web Suggestions with explicit open and save

Labels: ready-for-agent, enhancement, ai-search

## Parent

PRD: ../../prd/ai-search-prd.md

## What to build

Extend AI Search to display AI-provided Web Suggestions when saved bookmark matches are weak or absent. Web Suggestions are external pages suggested by AI, not saved browser bookmarks. They must be visually separated from Bookmark Results, labeled as unsaved and unverified, and never opened or saved automatically.

The user can explicitly open a Web Suggestion, or explicitly save it to browser-native bookmarks. Saving should reuse the existing native bookmark save command so duplicate URL detection, category folder placement, and bookmark tree refresh remain consistent with the rest of TabFolio.

## Acceptance criteria

- [ ] AI Search validates Web Suggestion title, URL, domain, confidence, and reason before display.
- [ ] Only http and https Web Suggestion URLs are accepted; invalid URLs are discarded.
- [ ] Web Suggestions appear in a separate UI section from saved Bookmark Results.
- [ ] Web Suggestions are clearly labeled as unsaved and unverified.
- [ ] Opening a Web Suggestion requires an explicit user click and uses the validated suggestion URL.
- [ ] Saving a Web Suggestion requires an explicit user click and writes to browser-native bookmarks.
- [ ] Saving defaults to the active category when one is selected, and defaults to the uncategorized folder from All Bookmarks View.
- [ ] Saving uses duplicate URL detection and reports duplicate, created, and failed outcomes clearly.
- [ ] Web Suggestions are not live-verified or fetched before display.
- [ ] Tests cover URL validation, section separation, explicit save, duplicate handling, and category defaulting.
- [ ] The TypeScript build passes.

## Blocked by

- 02-ai-bookmark-results.md
