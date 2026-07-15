Title: Implement AI Search for TabFolio bookmarks and web suggestions

Labels: enhancement, ready-for-agent

# PRD: AI Search for TabFolio Bookmarks and Web Suggestions

## Problem Statement

TabFolio users can have more bookmarks than they can comfortably scan or remember. The current top search box is useful when the user knows an exact title, URL, or domain, but it does not help when the user remembers an intent in natural language, such as "I want to watch Douyin" or "show me the design icon site".

The user wants TabFolio to find relevant saved browser-native bookmarks from the existing categorized bookmark tree, ask before opening anything, and optionally recommend an external webpage when no saved bookmark is a good match. The feature must preserve TabFolio's core safety model: searching is read-only, opening and saving are explicit actions, and Web Suggestions are clearly separate from saved bookmarks.

## Solution

Add an AI Search tool panel to the floating TabFolio window. The panel is separate from the top keyword filter and supports natural-language questions over TabFolio's visible browser-native bookmarks. AI Search returns at most five candidates, split into saved Bookmark Results and external Web Suggestions.

Bookmark Results reference existing bookmark ids and are opened only after the user confirms. Web Suggestions are labeled as unsaved and unverified; they can be opened or explicitly saved to browser-native bookmarks, but TabFolio never opens or saves them automatically.

AI Search uses the same OpenAI-compatible AI settings as AI Organize. If AI is disabled, incomplete, fails, times out, or returns malformed data, TabFolio falls back to local search over bookmark title, URL, domain, category, and folder path. The UI must disclose when local fallback was used.

AI Search supports short-lived follow-up queries inside a Search Session. Follow-up context is limited to the current query, previous query, and up to five previously shown candidates. It must not persist long-term chat history or send browser history, cookies, page body content, login state, or local file contents.

## User Stories

1. As a TabFolio user, I want to ask for a bookmark in natural language, so that I do not need to remember the exact bookmark title.
2. As a TabFolio user, I want AI Search to search my saved browser-native bookmarks, so that the answer is based on the data I already manage in TabFolio.
3. As a TabFolio user, I want the top keyword search box to remain a fast local filter, so that my existing search workflow does not change.
4. As a TabFolio user, I want AI Search to be a separate bottom-dock tool, so that I can choose when to use the slower AI-assisted flow.
5. As a TabFolio user, I want to ask "I want to watch Douyin", so that TabFolio can find a Douyin-related saved bookmark or suggest the Douyin website.
6. As a TabFolio user, I want Bookmark Results to show title, domain, category, and reason, so that I can decide whether the match is correct.
7. As a TabFolio user, I want Web Suggestions to be visually separate from saved Bookmark Results, so that I know which results are not in my bookmarks yet.
8. As a TabFolio user, I want Web Suggestions to be labeled unsaved and unverified, so that I understand they are AI recommendations rather than confirmed browser bookmarks.
9. As a TabFolio user, I want TabFolio to ask before opening a result, so that an AI answer never changes my browser state unexpectedly.
10. As a TabFolio user, I want an Open button on each Bookmark Result, so that I can open the exact saved bookmark I choose.
11. As a TabFolio user, I want an Open button on each Web Suggestion, so that I can open an AI-recommended page when I decide it is useful.
12. As a TabFolio user, I want an Open First action for the top result, so that I can quickly open the recommended candidate after reviewing it.
13. As a TabFolio user, I want no result to open automatically, so that AI Search stays under my control.
14. As a TabFolio user, I want to save a Web Suggestion into my browser bookmarks, so that a useful recommendation becomes part of my native bookmark tree.
15. As a TabFolio user, I want to choose a category before saving a Web Suggestion, so that new bookmarks land in the right folder.
16. As a TabFolio user, I want saving a Web Suggestion to use duplicate URL detection, so that TabFolio does not create unnecessary duplicates.
17. As a TabFolio user, I want Web Suggestion saving to default to the active category, so that saving is fast when I am already in the right context.
18. As a TabFolio user, I want Web Suggestion saving from All Bookmarks View to default to the uncategorized folder, so that TabFolio does not guess a category silently.
19. As a TabFolio user, I want follow-up questions, so that I can refine a previous answer without starting over.
20. As a TabFolio user, I want a follow-up like "not that one" to refer to previous candidates, so that the AI can understand the conversation context.
21. As a TabFolio user, I want a new unrelated question to search across my bookmarks again, so that follow-up mode does not trap me in an old result set.
22. As a TabFolio user, I want AI Search to show at most five candidates, so that the answer stays readable in the floating window.
23. As a TabFolio user, I want the best saved bookmark to rank above similar Web Suggestions, so that my own bookmarks remain the primary source.
24. As a TabFolio user, I want active category matches to get a ranking boost, so that search respects my current working context.
25. As a TabFolio user, I want AI Search to match title, URL, domain, category, and folder path, so that saved bookmarks can be found from different clues.
26. As a TabFolio user, I want a no-match state, so that I know when TabFolio could not find or recommend anything useful.
27. As a TabFolio user, I want a loading state while AI Search is running, so that I understand the request is in progress.
28. As a TabFolio user, I want a clear fallback message when AI is unavailable, so that I know the results came from local matching.
29. As a TabFolio user, I want malformed AI responses to be handled safely, so that the UI does not break.
30. As a TabFolio user, I want invalid Web Suggestion URLs to be discarded, so that only openable http or https links appear.
31. As a TabFolio user, I want AI Bookmark Results with unknown bookmark ids to be discarded, so that the model cannot invent saved bookmarks.
32. As a TabFolio user, I want AI Search to use only bookmark metadata, so that page body content and sensitive browsing data are not sent to the AI provider.
33. As a TabFolio user, I want Search Sessions to be short-lived, so that my search history is not stored as a long-term profile.
34. As a TabFolio user, I want closing the AI Search panel to clear transient search state, so that the next search starts cleanly.
35. As a TabFolio user, I want AI Search to keep working in Chrome, Edge, Firefox, and Safari-compatible extension builds, so that the feature fits the cross-browser goal.
36. As a TabFolio user, I want AI Search to reuse my existing AI base URL, API key, and model settings, so that I do not configure a second provider.
37. As a TabFolio user, I want AI Search to work when the model field is empty by using local fallback, so that an incomplete AI setup does not block basic search.
38. As a TabFolio user, I want AI Search to preserve AI Organize behavior, so that searching does not change classification previews or category write-through.
39. As a TabFolio user, I want explicit Save to Bookmarks behavior for Web Suggestions, so that external recommendations do not mutate bookmarks unless I ask.
40. As a maintainer, I want AI response validation in a pure workflow seam, so that AI Search can be tested without browser APIs.
41. As a maintainer, I want local fallback scoring to be testable without the DOM, so that ranking bugs can be fixed quickly.
42. As a maintainer, I want follow-up query handling to be testable as a small state transition, so that Search Session behavior remains predictable.
43. As a maintainer, I want Web Suggestion saving to reuse the native bookmark command layer, so that duplicate detection and category placement stay consistent.
44. As a maintainer, I want UI verification to check that AI Search is a separate tool panel, so that future UI changes do not merge it with keyword filtering.
45. As a maintainer, I want build verification to cover TypeScript types, so that the new response schema and UI state remain coherent.

## Implementation Decisions

- Add a new AI Search tool panel entry in the floating window action dock, as a peer to Import, Export, AI Organize, and Settings.
- Keep the top search box as the existing immediate local filter. It must not trigger AI Search.
- Introduce a small AI Search domain model with Search Session, Bookmark Result, Web Suggestion, and validated Search Candidate concepts.
- Build the search input from the current Native Bookmark Tree model and the existing categorized bookmark items. Include only bookmark id, title, URL, domain, category label, category id, folder path, and native order.
- Use the existing OpenAI-compatible AI settings. The request shape should use the configured base URL, API key, and model when all are present and AI is enabled.
- Do not introduce a default model for AI Search. If model or other AI settings are missing, use local fallback.
- Add a strict AI Search system prompt that asks for JSON only and separates saved bookmark ids from external Web Suggestions.
- Accept AI Search output only through a validation step. Unknown bookmark ids, duplicate candidate ids, non-http(s) Web Suggestion URLs, and over-limit candidates are discarded.
- Use this response contract:

~~~json
{
  "mode": "search_all",
  "answer": "Found 2 saved bookmarks and 1 external suggestion.",
  "bookmarkResults": [
    {
      "bookmarkId": "123",
      "confidence": 0.93,
      "reason": "Domain douyin.com matches the user's Douyin intent."
    }
  ],
  "webSuggestions": [
    {
      "title": "Douyin",
      "url": "https://www.douyin.com/",
      "domain": "douyin.com",
      "confidence": 0.88,
      "reason": "The user asked for Douyin's website."
    }
  ]
}
~~~

- Supported response modes are search_all and refine_previous.
- Display at most five candidates per search. Bookmark Results rank before Web Suggestions when confidence is comparable.
- Rank Bookmark Results by direct text/domain/URL match, AI confidence, active category boost, and native bookmark order as the final tie-breaker.
- Implement local fallback over title, URL, domain, category label, category id, and folder path. It should return the same candidate UI and explicit open behavior.
- Store Search Session state only in the floating window runtime state. Do not persist queries, opened results, long-term chat history, or recommendations.
- Send only minimal follow-up context: current query, previous query, and up to five previous candidates with candidate number, title, URL, domain, category, and folder path.
- Never send page body content, browser history, cookies, login state, local file content, or the full current tab contents to the AI provider.
- Opening a Bookmark Result must use the existing explicit open-new-tab behavior and the URL from the native bookmark tree, not a model-supplied URL.
- Opening a Web Suggestion must use the validated suggestion URL and must require an explicit user click.
- Saving a Web Suggestion must reuse the native bookmark save command so duplicate URL detection, category folder resolution, and bookmark tree refresh stay consistent.
- The default save target for a Web Suggestion is the active category, except from All Bookmarks View where it should default to the uncategorized folder.
- Web Suggestions must not be live-verified in the first version. The UI must label them as unsaved and unverified.
- AI Search must not create, move, rename, or delete categories. Only explicit Save to Bookmarks for a Web Suggestion writes to the native bookmark tree.
- AI Organize remains a separate workflow for classification previews and write-through category movement.
- The AI Search panel should cover the main content area inside the floating window, matching the current Import, Export, AI Organize, and Settings panel model.
- The panel should include query input, loading state, fallback notice, result sections, follow-up input, no-match state, and explicit Open or Save actions.

## Testing Decisions

- The primary test seam should be a pure AI Search workflow that accepts a bookmark index, optional Search Session, query, AI response or AI failure, and active category, then returns validated candidates and status. This is the highest useful seam because it covers ranking, validation, fallback, and follow-up behavior without DOM or browser APIs.
- Test behavior, not implementation details. Tests should assert visible workflow outcomes: which candidates appear, their type, order, safety labels, and fallback status.
- Add parser and validator tests for valid AI JSON, fenced JSON, malformed JSON, unknown bookmark ids, duplicate bookmark ids, invalid Web Suggestion URLs, and result caps.
- Add local fallback tests for title, URL, domain, category, and folder path matching.
- Add follow-up tests for refine_previous using previous candidates and search_all when the query is a new intent.
- Add save-to-bookmarks tests at the native command layer only if new wiring is needed. Prefer existing native bookmark command tests because duplicate detection and category folder placement already live there.
- Add lightweight UI verification similar to the existing static verification scripts to ensure the action dock includes AI Search, the top search remains local, and Web Suggestions are labeled unsaved and unverified.
- Run the normal TypeScript build to verify new types and browser-extension code compile.

## Out of Scope

- Searching currently open browser tabs.
- Searching browser history.
- Reading or sending web page body content.
- Reading cookies, login state, local files, or private page data.
- Live verification or fetching of AI Web Suggestions.
- Automatically opening any result.
- Automatically saving any Web Suggestion.
- Long-term search history or long-term chat memory.
- A separate web search provider or crawling engine.
- Personal ranking based on previously opened results.
- Replacing AI Organize or changing existing classification write-through behavior.

## Further Notes

- This PRD follows the AI Search design document and the glossary terms for AI Search, Search Candidate, Bookmark Result, Web Suggestion, Search Session, and Follow-up Query.
- ADR 0005 records the decision not to live-verify Web Suggestions in the first version.
- The feature should keep TabFolio's native bookmark tree as the source of truth and preserve explicit user confirmation before any browser state change.

