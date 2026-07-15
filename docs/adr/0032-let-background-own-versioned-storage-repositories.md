# Let Background own versioned storage repositories

TabFolio will make Background the sole owner of browser-local persistence through a Storage Coordinator and platform-independent Repository interfaces. Long-lived local data, short-lived page context, and recovery evidence have different lifetimes and failure semantics, so they use separate versioned repositories rather than one unversioned object or direct UI access to browser storage.

## Considered Options

- Let each UI module read and write browser storage directly: is simple for individual settings, but spreads schemas, error handling, credentials, and migrations across untrusted callers.
- Store all state in one globally versioned object: provides one migration number, but couples unrelated data, amplifies write conflicts, and makes one corrupt field block every capability.
- Use browser-family-specific schemas: can mirror each API, but creates divergent user data and forces domain migrations to understand packaging choices.
- Put typed repositories behind one Background coordinator: centralizes ownership and migration ordering while allowing each data aggregate to evolve independently.

## Consequences

- `storage.local` holds separate aggregates for Preferences, Provider Configuration, Category Metadata, and the Migration Ledger. Each stored value has its own `{ schemaVersion, revision, payload }` envelope; TabFolio does not use one giant application-state object or one global schema version.
- `storage.session` holds the versioned Originating Page Context. Missing, corrupt, incompatible, or unavailable session state disables page saving and requires a new explicit Action click; it is never copied into `storage.local` as a fallback.
- Extension-origin IndexedDB holds the Recovery Repository accepted in ADR 0028. Its database structure version and Recovery Record payload version are explicit and independent from `storage.local`, the runtime protocol, and the extension release version.
- Shared storage code defines strict decoders, pure sequential migrators, Repository contracts, and typed read results: `missing`, `available`, `corrupt`, `incompatible`, or `unavailable`. Only `missing` may select a first-install default automatically.
- A corrupt, future-version, quota-failed, or temporarily unavailable value is surfaced as its real typed state. It is not treated as an absent key, overwritten by a default, or replaced from host-page storage.
- Background completes its storage initialization and required migrations behind one initialization barrier before serving dependent commands. UI callers receive capability state and redacted view models through the versioned Port; they never call `storage.local`, `storage.session`, or IndexedDB directly.
- Provider credentials remain Background-confined. The UI can replace or clear a credential and can read non-secret provider status, but no Repository response returns the stored API key to the popup.
- Chromium and Firefox Storage Adapters translate only browser API behavior and errors. Repository keys, schemas, decoders, and migrations are platform-neutral and do not contain Browser Family, build id, or extension version.
- Storage failures are isolated by Repository where possible: unavailable Preferences do not create a second Native Bookmark Tree, and unavailable optional metadata does not silently become native category fact. Recovery persistence retains its stricter `backup-unavailable` and zero-native-write rule.
- Host-page `localStorage` is not a fourth Repository. Its legacy retirement and the exact mapping and commit rules for existing unversioned keys remain explicit migration decisions.
