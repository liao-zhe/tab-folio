# AI Search release verification and privacy hardening

Labels: ready-for-agent, enhancement, ai-search

## Parent

PRD: ../../prd/ai-search-prd.md

## What to build

Harden AI Search for release after the main behavior exists. This slice should verify UI states, privacy boundaries, browser-extension compatibility, and regression coverage across the complete AI Search flow: local fallback, AI Bookmark Results, follow-up Search Sessions, Web Suggestions, explicit open, and explicit save.

This is a finishing slice, not a new feature slice. It should close gaps discovered while implementing the earlier slices and make the feature reliable enough to ship.

## Acceptance criteria

- [ ] The AI Search panel has polished empty, loading, local fallback, AI result, follow-up, no-match, error, and save-result states.
- [ ] All result-opening and Web Suggestion saving actions remain explicit user actions.
- [ ] The UI clearly distinguishes saved Bookmark Results from unsaved and unverified Web Suggestions.
- [ ] Verification confirms AI Search does not send browser history, cookies, page body content, login state, local files, or full current tab contents.
- [ ] Verification confirms the top keyword search remains local and immediate.
- [ ] Static or workflow verification covers the action dock entry, local fallback, AI response validation, follow-up state, and Web Suggestion labels.
- [ ] Existing import, export, AI Organize, settings, native category write-through, and bookmark reorder verification scripts still pass or are intentionally updated.
- [ ] The normal TypeScript build passes.
- [ ] The feature is manually smoke-tested in the local extension workflow for the supported Chromium path, with no obvious cross-browser API assumptions introduced.
- [ ] Any user-facing docs or PRD notes that became stale during implementation are updated.

## Blocked by

- 01-local-search-mvp.md
- 02-ai-bookmark-results.md
- 03-search-session-followups.md
- 04-web-suggestions-save.md
