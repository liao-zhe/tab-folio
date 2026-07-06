# TabFolio Design System

This file records the first UI direction for the TabFolio prototype and MVP.

## Product Type

Dense productivity tool for browser-native bookmark organization.

The interface should feel like a practical workbench: scan-friendly, precise, calm, and reversible. It should not feel like a marketing landing page.

## Design Direction

Signature idea: a "bookmark rail" layout. The left side behaves like a native browser bookmark spine, while the center workspace acts like an inspection and sorting bench.

Primary layout:

```text
sidebar        workspace                     inspector
folders        bookmark tree / import flow    AI, duplicate, backup
```

## Palette

- Ink: `#12372A`
- Moss: `#436850`
- Paper: `#F8FAF7`
- Mist: `#E7EEF6`
- Blue action: `#2F80ED`
- Amber warning: `#D97706`
- Red danger: `#C2410C`
- Graphite text: `#18231D`

Use neutral surfaces and restrained green as product identity. Use blue only for primary actions and amber/red for state.

## Typography

- Interface/body: system sans (`Inter`, `Segoe UI`, `Arial`, sans-serif)
- Data/URLs: system monospace (`SFMono-Regular`, `Consolas`, monospace)
- Display accents: small-caps-style labels through weight and casing only; no negative letter spacing

## Interaction Rules

- No icon-only button without `aria-label` and tooltip/title.
- Minimum interactive target is 36px in dense desktop regions and 44px in popup/mobile contexts.
- Destructive actions require confirmation when they affect folders or batches.
- Drag interactions need a visible target and a non-drag fallback action.
- Toasts use `aria-live="polite"` and never steal focus.
- Respect `prefers-reduced-motion`.

## Prototype Notes

The first manager screen is intentionally a prototype workbench. Keep the state visible: current selection, duplicate counts, AI readiness, pending import, and last undoable action should be visible without opening a modal.

## 2026-07-06 Product Shape Correction

The primary TabFolio interface is a floating extension window injected into the current browser page. The standalone manager remains a secondary settings and prototype surface. The floating window should keep a compact 360-420px width, avoid page navigation, and isolate its visual language from host page CSS.
