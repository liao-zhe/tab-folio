# A12 用版本化 Repository 保存偏好与分类元数据

Labels: ready-for-agent, enhancement, architecture-refactor, storage

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-018
- US-076-US-080

## Decisions

- [ADR 0016](../../adr/0016-keep-category-profiles-separate-from-native-category-facts.md)
- [ADR 0027](../../adr/0027-refactor-through-seven-single-executor-stages.md)
- [ADR 0032](../../adr/0032-let-background-own-versioned-storage-repositories.md)
- [ADR 0033](../../adr/0033-migrate-legacy-extension-storage-copy-on-write.md)
- [ADR 0035](../../adr/0035-isolate-storage-failures-by-repository.md)

## What to build

Introduce the Background-owned Storage Coordinator and independent versioned Repositories for Preferences, Category Metadata, and the Migration Ledger. Migrate supported legacy extension values copy-on-write, expose typed capability and redacted view models through the strict Port, and isolate failures by Repository. This slice stores narrow Category Classification Profiles and Category Presentation Preferences by native folder id, but deliberately leaves their final enrichment of Canonical Tree facts and production presentation to A20.

## Acceptance criteria

- [ ] Preferences, Category Metadata, and Migration Ledger use separate schema, revision, and payload envelopes rather than one application object or one global schema version.
- [ ] Repository reads distinguish missing, available, corrupt, incompatible, and unavailable; only missing selects first-install defaults, and no other state is overwritten automatically.
- [ ] Strict decoders, pure sequential migrators, Repository contracts, and stored schemas remain platform-neutral while Chromium and Firefox adapters translate only storage API behavior.
- [ ] Background completes an initialization barrier before serving dependent commands, and the Workspace receives only typed capability state and redacted view models through the authorized Port.
- [ ] Legacy extension values migrate per key through bounded decode, new-record write, production-decoder readback, terminal ledger commit, and only then old-key removal.
- [ ] A crash before a terminal ledger entry reruns the deterministic migration safely; a terminal entry prevents semantic replay and permits only cleanup of a leftover old key.
- [ ] Legacy preference data maps only to Preferences, while eligible classification or presentation metadata binds only to exactly one current native folder id; ambiguous, unmatched, or invalid category data never becomes a category registry.
- [ ] Host-page storage is neither enumerated nor migrated, and no collection bridge, page fallback, injection capability, or broad host authority is retained for speculative recovery.
- [ ] Preferences, Category Metadata, and Migration Ledger failures degrade only their dependent capabilities; native bookmark reads and unrelated manual management remain available, while corrupt values require an explicit Repository-scoped reset.
- [ ] Contracts cover all five read states, independent revisions, quota and transient failures, copy-on-write crash points, ambiguous native-folder binding, cross-browser adapters, and the explicit absence of Category Metadata enrichment before A20.

## Blocked by

- [A11](a11-extension-origin-workspace-cutover.md)
