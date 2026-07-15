# Follow-up Search Session refinement

Labels: ready-for-agent, enhancement, ai-search

## Parent

PRD: ../../prd/ai-search-prd.md

## What to build

Add short-lived Search Session behavior to AI Search. After a user receives candidates, they should be able to ask follow-up questions such as "not that one" or "only the creator dashboard". TabFolio should provide the AI provider only the minimum session context needed to refine the answer: the current query, previous query, and up to five previously shown candidates.

The session must be read-only and transient. Closing the AI Search panel or starting a clean search should not create long-term chat history.

## Acceptance criteria

- [ ] After a successful AI Search, the panel exposes a follow-up input without replacing the top keyword search.
- [ ] Follow-up queries can refine previous candidates when the intent refers to the prior result set.
- [ ] A clearly new intent can search all bookmarks again instead of being trapped in the prior result set.
- [ ] The request context includes only the current query, previous query, and up to five previous candidates with candidate number, title, URL, domain, category, and folder path.
- [ ] Search Session state is stored only in floating-window runtime state and is not persisted to extension storage.
- [ ] Closing the AI Search panel clears transient follow-up state.
- [ ] Follow-up search remains read-only and does not create, move, rename, or delete bookmarks or categories.
- [ ] Tests cover refine-previous behavior, fresh-search behavior, session clearing, and context size limits.
- [ ] The TypeScript build passes.

## Blocked by

- 02-ai-bookmark-results.md
