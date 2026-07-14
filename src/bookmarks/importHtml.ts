import type { ImportedBookmark } from "../shared/types";
import { parseImportSource } from "./importPreview";

export function parseBookmarksHtml(html: string): ImportedBookmark[] {
  const parsed = parseImportSource(html);
  if (parsed.status !== "parsed" || parsed.format !== "netscape-bookmark-html") return [];
  return parsed.items.flatMap((item): ImportedBookmark[] => item.status === "accepted"
    ? [{
      id: `import-html:${item.inputIndex}`,
      title: item.title,
      url: item.url,
      originalPath: [...item.sourcePath]
    }]
    : []);
}