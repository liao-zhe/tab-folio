# A20 导出 Portable Bookmark Backup 并让 Category Profile/Presentation Preference 接入 canonical facts

Labels: ready-for-agent, enhancement, architecture-refactor, bookmarks, storage, recovery

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-018

## Decisions

- [ADR 0016](../../adr/0016-keep-category-profiles-separate-from-native-category-facts.md)
- [ADR 0027](../../adr/0027-refactor-through-seven-single-executor-stages.md)
- [ADR 0028](../../adr/0028-persist-recovery-before-native-writes.md)
- [ADR 0032](../../adr/0032-let-background-own-versioned-storage-repositories.md)
- [ADR 0035](../../adr/0035-isolate-storage-failures-by-repository.md)

## What to build

Finish the canonical-facts consolidation for export and Category Metadata. Offer an explicit Portable Bookmark Backup generated from a fresh Native Bookmark Tree for manual browser import, while Category Classification Profiles and Category Presentation Preferences enrich only current Category Folders keyed by native id. The backup is a supporting recovery convenience without an independent user story and never substitutes for Recovery Records or exact Undo.

## Acceptance criteria

- [ ] An explicit extension-origin action reads a fresh complete Native Bookmark Tree and generates a valid Netscape Bookmark HTML download without changing native bookmarks.
- [ ] The Portable Bookmark Backup preserves the hierarchy, sibling order, titles, and HTTP(S) URLs representable by the portable format and reports unsupported or omitted node kinds without silently claiming completeness.
- [ ] The UI identifies the export as a Portable Bookmark Backup for manual browser import and states that it cannot preserve native ids, exact timestamps, exact placement semantics, or operation attribution.
- [ ] Backup generation creates no Recovery Record, Restore Preview, automatic rollback, whole-tree reset, remote upload, or alternate bookmark source of truth.
- [ ] Category Classification Profiles and Category Presentation Preferences are separate versioned Category Metadata values keyed only by current native Category Folder id.
- [ ] Profiles contain only validated description and keyword data for classification, while Presentation Preferences contain only display metadata such as icon and color; neither can define folder identity, title, hierarchy, order, membership, or assignment.
- [ ] Rename with a stable native id preserves its metadata; deleted or unknown ids are ignored and cleaned lazily, and a same-title folder with a new id never inherits metadata through title rebinding.
- [ ] Every consumer obtains Category Folder facts from the canonical projection and treats metadata as optional enrichment; no local category catalog, mock/native branch, or metadata-derived Category Destination remains.
- [ ] Missing or failed Category Metadata preserves native viewing and manual operations, uses only explicit session presentation fallback where needed, and leaves title-only local classification available without overwriting the failed Repository.
- [ ] Contracts cover Chromium and Firefox export fixtures, explicit download, portable-format limitations, metadata rename/delete/recreate behavior, Repository failure isolation, and proof that export is not Recovery or exact Undo.

## Blocked by

- [A19](a19-explicit-duplicate-review.md)
