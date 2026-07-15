# Bind page saving to an explicit originating context

TabFolio will bind page saving to a short-lived Originating Page Context created only when the user invokes the browser action from a supported page. The independent floating window never guesses from the currently active tab and never supplies a title or URL to the save operation; it holds only an opaque context id and destination.

## Considered Options

- Query the active tab when Save is clicked: is familiar in a popup, but the independent floating window is itself active and background focus changes can silently select the wrong source.
- Follow normal tab activation continuously: keeps the source current, but requires broader observation and changes save intent without an explicit TabFolio action.
- Pin the page selected by the browser action: requires a deliberate rebind for another page while making the source visible, stable, and minimally privileged.

## Consequences

- The background serializes action clicks, creates a new opaque context id and generation from the granted tab, and stores tab id, normal window id, and captured URL in `storage.session`. The last valid action click wins.
- One global popup window is opened or focused. Rebinding from another browser window updates only Originating Page Context; it does not create a second writable Workspace.
- Ordinary tab switching does not change or invalidate the pinned source. The popup continuously identifies the captured title and domain so Save cannot appear to target an unshown page.
- Navigation to a different URL, tab close or replacement, loss of active-tab access, popup close, and failed restart revalidation invalidate the context. A user action on an unsupported or non-HTTP(S) page opens bookmark management but clears the source and disables page saving.
- Save sends context id and Category Destination only. Before queue acceptance, the background resolves the session context, reads the tab, confirms access and exact URL equality, and captures the current browser title and URL. It never falls back to cached values or `floating.html`.
- Validation failures use stable codes including `source-context-required`, `source-tab-changed`, `source-tab-closed`, `active-tab-grant-lost`, and `unsupported-page`, with zero native write calls.
- Once validation succeeds and the save operation enters the single-writer queue, later navigation does not cancel that accepted immutable intent. Transport uncertainty retains the existing indeterminate and no-replay rules.
- After an MV3 worker restart, the popup reconnects and the background revalidates the session record before displaying it as usable or accepting Save. Session storage is never downgraded to persistent page history in `storage.local`.
- The final required permission set is `activeTab`, `bookmarks`, and `storage`, plus separately granted optional provider origins. Page saving does not justify broad `tabs`, `scripting`, or `<all_urls>` access.
