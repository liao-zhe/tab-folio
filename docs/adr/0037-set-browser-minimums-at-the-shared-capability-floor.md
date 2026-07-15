# Set browser minimums at the shared capability floor

TabFolio will require Chrome 102 or later and Firefox 115 or later. These are the first browser-family versions that cover the accepted short-lived `storage.session` contract together with each target's supported MV3 background form, so older browsers are rejected by manifest metadata rather than receiving a privacy-changing storage fallback or a second runtime architecture.

## Considered Options

- Support older versions by persisting page context in `storage.local`: expands compatibility, but converts short-lived browsing context into durable history and contradicts ADR 0030.
- Emulate missing capabilities in a long-lived background process: creates a second lifecycle model and still cannot make unsupported manifest forms valid.
- Require only current stable releases: reduces compatibility testing, but excludes browsers that already provide the complete accepted capability set without an architectural benefit.
- Set the minimum at each family's complete capability floor: preserves the same privacy and lifecycle semantics across both artifacts while retaining broad compatibility.

## Consequences

- The Chromium overlay declares `minimum_chrome_version: "102"` and uses an MV3 module `background.service_worker`.
- The Firefox overlay declares `browser_specific_settings.gecko.strict_min_version: "115.0"` and uses MV3 module `background.scripts`. Firefox does not support extension `background.service_worker`, so its bundle and manifest must not copy the Chromium background declaration.
- Both Storage Adapters may rely on `storage.session.get`, `set`, `remove`, `clear`, and change observation. Shared code does not require Firefox session quota inspection, which begins later, or `StorageArea.setAccessLevel`, which Firefox does not support.
- Originating Page Context is never downgraded into `storage.local`, an always-running background, popup memory presented as durable state, or a browser-family-specific schema.
- Manifest and artifact validation assert the minimum version, background form, Browser Family marker, and absence of unsupported calls. Packaged smoke tests run independently in Chromium and Firefox rather than treating one engine as evidence for the other.
- Raising or lowering a minimum version is an explicit compatibility change backed by capability data and test coverage. Runtime feature sniffing cannot override the installed artifact's declared contract.
