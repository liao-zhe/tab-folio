import { readFileSync } from "node:fs";

const content = readFileSync(new URL("../src/floating/content.ts", import.meta.url), "utf8");
const css = readFileSync(new URL("../public/assets/content.css", import.meta.url), "utf8");

const count = (source, pattern) => (source.match(pattern) || []).length;

const checks = [
  {
    name: "dedupe is automatic, not a visible action",
    pass: !content.includes('data-tabfolio-action="dedupe"') && !content.includes('case "dedupe"')
  },
  {
    name: "current/all scope toggle is removed from the floating header",
    pass: !content.includes("ScopeMode") && !content.includes("scopeButton(") && !content.includes("data-tabfolio-scope") && !content.includes("tabfolio-scope")
  },
  {
    name: "unreliable recently closed mock UI is not rendered",
    pass: !content.includes("RecentClosedItem") && !content.includes('id: "recent"') && !content.includes("mockRecentClosed") && !content.includes("function recentList") && !content.includes("function recentRow") && !content.includes('class="tabfolio-recent-panel"')
  },
  {
    name: "bookmark row sorting uses pointer interaction instead of HTML5 drag data",
    pass: !content.includes('event.dataTransfer.setData("text/plain", bookmarkId)') && content.includes("clearBookmarkDropTargets(host)")
  },
  {
    name: "native/import hydration performs silent automatic dedupe",
    pass: count(content, /dedupeBookmarks\(state, \{ reportWhenClean: false \}\)/g) >= 2
  },
  {
    name: "settings category editor relies on the panel scroll only",
    pass: css.includes(".tabfolio-custom-category-list") && css.includes("max-height: none;") && css.includes("overflow: visible;") && !css.includes("max-height: clamp(260px, 42vh, 460px);")
  },
  {
    name: "main workspace no longer reserves a recently-closed column",
    pass: css.includes("grid-template-columns: minmax(0, 1fr);") && !content.includes("recentList(")
  },
  {
    name: "legacy category overrides become a migration preview in native mode",
    pass: content.includes("createMigrationPreviewFromOverrides(state, legacyOverrides)") && content.includes('state.source === "native"') && content.includes("state.categoryOverrides = {}")
  },
  {
    name: "migration apply writes through native classification command and then clears legacy overrides",
    pass: content.includes('data-tabfolio-action="migration-apply"') && content.includes('type: "tabfolio:apply-classification-preview"') && content.includes("已忽略旧分类记录")
  },
  {
    name: "bookmark checkboxes drive bulk move and delete actions",
    pass: content.includes('name="tabfolio-bookmark-select"') && content.includes('data-tabfolio-action="bulk-move"') && content.includes('data-tabfolio-action="bulk-delete"') && content.includes("bulkMoveSelectedBookmarks(state)") && content.includes("bulkDeleteSelectedBookmarks(state)")
  },
  {
    name: "bulk action toolbar is styled and highlights selected rows",
    pass: css.includes(".tabfolio-bulk-actions") && css.includes('.tabfolio-bookmark-row[data-selected="true"]')
  },
  {
    name: "bulk action toolbar owns its own list panel grid row",
    pass: css.includes("grid-template-rows: auto auto minmax(0, 1fr);") && css.includes("grid-row: 2;") && css.includes(".tabfolio-bookmark-list {\n  grid-row: 3;")
  },
  {
    name: "write-through operations keep an exportable pre-operation backup",
    pass: content.includes("type BackupSnapshot") && content.includes("function createBackupSnapshot") && content.includes('data-tabfolio-action="export-backup"') && content.includes("exportLastBackup(state)") && count(content, /createBackupSnapshot\(state,/g) >= 8
  },
  {
    name: "export panel exposes backup snapshot status",
    pass: content.includes("function backupSnapshotPanel") && css.includes(".tabfolio-backup-snapshot")
  },
  {
    name: "topbar no longer reserves the current/all toggle column",
    pass: css.includes("grid-template-columns: 142px minmax(210px, 1fr) auto;")
  }
];

const failed = checks.filter((check) => !check.pass);
for (const check of checks) {
  console.log(`${check.pass ? "PASS" : "FAIL"} ${check.name}`);
}

if (failed.length > 0) {
  process.exitCode = 1;
}