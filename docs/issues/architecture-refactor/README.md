# TabFolio Architecture Refactor Issues

Source PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

Target architecture: [../../tabfolio-target-architecture.zh-CN.md](../../tabfolio-target-architecture.zh-CN.md)

Architecture decisions: [../../adr](../../adr)

This directory is the approved, local `ready-for-agent` issue set for the staged architecture refactor. It is stored in the repository because this workspace has no configured external issue tracker.

The files in `../ai-search/` predate ADR 0001-0040 and remain unchanged for history. Their implementation assumptions conflict with the target Provider, Workspace, verification, and cross-browser boundaries. Use S01-S05 in this directory for architecture-refactor work; do not execute the older AI Search issues in parallel.

## Delivery rules

- Take issues only after every entry in `Blocked by` is complete.
- Each issue must leave one demoable or executable end-to-end path, including the relevant contracts or UI verification.
- Native Bookmark Tree remains the only bookmark and category fact source throughout the refactor.
- The repository must never gain a second independent Executor, mutable Workspace Snapshot, category registry, storage schema path, or mirrored write path.
- A temporary adapter must name its final consumer and deletion issue. Delete it in the same change that migrates its last consumer.
- A08-A10 may produce internal test artifacts only. Stage 4 is not production-releasable until A11 atomically removes the host-page surface and its permissions.
- Production ships only the target architecture. Release incidents stop rollout and use a higher-version forward fix.

## Proposed labels

- `ready-for-agent`
- `enhancement`
- `architecture-refactor`

## Approved issue set

| Order | Issue | Title | Blocked by | User stories covered |
|---:|---|---|---|---|
| 1 | [A01](a01-bookmark-golden-path-contract-gate.md) | 建立可执行的书签黄金路径合约门禁 | None | US-096 |
| 2 | [A02](a02-canonical-tree-platform-root-projection.md) | 以平台根身份投影原生书签事实 | A01 | US-001-US-008, US-015-US-017, US-066, US-089-US-091 |
| 3 | [A03](a03-category-folder-lifecycle-plans.md) | 通过纯 Plan 完成分类文件夹生命周期 | A02 | US-009-US-012, US-015-US-016 |
| 4 | [A04](a04-bookmark-move-and-sibling-order-plans.md) | 通过纯 Plan 完成书签移动与同级排序 | A02 | US-006, US-008, US-013-US-014, US-066 |
| 5 | [A05](a05-single-dispatcher-fifo-manual-writes.md) | 让手工写入进入唯一 Dispatcher 与 FIFO 队列 | A03, A04 | US-031-US-036 |
| 6 | [A06](a06-durable-recovery-and-direct-undo.md) | 为精确单项操作提供持久恢复与 Direct Undo | A05 | US-069-US-075 |
| 7 | [A07](a07-restore-preview-and-legacy-executor-removal.md) | 为破坏性操作提供 Restore Preview 并移除旧执行器 | A06 | US-033-US-034, US-072-US-075 |
| 8 | [A08](a08-strict-port-workspace-move-tracer.md) | 用内部 popup tracer 贯通严格 Port、Workspace 与一次移动 | A07 | US-031-US-040 |
| 9 | [A09](a09-streamed-atomic-snapshot-and-windowing.md) | 原子分帧安装大型 Snapshot 并窗口化显示 | A08 | US-002, US-005, US-037-US-043, US-096 |
| 10 | [A10](a10-originating-page-context-save.md) | 从显式 Originating Page Context 保存页面 | A08 | US-020-US-030 |
| 11 | [A11](a11-extension-origin-workspace-cutover.md) | 原子切换到 extension-origin 单窗口 | A09, A10 | US-019-US-022, US-039, US-080, US-093 |
| 12 | [A12](a12-versioned-preferences-category-repositories.md) | 用版本化 Repository 保存偏好与分类元数据 | A11 | US-018, US-076-US-080 |
| 13 | [A13](a13-provider-configuration-origin-permission.md) | 安全配置和迁移 Provider，并按 Origin 授权 | A12 | US-081-US-084, US-088 |
| 14 | [A14](a14-local-classification-preview.md) | 用本地规则完成 Classification Preview 全流程 | A07, A11 | US-044-US-045, US-047-US-053 |
| 15 | [A15](a15-provider-classification-overlay.md) | 用 Background Provider 增强 Classification Preview | A13, A14 | US-045-US-046, US-081, US-083, US-085, US-088 |
| 16 | [A16](a16-legacy-classification-migration-preview.md) | 通过一次 Migration Preview 终结旧分类 Override | A12, A14 | US-044, US-054, US-079-US-080 |
| 17 | [S01](s01-workspace-local-search.md) | 重写 AI Search 本地搜索 MVP | A09, A11 | US-005, US-042, US-086-US-087 |
| 18 | [S02](s02-background-provider-bookmark-search.md) | 重写 Provider Bookmark Search 与安全 fallback | A13, S01 | US-081, US-083, US-085-US-088 |
| 19 | [S03](s03-ephemeral-search-session.md) | 保持 Search Session 短暂且只读 | S02 | US-002, US-038, US-086-US-088 |
| 20 | [S04](s04-explicit-web-suggestion-open-save.md) | 显式打开或保存未验证 Web Suggestion | A05, A11, S02 | US-031-US-036, US-086-US-087 |
| 21 | [S05](s05-ai-search-privacy-release-gates.md) | 建立 AI Search 双浏览器隐私与发布门禁 | A15, S01, S02, S03, S04 | US-086-US-092, US-094, US-096 |
| 22 | [A17](a17-strict-import-preview-load.md) | 严格加载并审阅 Import Preview | A15, A16, S05 | US-055-US-063, US-085 |
| 23 | [A18](a18-two-read-import-apply.md) | 用两次树读取应用 Import Preview | A17 | US-031-US-036, US-053, US-061, US-064-US-065, US-069-US-073 |
| 24 | [A19](a19-explicit-duplicate-review.md) | 用 Duplicate Review 显式清理潜在重复项 | A18 | US-066-US-075 |
| 25 | [A20](a20-portable-bookmark-backup.md) | 导出 Portable Bookmark Backup 并让 Category Profile/Presentation Preference 接入 canonical facts | A19 | US-018; backup is a supporting recovery capability |
| 26 | [A21](a21-local-diagnostics-support-bundle.md) | 提供本地诊断与用户主动 Support Bundle | A19, S05 | US-094-US-095 |
| 27 | [A22](a22-single-architecture-dual-browser-release-candidate.md) | 产出唯一架构的 Chromium/Firefox 发布候选 | A20, A21 | US-089-US-093, US-096 |

The mapping intentionally overlaps where a cross-cutting story becomes executable in one slice and reaches its final security or release gate in another. Together the issue set covers US-001 through US-096.

## Dependency graph

```text
A01 -> A02
A02 -> {A03,A04}
{A03,A04} -> A05 -> A06 -> A07 -> A08
A08 -> {A09,A10}
{A09,A10} -> A11
A11 -> A12 -> A13
{A07,A11} -> A14
{A13,A14} -> A15
{A12,A14} -> A16
{A09,A11} -> S01
{A13,S01} -> S02 -> S03
{A05,A11,S02} -> S04
{A15,S01,S02,S03,S04} -> S05
{A15,A16,S05} -> A17 -> A18 -> A19 -> A20
{A19,S05} -> A21
{A20,A21} -> A22
```

## Stage boundaries

1. Stage 1: A01
2. Stage 2: A02-A04
3. Stage 3: A05-A07
4. Stage 4: A08-A11
5. Stage 5: A12-A16 and S01-S05
6. Stage 6: A17-A18
7. Stage 7: A19-A22
