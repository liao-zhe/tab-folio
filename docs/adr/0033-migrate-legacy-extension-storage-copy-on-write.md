# Migrate legacy extension storage copy-on-write

TabFolio will migrate its unversioned extension `storage.local` keys once through the Background Storage Coordinator using bounded strict decoders, deterministic copy-on-write transforms, and per-key conclusions in the Migration Ledger. Host-page `localStorage` is not a supported migration source: the released repository history provides no evidence that it was required for durable production data, while collecting it would retain the untrusted injected surface and broad permissions rejected by ADR 0022.

## Considered Options

- Continue reading old and new keys indefinitely: reduces immediate migration work, but creates two active schemas and lets stale legacy values reappear after failures.
- Delete all legacy values on upgrade: is simple, but discards valid preferences and the explicit category migration opportunity promised to existing users.
- Scan website origins for fallback values: may find prototype data, but cannot enumerate arbitrary origins safely and would preserve `scripting` or host access solely for speculative recovery.
- Copy, validate, conclude, and then delete each extension key: preserves supported data while making crashes resumable and legacy retirement observable.

## Consequences

- The Background initialization barrier checks the Migration Ledger before exposing dependent capabilities. With no terminal entry for a legacy key, it reads and strictly decodes that key under explicit size and item limits and produces a deterministic migration disposition.
- For an ordinary migrated value, Background writes the new versioned Repository record, reads it back through the production decoder, records `migrated`, `discarded`, or `invalid` plus the source schema identity in the Migration Ledger, and only then removes the old key.
- A crash before the terminal ledger entry reruns the deterministic migration without duplicating semantic data. A terminal entry always wins over a leftover old key; failed cleanup is retried, but the value is never migrated again.
- `tabfolio.locale` becomes a Preferences field. The injected `tabfolio.windowLayout` value is recorded as `discarded:not-applicable` because host-viewport coordinates do not describe an independent extension window.
- `tabfolio.categories` and `tabfolio.customCategories` never become a second category catalog. In accordance with ADR 0016, only narrow profile or presentation metadata with exactly one valid native-folder binding is copied; ambiguous, invalid, and unmatched entries are skipped with diagnostics.
- `tabfolio.bookmarkCategories` is decoded only by the narrow legacy reader and can produce the explicit Migration Preview accepted in ADR 0004. It never participates in normal Category Assignment. Its terminal applied, dismissed, empty, or conclusively invalid disposition is recorded before the legacy key is deleted, as required by ADR 0027.
- `tabfolio.aiSettings` is excluded from the ordinary Preferences migration because it mixes an API key with non-secret provider configuration. It remains unread by UI code and is handled only by the separately accepted provider-credential migration policy before its old key can be deleted.
- Host-page `localStorage` values are neither enumerated nor copied. Stage 4 removes all page fallback reads and writes, content injection, and the related permission surface together; no collection bridge or delayed fallback remains in a release artifact.
- Migration diagnostics may report a key name, source shape, and disposition, but never log a credential, full stored payload, bookmark URL, or other private value.
