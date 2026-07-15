# Replace source-shape checks with interface contracts

TabFolio will use executable Module and Adapter interface contracts as the authoritative refactor gate. Existing `verify-*.mjs` scripts that search source or CSS text are temporary characterization guards only; each is deleted when its old implementation is removed and equivalent behavior is covered through the replacement interface or UI. Releases must additionally pass packaged-extension smoke tests in both Chrome and Firefox.

## Considered Options

- Preserve all current verification scripts: retains familiar checks, but binds the replacement architecture to private function text, the injected page DOM, and obsolete CSS structure.
- Replace everything with browser end-to-end tests: tests realistic flows, but makes pure edge cases, failures, timeouts, and race ordering slow and difficult to control.
- Layer interface contracts, browser UI tests, and a small real-extension matrix: adds multiple test scopes while putting each invariant at the cheapest boundary that can prove it.

## Consequences

- Vitest covers pure canonical tree interpretation and plans, Category Home resolution, import parsing, Canonical Bookmark URL, preview lifecycles, typed outcomes, queue ordering, and capacity limits.
- Reusable Adapter contracts run against deterministic in-memory implementations and the background dispatcher boundary. Controllable clocks, ids, provider responses, invalidations, delays, disconnects, and out-of-order completions replace sleeps and live services.
- The Chrome and Firefox fixtures from ADR 0025 cross both read projection and every Category Home-dependent write plan. Unavailable or invalid fixtures assert that the native write adapter received zero calls.
- Playwright drives the extension-origin Workspace with in-memory adapters for real DOM interaction, responsive popup sizes, visual regression, and accessibility. Tests assert user-visible behavior rather than HTML, CSS, or private function spelling.
- Packaged builds run in disposable Chrome and Firefox profiles and smoke-test popup open/focus, hydration, create, move, reorder, a small import, runtime reconnection, storage, and optional permission behavior. Test automation never reads or mutates a developer profile.
- Provider integration uses a local mock HTTP server and synthetic bookmark data. CI never uses a real API key or external provider network.
- Capacity tests assert tree-read counts, provider batch counts, progress bounds, payload limits, and fixed large-snapshot behavior in addition to functional outcomes.
- Migration retains a legacy verification script only until its behavior has an executable replacement and the corresponding old implementation is deleted. New source-text verification is prohibited.
- The ordered gates are typecheck and both builds, pure contracts, background and Workspace contracts, provider security contracts, packaged Chrome and Firefox integration, then popup visual, accessibility, and release smoke tests.
