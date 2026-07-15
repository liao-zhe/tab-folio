import type { PlatformTreeProjection, SemanticBookmarkNode } from "./categoryHomeLocator";

export type PortableBookmarkBackupOmissionReason =
  | "unsupported-node-kind"
  | "unsupported-url";

export type PortableBookmarkBackupOmission = Readonly<{
  nativeId: string;
  title: string;
  kind: SemanticBookmarkNode["kind"];
  reason: PortableBookmarkBackupOmissionReason;
  url?: string;
  path: readonly string[];
}>;

export type PortableBookmarkBackupLimitation =
  | "native-ids-not-preserved"
  | "exact-timestamps-not-preserved"
  | "exact-placement-semantics-not-preserved"
  | "operation-attribution-not-preserved";

export type PortableBookmarkBackup = Readonly<{
  status: "available";
  label: "Portable Bookmark Backup";
  filename: string;
  mimeType: "text/html;charset=utf-8";
  html: string;
  manualImportNotice: string;
  limitations: readonly PortableBookmarkBackupLimitation[];
  omissions: readonly PortableBookmarkBackupOmission[];
  counts: Readonly<{
    exportedFolders: number;
    exportedBookmarks: number;
    omittedNodes: number;
  }>;
  recovery: Readonly<{
    createsRecoveryRecord: false;
    createsRestorePreview: false;
    exactUndo: false;
    alternateSourceOfTruth: false;
  }>;
}>;

export type PortableBookmarkBackupUnavailable = Readonly<{
  status: "snapshot-unavailable";
  code: "native-read-failed";
  diagnostic: string;
}>;

export type PortableBookmarkBackupResult = PortableBookmarkBackup | PortableBookmarkBackupUnavailable;

export const PORTABLE_BOOKMARK_BACKUP_LIMITATIONS: readonly PortableBookmarkBackupLimitation[] = Object.freeze([
  "native-ids-not-preserved",
  "exact-timestamps-not-preserved",
  "exact-placement-semantics-not-preserved",
  "operation-attribution-not-preserved"
]);

export function buildPortableBookmarkBackup(
  snapshot: PlatformTreeProjection,
  options: Readonly<{ filename?: string }> = {}
): PortableBookmarkBackup {
  const omissions: PortableBookmarkBackupOmission[] = [];
  const counts = { exportedFolders: 0, exportedBookmarks: 0 };
  const lines = [
    "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
    "<!-- TabFolio Portable Bookmark Backup for manual browser import.",
    "     This portable HTML cannot preserve native ids, exact timestamps, exact placement semantics, or operation attribution. -->",
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    "<TITLE>TabFolio Portable Bookmark Backup</TITLE>",
    "<H1>TabFolio Portable Bookmark Backup</H1>",
    "<DL><p>"
  ];

  renderNodes(snapshot.roots, 1, [], lines, omissions, counts, true);
  lines.push("</DL><p>");

  return {
    status: "available",
    label: "Portable Bookmark Backup",
    filename: options.filename ?? "tabfolio-portable-bookmark-backup.html",
    mimeType: "text/html;charset=utf-8",
    html: `${lines.join("\n")}\n`,
    manualImportNotice: "Import this Portable Bookmark Backup manually through your browser bookmark import tool.",
    limitations: PORTABLE_BOOKMARK_BACKUP_LIMITATIONS,
    omissions,
    counts: {
      exportedFolders: counts.exportedFolders,
      exportedBookmarks: counts.exportedBookmarks,
      omittedNodes: omissions.length
    },
    recovery: {
      createsRecoveryRecord: false,
      createsRestorePreview: false,
      exactUndo: false,
      alternateSourceOfTruth: false
    }
  };
}

function renderNodes(
  nodes: readonly SemanticBookmarkNode[],
  depth: number,
  path: readonly string[],
  lines: string[],
  omissions: PortableBookmarkBackupOmission[],
  counts: { exportedFolders: number; exportedBookmarks: number },
  allowSyntheticRoot: boolean
): void {
  for (const node of orderNodes(nodes)) {
    renderNode(node, depth, path, lines, omissions, counts, allowSyntheticRoot);
  }
}

function renderNode(
  node: SemanticBookmarkNode,
  depth: number,
  path: readonly string[],
  lines: string[],
  omissions: PortableBookmarkBackupOmission[],
  counts: { exportedFolders: number; exportedBookmarks: number },
  allowSyntheticRoot: boolean
): void {
  const currentPath = node.title ? [...path, node.title] : path;
  if (node.kind === "folder") {
    const syntheticRoot = allowSyntheticRoot && !node.title.trim();
    if (syntheticRoot) {
      renderNodes(node.children, depth, currentPath, lines, omissions, counts, false);
      return;
    }
    counts.exportedFolders += 1;
    lines.push(`${indent(depth)}<DT><H3>${escapeHtml(node.title || "Bookmarks")}</H3>`);
    lines.push(`${indent(depth)}<DL><p>`);
    renderNodes(node.children, depth + 1, currentPath, lines, omissions, counts, false);
    lines.push(`${indent(depth)}</DL><p>`);
    return;
  }

  if (node.kind !== "bookmark" || node.url === undefined) {
    omissions.push(omissionFor(node, "unsupported-node-kind", currentPath));
    return;
  }

  if (!isPortableBookmarkUrl(node.url)) {
    omissions.push(omissionFor(node, "unsupported-url", currentPath));
    return;
  }

  counts.exportedBookmarks += 1;
  const label = node.title.trim() || labelFromUrl(node.url);
  lines.push(`${indent(depth)}<DT><A HREF="${escapeAttribute(node.url)}">${escapeHtml(label)}</A>`);
}

function omissionFor(
  node: SemanticBookmarkNode,
  reason: PortableBookmarkBackupOmissionReason,
  path: readonly string[]
): PortableBookmarkBackupOmission {
  return {
    nativeId: node.id,
    title: node.title,
    kind: node.kind,
    reason,
    ...(node.url === undefined ? {} : { url: node.url }),
    path
  };
}

function orderNodes(nodes: readonly SemanticBookmarkNode[]): readonly SemanticBookmarkNode[] {
  return [...nodes].sort((left, right) => {
    if (left.index === undefined || right.index === undefined) return 0;
    return left.index - right.index;
  });
}

function isPortableBookmarkUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function labelFromUrl(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./, "") || value;
  } catch {
    return value;
  }
}

function indent(depth: number): string {
  return "    ".repeat(depth);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function escapeAttribute(value: string): string {
  return escapeHtml(value);
}