# Run the floating workspace in an extension-origin window

TabFolio will treat every host webpage as an untrusted boundary and run the Floating Bookmark Workspace in a browser-level popup window whose document has the extension origin. Clicking the browser action opens or focuses that window; host pages never receive Native Bookmark Snapshots, bookmark or import data, Preview state, provider credentials, or native write commands.

## Considered Options

- Keep rendering the complete workspace into the host page DOM: preserves the current in-page overlay, but page scripts can read displayed bookmark data and credential fields, alter controls, and synthesize destructive actions.
- Place an extension iframe inside an injected shell: isolates its inner DOM by origin, but the page can still obscure, remove, or clickjack the shell and the design retains injection permissions and a cross-context lifecycle.
- Use one extension-origin popup window on Chrome and Firefox: changes the panel from in-page to browser-level floating UI, but creates a direct and consistent browser security boundary without platform-specific sidebars.

## Consequences

- The action handler captures only the explicitly active page context needed by the window and then opens or focuses `floating.html` through the browser windows API. The Workspace, Preview Modules, settings, confirmations, and rendering live entirely in that extension document.
- The content script no longer owns bookmark state or handles bookmark commands. Once migration is complete, TabFolio removes the full UI injection path, its page `localStorage` fallbacks, and the `scripting` permission.
- Provider credentials are entered only in the extension-origin document, persisted through a background-owned interface in extension `storage.local` rather than sync or page storage, and never rendered back into a host page.
- The background publishes bookmark invalidation and operation progress only to registered extension-origin Workspace connections rather than broadcasting into arbitrary tabs.
- Bookmark, category, import, provider, and error text remain untrusted application data and must be rendered with text and attribute properties rather than trusted HTML composition.
- The independent window must explicitly manage open, focus, close, and originating-tab changes; it cannot rely on the lifetime or DOM of the page that was active when the action was clicked.
