import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const css = readFileSync(new URL("../public/assets/content.css", import.meta.url), "utf8");
const content = readFileSync(new URL("../src/floating/content.ts", import.meta.url), "utf8");

function cssBlock(selector) {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `Missing CSS block for ${selector}`);

  const bodyStart = css.indexOf("{", start) + 1;
  let depth = 1;
  for (let index = bodyStart; index < css.length; index += 1) {
    const char = css[index];
    if (char === "{") depth += 1;
    if (char === "}") depth -= 1;
    if (depth === 0) return css.slice(bodyStart, index);
  }

  throw new Error(`Unclosed CSS block for ${selector}`);
}

const windowBlock = cssBlock(".tabfolio-window");
assert.match(
  windowBlock,
  /grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\)\s+auto;/,
  "floating window should reserve a single scrollable middle row between the topbar and action dock"
);
assert.doesNotMatch(
  windowBlock,
  /grid-template-rows:\s*auto\s+auto\s+auto\s+minmax\(0,\s*1fr\)/,
  "console, category grid, and workspace must not be separate outer grid rows because they can push lower content out of view"
);

const scrollBlock = cssBlock(".tabfolio-main-scroll");
assert.match(scrollBlock, /min-height:\s*0;/, "main content scroller must be allowed to shrink inside the resized window");
assert.match(scrollBlock, /overflow:\s*auto;/, "main content must scroll when the floating window is small");

assert.ok(content.includes('class="tabfolio-main-scroll"'), "rendered markup must wrap console, categories, and workspace in the scroll region");
assert.ok(
  content.indexOf('class="tabfolio-main-scroll"') < content.indexOf('class="tabfolio-action-dock"'),
  "scroll region should sit above the fixed action dock"
);
assert.match(
  content,
  /class="tabfolio-main-scroll"[\s\S]*<section class="tabfolio-workspace">[\s\S]*<\/section>\s*<\/div>\s*\$\{state\.activeTool === "none" \? "" : toolPanel\(state, filteredActiveItems, allItems\)\}\s*<footer class="tabfolio-action-dock"/,
  "workspace should close the main scroll region before tool panels and the fixed action dock"
);

console.log("floating layout keeps bottom content reachable when resized");