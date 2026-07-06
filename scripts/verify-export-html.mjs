import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/bookmarks/exportHtml.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2020,
    target: ts.ScriptTarget.ES2020
  }
});
const moduleUrl = `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`;
const { buildCategorizedBookmarksHtml } = await import(moduleUrl);

const html = buildCategorizedBookmarksHtml(
  [
    { id: "github", title: "GitHub", url: "https://github.com/", categoryId: "dev" },
    { id: "react", title: "React", url: "https://react.dev/", categoryId: "dev" },
    { id: "docs", title: "MDN <Docs>", url: "https://developer.mozilla.org/?a=1&b=2", categoryId: "study" }
  ],
  [
    { id: "dev", label: "开发相关" },
    { id: "study", label: "学习资料" }
  ],
  { title: "TabFolio 全部书签", now: 1700000000 }
);

const devStart = html.indexOf(">开发相关</H3>");
const studyStart = html.indexOf(">学习资料</H3>");
assert.ok(devStart > -1, "exports a development folder");
assert.ok(studyStart > -1, "exports a study folder");
assert.ok(devStart < studyStart, "keeps category order");

const devSegment = html.slice(devStart, studyStart);
assert.match(devSegment, /<DL><p>[\s\S]*HREF="https:\/\/github\.com\/"/);
assert.match(devSegment, /HREF="https:\/\/react\.dev\/"/);
assert.doesNotMatch(devSegment, /developer\.mozilla\.org/);
assert.match(html, /MDN &lt;Docs&gt;/);
assert.match(html, /HREF="https:\/\/developer\.mozilla\.org\/\?a=1&amp;b=2"/);
assert.equal((html.match(/<DT><H3/g) ?? []).length, 2, "root contains category folders only");

console.log("export HTML uses categorized browser-import folders");