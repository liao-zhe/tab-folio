# Do not live-verify AI web suggestions in the first version

AI Search can return external Web Suggestions when saved bookmarks are weak matches or absent. TabFolio will not fetch those suggested URLs to verify them before display in the first version.

## Considered Options

- Live-verify suggested URLs before display: can reduce dead or hallucinated links, but adds network behavior, permission complexity, latency, and privacy explanation cost.
- Hide all external suggestions unless verified: safest, but removes the user's requested ability for AI to recommend webpages.
- Show unverified external suggestions with clear labeling: preserves the recommendation capability while keeping TabFolio from making extra network requests beyond the configured AI call.

## Decision

Show Web Suggestions without live verification, clearly labeled as unsaved and unverified. Opening or saving a Web Suggestion requires explicit user action.

## Consequences

- TabFolio avoids additional host permission and privacy complexity for this feature.
- Some Web Suggestions may be stale or incorrect.
- The UI must visually separate Bookmark Results from Web Suggestions so users can tell saved bookmarks from AI recommendations.
