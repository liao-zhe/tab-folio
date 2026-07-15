# PRD：TabFolio 分阶段架构重构

## Problem Statement

TabFolio 已具备原生书签读取、分类、搜索、导入、Provider 调用和浮动界面等能力，但当前实现把 UI、Native Bookmark Snapshot、Runtime、Provider 网络、分类、导入和原生写入集中在同一条大型内容脚本路径中。事实状态、权限边界和副作用边界难以辨认，并发写入、过期快照、重复执行和部分失败难以安全处理。

完整 UI 当前被注入宿主网页。宿主页面可能观察或干扰显示的书签、导入内容、Provider 设置和操作控件，不能作为可信的原生书签管理边界。页面存储、扩展存储、UI 状态和 Native Bookmark Tree 之间也存在形成多个事实来源的风险。

原生书签 API 不提供事务、稳定树版本或通用回滚。批量创建、移动和删除遇到 Background 重启、Runtime 断连、外部书签变更、存储失败或浏览器 API 部分失败时，系统不能把“未收到结果”等同于“没有执行”，也不能安全自动重试。现有自动去重还会在用户没有明确确认时删除可能具有不同上下文的书签。

Chrome 与 Firefox 的 MV3 Background 形式、根节点身份和节点类型存在差异，而当前构建尚未把 Browser Family 固定为明确编译目标。现有大量源码和 CSS 字符串验证也无法证明新模块接口、故障语义和真实扩展包行为。

用户需要一个仍以 Native Bookmark Tree 为唯一事实来源，同时具备明确安全边界、可审查批量操作、可恢复原生写入、严格隐私策略和 Chrome/Firefox 一致行为的 TabFolio。重构必须分阶段完成，并始终保持唯一 Dispatcher、唯一 Executor、唯一 Workspace Snapshot 和唯一分类事实来源。

## Solution

将 TabFolio 重构为围绕 Native Bookmark Tree 的深模块架构：

- 一个纯 Canonical Tree Module 解释每次 fresh tree，产生投影、索引和纯 Plans，不执行浏览器 I/O。
- Background 独占严格 Runtime Dispatcher、完整 operation FIFO single-writer queue、唯一 Native Bookmark Adapter、Provider 网络、凭据、版本化存储和 Recovery Repository。
- 无状态 Background Port 隔离 Runtime 协议；有状态 Floating Bookmark Workspace 成为前端唯一 Native Bookmark Snapshot owner。
- 完整工作区迁入 extension-origin 独立窗口，宿主网页不再接触书签、Preview、凭据或原生写命令。
- Classification Preview（含一次性 Migration Preview 特化）、Import Preview 和 Duplicate Review 各自拥有符合领域语义的生命周期，不建立通用 Preview 基类。
- 每次原生写入前创建 Recovery Record，并在每个原生 API 调用前后持久化 checkpoint；不确定结果停止执行且禁止自动重试。
- Chromium 与 Firefox 从共享核心编译为两个独立制品，由编译期固定 Platform Adapter 和 manifest 形态。
- 通过七个依赖有序阶段完成迁移；生产制品始终只包含一条执行架构，发布事故停止放量并 forward-fix。

## User Stories

### 原生事实与手工管理

1. **US-001** As a bookmark-heavy user, I want Native Bookmark Tree to remain the only source of bookmark identity, hierarchy, order, and membership, so that TabFolio never drifts from the browser.
2. **US-002** As a returning user, I want TabFolio to rebuild its view from a fresh browser tree, so that reopening always reflects current native state.
3. **US-003** As a user, I want first-level Bookmarks Bar folders to be Category Folders, so that TabFolio matches my toolbar.
4. **US-004** As a user, I want no required TabFolio root folder, so that my native layout stays under my control.
5. **US-005** As a user, I want All Bookmarks View to aggregate every visible bookmark, so that I can search across the complete set.
6. **US-006** As a user, I want All Bookmarks View to remain a view rather than a folder, so that it cannot become a false move target or global order.
7. **US-007** As a user, I want bookmarks outside Category Folders to appear as Unassigned Bookmarks, so that visibility is not confused with assignment.
8. **US-008** As a user, I want bookmarks from deep or non-toolbar folders to remain organizable, so that scattered bookmarks can be moved into Category Folders.
9. **US-009** As a user, I want category create and rename actions to update native folders immediately, so that browser and UI remain consistent.
10. **US-010** As a user, I want deleting an empty category to remove only that empty native folder, so that no unrelated state changes.
11. **US-011** As a user, I want deleting a non-empty category to move its contents to Uncategorized first, so that no bookmark is lost.
12. **US-012** As a user, I want Uncategorized Folder created only when a write requires it, so that previews remain read-only.
13. **US-013** As a user, I want manual bookmark moves to change the native parent immediately, so that categorization is real.
14. **US-014** As a user, I want ordering limited to siblings under one parent, so that TabFolio never invents cross-folder order.
15. **US-015** As a user, I want Category Home failures to preserve All Bookmarks read access, so that platform-root problems do not hide my bookmarks.
16. **US-016** As a user, I want Category Home-dependent writes to fail with zero native calls when identity is missing or malformed, so that TabFolio never guesses a destination.
17. **US-017** As a Firefox user, I want separators and platform roots represented with correct semantic kinds, so that they are not mistaken for folders or bookmarks.
18. **US-018** As a user, I want classification profiles and visual preferences to remain optional metadata keyed by native id, so that they cannot become a second category registry.

### 独立工作区与页面保存

19. **US-019** As a privacy-sensitive user, I want the full Workspace to run in an extension-origin window, so that host pages cannot inspect bookmark or Provider data.
20. **US-020** As a user, I want Action clicks to open or focus one floating window, so that only one writable Workspace exists.
21. **US-021** As a user, I want Action clicks from another normal window to rebind the same Workspace, so that I do not get competing instances.
22. **US-022** As a user, I want bookmark management available even when the current page cannot be saved, so that unsupported pages do not block read-only management.
23. **US-023** As a privacy-sensitive user, I want Originating Page Context created only by an explicit Action click, so that TabFolio does not continuously track active tabs.
24. **US-024** As a user, I want the popup to identify the captured page, so that I know exactly what Save targets.
25. **US-025** As a user, I want ordinary tab switching not to alter the captured page, so that save intent stays stable.
26. **US-026** As a user, I want navigation, tab close or replacement, permission loss, popup close, and failed restart validation to invalidate the context, so that stale pages cannot be saved.
27. **US-027** As a user, I want an Action click on an unsupported or non-HTTP(S) page to clear the prior context, so that an old page is never reused silently.
28. **US-028** As a user, I want Save to send only an opaque context id and Category Destination, so that UI cannot forge title or URL.
29. **US-029** As a user, I want Background to revalidate tab access and exact URL before queue acceptance, so that the saved page matches my explicit source.
30. **US-030** As a user, I want navigation after queue acceptance not to cancel the immutable accepted intent, so that execution semantics remain deterministic.

### 写入、Runtime 与 Snapshot 一致性

31. **US-031** As a user, I want all TabFolio native writes serialized as complete FIFO operations, so that batches never interleave on stale plans.
32. **US-032** As a user, I want every write planned from a fresh native tree, so that UI snapshots never authorize stale mutations.
33. **US-033** As a user, I want outcomes to distinguish completed, partial, rejected, and indeterminate, so that uncertainty is never reported as safe failure.
34. **US-034** As a user, I want transport failure distinct from operation outcome, so that a lost response cannot trigger duplicate writes.
35. **US-035** As a user, I want batch results ordered one-for-one with inputs, so that every reviewed row has exactly one result.
36. **US-036** As a user, I want the known final Snapshot for completed, partial, or rejected work installed before any caller settles or subscriber is notified, so that UI never settles on old state.
37. **US-037** As a user, I want refresh failure to retain the previous Snapshot as uncertain read-only state, so that visibility remains without unsafe writes.
38. **US-038** As a user, I want bookmark events coalesced as refresh hints rather than applied as facts, so that lost or reordered events cannot corrupt state.
39. **US-039** As a user, I want only authorized top-level extension Workspace connections accepted, so that injected or foreign callers cannot read or mutate bookmarks.
40. **US-040** As a user, I want malformed, oversized, replayed, or incompatible Runtime requests rejected before dispatch, so that invalid input has zero side effects.
41. **US-041** As a large-library user, I want complete Snapshots transferred in bounded ordered frames and installed atomically, so that I never see a partial tree.
42. **US-042** As a large-library user, I want search indexes built once per installed Snapshot and visible rows windowed, so that querying does not rebuild the full tree or DOM.
43. **US-043** As a large-library user, I want oversized complete Snapshots rejected without truncation, so that partial data never masquerades as truth.

### Classification 与 Migration Preview

44. **US-044** As a user, I want AI, local rules, and legacy migration to produce Classification Preview before moving existing bookmarks, so that I can review batch intent.
45. **US-045** As a user, I want every selected bookmark to receive a complete deterministic local proposal, so that Provider failure never leaves an incomplete preview.
46. **US-046** As a user, I want only semantically valid Provider proposals to replace local proposals, so that malformed responses cannot corrupt destinations.
47. **US-047** As a user, I want to revise individual destinations before Apply, so that I retain control over classification.
48. **US-048** As a user, I want each item to retain Classification Basis, so that changes to identity, title, URL, or path can make old proposals stale.
49. **US-049** As a user, I want missing bookmarks, stale basis, deleted targets, and already-satisfied assignments reported distinctly, so that only current applicable work is submitted.
50. **US-050** As a user, I want ordinary targets bound by native id and never rebound by title, so that same-name folders cannot receive unintended writes.
51. **US-051** As a user, I want logical Uncategorized as the only destination that may lack native id during preview, so that generation remains pure.
52. **US-052** As a user, I want successful and unchanged items settled while failed or stale items remain for review, so that unresolved work stays visible.
53. **US-053** As a user, I want indeterminate submitted items blocked from reapply, so that uncertain writes cannot be duplicated.
54. **US-054** As a returning user, I want legacy bookmark-category overrides to create one Migration Preview and then permanently leave normal category truth, so that migration is explicit and one-way.

### Import 与 Duplicate Review

55. **US-055** As a user, I want Netscape Bookmark HTML parsed structurally, so that source folder path and order survive into review.
56. **US-056** As a user, I want strict `URL` or `title<TAB>URL` line import, so that simple lists are supported without broad text scraping.
57. **US-057** As a user, I want malformed bookmark-like HTML rejected rather than reinterpreted as text, so that unrelated page links are not imported.
58. **US-058** As a user, I want every recognized source item retained in order with typed rejection details, so that nothing disappears silently.
59. **US-059** As a user, I want each Import Candidate to use temporary preview identity separate from Canonical Bookmark URL, so that duplicate source rows remain traceable.
60. **US-060** As a user, I want URL duplicate normalization to preserve meaningful scheme, host, path, and query distinctions, so that distinct resources are not merged heuristically.
61. **US-061** As a user, I want source and existing duplicates visible and excluded from first-version writes, so that import does not silently create more duplicates.
62. **US-062** As a user, I want source folder paths used as classification context but not recreated as arbitrary hierarchy, so that import remains within the Category Folder model.
63. **US-063** As a user, I want to revise destination or exclude an Import Candidate while keeping source URL and path immutable, so that reviewed identity stays stable.
64. **US-064** As a user, I want Import Apply to reread duplicates and use only two full tree reads, so that external races are caught without per-item retransmission.
65. **US-065** As a user, I want Import results ordered one-for-one as created, duplicate-in-source, duplicate-existing, excluded, rejected, or failed, so that every candidate can be reconciled without losing duplicate provenance.
66. **US-066** As a user, I want hydration, refresh, and import cleanup never to delete duplicate bookmarks, so that intentional cross-folder saves remain intact.
67. **US-067** As a user, I want a dedicated Duplicate Review with editable keeper and at least one retained member per group, so that deletion is explicit.
68. **US-068** As a user, I want Duplicate Review revalidated against fresh id, title, URL, parent, and order facts before deletion, so that stale selections cannot be applied.

### Recovery、Storage 与迁移

69. **US-069** As a user, I want every native-effect Plan protected by a durable Recovery Record before its first call, so that writes never proceed without recovery evidence.
70. **US-070** As a user, I want every native API call checkpointed before and after execution, so that uncertainty is bounded to one attempted effect.
71. **US-071** As a user, I want persistence, decode, or protected-capacity failure before the first effect to reject with `backup-unavailable` and zero calls, so that unprotected writes never begin.
72. **US-072** As a user, I want checkpoint failure after a possible effect to stop immediately as indeterminate, so that the operation cannot expand beyond its evidence.
73. **US-073** As a user, I want Background restart never to resume an unfinished Plan, so that attempted steps cannot be duplicated.
74. **US-074** As a user, I want exact Direct Undo only when completed after-state still matches, and Restore Preview for destructive, partial, drifted, or indeterminate work, so that recovery remains conflict-aware.
75. **US-075** As a user, I want active, interrupted-with-effects, indeterminate, active Restore Preview, and pinned recovery records protected within the 30-record, 30-day, 50-MiB policy, with later writes blocked when protected evidence consumes the allowance, so that critical evidence is not evicted or bypassed.
76. **US-076** As a user, I want Preferences, Provider Configuration, Category Metadata, and Migration Ledger independently versioned and Background-owned, so that one failure cannot corrupt all capabilities.
77. **US-077** As a user, I want reads to distinguish missing, available, corrupt, incompatible, and unavailable, so that failures are not overwritten by defaults.
78. **US-078** As a user, I want storage failures isolated by Repository, so that optional metadata or Provider failures do not block verified native bookmark reads.
79. **US-079** As a returning user, I want legacy extension keys migrated copy-on-write with readback and terminal markers, so that crashes can resume without semantic replay.
80. **US-080** As a privacy-sensitive user, I want no host-page `localStorage` migration bridge, so that content injection and broad permissions are not retained for speculative data.

### Provider 与 AI Search

81. **US-081** As a user, I want Provider credentials confined to Background and never returned to UI, so that API keys cannot leak through rendering state.
82. **US-082** As a user, I want credentials bound to one normalized Origin and replacement required for a new Origin, so that keys are never silently redirected.
83. **US-083** As a user, I want exact optional host permission requested only by an explicit settings action, so that TabFolio has no broad install-time network authority.
84. **US-084** As a user, I want migrated legacy Provider settings disabled and pending review, so that upgrades cannot silently continue network disclosure.
85. **US-085** As a user, I want Provider failures, cancellation, or timeout to preserve the complete local baseline, so that classification remains usable offline.
86. **US-086** As a user, I want AI Search to return native Bookmark Results and clearly separate unverified Web Suggestions, so that saved facts are distinguishable from model recommendations.
87. **US-087** As a user, I want Bookmark Results opened from native URLs and every Web Suggestion open or save to require explicit action, so that models cannot trigger state changes.
88. **US-088** As a privacy-sensitive user, I want Provider projection limited to necessary fields and no page body, cookies, history, unrelated tree state, or raw Import Source, so that disclosure is bounded.

### 跨浏览器、发布与诊断

89. **US-089** As a Chromium user, I want a separately compiled Chromium artifact using the Chromium Platform Adapter and MV3 service worker, so that platform assumptions are explicit.
90. **US-090** As a Firefox user, I want a separately compiled Firefox artifact using Firefox node semantics and module background scripts, so that Chromium assumptions are not copied into Firefox.
91. **US-091** As a user, I want Browser Family fixed at compile time and mismatched trees to fail closed, so that Runtime cannot switch interpretation heuristically.
92. **US-092** As a user, I want Chrome 102 and Firefox 115 as minimum capability floors without persistent context fallback, so that privacy semantics stay equal.
93. **US-093** As a maintainer, I want one production architecture and forward-fix rollout policy, so that migrated data never depends on unsafe downgrade or dual-write paths.
94. **US-094** As a privacy-sensitive user, I want zero automatic analytics, telemetry, crash, or log upload, so that TabFolio creates no hidden data channel.
95. **US-095** As a support-seeking user, I want a bounded memory diagnostic ring and an exact locally previewed support JSON, so that I can inspect what I choose to share.
96. **US-096** As a maintainer, I want executable Module/Adapter contracts and exact Chrome/Firefox packaged smoke instead of source-shape checks, so that releases prove behavior rather than implementation spelling.

## Implementation Decisions

### Domain and module ownership

- Native Bookmark Tree is the sole source of Category Folder identity, membership, hierarchy, and Sibling Order.
- Canonical Tree Module is pure, consumes one fresh tree, owns semantic projection and Plans, and performs no Runtime, Storage, Provider, DOM, or browser I/O.
- Background owns the only Dispatcher, full-operation FIFO queue, Native Bookmark Adapter, Recovery Repository, Provider Adapter, and Storage Coordinator.
- Background Port is stateless; Floating Bookmark Workspace is the sole front-end Snapshot owner and serializes hydrate, refresh, and execute.
- Classification Preview, Import Preview, and Duplicate Review use separate caller-oriented Modules; no generic Preview base or apply interface is introduced.
- Complete UI moves to singleton extension-origin `floating.html`; host-page injection, storage fallback, tab broadcast, content build entry, injected CSS, and `scripting` are removed at cutover.

### Tree, execution, and outcomes

- Category Home is resolved by platform root identity, never localized title or first-child fallback.
- Chromium accepts modern bookmarks-bar role or validated `0 -> 1`; Firefox accepts `root________ -> toolbar_____` and preserves separators.
- All Bookmarks View remains readable when Category Home is unavailable; Category-dependent Plans fail closed with zero native calls.
- All native effects use fresh read, pure Plan, durable Recovery, sequential writes, final fresh read, and typed Outcome.
- Outcome is `completed | partial | rejected | indeterminate`; RuntimePortFailure remains distinct and never authorizes automatic retry.
- Batch outcomes preserve input order and provide exactly one item result per input.
- Recovery checkpoint protocol is `pending -> attempting -> succeeded|failed` around every single browser API call; no next effect begins before durable post-call checkpoint.
- Import Apply is one queued operation with exactly two full tree reads and in-memory index updates between them.

### Runtime, Snapshot, and capacity

- Runtime accepts only the same extension's top-level Workspace connection and strictly validates versioned envelopes, request ids, operation schemas, lengths, URLs, and item identity before dispatch.
- Incompatible protocol major, legacy messages, unknown operations, extra fields, duplicate request ids, and malformed values are rejected without side effects.
- Import Source is limited to `5 MiB`; Classification/Import Preview and Apply are limited to `1,000` items; serialized write commands are limited to `2 MiB`.
- Native ids are limited to `256` characters, titles to `512` characters, URLs to `8 KiB`, and ancestor paths to `32` segments, `128` characters per segment, and `2 KiB` total.
- Provider overlay uses sequential batches of at most `25` items and `64 KiB`, with `25s` per-request timeout and `120s` total generation deadline.
- Complete Snapshots use ordered frames under `2 MiB`, candidate validation, and atomic Workspace installation.
- Snapshot aggregate node/byte ceiling is fixed by representative Chrome/Firefox measurements before release; exceeding it returns `snapshot-limit-exceeded` without truncation.
- Workspace builds indexes once per installed Snapshot; query and list UI reuse indexes and window visible rows.
- bookmark events remain coalesced invalidation hints and never patch installed facts.

### Preview semantics

- Classification captures stable ordered input and Classification Basis; reconciliation explicitly handles stale, unavailable, invalid, and unchanged states.
- Destination is an existing Category Folder native id or logical Uncategorized; ordinary targets are never rebound by title.
- Every item receives a local baseline before optional Provider overlay; Provider failures cannot make preview incomplete.
- Import supports structured Netscape Bookmark HTML and strict URL-line text only; malformed HTML does not fall back to broad extraction.
- Import Candidate identity is temporary and separate from Canonical Bookmark URL duplicate detection.
- Canonical URL removes fragments while preserving semantic scheme, host, path, and query distinctions; credentials and non-HTTP(S) are rejected.
- Source paths are classification context and never implicitly recreate arbitrary folders.
- Duplicate candidates are excluded from first-version Import writes; no force-create override exists.
- Hydrate, refresh, and Import cleanup never delete duplicates; deletion only occurs through explicit, reconciled Duplicate Review with Recovery.

### Storage, credentials, and page context

- `storage.local` holds separately versioned Preferences, Provider Configuration, Category Metadata, and Migration Ledger aggregates.
- `storage.session` holds only versioned Originating Page Context and never falls back to persistent page history.
- IndexedDB holds the independently versioned Recovery Repository; upgrade failure preserves the old DB and blocks native writes.
- Repository read state is `missing | available | corrupt | incompatible | unavailable`; only missing selects first-install defaults automatically.
- Legacy extension keys migrate copy-on-write through production decoder readback and per-key terminal ledger dispositions; website `localStorage` is not a migration source.
- Legacy `aiSettings` migrates only as disabled `pending-review`; invalid or insecure configuration does not preserve its key.
- Provider credentials never return to UI, are bound to normalized Origin, and require explicit `unchanged | replace | clear` commands.
- Provider Base URL requires HTTPS; only the exact loopback hosts `localhost`, `127.0.0.1`, and `::1` may use HTTP. Userinfo, query, fragment, and cross-origin redirect are rejected.
- Exact optional host permission and field-level disclosure are required before Provider execution.
- Originating Page Context is created only by Action click; navigation, close/replacement, permission loss, popup close, and failed restart validation invalidate it, while ordinary tab switching does not.
- Save validates access and exact URL before queue acceptance; later navigation does not cancel an accepted immutable intent.

### Recovery, diagnostics, and release

- Recovery retention is `30` records, `30` days, and `50 MiB`; active, interrupted-with-effects, indeterminate, active Restore Preview, and pinned records are protected. If protected records consume the allowance, later native writes remain blocked until the user resolves, exports, or removes records.
- Direct Undo is limited to exact completed operations whose expected after-state still matches; destructive, partial, drifted, and indeterminate cases use explicit Restore Preview.
- Diagnostics are memory-only, at most `200` events and `256 KiB`, built from an allowlist and cleared by Background restart.
- No analytics SDK, installation id, automatic telemetry, crash upload, or remote log endpoint is introduced.
- Support bundle is exact locally generated JSON, previewed before explicit download, and excludes credentials, bookmark content, page context, Provider origin/content, raw errors, corrupt payloads, and fingerprints; Provider diagnostics expose only configured, permission, and availability states.
- Shared core compiles into separate Chromium and Firefox artifacts; Browser Family is a build constant and never caller input.
- Chromium minimum is Chrome `102` with MV3 module service worker; Firefox minimum is `115.0` with MV3 module background scripts.
- Production artifact contains one architecture path. Store rollout distributes the exact validated zip; incidents stop rollout and use a higher-version forward fix, not schema downgrade or dual write.
- Refactor follows the seven stages in ADR 0027 without reordering or partially releasing Stage 4.

## Testing Decisions

- Tests verify public behavior and invariants rather than private helper names, source text, or CSS spelling.
- Vitest covers Canonical Tree projection and Plans, Category Home, Canonical URL, strict import parser, Preview lifecycles, Outcome, queue, capacity, storage, Recovery, and Platform Adapter contracts.
- Deterministic in-memory adapters control clock, ids, Provider responses, invalidations, delay, disconnect, persistence failure, and native calls without sleeps or live services.
- Chrome and Firefox root fixtures cross both read projection and every Category Home-dependent Plan; invalid fixtures assert zero native write calls.
- Runtime security contracts cover caller authorization, handshake, incompatible protocol, malformed envelopes, replay ids, URL/length/item limits, and disconnect after acceptance.
- Workspace contracts cover response ordering, invalidation bursts, write priority, refresh failure, candidate Snapshot assembly, old-Snapshot preservation, and settle ordering.
- Recovery fault injection covers before attempt, after attempt, after native success/failure, between batch items, worker restart, and IndexedDB upgrade failure with exact call-count assertions.
- Classification contracts cover local baseline, Provider overlay, reconciliation, revision, cancellation, apply merging, indeterminate state, and disposal.
- Import contracts cover formats, identity, duplicates, source paths, limits, reconciliation, exactly two tree reads, ordered results, and no retry after indeterminate.
- Duplicate Review contracts cover keeper choice, at-least-one retention, stale reconciliation, explicit confirmation, Recovery, and zero automatic deletion.
- Provider security contracts use a local mock HTTP server and synthetic bookmarks; CI never uses a real API key or external Provider.
- Storage contracts cover independent envelopes, five read states, initialization barrier, copy-on-write crash points, quota handling, and capability isolation.
- Playwright drives extension-origin UI with in-memory adapters for interaction, responsive popup, visual regression, windowed lists, and accessibility.
- Packaged Chrome and Firefox smoke uses disposable profiles and the exact release zip for open/focus, hydrate, create, move, reorder, small Import, reconnect, storage, and optional permission.
- Diagnostic canary tests inject prohibited values across Runtime, Storage, Provider, Snapshot, Migration, and Recovery and assert that memory events and exact exported bytes exclude them.
- Ordered gates are typecheck and both builds, pure contracts, Background/Workspace contracts, Provider security contracts, packaged integration, then visual, accessibility, and release smoke.
- Existing source-shape verification remains only until equivalent interface/UI behavior is covered and the corresponding legacy implementation is deleted; no new source-text checks are added.

## Out of Scope

- TabFolio account system, hosted bookmark database, custom cloud sync, or management backend.
- A required native TabFolio root folder or a local category registry that overrides native facts.
- Turning All Bookmarks View into a folder, move target, or global ordering surface.
- Automatic AI, Import, Migration, Duplicate, or Restore writes without explicit Preview and Apply.
- Arbitrary URL scraping, Markdown parsing, or full imported hierarchy reconstruction.
- Force-create of Import duplicates or heuristic semantic merging of existing duplicates.
- Provider access to page body, cookies, browser history, login state, unrelated tabs, or raw Import Source.
- Live verification of Web Suggestions in the first version.
- Persistent AI Search history, user profile, or automatic opening/saving of model results.
- Host-page `localStorage` migration, broad `tabs`, `scripting`, or `<all_urls>` permissions.
- Automatic retry, rollback, or state attribution for uncertain native writes.
- Exact recreation of native ids or representation of Portable Bookmark Backup as exact Undo.
- IndexedDB delete-and-recreate recovery after upgrade failure.
- Automatic analytics, telemetry, crash upload, remote logging, or remote architecture feature flags.
- Storage downgrade migrators, old-architecture rollback, reverse dual-write, or old-reader shadow.
- Browser support below Chrome 102 or Firefox 115, and Safari packaging or store release.
- Implementing production refactor code during this architecture documentation phase.

## Further Notes

- This PRD synthesizes the accepted glossary and ADR 0001-0040; those decisions remain authoritative if wording differs.
- Recovery is conflict-aware best effort, not a browser transaction or exact whole-tree snapshot.
- Snapshot aggregate node/byte ceiling is intentionally left to representative Chrome/Firefox measurement, then becomes a fixed release gate.
- Confirmed limits and stage order must not be changed during issue decomposition.
- Stage 4 is one non-partially-released security boundary cutover: full injected UI and extension-origin Workspace cannot coexist in a production artifact.
- Temporary compatibility callers may exist only when they translate into the same Dispatcher and single-writer queue.
- Production refactoring begins only through the approved tracer-bullet issue set derived from this PRD.
