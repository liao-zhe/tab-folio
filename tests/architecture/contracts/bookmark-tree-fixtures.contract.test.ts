import { describe, expect, it } from "vitest";
import {
  createChromiumBookmarkTreeFixture,
  createFirefoxBookmarkTreeFixture,
  createMalformedRootFixture,
  createMissingCategoryHomeFixture,
  type PlatformBookmarkNode
} from "../fixtures/bookmark-trees";

describe("Representative Native Bookmark Tree fixtures", () => {
  it("keeps fresh Chromium and Firefox platform facts plus unavailable Category Home cases", () => {
    const chromium = createChromiumBookmarkTreeFixture();
    const freshChromium = createChromiumBookmarkTreeFixture();
    const firefox = createFirefoxBookmarkTreeFixture();
    const missing = createMissingCategoryHomeFixture();
    const malformed = createMalformedRootFixture();

    chromium.tree[0].title = "mutated in one test";
    expect(freshChromium.tree[0]).toMatchObject({ id: "0", title: "", rootRole: "root" });
    expect(findNode(freshChromium.tree, "1")?.node).toMatchObject({
      folderType: "bookmarks-bar",
      rootRole: "category-home"
    });
    expect(findNode(freshChromium.tree, freshChromium.readableBookmarkId)?.depth).toBeGreaterThanOrEqual(4);

    expect(firefox.tree[0]).toMatchObject({ id: "root________", rootRole: "root" });
    expect(findNode(firefox.tree, "toolbar_____")?.node).toMatchObject({ rootRole: "category-home" });
    expect(findNode(firefox.tree, "firefox-separator")?.node).toMatchObject({ type: "separator" });
    expect(findNode(firefox.tree, firefox.readableBookmarkId)?.depth).toBeGreaterThanOrEqual(4);

    expect(missing.categoryHomeStatus).toBe("missing");
    expect(missing.categoryHomeId).toBeUndefined();
    expect(findNode(missing.tree, missing.readableBookmarkId)?.node.url).toBe("https://example.com/missing-home");
    expect(malformed.categoryHomeStatus).toBe("malformed");
    expect(malformed.categoryHomeId).toBeUndefined();
    expect(malformed.tree[0]?.children?.[0]?.id).toBe("");
    expect(findNode(malformed.tree, malformed.readableBookmarkId)?.node.url).toBe(
      "https://example.com/malformed-root"
    );
  });
});

function findNode(
  nodes: PlatformBookmarkNode[],
  id: string,
  depth = 0
): { node: PlatformBookmarkNode; depth: number } | undefined {
  for (const node of nodes) {
    if (node.id === id) return { node, depth };
    const child = findNode(node.children ?? [], id, depth + 1);
    if (child) return child;
  }
  return undefined;
}
