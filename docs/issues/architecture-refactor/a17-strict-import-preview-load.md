# A17 严格加载并审阅 Import Preview

Labels: ready-for-agent, enhancement, architecture-refactor, import, preview

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-055-US-063
- US-085

## Decisions

- [ADR 0012](../../adr/0012-separate-import-preview-from-classification-preview.md)
- [ADR 0017](../../adr/0017-parse-import-sources-strictly-and-structurally.md)
- [ADR 0018](../../adr/0018-separate-import-identity-from-url-duplicates.md)
- [ADR 0019](../../adr/0019-use-import-paths-as-classification-context.md)
- [ADR 0020](../../adr/0020-own-import-preview-lifecycle-separately.md)
- [ADR 0021](../../adr/0021-bound-preview-and-write-through-work.md)

## What to build

Deliver the read-only half of the dedicated Import Preview lifecycle. A user loads either structured Netscape Bookmark HTML or strict URL-line text, reviews every ordered Import Candidate and typed rejection, sees source and existing duplicates, receives a complete local Category Destination baseline with optional Provider enhancement, and can revise destinations or exclusions without mutating source identity or the Native Bookmark Tree.

## Acceptance criteria

- [ ] Import Source is rejected with typed `limit-exceeded` above 5 MiB, and a Preview is rejected above 1,000 total ordered items including invalid and duplicate entries, without truncation or implicit splitting.
- [ ] Netscape Bookmark HTML is parsed structurally and retains each recognized anchor's source position, decoded title, valid HTTP(S) URL, ancestor folder path, and source order.
- [ ] Plain text accepts only one `URL` or `title<TAB>URL` per non-empty line; prose, Markdown links, embedded URL scraping, and arbitrary HTML link extraction are not accepted.
- [ ] Input that appears to be bookmark HTML but is malformed or unsupported returns a typed parse outcome and is never reinterpreted through the text parser.
- [ ] Every recognized anchor or input line yields exactly one ordered Import item, including typed rejected items, so no source occurrence disappears silently.
- [ ] Each Import Candidate receives a unique preview-session-local opaque id separate from native bookmark ids and Canonical Bookmark URL; repeated source URLs remain independently reviewable.
- [ ] Canonical Bookmark URL removes fragments while preserving meaningful scheme, host, path case, query content, and query order; credentials and non-HTTP(S) URLs are rejected without heuristic merging or redirect lookup.
- [ ] `duplicate-in-source` and `duplicate-existing` remain separately visible and non-writable in the first version, with no force-create override and no deletion or mutation of existing bookmarks.
- [ ] Source folder paths influence local and optional Provider proposals but never create hierarchy; destinations are an existing Category Folder native id or logical Uncategorized, and a deleted ordinary target is not rebound by title.
- [ ] The dedicated read-only `load/revise/clear/subscribe/dispose` lifecycle lets users revise destination or exclusion while keeping URL and source path immutable; Provider failure or cancellation retains the complete local baseline, loading performs zero native writes, and A18 adds the explicit Apply transition.

## Blocked by

- [A15](a15-provider-classification-overlay.md)
- [A16](a16-legacy-classification-migration-preview.md)
- [S05](s05-ai-search-privacy-release-gates.md)
