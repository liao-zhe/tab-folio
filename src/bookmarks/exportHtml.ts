export type ExportBookmarkItem = {
  id: string;
  title: string;
  url: string;
  categoryId: string;
};

export type ExportCategory = {
  id: string;
  label: string;
};

export type CategorizedBookmarksHtmlOptions = {
  title?: string;
  now?: number;
};

type ExportGroup = {
  category: ExportCategory;
  bookmarks: ExportBookmarkItem[];
};

export function buildCategorizedBookmarksHtml(
  items: ExportBookmarkItem[],
  categories: ExportCategory[],
  options: CategorizedBookmarksHtmlOptions = {}
) {
  const now = options.now ?? Math.floor(Date.now() / 1000);
  const title = options.title ?? "TabFolio 书签";
  const groups = exportCategoryGroups(items, categories);
  const lines = [
    "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
    "<!-- This is an automatically generated file.",
    "     It can be imported by Chrome, Edge, Firefox and Safari. -->",
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    "<TITLE>Bookmarks</TITLE>",
    `<H1>${escapeHtml(title)}</H1>`,
    "<DL><p>"
  ];

  groups.forEach(({ category, bookmarks }) => {
    lines.push(`    <DT><H3 ADD_DATE="${now}" LAST_MODIFIED="${now}">${escapeHtml(category.label)}</H3>`);
    lines.push("    <DL><p>");
    bookmarks.forEach((item) => {
      const label = item.title || domainLabel(item.url) || "Untitled";
      lines.push(`        <DT><A HREF="${escapeAttribute(item.url)}" ADD_DATE="${now}">${escapeHtml(label)}</A>`);
    });
    lines.push("    </DL><p>");
  });

  lines.push("</DL><p>");
  return `${lines.join("\n")}\n`;
}

function exportCategoryGroups(items: ExportBookmarkItem[], categories: ExportCategory[]): ExportGroup[] {
  const categoryLabels = new Map(categories.map((category) => [category.id, category.label]));
  const orderedGroups = categories.map((category) => ({
    category,
    bookmarks: items.filter((item) => item.categoryId === category.id)
  }));
  const knownCategoryIds = new Set(categories.map((category) => category.id));
  const orphanCategoryIds = [...new Set(items.map((item) => item.categoryId))].filter(
    (categoryId) => !knownCategoryIds.has(categoryId)
  );
  const orphanGroups = orphanCategoryIds.map((categoryId) => ({
    category: { id: categoryId, label: categoryLabels.get(categoryId) ?? fallbackCategoryLabel(categoryId) },
    bookmarks: items.filter((item) => item.categoryId === categoryId)
  }));

  return [...orderedGroups, ...orphanGroups].filter((group) => group.bookmarks.length > 0);
}

function fallbackCategoryLabel(categoryId: string) {
  if (categoryId === "all" || categoryId === "unknown") return "未分类";
  return categoryId || "未分类";
}

function domainLabel(value: string) {
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return value.replace(/^https?:\/\//, "");
  }
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function escapeAttribute(value: string) {
  return escapeHtml(value);
}