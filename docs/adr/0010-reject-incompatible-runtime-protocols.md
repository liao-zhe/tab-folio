# Reject incompatible runtime protocols

TabFolio's production runtime adapter will use an internal versioned wire envelope containing a channel, protocol major, client build, request id, operation, and input. A build difference is compatible when the protocol major matches, but an unsupported major, unversioned legacy message, malformed envelope, or unknown operation is rejected before domain dispatch. TabFolio will not translate stale write payloads because an apparently helpful conversion could apply a different bookmark intent than the old client presented.

## Considered Options

- Keep every legacy message handler: minimizes reload prompts, but creates a permanent second contract and lets old write semantics bypass current validation.
- Permit incompatible reads while rejecting writes: sounds safer, but still requires the background to preserve response shapes that an old caller can understand.
- Reject the entire incompatible protocol and require explicit recovery: makes an extension update visible to the user, but keeps one authoritative contract and fails closed before any native bookmark write.

## Consequences

- Compatible evolution within a major is additive. Required-field, outcome-shape, ordering, or error-invariant changes require a new operation or protocol major; operation names and existing field meanings are never reused.
- `protocol-incompatible` and `extension-context-invalidated` block Workspace operations and instruct the user to reload the page and reopen TabFolio. The adapter does not retry a write or reload the host page automatically.
- Legacy runtime entry points may coexist only inside a staged refactor and are deleted as their callers migrate; no unversioned execution path remains in the released replacement.
- The injected floating controller exposes its build id, protocol major, toggle, and dispose behavior. Reinjection toggles a matching build and replaces a different build instead of reviving a stale floating instance.
- Contract tests cover malformed envelopes, unsupported majors, unknown operations, old-content/new-background behavior, build-mismatched reinjection, and Chrome/Firefox context invalidation.
