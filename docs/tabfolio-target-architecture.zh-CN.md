# TabFolio 目标架构

> 状态：已接受的目标设计。本文描述重构完成后的架构，不代表当前代码已实现。发生歧义时，以 `CONTEXT.md` 和 ADR 0001-0040 为准。

## 1. 架构目标

TabFolio 是浏览器原生书签的组织工作区。浏览器拥有的 **Native Bookmark Tree** 是文件夹身份、标题、层级、顺序和书签归属的唯一事实来源；**Native Bookmark Snapshot** 只是一次可替换的完整读取，不是本地书签数据库。

目标架构必须始终满足以下不变量：

- **单一事实来源**：Category Folder 是 Bookmarks Bar 下的一级原生文件夹；All Bookmarks View 是只读聚合视图；Unassigned Bookmark 没有 Category Assignment。
- **单一解释器**：Canonical Tree Module 从一棵 fresh tree 纯函数地产生语义节点、索引、投影和 Plans，不执行 I/O，也不跨读取缓存。
- **单一写入器**：所有原生写入进入 Background 的一个 Dispatcher、一个完整 operation FIFO single-writer queue 和一个 Native Bookmark Adapter。
- **单一前端 Snapshot owner**：Background Port 保持无状态；Floating Bookmark Workspace 是前端唯一已安装 Snapshot 的拥有者。
- **批量先预览**：单个手工意图直接 write-through；Classification、Migration、Import 和 Duplicate Review 必须显式预览并 Apply。
- **不确定性显式化**：Outcome 只有 `completed | partial | rejected | indeterminate`；可能已写入但无法确认时禁止自动继续、重试或推断成功。
- **写入失败关闭**：Category Home、Snapshot、Recovery、协议或调用者不可验证时，相关写入在零原生调用前失败；可验证的只读能力尽量保留。
- **宿主网页不可信**：完整 UI、书签、Preview、凭据和写命令只存在于 extension origin。
- **平台差异止于边缘**：Browser Family 在编译期固定；shared core 不猜测或切换 Platform Adapter。
- **生产只有一条架构路径**：不保留第二 Executor、第二 Snapshot、第二 schema、双写或远程架构开关。

对应决策：ADR 0001、0002、0006-0011、0022、0027、0031、0039。

## 2. 系统关系

```mermaid
flowchart LR
  User["User"] --> UI["Extension-origin UI"]
  UI --> Workspace["Floating Bookmark Workspace"]
  Workspace --> Preview["Classification / Import / Duplicate Modules"]
  Workspace --> Port["Versioned Background Port"]
  Preview --> Port
  Port --> Dispatcher["Authorized Dispatcher"]
  Dispatcher --> Queue["Single-writer Queue"]
  Queue --> Canonical["Canonical Tree + Pure Plans"]
  Queue --> Recovery["Recovery Repository (IndexedDB)"]
  Queue --> Native["Native Bookmark Adapter"]
  Native --> Browser["Browser Native Bookmark Tree"]
  Dispatcher --> Storage["Storage Coordinator"]
  Dispatcher --> Provider["Provider Adapter"]
  Provider --> External["Optional Provider Origin"]
  Build["Compile-time Browser Family"] --> Native
  Build --> Port
```

## 3. 模块边界与所有权

| 模块 | 唯一所有权 | 明确禁止 |
|---|---|---|
| Platform Composition Root | Browser Family、build metadata、manifest overlay、唯一 Platform Adapter 装配 | 运行时猜测或切换平台 |
| Native Bookmark Adapter | 浏览器 bookmarks API 和平台节点语义转换 | 领域规则、分类逻辑、第二执行入口 |
| Canonical Tree Module | semantic node kind/root role、CategoryHomeLocator、索引、投影、纯 Plans | 浏览器 I/O、Storage、Runtime、DOM、跨读取缓存 |
| Background Dispatcher / Executor | 严格分派、FIFO queue、fresh read、Plan 执行、Outcome、Recovery checkpoint | 并行写入、隐式重试、调用方自带执行语义 |
| Background Port | 调用者授权、协议、编码、Snapshot transfer、断连和 invalidation subscription | UI 状态或已安装 Snapshot |
| Floating Bookmark Workspace | 唯一已安装 Snapshot、hydrate/refresh/execute 串行化、索引、刷新合并 | 修改树副本、从事件直接 patch 事实 |
| Classification Preview Module | `generate/revise/apply/clear/subscribe/dispose` 与完整生命周期 | Provider I/O、浏览器 I/O、通用 Preview 基类 |
| Import Preview Module | `load/revise/apply/clear/subscribe/dispose`、解析、临时身份、重复和 Apply 合并 | 冒充 Classification、重建任意源目录树 |
| Duplicate Review Module | Potential Duplicate Group 的生成、选择、重校验和显式删除提案 | hydrate/import 时自动删除 |
| Background Provider Adapter | 凭据、optional host permission、隐私投影、网络、超时、响应解码 | 向 UI 返回密钥、UI fetch、宽泛 host 权限 |
| Storage Coordinator | 初始化屏障、独立 schema、迁移、typed status、修复命令 | UI 直读存储、巨型全局对象、按浏览器分叉 schema |
| Extension-origin UI | 渲染 view model、收集显式意图和确认 | 解释原生树、拼装写 Plan、可信 HTML 注入 |

Category Classification Profile 与 Category Presentation Preference 只按 native folder id 丰富分类和显示。它们不能创建、重命名、排序、删除或定义 Category Assignment。对应 ADR 0016。

## 4. 原生树语义

Category Home 由纯 `CategoryHomeLocator` 根据平台根身份解析：

- Chromium 使用 `bookmarks-bar` role，或验证后的 `0 -> 1`。
- Firefox 使用 `root________ -> toolbar_____`。
- 目标必须是预期平台根的直接 `folder` 子节点。
- role、known id、kind 或 parent 冲突均失败关闭。
- 标题和 sibling order 只能用于诊断，不能建立身份。
- separator 既不是 bookmark，也不是 folder。

解析结果为 `resolved | missing | ambiguous | malformed | unsupported-platform`。未 resolved 时：

- All Bookmarks View 仍投影所有可读书签，并将其视为 unassigned。
- Category Folder 投影为空并显示稳定诊断。
- 依赖 Category Home 的 Plan 返回 `category-home-unavailable` 或 `category-home-invalid`。
- Native Bookmark Adapter 收到零写调用。
- 系统不得创建平台根、选择同名用户文件夹或回退到第一个根子节点。

Sibling Order 只表示同一 parent 下的原生顺序。删除非空 Category Folder 时，Plan 创建或复用 Category Home 中的 Uncategorized Folder，先移动内容，再删除已清空文件夹。All Bookmarks View 不是移动目标。对应 ADR 0003、0006、0025、0031。

## 5. 读取与 Snapshot 数据流

1. Action 打开或聚焦唯一 `floating.html` 窗口，Workspace 连接获授权的 Port 并请求 hydrate。
2. Background 等待活动写 operation 结束，读取一次 fresh Native Bookmark Tree。
3. Platform Adapter 保留 node kind/root role，Canonical Tree Module 生成紧凑、不可变的完整 Snapshot。
4. Snapshot 通过 `< 2 MiB` 的有序 frame 传输。Header 包含 snapshot id、协议版本、节点数、总字节数、frame 数和完整性元数据。
5. Workspace 在独立 candidate 中验证 aggregate limits、顺序、重复、节点数、字节数、完整性和 canonical schema。
6. 只有完整合法的 candidate 才一次性替换已安装 Snapshot，并构建 lookup、hierarchy、category、duplicate 和 search indexes。
7. 搜索复用索引，可见列表分页或窗口化，不为每次输入重建整棵投影或完整 DOM。

```mermaid
sequenceDiagram
  participant W as Workspace
  participant P as Background Port
  participant B as Background
  participant N as Native Bookmark API
  W->>P: hydrate / refresh
  P->>B: authorized read
  B->>N: getTree()
  N-->>B: fresh native tree
  B->>B: canonical projection + transfer frames
  B-->>P: header + ordered frames
  P-->>W: candidate snapshot
  W->>W: validate all frames and aggregate limits
  W->>W: atomic install + build indexes
```

bookmark events 只是 best-effort invalidation hints。Workspace 用一个同步 lane 串行 hydrate、refresh 和 execute；busy 期间的事件合并为一个 pending follow-up refresh，用户写优先于低优先级刷新。

缺块、乱序、重复、断连、完整性失败或 aggregate ceiling 超限时，candidate 被丢弃；已有 Snapshot 仅供只读显示并标记 uncertain，写入禁用。初次 hydrate 失败时没有已安装 Snapshot。不得截断、分页安装或用事件 patch 补齐。对应 ADR 0008、0011、0038。

## 6. 写入与 Recovery 数据流

每个 Write-through Operation 的固定顺序如下：

1. Runtime Decoder 完成调用者、协议、operation schema、request id 和容量校验。
2. Operation 进入完整 FIFO single-writer queue。
3. Executor 读取一棵 fresh Native Bookmark Tree。
4. Canonical Tree Module 从同一棵树生成纯 Plan。
5. Background 持久化并回读验证完整 Recovery Record：pre-operation facts、ordered Plan、全部 step=`pending`、record=`active/protected`。
6. 每个 effect 调用前 checkpoint 为 `attempting`。
7. Native Bookmark Adapter 恰好调用一次浏览器 API。
8. 返回后 checkpoint 为 `succeeded` 或 `failed`，记录稳定码、新 native id 和必要恢复事实。
9. post-call checkpoint 成功后才能开始下一项。
10. 最终状态已知时，再读取或保留一棵 known-fresh tree，生成 `completed | partial | rejected` Outcome 及其 Snapshot transfer。
11. Workspace 安装该完整 Snapshot 后才通知订阅者并 settle 调用者。
12. `indeterminate` 没有 authoritative Snapshot transfer；RuntimePortFailure 也没有可靠 Outcome/Snapshot。两者均禁写并要求完整 refresh 后再做依赖当前状态的决定。

```mermaid
sequenceDiagram
  participant W as Workspace
  participant D as Dispatcher / Queue
  participant C as Canonical Tree
  participant R as Recovery Repository
  participant N as Native Bookmark API
  W->>D: execute(intent)
  D->>N: getTree()
  N-->>D: fresh tree
  D->>C: plan(fresh tree, intent)
  C-->>D: pure ordered Plan
  D->>R: persist active/protected record
  loop Each effect
    D->>R: checkpoint attempting
    D->>N: invoke exactly once
    N-->>D: success or failure
    D->>R: checkpoint result
  end
  alt Final state is known
    D->>N: getTree()
    N-->>D: final fresh tree
    D-->>W: completed/partial/rejected + Snapshot transfer
    W->>W: atomic install, then settle
  else Native effect is uncertain
    D-->>W: indeterminate, no authoritative Snapshot
    W->>W: disable writes; require full refresh
  end
```

Outcome 语义：

- `completed`：所有适用 effect 均已知完成。
- `partial`：结果已知，但只有部分 effect 完成；每个输入恰有一个有序 item result。
- `rejected`：Plan 或写前保护失败，且原生影响为零。
- `indeterminate`：原生影响可能发生，但最终状态或 checkpoint 无法确认。
- `RuntimePortFailure`：可靠 Outcome 或 Snapshot 未到达，不等价于 `rejected`。

首次原生调用前持久化失败返回 `rejected: backup-unavailable`。已有原生影响后 checkpoint 失败立即停止并返回 `indeterminate`。Background 重启绝不继续 unfinished Plan；任何 `attempting` step 都按 uncertain 处理，即使 fresh tree 看似符合意图。对应 ADR 0007、0009、0028、0036。

## 7. Runtime 与容量契约

只接受同一扩展顶层 `floating.html` 的命名 long-lived connection。Handshake 包含 channel、protocol major、client build、Browser Family 和 session。每个请求必须包含 session 内唯一 request id、已知 operation 和严格 input。

以下情况在 domain dispatch 前拒绝：不支持的 major、无版本消息、未知 operation、重复 request id、额外字段、类型错误、重复 item identity、控制字符或越界值。写入断连后 request id 不得用于 replay。

| 边界 | 上限 |
|---|---:|
| Import Source | `5 MiB` |
| Classification / Import Preview 及 Apply | `1,000` 个有序项 |
| 序列化 write command | `2 MiB` |
| Snapshot transfer frame | `< 2 MiB` |
| Provider batch | `25` 项、`64 KiB` |
| Provider 单请求超时 | `25s` |
| Preview generation 总 deadline | `120s` |
| native id | `256` 字符 |
| title | `512` 字符 |
| URL | `8 KiB` |
| ancestor path | `32` 段，每段 `128` 字符，总计 `2 KiB` |

超限返回 `limit-exceeded` 或 `snapshot-limit-exceeded`，不截断、不隐式拆分、不发 Provider 请求、不执行原生写入。完整 Snapshot 的 aggregate node/byte ceiling 必须在发布前由 Chrome/Firefox 大样本测量固定。对应 ADR 0010、0021、0024、0038。

## 8. Preview 生命周期

### 8.1 Classification Preview

- 只引用已有 native bookmark id。
- Generation 捕获有序、去重集合及 Classification Basis：identity、title、normalized URL、native ancestor path。
- 每项先产生完整确定性的本地规则 Proposal；Provider 只能用严格合法结果覆盖。
- Destination 只能是 existing Category Folder native id 或 logical Uncategorized role。
- 普通目标删除后无效，不能按标题重绑；稳定 id 的重命名只更新显示。
- Snapshot reconciliation 将 Basis 改变标为 stale，书签消失标为 unavailable，目标消失标为 invalid，已满足 assignment 标为 unchanged。
- Apply 只提交 applicable items，但报告仍为每个 Preview item 保留一个有序结果。
- indeterminate item 变为 outcome-unknown，不能从同一 Preview 再次 Apply。

Migration Preview 是一次性特化，来源仅是 legacy overrides。Applied、dismissed、empty 或 conclusively invalid 后写 marker、删除 legacy key，旧 overrides 永久退出正常 Category Assignment。

对应 ADR 0002、0004、0013-0015。

### 8.2 Import Preview

- 首版只接受 Netscape Bookmark HTML 和严格逐行 URL 文本。
- HTML 结构化解析并保留 source index、title、HTTP(S) URL、ancestor path 和顺序。
- 文本每个非空行只能是 `URL` 或 `title<TAB>URL`。
- 看似 HTML 但结构非法时不得回退为文本抓链。
- Import Candidate 使用 preview-session-local opaque id；Canonical Bookmark URL 只用于重复检测。
- Canonical URL 移除 fragment，但保留 scheme、host 区分、path case、query 内容和顺序；不删除 tracking 参数、不合并 `www`、不跟随 redirect。
- `duplicate-in-source` 与 `duplicate-existing` 保持可见并排除首版写入；没有 force-create。
- 每个 Preview item 恰有一个有序结果：`created | duplicate-in-source | duplicate-existing | excluded | rejected | failed`；不再返回并行的 created、duplicate、failed id 数组。
- source folder path 只作为分类上下文，不重建任意层级。
- Apply 是一个排队 operation，只在 apply 前后各读取一次原生树，并在顺序写入期间更新内存索引。
- 新出现的 duplicate 变为不可写；消失的旧 duplicate 仍保持 excluded，直到用户显式确认。
- indeterminate item 不能从原 Preview 重试，必须刷新并生成新 Preview。

Classification 与 Import 只共享窄 value types，不共享 `BasePreview<T>` 或通用 Apply interface。对应 ADR 0012、0017-0021。

### 8.3 Duplicate Review

hydrate、refresh 和 import cleanup 绝不自动删除重复项。Potential Duplicate Group 只是共享 Canonical URL 的只读事实。Duplicate Review：

- 建议保留最早 `dateAdded` 项，缺失或相同则按 Native Bookmark Tree 顺序。
- 用户可改变 keeper 或排除整组，每组至少保留一项。
- Apply 前按 id、title、Canonical URL、parent 和 sibling basis 重校验。
- UI 显示删除项位置和总数并要求显式确认。
- 删除使用完整 Recovery Record；partial/indeterminate 不继续或重试。

对应 ADR 0029。

## 9. Storage、迁移与故障隔离

Background Storage Coordinator 在依赖命令前完成初始化屏障：

| 后端 | Repository / 数据 | 生命周期 |
|---|---|---|
| `storage.local` | Preferences、Provider Configuration、Category Metadata、Migration Ledger | 长期、各自独立 schema |
| `storage.session` | Originating Page Context | 短期、失效即清除 |
| extension-origin IndexedDB | Recovery Repository | 长期、独立 DB 结构和 payload 版本 |

每个 `storage.local` aggregate 使用独立 `{schemaVersion, revision, payload}`。Repository read 严格区分 `missing | available | corrupt | incompatible | unavailable`，只有 `missing` 自动采用首次安装默认值。UI 只通过 Port 获取 capability 与 redacted view model。

旧 extension storage 采用 per-key copy-on-write：严格解码旧 key，写入新 Repository，使用 production decoder 回读，记录 terminal disposition，再删除旧 key。崩溃前没有 marker 时可确定性重跑；marker 已存在时，残留旧 key 只能重试删除。

- `tabfolio.locale` 进入 Preferences。
- 注入窗口布局记为 `discarded:not-applicable`。
- 旧 category 数据只在 exactly-one native folder binding 时转为窄 metadata。
- `tabfolio.bookmarkCategories` 只生成 Migration Preview。
- 不枚举或迁移网站 `localStorage`，不为此保留 `scripting` 或 host access。
- 合法旧 `aiSettings` 迁为 disabled、`pending-review` 的 Provider Configuration；用户复核和授权前零 Provider 请求。

故障按 Repository 隔离：

| 故障 Repository | 系统响应 |
|---|---|
| Preferences | 使用仅当前 session 的显式显示默认值，不覆盖原值 |
| Category Metadata | 原生事实与手工操作继续；关闭 profile/presentation enrichment |
| Provider Configuration | Provider 禁用；保留本地规则 |
| Migration Ledger | 停止 legacy read/transform/delete/replay |
| Originating Page Context | 清除绑定，禁用 Save，要求重新 Action |
| Recovery Repository | 所有 native effect 以 `backup-unavailable` 在零调用前失败 |

`corrupt` 原值保持不动，只有用户明确确认 Repository-scoped reset 后才删除；future schema 为 `incompatible`，禁止 downgrade migrator 或自动覆盖；`unavailable` 不得冒充 missing。对应 ADR 0032-0036。

## 10. Recovery 与 Restore

Recovery Repository 最多保留 `30` 条、`30` 天、`50 MiB`，只淘汰最旧 settled unpinned records。active、interrupted-with-effects、indeterminate、active Restore Preview 与 user-pinned records 受保护；若受保护记录耗尽额度，后续原生写入被阻断。

- Direct Undo 仅用于已知 `completed`、inverse 精确且 fresh Snapshot 仍匹配 expected after-state 的操作。
- Delete、batch、`partial`、drifted 和 `indeterminate` 使用 Restore Preview。
- Restore item 为 restore、already-restored、conflict、unavailable 或 excluded。
- 恢复本身也是新的 Write-through Operation，并受新的 Recovery Record 保护。
- 重建节点获得新 native id；缺失 parent 不按标题重绑。
- IndexedDB upgrade 只在原子 `versionchange` transaction 中完成；失败保留旧 DB 并阻断写入，禁止删库重建。

Portable Bookmark Backup 是用户显式下载的 Netscape HTML，不承诺 native id、时间戳或精确撤销。对应 ADR 0028、0036。

## 11. 页面保存、安全与 Provider

生产 UI 只运行在 singleton extension-origin popup window。最终必要权限为 `activeTab`、`bookmarks`、`storage`，Provider origin 单独按需授权；不需要宽泛 `tabs`、`scripting`、`<all_urls>` 或页面存储。

Originating Page Context 只由用户在 HTTP(S) 页面点击 Action 建立。Background 将 opaque context id、generation、tab id、normal window id 和 captured URL 存入 `storage.session`，最后一次有效点击获胜。Popup 只发送 context id 和 Category Destination。

以下情况使 context 失效：

- 导航到不同 URL。
- tab close 或 replacement。
- active-tab grant 丢失。
- popup close。
- Background 重启后的重新校验失败。
- 用户从不支持或非 HTTP(S) 页面触发 Action。

普通 tab 切换不会改变 context。Save 入队前，Background 必须重新读取 tab、确认 access 和 exact URL equality，再捕获当前 title/URL。验证并入队后，意图已不可变，之后导航不取消 operation。对应 ADR 0030。

Provider 边界：

- API key 只在 Background Repository 中；UI 只接收 `credentialPresent`。
- Credential command 只有 `unchanged | replace | clear`。
- 密钥绑定 normalized origin；改变 origin 必须替换 key。
- Base URL 必须 HTTPS，仅 `localhost`、`127.0.0.1`、`::1` 允许 HTTP。
- 拒绝 userinfo、query、fragment 和 cross-origin redirect。
- 请求使用 `credentials: "omit"`、`cache: "no-store"`、`referrerPolicy: "no-referrer"`、`redirect: "error"`。
- optional host permission 必须由 extension-origin UI 的显式操作请求精确 Origin。
- Provider projection 使用 request-scoped opaque id，仅发送必要 title、URL origin/pathname、ancestor path 和允许的 Category metadata。
- 不发送 page body、cookie、history、无关树状态或原始 Import Source。
- Provider 失败始终保留完整本地 baseline。

对应 ADR 0013、0022、0023、0030、0034。

## 12. 本地诊断与支持包

生产不自动收集 analytics、telemetry、crash report 或日志。Background 只维护最多 `200` 条、合计最多 `256 KiB` 的 FIFO 内存诊断环，重启即清空。

允许字段仅限 build metadata、Browser Family、协议/schema 版本、capability 状态、稳定错误码、有界计数、粗粒度耗时桶和非内容 queue/transfer 状态。

禁止字段包括 API key、Authorization、Provider Origin、书签标题、URL、path、native id、搜索或导入文本、Originating Page Context、Provider body、raw exception、corrupt payload、精确活动时间、DOM 和截图。

支持包只能由用户显式生成，并在下载前预览最终 JSON；生成和下载完全本地，无安装或用户标识、隐藏附件或网络请求。对应 ADR 0040。

## 13. 跨浏览器构建与发布

共享源码编译为两个独立目标：

| 目标 | 输出 | 最低版本 | Background |
|---|---|---:|---|
| Chromium | `dist/chromium` | Chrome `102` | MV3 module `background.service_worker` |
| Firefox | `dist/firefox` | Firefox `115.0` | MV3 module `background.scripts` |

Manifest 由结构化 base 与 Browser Family overlay 生成。每个 artifact 固定 Browser Family、extension version、protocol major 和 build id，并且只包含一个 production Platform Adapter。发布包分别为 `tabfolio-<version>-chromium.zip` 和 `tabfolio-<version>-firefox.zip`，各自带 checksum。

生产 artifact 只有一条架构路径。Stage 4 开发期可以用 build-time selector 产生彼此独立的内部测试包，但同一 artifact 不含两个 surface，popup cutover 后 selector 与 legacy path 同时删除。

Store phased rollout 只分发已经 smoke 通过的相同 bits。发布故障停止放量并发布更高版本 forward fix；新 schema 已迁移后不支持旧架构降级、reverse dual-write 或旧 reader shadow。对应 ADR 0031、0037、0039。

## 14. 测试与发布门禁

- **Vitest pure contracts**：Canonical facts/plans、Category Home、Import parsing、Canonical URL、Preview lifecycles、Outcome、queue、capacity、storage/recovery 和 Platform Adapter contracts。
- **Deterministic adapter contracts**：可控 clock、id、Provider response、invalidation、delay、disconnect、乱序和持久化故障，不依赖 sleep 或 live services。
- **Playwright UI**：extension-origin Workspace、真实 DOM interaction、responsive popup、visual regression 和 accessibility。
- **Provider integration**：本地 mock HTTP server 和 synthetic bookmark data，CI 不使用真实 API key 或外部 Provider。
- **Packaged browser smoke**：disposable Chrome/Firefox profiles，测试准确 release zip 的 popup open/focus、hydrate、create、move、reorder、小型 import、reconnect、storage 和 optional permission。

门禁顺序：

1. typecheck 与双 build。
2. pure contracts。
3. Background、Workspace 和 Adapter contracts。
4. Provider security contracts。
5. packaged Chrome/Firefox integration。
6. popup visual、accessibility 和 release smoke。

旧 `verify-*.mjs` 只是临时 characterization guard；替代 interface/UI contract 与旧实现删除时同步删除。禁止新增源码或 CSS 字符串形状测试。对应 ADR 0026。

## 15. 七阶段重构路线

1. **Test foundation**：加入 Vitest、Chrome/Firefox fixtures、deterministic in-memory adapters 和聚合门禁，不改变生产行为。
2. **Canonical tree and plans**：加入 semantic node kinds/root roles、CategoryHomeLocator、canonical indexes/projections/pure plans；迁移调用方，并移除 hydrate/import 自动去重写入。
3. **Background execution core**：加入 operation union、ordered outcomes、single-writer queue、canonical dispatcher、sole Native Bookmark Adapter；临时 handler 只翻译和 dispatch，最终删除独立 executor。
4. **Runtime、Workspace 与 popup cutover**：以不可部分发布的阶段交付严格 Port、sole Snapshot Workspace、singleton `floating.html` 和 Action open/focus；随后原子删除 content injection、page storage fallback、tab broadcast、overlay/mini-chip、content build entry、legacy handlers、injected CSS 和 `scripting`。
5. **Provider、AI Search 与 Classification**：加入 Background credential/permission/provider adapters，迁移 AI Search，落地 Classification/Migration Preview；删除 UI fetch、重复 prompt/parser、可读 credential state、旧 AI orchestration 和正常流程 overrides。
6. **Import Preview**：加入 strict parsers、import identity、duplicate reconciliation、独立 lifecycle 和 two-read-tree executor；删除旧 import parsing/state/helpers/apply 和残余 classifier paths。
7. **Consolidation and release**：加入 Duplicate Review，将 export、Category Classification Profile 和 Category Presentation Preference 接到 canonical facts；删除 mock/native branching、compatibility facades、obsolete types/mock data/source-shape verification；双浏览器 packaged smoke 全过后发布。

每个 temporary adapter 必须标注最终 consumer 和删除阶段，并在最后消费者迁移且替代 contracts 通过的同一变更中删除。任何阶段都不得引入第二 Executor、第二 mutable Snapshot、第二 Category registry 或 mirrored writes。对应 ADR 0027。

## 16. 核心故障矩阵

| 故障 | 必须响应 |
|---|---|
| Category Home missing/ambiguous/malformed | All Bookmarks 只读可用；Category projection 为空；依赖写入零调用失败 |
| Runtime caller/protocol/input 非法 | 稳定边界错误码；不 dispatch |
| Snapshot transfer 不完整或超限 | 丢弃 candidate；保留旧 Snapshot 为 uncertain/read-only；禁写 |
| Refresh 失败 | 保留旧 Snapshot 只读；不 polling、不自动写重试 |
| Provider permission/timeout/malformed response | 零未授权请求；保留完整本地 baseline |
| Recovery 首次持久化或 pre-call checkpoint 失败 | `rejected: backup-unavailable`；零原生调用 |
| Native call 后 checkpoint 失败 | 立即停止；`indeterminate`；不继续、重试或补偿 |
| Worker 重启遇到 `attempting` | fresh read 后人工恢复；不续跑、不据观察状态判成功 |
| `partial` | 安装已知 fresh Snapshot；保留失败/未解决项供审查 |
| 写入接受后 Port/transfer 丢失 | 不 replay；新 session reconnect 并完整 refresh |
| Originating Page Context 失效 | 禁用 Save，要求新 Action；不猜 active tab |
| Repository corrupt/future/unavailable/quota | 按 Repository 隔离；不冒充 missing、不自动 reset |
| Browser Family/tree 不匹配 | typed malformed/unsupported-platform；零写；不切换 Adapter |
| 发布事故 | 停止 phased rollout，发布 forward fix；不得恢复第二架构路径 |

这些响应共同定义安全边界：任何“不知道当前树是否完整、原生影响是否发生、目标是否真实、调用者是否可信、恢复证据是否持久”的情况，都不能被简化为普通失败或默认值。系统只保留可验证的只读能力，并要求刷新、复核、修复或显式恢复后再开放写入。

## 17. 明确不做

- TabFolio-hosted bookmark database、云同步或账号系统。
- 必需的原生 `TabFolio` 根文件夹。
- 将 All Bookmarks View 变成原生文件夹或全局排序面。
- 未经确认的批量分类、导入、去重或恢复写入。
- 自动访问 Web Suggestion 进行 live verification。
- 重建任意 Import Source 文件夹层级。
- 根据标题、UA 或树形猜测 Browser Family 或 Category Home。
- UI-side Provider fetch、宽泛 host 权限或凭据回显。
- 自动遥测、远程 feature flag 或 schema downgrade。
- 在本架构文档阶段实施生产代码重构。
