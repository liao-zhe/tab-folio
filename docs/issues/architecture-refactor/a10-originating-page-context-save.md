# A10 从显式 Originating Page Context 保存页面

Labels: ready-for-agent, enhancement, architecture-refactor, privacy

## Parent

PRD: [../../prd/tabfolio-architecture-refactor-prd.zh-CN.md](../../prd/tabfolio-architecture-refactor-prd.zh-CN.md)

## User stories

- US-020-US-030

## Decisions

- [ADR 0022](../../adr/0022-run-the-floating-workspace-in-an-extension-origin-window.md)
- [ADR 0024](../../adr/0024-authorize-and-decode-every-runtime-operation.md)
- [ADR 0030](../../adr/0030-bind-page-saving-to-an-explicit-originating-context.md)
- [ADR 0032](../../adr/0032-let-background-own-versioned-storage-repositories.md)
- [ADR 0035](../../adr/0035-isolate-storage-failures-by-repository.md)

## What to build

Add page saving to the internal extension-origin tracer through an explicit, short-lived Originating Page Context. An Action click captures one supported page in Background-owned session storage, opens or focuses the singleton tracer, and exposes only an opaque context and Category Destination to Save. Background must revalidate the exact source before accepting one immutable queued save intent.

## Acceptance criteria

- [ ] An explicit Action click on an accessible HTTP(S) page creates a new opaque context id and generation with tab id, normal-window id, and captured URL in short-lived session storage; the last valid click wins.
- [ ] Action clicks open or focus one tracer window, and a click from another normal browser window rebinds that same Workspace rather than creating a competing writable instance.
- [ ] The Workspace identifies the captured page title and domain, while ordinary tab activation changes neither the context nor the displayed Save target.
- [ ] Navigation to a different URL, tab close or replacement, active-tab access loss, popup close, and failed restart validation invalidate the context and disable Save.
- [ ] An Action click from an unsupported or non-HTTP(S) page clears the previous context while still opening bookmark management in a read-only-save state.
- [ ] Save sends only the opaque context id and Category Destination; it never accepts a caller-supplied page title or URL as source facts.
- [ ] Before queue acceptance, Background rereads the tab, verifies access and exact URL equality, captures the current browser title and URL, and rejects every failed check with zero native calls.
- [ ] After validation and queue acceptance, the save intent is immutable; later navigation does not cancel it, and transport loss does not authorize replay or automatic retry.
- [ ] Missing, corrupt, incompatible, or unavailable context storage disables Save and requires a new Action click without falling back to persistent storage, popup focus, or a guessed active tab.
- [ ] Deterministic contracts cover cross-window rebinding, ordinary tab switching, every invalidation cause, worker restart, unsupported pages, exact pre-acceptance checks, and navigation after acceptance.

## Blocked by

- [A08](a08-strict-port-workspace-move-tracer.md)
