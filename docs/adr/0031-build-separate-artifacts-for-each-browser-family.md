# Build separate artifacts for each browser family

TabFolio will compile, validate, test, and package Chromium and Firefox as separate browser-family targets from shared source. A typed build constant fixes the Browser Family at the composition root and selects exactly one production Platform Adapter; runtime code may validate the native tree against that family, but it must never infer or switch families from user agent data, localized titles, node ids, or tree shape. Canonical Tree, Plans, Preview modules, the Floating Bookmark Workspace, and provider logic remain platform-independent.

## Considered Options

- Ship one universal artifact and manifest: reduces build commands, but cannot faithfully express different background and store metadata and makes an accidental cross-platform fallback difficult to detect.
- Select an adapter at runtime: appears flexible, but turns malformed or unexpected native data into a platform guess at the point where write safety matters most.
- Maintain separate Chromium and Firefox source trees: isolates platform differences, but duplicates domain behavior and invites semantic drift between releases.
- Compile two thin platform compositions over one shared core: keeps platform facts explicit while preserving one implementation of domain rules and write-through semantics.

## Consequences

- `build:chromium` writes only `dist/chromium`, `build:firefox` writes only `dist/firefox`, and `build:all` produces and validates both without one target deleting or overwriting the other. Release packages are `tabfolio-<version>-chromium.zip` and `tabfolio-<version>-firefox.zip`, each with its own checksum.
- A structured manifest base plus browser-specific overlays generates each target manifest. The package version is injected structurally rather than by text replacement, and `public/manifest.json` is no longer an independent source of truth.
- Build metadata contains an allowlisted Browser Family, extension version, runtime protocol major, and build id. A missing or unknown target fails the build; a runtime caller cannot supply or override the Browser Family.
- The Chromium adapter preserves Chromium node kinds and bookmarks-bar role metadata, with the accepted legacy `0 -> 1` root identity. The Firefox adapter preserves Firefox root roles and `folder`, `bookmark`, and `separator` kinds, with the accepted `root________ -> toolbar_____` identity. Titles and sibling order are diagnostic only.
- Role, known id, kind, or parent conflicts produce a typed malformed or unsupported-platform result. A Firefox-shaped tree in a Chromium artifact, or a Chromium-shaped tree in a Firefox artifact, fails closed with zero native write calls; production code never tries the other adapter.
- Browser Family may appear only in build metadata, the composition root, Platform Adapters, artifact validation, and the versioned runtime handshake. Shared Canonical Tree and Plan interfaces do not import it.
- Each target must pass manifest validation, its Platform Adapter contract fixtures, cross-family negative fixtures, and a packaged-extension smoke test in that browser. Smoke tests use disposable profiles and the exact zip intended for release; a successful smoke cannot be followed by rebuilding a different upload artifact.
- Chromium and Firefox artifacts are one coordinated release. Failure of either target blocks that version rather than publishing only one half under the shared version number.
- The Firefox minimum supported version and its resulting background and session-storage capabilities remain a separate compatibility decision. This ADR requires the Firefox artifact to use a manifest and bundle form valid for whichever minimum is accepted; it does not silently emulate Chromium assumptions.
