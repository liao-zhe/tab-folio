import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/bookmarks/dedupe.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2020,
    target: ts.ScriptTarget.ES2020
  }
});
const moduleUrl = `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`;
const { duplicateBookmarkIds, findDuplicateBookmarkGroups } = await import(moduleUrl);

const bookmarks = [
  { id: "a", title: "GitHub", url: "https://github.com" },
  { id: "b", title: "Docs", url: "https://developer.mozilla.org/" },
  { id: "c", title: "GitHub Copy", url: "https://github.com/" },
  { id: "d", title: "GitHub Query", url: "https://github.com/?tab=repositories" },
  { id: "e", title: "Docs Copy", url: "https://developer.mozilla.org/" }
];

const groups = findDuplicateBookmarkGroups(bookmarks);
assert.equal(groups.length, 2);
assert.deepEqual(duplicateBookmarkIds(bookmarks), ["c", "e"]);
assert.equal(groups[0].keep.id, "a");
assert.equal(groups[1].keep.id, "b");

console.log("dedupe keeps first URL occurrence and returns later duplicates");