import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

describe("Production Native Bookmark Adapter seam", () => {
  it("confines every browser bookmarks API call to one production adapter", () => {
    const root = join(process.cwd(), "src");
    const callers = typescriptFiles(root)
      .filter((file) => /\b(?:chrome|browser|browserApi)\.bookmarks\b/.test(readFileSync(file, "utf8")))
      .map((file) => relative(process.cwd(), file).replace(/\\/g, "/"));

    expect(callers).toEqual(["src/background/chromiumNativeBookmarkAdapter.ts"]);
  });

  it("keeps the service worker as a message translator into one Dispatcher", () => {
    const source = readFileSync(
      join(process.cwd(), "src", "background", "service-worker.ts"),
      "utf8"
    );

    expect(source).toContain("createBookmarkOperationDispatcher");
    expect(source).toContain("bookmarkOperationDispatcher.readSnapshot()");
    expect(source).not.toMatch(
      /\b(?:executeNativeTreeMutation|saveBookmarkToCategory|applyClassificationPreview|applyImportPreview|removeBookmarks)\s*\(/
    );
    expect(source).not.toMatch(/\bnativeBookmarkApi\.(?:getTree|create|update|move|remove)\s*\(/);
  });
});

function typescriptFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return typescriptFiles(path);
    return entry.isFile() && entry.name.endsWith(".ts") ? [path] : [];
  });
}
