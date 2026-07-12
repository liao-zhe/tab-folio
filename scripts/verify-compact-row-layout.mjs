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

function selectorBodies(source, selector) {
  return [...source.matchAll(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([\\s\\S]*?)\\}`, "g"))].map((match) => match[1]);
}

function lastSelectorBody(source, selector) {
  const bodies = selectorBodies(source, selector);
  assert.ok(bodies.length > 0, `Missing selector body: ${selector}`);
  return bodies.at(-1);
}

const compactToken = "@container tabfolio-float (max-width: 520px)";
const compactStart = css.indexOf(compactToken);
assert.notEqual(compactStart, -1, `Missing block: ${compactToken}`);

const compactBlock = blockAfter(compactToken);
const rowBlock = nestedBlock(compactBlock, ".tabfolio-bookmark-row");
const actionBlock = nestedBlock(compactBlock, ".tabfolio-row-actions");
const moveLabelBlock = nestedBlock(compactBlock, ".tabfolio-move-select span");
const orderControlsBlock = blockAfter(".tabfolio-order-controls");

assert.match(rowBlock, /grid-template-areas:\s*"check main"\s*"actions actions";/, "compact bookmark rows must stack actions below the title instead of sharing the title row");
assert.match(rowBlock, /align-items:\s*start;/, "compact rows should align content to the top to avoid vertical overlap");
assert.match(rowBlock, /row-gap:\s*8px;/, "compact rows need an explicit gap between title and controls");

assert.match(actionBlock, /grid-area:\s*actions;/, "actions must occupy the dedicated compact row area");
assert.match(actionBlock, /display:\s*grid;/, "compact actions should use grid columns instead of a squeezing flex row");
assert.match(actionBlock, /grid-template-columns:\s*minmax\(0,\s*1fr\)\s+30px\s+auto;/, "compact actions should reserve delete and order-control columns while the category select shrinks safely");
assert.match(actionBlock, /width:\s*100%;/, "compact actions should use the full row width");
assert.match(moveLabelBlock, /display:\s*none;/, "the decorative move label should hide in compact rows to prevent overlap");
assert.match(orderControlsBlock, /grid-template-columns:\s*repeat\(3,\s*30px\);/, "direction and drag controls must keep three stable icon-button columns");
assert.match(orderControlsBlock, /width:\s*94px;/, "the order-control group must keep a stable compact width");

const laterCss = css.slice(compactStart + compactToken.length);
const finalRowBlock = lastSelectorBody(laterCss, ".tabfolio-bookmark-row");
const finalActionBlock = lastSelectorBody(laterCss, ".tabfolio-row-actions");
const finalMoveLabelBlock = lastSelectorBody(laterCss, ".tabfolio-move-select span");

assert.match(finalRowBlock, /grid-template-areas:\s*"check main"\s*"actions actions";/, "the final compact cascade must keep bookmark title and controls in separate rows");
assert.match(finalActionBlock, /grid-area:\s*actions;/, "the final compact cascade must keep actions in the dedicated row area");
assert.doesNotMatch(finalActionBlock, /grid-column:\s*2\s*;/, "the final compact cascade must not leave actions in grid-column: 2");
assert.match(finalActionBlock, /justify-content:\s*stretch;/, "the final compact cascade should undo earlier flex-start squeezing");
assert.match(finalMoveLabelBlock, /display:\s*none;/, "the final compact cascade should keep the move label hidden");

const fallbackToken = "@container tabfolio-float (max-width: 640px)";
const fallbackStart = css.lastIndexOf(fallbackToken);
assert.ok(fallbackStart > compactStart, "a final 640px container fallback should appear after narrow media rules so resized floating windows cannot fall back to desktop row controls");
const fallbackBlock = blockAfter(fallbackToken);
const fallbackRowBlock = nestedBlock(fallbackBlock, ".tabfolio-bookmark-row");
const fallbackActionBlock = nestedBlock(fallbackBlock, ".tabfolio-row-actions");
const fallbackMoveLabelBlock = nestedBlock(fallbackBlock, ".tabfolio-move-select span");
assert.match(fallbackRowBlock, /grid-template-areas:\s*"check main"\s*"actions actions";/, "the final 640px fallback must stack bookmark controls below the title");
assert.match(fallbackRowBlock, /min-height:\s*92px;/, "the final 640px fallback must reserve vertical space so controls cannot cover the title");
assert.match(fallbackActionBlock, /grid-area:\s*actions;/, "the final 640px fallback must keep actions in the dedicated row");
assert.doesNotMatch(fallbackActionBlock, /grid-column:\s*2\s*;/, "the final 640px fallback must not inherit desktop grid-column placement");
assert.match(fallbackMoveLabelBlock, /display:\s*none;/, "the final 640px fallback should keep the move label hidden");

console.log("compact bookmark rows keep titles and controls separated");
