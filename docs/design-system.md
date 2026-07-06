# TabFolio Design System

This document records the current UI direction for TabFolio.

## Product Type

TabFolio is a dense productivity extension for browser-native bookmark organization. The interface should feel like a compact workbench: scan-friendly, precise, reversible, and calm.

## Primary Shape

The primary experience is a floating console injected into the current browser page after the user clicks the extension button. It is not a full-page app and not a landing page.

Recommended desktop size:

- Width: 760-920px, constrained by viewport.
- Height: fixed within viewport, with internal scrolling lists.
- Position: top-right by default.
- Surface: white translucent command-console panel over the current page.

On narrow screens, the panel stretches to the viewport edges and collapses to one-column content.

## Layout

```text
topbar
  traffic dots | search | current/all window | utility buttons

header
  product name | current page/native data state | save current action

category grid
  2 rows of compact category tiles

workspace
  current category bookmark list | recently closed sidebar

action dock
  import | AI organize | settings
```

## Visual Direction

Signature idea: a suspended bookmark console. The user should feel that TabFolio is a browser-native control surface layered above the page, not a website that replaced the page.

Reference traits:

- Soft white panel with subtle blue border.
- Mac-style traffic dots as a window affordance.
- Shallow shadows and light glass effect.
- Category tiles use distinct icon colors instead of one dominant palette.
- Bookmarks appear as dense rows with favicon-like badges, title, domain, move action, and reorder controls.

## Palette

- Ink: `#101828`
- Text: `#1D2939`
- Muted: `#667085`
- Panel: `#FFFFFF`
- Wash: `#F3F9FF`
- Border blue: `#4F8BB8`
- Primary blue: `#2F80ED`
- Green: `#0F766E`
- Amber: `#C99021`
- Red: `#D9534F`
- Purple: `#7C3AED`

Use blue for focus and primary actions only. Category icons should distribute color across blue, green, amber, red, purple, and graphite.

## Typography

- Interface/body: system sans (`Inter`, `Segoe UI`, `Arial`, sans-serif)
- URL/domain labels: system monospace (`SFMono-Regular`, `Consolas`, monospace)
- Headings: same system family, heavier weight, compact scale

Do not use viewport-scaled font sizes or negative letter spacing.

## Interaction Rules

- Search is always visible.
- Category tiles act as filters and show counts.
- Bookmark rows support selection, opening, moving, and reorder controls.
- Destructive and bulk actions must be previewed or undoable.
- Drag sorting must also have non-drag up/down controls.
- The panel must isolate itself from host page CSS as much as possible.
- Text must truncate cleanly inside rows and buttons.
- The list area scrolls internally; the floating window itself should not clip action controls.
- Respect `prefers-reduced-motion`.

## Implementation Notes

The content script is intentionally vanilla TypeScript instead of React. It must remain a single injectable file because `chrome.scripting.executeScript` injects `assets/content.js` directly into arbitrary pages.

The standalone `manager.html` may use React and remains secondary for settings, debugging, and future extended workflows.