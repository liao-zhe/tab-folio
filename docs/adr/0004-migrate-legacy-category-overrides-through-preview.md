# Migrate legacy category overrides through an explicit preview

Existing TabFolio installs may have local `categoryOverrides` from the prototype model, but the write-through design makes the native bookmark tree the category source of truth. TabFolio will not silently apply or continue trusting legacy overrides; it will offer a one-time migration preview that can move bookmarks into native category folders, then retire the overrides as category state.

## Considered Options

- Silently move bookmarks based on old overrides: convenient, but unexpectedly rewrites the user's browser bookmark tree.
- Keep old overrides forever: preserves current UI output, but contradicts the native write-through model and causes drift from browser bookmarks.
- Offer a one-time migration preview: requires confirmation, but makes the transition explicit and leaves the native bookmark tree authoritative afterward.
