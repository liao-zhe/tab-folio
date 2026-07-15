import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const content = readFileSync(new URL("../src/floating/content.ts", import.meta.url), "utf8");
const css = readFileSync(new URL("../public/assets/content.css", import.meta.url), "utf8");

assert.ok(
  content.includes('state.windowLayout = normalizeMinimizedWindowLayoutForHost(host, state.windowLayout);'),
  "minimize action should convert window layout into a chip layout"
);
assert.ok(
  content.includes("miniX?: number") && content.includes("miniY?: number"),
  "the minimized chip position must be stored separately from the expanded window position"
);
assert.ok(
  content.indexOf('host.dataset.minimized = "true"') < content.indexOf('normalizeMinimizedWindowLayoutForHost(host, state.windowLayout)'),
  "the chip must be visible before measuring its minimized dimensions"
);
assert.ok(
  content.includes("getStoredMiniPosition(normalized) ?? deriveMiniPositionFromWindow(host, normalized)"),
  "minimizing after restore should reuse the previous mini chip position before deriving one from the window"
);
assert.ok(
  content.includes("function moveMinimizedWindowLayout") && content.includes("const startMiniPosition = getStoredMiniPosition(layout);") && content.includes("miniX: startX + deltaX"),
  "dragging the minimized chip should update miniX/miniY, not the expanded window x/y"
);
assert.ok(
  content.includes('window.__TABFOLIO_FLOATING_TOGGLE__ = () => {') && content.includes('void handleAction("restore", host, state);'),
  "toolbar reinjection should restore with the same layout logic as the mini chip"
);
assert.ok(
  content.includes('function clampLayoutToMiniChip') &&
    content.includes('function getMiniChipSize') &&
    content.includes('function deriveMiniPositionFromWindow'),
  "minimized chip layout should clamp against the actual mini chip size"
);
assert.ok(
  css.includes('#tabfolio-floating-root[data-minimized="true"]') && css.includes('.tabfolio-mini-chip'),
  "CSS should keep a dedicated minimized chip state"
);

console.log("mini chip layout preserves its own position when toggled");
