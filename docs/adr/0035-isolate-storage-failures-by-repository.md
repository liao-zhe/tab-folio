# Isolate storage failures by repository

TabFolio will degrade only the capabilities that depend on a failed storage Repository, while preserving the browser-native bookmark read model wherever possible. Corrupt, incompatible, unavailable, and quota-exhausted states remain distinct and visible; TabFolio never converts them into `missing`, silently overwrites them with defaults, or resets all local data because one aggregate failed.

## Considered Options

- Reset a failed value automatically: quickly restores defaults, but destroys evidence, can erase credentials or newer-version data, and disguises storage failures as user choice.
- Put the whole extension into one safe mode: is conservative, but needlessly blocks native bookmark reads and unrelated manual workflows when optional metadata fails.
- Ignore invalid optional data: keeps the UI moving, but hides persistent damage and may later overwrite the original value.
- Expose typed Repository status and degrade dependent capabilities only: preserves useful work while keeping repair explicit and scoped.

## Consequences

- A failed Preferences Repository uses clearly marked in-memory presentation defaults for the current session only. It does not persist those defaults or claim that settings loaded successfully.
- A failed Category Metadata Repository does not affect Native Bookmark Tree identity, Category Assignment, or manual bookmark operations. Profile and presentation enrichment is unavailable; classification may still use its deterministic title-only baseline where that baseline needs no stored metadata.
- A failed Provider Configuration Repository disables provider execution and leaves local rules available. No network request, permission request, credential replacement, or configuration mutation proceeds through an unreadable aggregate.
- A failed Migration Ledger stops legacy reads, migration transforms, old-key deletion, and replay. It does not make legacy values authoritative or block unrelated bookmark viewing; migration-dependent capabilities remain unavailable until the ledger is repaired.
- A missing or invalid Originating Page Context clears the session binding, disables page saving, and requires a new Action click. An unavailable `storage.session` cannot fall back to a persistent context.
- An unavailable, corrupt, incompatible, or quota-blocked Recovery Repository makes every command with native effects fail with typed `backup-unavailable` before its first native write. Read-only bookmark views remain available.
- `corrupt` values remain untouched until the user explicitly confirms a Repository-scoped reset with its consequences. A reset never expands to other Repositories, and secret or private raw payloads are not displayed, exported in diagnostics, or copied into logs.
- A future schema is `incompatible`, not corrupt. TabFolio never runs a downgrade migrator or automatically resets it; the UI directs the user to a compatible extension version and may offer only an explicit, destructive Repository reset as a last resort.
- `unavailable` represents an API or transient access failure. It can be re-read after recovery or reconnect, but it never selects first-install defaults or causes a legacy fallback.
- For ordinary Repository writes, quota or persistence failure retains the last validated record and reports that the requested change was not saved. During legacy migration it retains the old key and does not commit a terminal Migration Ledger disposition.
- Capability statuses and repair commands travel through the strict Background Port. UI state cannot directly delete, rewrite, or reinterpret a failed stored value.
