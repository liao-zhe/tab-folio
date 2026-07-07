import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/bookmarks/exportHtml.ts", import.meta.url), "utf8");
const contentSource = readFileSync(new URL("../src/floating/content.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2020,
    target: ts.ScriptTarget.ES2020
  }
});
const moduleUrl = `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`;
const { buildCategorizedBookmarksHtml } = await import(moduleUrl);

const allHtml = buildCategorizedBookmarksHtml(
  [
    { id: "github", title: "GitHub", url: "https://github.com/", categoryId: "dev-folder" },
    { id: "react", title: "React", url: "https://react.dev/", categoryId: "dev-folder" },
    { id: "figma", title: "Figma", url: "https://figma.com/", categoryId: "design-folder" },
    { id: "loose", title: "Loose <Item>", url: "https://loose.example/?a=1&b=2", categoryId: "all" }
  ],
  [
    { id: "dev-folder", label: "Dev" },
    { id: "design-folder", label: "Design" }
  ],
  { title: "TabFolio all", now: 1700000000 }
);

const devStart = allHtml.indexOf(">Dev</H3>");
const designStart = allHtml.indexOf(">Design</H3>");
const fallbackStart = allHtml.indexOf(">\u672a\u5206\u7c7b</H3>");
assert.ok(devStart > -1, "exports a native development folder");
assert.ok(designStart > -1, "exports a native design folder");
assert.ok(fallbackStart > -1, "exports loose native bookmarks under a clear fallback folder");
assert.ok(devStart < designStart && designStart < fallbackStart, "keeps native category order before fallback groups");

const devSegment = allHtml.slice(devStart, designStart);
assert.match(devSegment, /<DL><p>[\s\S]*HREF="https:\/\/github\.com\/"/);
assert.match(devSegment, /HREF="https:\/\/react\.dev\/"/);
assert.doesNotMatch(devSegment, /figma\.com/);
assert.match(allHtml, /Loose &lt;Item&gt;/);
assert.match(allHtml, /HREF="https:\/\/loose\.example\/\?a=1&amp;b=2"/);
assert.equal((allHtml.match(/<DT><H3/g) ?? []).length, 3, "root contains native category folders plus fallback only");

const visibleHtml = buildCategorizedBookmarksHtml(
  [{ id: "react", title: "React", url: "https://react.dev/", categoryId: "dev-folder" }],
  [
    { id: "dev-folder", label: "Dev" },
    { id: "design-folder", label: "Design" }
  ],
  { title: "TabFolio visible", now: 1700000000 }
);
assert.match(visibleHtml, />Dev<\/H3>/, "visible export keeps the native category label");
assert.doesNotMatch(visibleHtml, />Design<\/H3>/, "visible export omits empty native categories");

const exportFunction = contentSource.slice(contentSource.indexOf("function exportBookmarks"), contentSource.indexOf("function downloadTextFile"));
assert.ok(exportFunction.includes("buildNativeCategoryModel(state.bookmarks).categories"), "floating export derives category order from the native read model");
assert.ok(!exportFunction.includes("categoryOverrides"), "floating export does not use legacy local category overrides");

console.log("export HTML uses native categorized browser-import folders");