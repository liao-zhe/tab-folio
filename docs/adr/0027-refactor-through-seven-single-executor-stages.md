# Refactor through seven single-executor stages

TabFolio will replace the current architecture in seven dependency-ordered stages. A legacy call shape may exist temporarily, but it must translate into the one canonical dispatcher and single-writer queue; no stage may introduce a second native executor, a second mutable Native Bookmark Snapshot, a second category registry, or mirrored writes.

## Stages

1. **Test foundation**: add Vitest, shared Chrome and Firefox fixtures, deterministic in-memory adapters, and aggregated gates without changing production behavior.
2. **Canonical tree and plans**: add semantic node kinds and root roles, `CategoryHomeLocator`, canonical indexes and projections, and pure plans for native intents. Route current callers through them, remove duplicated title lookup, tree walking, and independent read-model interpretation, and delete every automatic hydrate or import deduplication write while retaining only read-only duplicate indexing.
3. **Background execution core**: add the operation union, ordered outcomes, single-writer queue, canonical dispatcher, and sole Native Bookmark Adapter. Temporary message handlers only translate and dispatch. Remove independent command executors and eventually `nativeBookmarkCommands.ts`; no other module may call native write APIs.
4. **Runtime, Workspace, and popup cutover**: deliver the strict versioned Port, sole Snapshot-owning Workspace, singleton `floating.html` window, and action open/focus path as one non-partially-released stage. Move current visible behavior first, then atomically delete content injection, page storage fallback, tab broadcast, overlay layout and mini-chip code, Vite content entry, legacy runtime handlers, injected CSS path, and the `scripting` permission.
5. **Provider, AI Search, and Classification**: add background credential, permission, and provider adapters; migrate AI Search; install the Classification Preview and Migration Preview lifecycles. Delete UI fetches, duplicate prompts and parsers, readable credential state, old AI orchestration, and normal-flow category overrides.
6. **Import Preview**: add strict source parsers, import identity, duplicate reconciliation, the independent Import Preview lifecycle, and the two-read-tree apply executor. Delete old import parsing, state, URL helpers, apply flow, `importHtml.ts`, and remaining obsolete classifier paths.
7. **Consolidation and release**: add the explicit Duplicate Review, move export, category profiles, and presentation preferences onto canonical facts, then delete mock/native branching, compatibility facades, obsolete shared types and mock data, and replaced source-shape verification. Release only after packaged Chrome and Firefox smoke gates pass.

## Consequences

- Every temporary adapter names its final consumer and deletion stage. It is removed in the same change that migrates that last consumer, after replacement contracts pass.
- The popup and complete injected UI never coexist in a release artifact. Stage 4 may contain intermediate commits, but no build between Port migration and surface cutover is released.
- One-way legacy category migration immediately removes override participation from normal application state and deletes legacy writers. A narrow, read-only `LegacyCategoryOverridesReader` may remain solely to create a Migration Preview.
- Applying, dismissing, or conclusively rejecting legacy migration writes a schema marker and deletes the legacy key. The reader is removed only when TabFolio explicitly stops supporting direct upgrades from every released version that could write that key; elapsed release count alone is not evidence that it is safe to delete.
- A stage deletes old paths only after its new pure, adapter, UI, and required packaged-browser gates pass. New work cannot add behavior to a path already assigned to deletion.
