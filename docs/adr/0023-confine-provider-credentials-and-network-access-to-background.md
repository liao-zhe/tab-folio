# Confine provider credentials and network access to background

TabFolio will place provider credentials, host permission decisions, privacy projection, and provider networking behind the background Classification Provider adapter. Preview generation and native write commands never contain an API key, and the Floating Bookmark Workspace can read only whether a provider is configured plus its normalized origin and model.

## Considered Options

- Keep credentials and fetches in the UI: simplifies direct requests, but exposes secrets to more state and rendering code and makes host permission, privacy, redirect, and logging behavior inconsistent.
- Require broad host access at install time: makes arbitrary OpenAI-compatible endpoints easy to call, but grants access before the user chooses a provider.
- Keep one background adapter with exact optional host grants: adds an explicit configuration handshake while concentrating every credential and disclosure rule at the network boundary.

## Consequences

- The credential field is always blank when settings load. Saving uses `unchanged`, `replace`, or `clear`; only an explicit `replace` command carries a new key into the background, and no response returns the stored value.
- Credentials are persisted in extension `storage.local`, never sync or page storage. The UI explains that this is browser profile storage rather than an operating-system key vault, and clearing a provider deletes its credential.
- A credential is bound to one normalized provider origin. Changing that origin requires a replacement credential; TabFolio never silently sends an existing key to a new origin.
- Provider base URLs require HTTPS, except HTTP on `localhost`, `127.0.0.1`, or `::1`. User information, query strings, fragments, and cross-origin redirects are rejected. Requests use `credentials: "omit"`, `cache: "no-store"`, `referrerPolicy: "no-referrer"`, and `redirect: "error"`.
- Provider access uses optional host permissions requested for the exact normalized origin by an explicit action in the extension-origin settings UI. TabFolio does not require `<all_urls>`; a denied or revoked grant returns typed `permission-required`, and unused grants are removed when configuration is cleared or replaced.
- Provider items use request-scoped opaque ids rather than stable native bookmark ids. The provider URL projection removes credentials, query, and fragment and sends only origin and pathname, together with the title, necessary ancestor path, and allowed Category Folder metadata.
- Before first enabling provider assistance, TabFolio discloses the exact bookmark and query fields that can leave the browser. It never sends page bodies, cookies, browser history, unrelated tree state, or import source text.
- Production diagnostics may include request id, normalized provider origin, item counts, elapsed time, and HTTP status. They must not contain authorization values, bookmark titles or URLs, ancestor paths, search text, import text, or provider request and response bodies.
- Provider batches, request timeouts, and total generation deadlines remain bounded by ADR 0021. Provider failure retains the complete deterministic local baseline.
