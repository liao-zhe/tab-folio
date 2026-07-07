import { readFileSync } from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const source = readFileSync(new URL("../src/floating/content.ts", import.meta.url), "utf8");
assert.match(
  source,
  /bookmarkList\(visibleItems, state\.query, state\.category !== "all", state\.selectedBookmarkIds\)/,
  "All Bookmarks View must not expose the global bookmark sorting handle"
);
const start = source.indexOf("function reorderBookmarkNodes");
const end = source.indexOf("function restoreSearchFocus", start);

if (start < 0 || end < 0) {
  throw new Error("Could not locate reorderBookmarkNodes in content.ts");
}

const functionSource = `${source.slice(start, end)}\nglobalThis.__reorderBookmarkNodes = reorderBookmarkNodes;`;
const transpiled = ts.transpileModule(functionSource, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020
  }
}).outputText;

const context = vm.createContext({ globalThis: {} });
vm.runInContext(transpiled, context);
const reorderBookmarkNodes = context.globalThis.__reorderBookmarkNodes;

function tree(ids) {
  return [
    {
      id: "folder",
      title: "folder",
      children: ids.map((id) => ({ id, title: id, url: `https://example.com/${id}` }))
    }
  ];
}

function childIds(nodes) {
  return nodes[0].children.map((child) => child.id);
}

{
  const nodes = tree(["one", "two", "three"]);
  assert.equal(reorderBookmarkNodes(nodes, "one", "two"), true);
  assert.deepEqual(childIds(nodes), ["two", "one", "three"], "dragging item 1 onto adjacent item 2 should swap immediately");
}

{
  const nodes = tree(["one", "two", "three"]);
  assert.equal(reorderBookmarkNodes(nodes, "two", "one"), true);
  assert.deepEqual(childIds(nodes), ["two", "one", "three"], "dragging item 2 onto adjacent item 1 should swap immediately");
}

{
  const nodes = tree(["one", "two", "three", "four"]);
  assert.equal(reorderBookmarkNodes(nodes, "one", "three"), true);
  assert.deepEqual(childIds(nodes), ["two", "three", "one", "four"], "dragging downward should insert after the hovered target");
}

console.log("bookmark reorder swaps adjacent rows in both directions");