# Resolve category home from platform root identity

TabFolio will identify Category Home through one pure `CategoryHomeLocator` supplied with browser-platform root identity, rather than localized folder titles or root-child order. Browser adapters preserve a semantic node kind and any native root role instead of reducing every node without a URL to a folder. Modern Chromium uses its `bookmarks-bar` folder role and falls back to validated root id `0` plus bookmarks-bar id `1`; Firefox validates root id `root________` plus toolbar id `toolbar_____`. The read projection and every write plan consume the same resolution.

## Considered Options

- Keep localized title matching with a first-child fallback: supports simple fixtures, but can silently reinterpret Other Bookmarks or a user-created same-name folder as Category Home.
- Let read and write modules locate the bar independently: reduces shared types, but permits the UI to display one category model while writes target another folder.
- Use platform root identity through one pure locator: depends on an explicit browser adapter contract, but makes ambiguity and unsupported platforms visible and testable.

## Consequences

- A resolved node must have one unambiguous platform role or expected unique id, have semantic kind `folder`, and be a direct child of the expected platform root. A conflicting role and well-known id is invalid. Titles and sibling order are diagnostic data only and never establish identity.
- Resolution returns `resolved`, `missing`, `ambiguous`, `malformed`, or `unsupported-platform`; it never returns a guessed node.
- When resolution is not `resolved`, All Bookmarks View still projects every readable native bookmark as unassigned, while Category Folder projection is empty and exposes a stable diagnostic. Separators are neither bookmarks nor Category Folders. Any plan requiring Category Home returns typed `category-home-unavailable` or `category-home-invalid` before browser mutation.
- TabFolio never creates a missing browser system root, selects a same-name user folder, or falls back to the first root child.
- The duplicated title sets and `findBookmarksBar` implementations in the current read and write modules are deleted when callers migrate to the locator.
- Sanitized Chrome and Firefox tree fixtures cover modern Chromium role metadata, legacy ids, Firefox separators, localized and unknown titles, changed root order, an empty or missing bar, same-name decoys, duplicate or conflicting roles and ids, an incorrect parent, a non-folder expected node, an empty tree, and an unsupported platform.
- Each fixture crosses both read projection and write planning, including assertions that an unavailable Category Home causes no native write API call.
