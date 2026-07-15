# Use import paths as classification context

TabFolio will preserve an Import Candidate's source folder path as classification context but will not recreate arbitrary imported folder hierarchies. Each created bookmark goes directly to one existing Category Folder or the logical Uncategorized Folder. This keeps Import Preview focused on organizing candidates into TabFolio's browser-native category model rather than duplicating the browser's full import feature.

## Considered Options

- Recreate the complete source hierarchy: best preserves a browser export, but introduces nested-folder creation, collision, ordering, and rollback semantics outside TabFolio's Category Folder model.
- Discard source folders: simplifies creation, but removes valuable intent from both local rules and providers.
- Preserve paths as context and map to Category Destinations: retains classification signal without broadening the native write model.

## Consequences

- A source path segment that exactly and uniquely matches a normalized current Category Folder title produces that native folder id as the first local proposal. Ambiguous or partial title matches do not resolve identity.
- Otherwise local rules score the candidate title, Canonical Bookmark URL, full source path, and Category Classification Profiles. No positive match yields the logical Uncategorized destination, never the first category.
- Optional provider-assisted classification reuses the domain-shaped Classification Provider with the Import Item id as opaque subject identity. Only allowed Category Folder ids or logical Uncategorized may replace the local proposal.
- Source folder titles never create Category Folders implicitly. Imported bookmarks become direct children of their reviewed destinations.
- Users may revise the destination or exclude a candidate. URL and source path are immutable within one preview; correcting source data requires reparsing into a new preview.
- A deleted destination becomes invalid before apply and is not rebound by title.
- Users who require full hierarchy preservation should use the browser's native import facility rather than TabFolio Import Preview.
