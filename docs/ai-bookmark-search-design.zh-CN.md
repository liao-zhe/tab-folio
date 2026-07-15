# AI Search Design

Last updated: 2026-07-08

## Confirmed Decisions

### 1. Search target

The first version of AI Search prioritizes browser-native bookmarks visible to TabFolio. It does not search currently open browser tabs, browser history, or web page body content.

AI may also return external Web Suggestions when bookmark matches are weak or absent, but those suggestions must be clearly separated from existing bookmark results.

### 2. Search input metadata

AI Search may use these bookmark metadata fields:

- bookmark title
- URL
- domain
- category or folder path

AI Search must not fetch or send page body content, cookies, browsing history, login state, or local file contents.

### 3. Open behavior

AI Search never opens a result automatically. It returns one or more candidates first. The user must explicitly choose Open, or Open First, before TabFolio opens a new browser tab.

This keeps AI matching read-only and prevents an incorrect match from interrupting the current page.

### 4. Candidate count and ranking

AI Search shows at most 5 candidates per query. The top candidate is presented as the recommended result, followed by up to 4 other possible results.

Ranking order:

1. Direct title, domain, or URL matches come first.
2. Higher AI semantic match score comes next.
3. Results in the currently active category come before results from other categories.
4. Ties keep the browser-native bookmark order.

The UI should offer an Open Recommended action and an Open action on each candidate row.

### 5. Fallback behavior

The AI Search entry remains visible even when AI is not fully configured. If AI is unavailable, unconfigured, fails, or times out, TabFolio falls back to local bookmark search.

Local fallback matches bookmark title, URL, domain, and category or folder path. It uses the same Search Candidate UI and open confirmation behavior, but the UI must disclose that local search was used instead of AI semantic search.

### 6. UI entry point

AI Search is a separate tool panel entry. It should not reuse the top keyword search box.

The top search box remains an immediate local filter over the visible bookmark list. AI Search is a request-response flow: user enters a natural-language query, TabFolio searches, shows candidates, and waits for explicit open confirmation.

The bottom action dock should include AI Search as a peer to Import, Export, AI Organize, and Settings. AI Search opens a covering tool panel inside the floating window.

### 7. Follow-up queries

AI Search supports follow-up queries inside a Search Session. After candidates are shown, the user may refine the request with phrases such as "only the creator dashboard" or "not that one, the short-video site".

Follow-up behavior:

- The previous natural-language query and previous Search Candidates remain available as session context.
- TabFolio may first refine within the previous candidates when the user uses referential language such as "that one", "the second one", or "only these".
- TabFolio may search the full visible bookmark set again when the follow-up introduces a new intent or when previous candidates are insufficient.
- Opening still requires explicit user confirmation.
- Follow-up search remains read-only and must not change the native bookmark tree.

### 8. AI context for follow-up queries

Follow-up queries send only the minimal Search Session context needed for disambiguation. TabFolio should not send long-lived chat history.

Allowed session context:

- the current user query
- the previous user query
- the previous Search Candidates, up to 5 items, including candidate number, title, URL, domain, category, and folder path
- a compact index of visible bookmarks, including id, title, URL, domain, category, and folder path

Disallowed session context:

- long-term user chat history
- long-term history of which results the user opened
- page body content
- cookies
- browser history
- login state

### 9. Result types

AI Search can return two result types:

- Bookmark Result: an existing TabFolio-visible bookmark. It must reference an existing bookmarkId. TabFolio opens the URL from the native bookmark tree, not a URL invented by AI.
- Web Suggestion: an external webpage suggested by AI. It may include title, URL, domain, and reason, but it must be visually separated from Bookmark Results and labeled as not yet saved.

Bookmark Results should always rank before Web Suggestions when confidence is comparable. Web Suggestions are useful when no bookmark matches the user's intent or when the user explicitly asks for a recommendation beyond saved bookmarks.

### 10. Saving Web Suggestions

Web Suggestions can be saved to browser-native bookmarks, but never automatically. The user must explicitly choose Save to Bookmarks.

Behavior:

- Open opens a new browser tab and does not write to the native bookmark tree.
- Save to Bookmarks writes the suggestion as a native bookmark.
- The default save destination is the active Category Folder.
- If the active view is the All Bookmarks View, the default save destination is the Uncategorized Folder.
- Saving a Web Suggestion uses the existing duplicate URL detection before creating a bookmark.
- The user should be able to choose a different target category before saving.

### 11. AI response schema

AI Search responses must be strict JSON. Bookmark Results and Web Suggestions are returned in separate arrays.

Example:

```json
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
```

Rules:

- mode is either search_all or refine_previous.
- bookmarkResults[].bookmarkId must exist in the bookmark index sent to AI. TabFolio must discard unknown bookmark ids.
- webSuggestions[].url must be a valid http or https URL. TabFolio must discard invalid or unsupported URLs.
- Total displayed results remain capped at 5. Bookmark Results rank before Web Suggestions when confidence is comparable.
- If nothing matches, AI returns empty arrays and the UI shows a no-match state.

### 12. Web Suggestion verification

The first version does not perform live web verification before showing external Web Suggestions.

Rules:

- Bookmark Results are trusted because they come from the user's native bookmark tree.
- Web Suggestions come from AI and must be labeled as unsaved and unverified.
- TabFolio does not fetch suggested URLs for verification before display.
- Web Suggestions are never opened or saved automatically.

## Pending Decisions

None.
