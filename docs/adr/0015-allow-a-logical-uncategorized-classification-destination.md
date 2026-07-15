# Allow a logical uncategorized classification destination

Classification Proposals may target either an existing Category Folder by native id or the logical Uncategorized Folder role. Uncategorized is the only destination that may lack a native id during preview: the canonical Native Bookmark Tree plan creates or reuses the real folder when the user applies the preview. This preserves a complete, safe local-rule baseline without making preview generation mutate browser state.

## Considered Options

- Require an existing Uncategorized Folder before generation: keeps every destination concrete, but forces a write before the user has reviewed anything.
- Leave unmatched items without a proposal: avoids early writes, but breaks the complete baseline and pushes fallback decisions back into the UI.
- Permit one logical Uncategorized destination: introduces a deliberate union type, but keeps generation pure and destination planning in the canonical module.

## Consequences

- All other Category Folder destinations remain id-based. A missing ordinary target is invalid and is never rebound by title or replaced automatically.
- Applying the logical destination fails closed when Category Home is missing or ambiguous; it never falls back to an arbitrary root child.
- Local rules choose Uncategorized when no category has a positive match and never choose the first available Category Folder as a fallback.
- Provider adapters receive Uncategorized as an allowed opaque destination and may not invent additional destinations.
- Provider confidence is advisory review information rather than a cross-provider routing threshold. Excluding an item is an explicit review decision, not an All Bookmarks or Unassigned destination.
