# Keep category profiles separate from native category facts

TabFolio will keep Category Folder identity, title, order, and membership exclusively in the Native Bookmark Tree while storing optional Category Classification Profiles and Category Presentation Preferences by native folder id in browser-local extension storage. These records enrich classification and display without becoming a second category registry or source of Category Assignment truth.

## Considered Options

- Continue storing complete category definitions locally: preserves current structures, but creates conflicting identities and labels beside browser-native folders.
- Derive every hint and visual from the native title: removes local state, but discards useful user classification vocabulary and presentation choices.
- Store narrow optional profiles keyed by native id: retains useful metadata while making the ownership boundary explicit.

## Consequences

- Classification Profiles contain only validated description and keyword metadata. Presentation Preferences contain only display metadata such as icon and color; neither can create, rename, delete, reorder, or assign a Category Folder.
- Classification inputs combine the current native id and title with an optional Profile inside the Classification Preview implementation. With no Profile, rules use only the title and its normalized tokens.
- The logical Uncategorized Folder receives a system classification profile independent of whether its native folder currently exists.
- Renaming a Category Folder preserves its metadata because the native id is stable. Deletion leaves ignorable orphan records that are removed lazily; recreating the same title under a new id does not inherit them.
- A one-time migration may bind old built-in hints only when exactly one native Category Folder has the same fully normalized title. Ambiguous matches are skipped with diagnostics.
- Profiles and presentation preferences use browser-local storage and do not synchronize to another browser by title.
- The existing local `tabfolio.categories` structure is decomposed during migration rather than retained as an alternate category catalog.
