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
  brand chip | search | current/all scope | window actions

header
  current page/native data state | metrics | save current page action

category grid
  2 rows of compact category tiles

workspace
  current category bookmark list | recently closed sidebar

action dock
  import | export | AI organize | settings
```

## Visual Direction

Signature idea: a suspended bookmark console. The user should feel that TabFolio is a browser-native control surface layered above the page, not a website that replaced the page.

Reference traits:

- Quiet Blue theme: soft white surfaces, pale blue-gray borders, and a very light blue wash.
- Shallow shadows and light glass effect; avoid black or high-contrast borders.
- Category tiles use distinct icon colors instead of one dominant palette.
- Bookmarks appear as dense rows with favicon-like badges, title, domain, move action, and reorder controls.

## Palette

- Ink: `#101828`
- Text: `#1D2939`
- Muted: `#667085`
- Panel: `#FFFFFF`
- Wash: `#F3F9FF`
- Border blue: `#8EAECF`
- Primary blue: `#2F80ED`
- Green: `#0F766E`
- Amber: `#C99021`
- Red: `#D9534F`
- Purple: `#7C3AED`

Use blue for focus and primary actions only. Category icons should distribute color across blue, green, amber, red, purple, and graphite.

## Theme Lock

The preferred visual baseline is the light Quiet Blue version shown in the current product screenshots: white cards, pale blue-gray outlines, soft blue focus states, and compact dense rows. Do not reintroduce dark/black outlines, heavy table borders, or decorative chrome. Button and form controls must reset native browser appearance inside the floating root so host pages cannot leak their styles into TabFolio.

## Typography

- Interface/body: system sans (`Inter`, `Segoe UI`, `Arial`, sans-serif)
- URL/domain labels: system monospace (`SFMono-Regular`, `Consolas`, monospace)
- Headings: same system family, heavier weight, compact scale

Do not use viewport-scaled font sizes or negative letter spacing.

## Interaction Rules

- Search is always visible.
- Category tiles act as filters and show counts.
- Bookmark rows support selection, opening, moving to a category, and drag reordering.
- Destructive and bulk actions must be previewed or undoable.
- Category and bookmark sorting use drag handles; moving to another category uses a select control.
- The panel must isolate itself from host page CSS as much as possible.
- Text must truncate cleanly inside rows and buttons.
- The list area scrolls internally; the floating window itself should not clip action controls.
- Respect `prefers-reduced-motion`.

## Implementation Notes

The floating experience is intentionally vanilla TypeScript. It must remain a single injectable file because `chrome.scripting.executeScript` injects `assets/content.js` directly into arbitrary pages.
