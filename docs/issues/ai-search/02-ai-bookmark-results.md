# OpenAI-compatible bookmark search with safe fallback

Labels: ready-for-agent, enhancement, ai-search

## Parent

PRD: ../../prd/ai-search-prd.md

## What to build

Connect AI Search to the existing OpenAI-compatible AI settings for saved Bookmark Results. When AI is fully configured and enabled, TabFolio should send a compact bookmark index and query to the configured chat completions endpoint, parse strict JSON, validate returned bookmark ids against the current bookmark tree, and display safe Bookmark Results. If AI is disabled, incomplete, slow, fails, or returns malformed data, TabFolio should fall back to the local-search behavior from the first slice.

This slice should still focus on saved Bookmark Results. External Web Suggestions can be ignored or hidden until the Web Suggestions slice is implemented.

## Acceptance criteria

- [ ] AI Search uses the existing AI settings: enabled flag, base URL, API key, and model.
- [ ] If any required AI setting is missing, AI Search uses local fallback and clearly states that local fallback was used.
- [ ] When AI is configured, the request sends only bookmark metadata: bookmark id, title, URL, domain, category, folder path, and native order.
- [ ] The AI prompt requires strict JSON and separates saved bookmark results from external suggestions.
- [ ] Valid AI Bookmark Results are displayed using the same explicit open UI as local results.
- [ ] Unknown bookmark ids, duplicate bookmark ids, over-limit candidates, and malformed responses are discarded or trigger local fallback safely.
- [ ] AI Search never uses a model-supplied URL for a saved Bookmark Result; it opens the URL from the current native bookmark tree.
- [ ] AI Search does not send browser history, cookies, page body content, login state, local file contents, or current tab contents.
- [ ] Tests cover valid JSON, fenced JSON, malformed JSON, unknown ids, duplicate ids, and fallback behavior.
- [ ] The TypeScript build passes.

## Blocked by

- 01-local-search-mvp.md
