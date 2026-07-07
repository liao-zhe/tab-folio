import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const css = readFileSync(new URL("../public/assets/content.css", import.meta.url), "utf8");

function blockAfter(token) {
  const start = css.indexOf(token);
  assert.notEqual(start, -1, `Missing block: ${token}`);
  const bodyStart = css.indexOf("{", start) + 1;
  let depth = 1;
  for (let index = bodyStart; index < css.length; index += 1) {
    const char = css[index];
    if (char === "{") depth += 1;
    if (char === "}") depth -= 1;
    if (depth === 0) return css.slice(bodyStart, index);
  }
  throw new Error(`Unclosed block: ${token}`);
}

function nestedBlock(source, selector) {
  const start = source.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `Missing nested block: ${selector}`);
  const bodyStart = source.indexOf("{", start) + 1;
  let depth = 1;
  for (let index = bodyStart; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") depth -= 1;
    if (depth === 0) return source.slice(bodyStart, index);
  }
  throw new Error(`Unclosed nested block: ${selector}`);
}

const compactBlock = blockAfter("@container tabfolio-float (max-width: 520px)");
const rowBlock = nestedBlock(compactBlock, ".tabfolio-bookmark-row");
const actionBlock = nestedBlock(compactBlock, ".tabfolio-row-actions");
const moveLabelBlock = nestedBlock(compactBlock, ".tabfolio-move-select span");

assert.match(rowBlock, /grid-template-areas:\s*"check main"\s*"actions actions";/, "compact bookmark rows must stack actions below the title instead of sharing the title row");
assert.match(rowBlock, /align-items:\s*start;/, "compact rows should align content to the top to avoid vertical overlap");
assert.match(rowBlock, /row-gap:\s*8px;/, "compact rows need an explicit gap between title and controls");

assert.match(actionBlock, /grid-area:\s*actions;/, "actions must occupy the dedicated compact row area");
assert.match(actionBlock, /display:\s*grid;/, "compact actions should use grid columns instead of a squeezing flex row");
assert.match(actionBlock, /grid-template-columns:\s*minmax\(0,\s*1fr\)\s+30px\s+30px;/, "compact actions should reserve fixed delete and drag columns while the category select shrinks safely");
assert.match(actionBlock, /width:\s*100%;/, "compact actions should use the full row width");
assert.match(moveLabelBlock, /display:\s*none;/, "the decorative move label should hide in compact rows to prevent overlap");

console.log("compact bookmark rows keep titles and controls separated");