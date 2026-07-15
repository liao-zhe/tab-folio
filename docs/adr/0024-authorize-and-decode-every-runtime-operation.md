# Authorize and decode every runtime operation

TabFolio will treat the runtime boundary as untrusted input even though its production caller is an extension document. A named long-lived runtime connection is accepted only from the same extension's top-level `floating.html`; it must complete the versioned protocol handshake from ADR 0010, and every operation must pass an operation-specific runtime decoder before any bookmark read, native write, credential access, or provider request begins.

## Considered Options

- Rely on TypeScript message types: gives editor checking to current callers, but performs no validation on stale, malformed, forged, or oversized runtime values.
- Apply scattered checks inside command handlers: can catch local mistakes, but permits partial work before a later field fails and makes operations disagree about limits and errors.
- Authorize the connection and decode strict envelopes at one dispatcher: adds explicit schemas while giving all background capabilities one fail-closed entry point.

## Consequences

- The connection handshake identifies the channel, protocol major, client build, and session. Calls from content bootstrap code, non-top-level or unknown extension documents, other extensions, and external connections are rejected without domain dispatch.
- Every request has a session-unique request id, known operation name, and strict input object. Repeated request ids, missing or additional fields, incorrect types, duplicate item identities, control characters, and unknown operations are rejected rather than normalized into a different intent.
- The decoder enforces at most 1,000 ordered items and a 2 MiB serialized command. Native ids are limited to 256 characters, titles to 512 characters, URLs to 8 KiB, and ancestor paths to 32 segments, 128 characters per segment, and 2 KiB total.
- Operations that create or open imported or provider-originated URLs accept only absolute HTTP(S) URLs without credentials or control characters. Operations that move an existing bookmark carry its native id rather than a caller-supplied URL.
- Read, write, provider, and configuration operations have separate schemas. Only an explicit credential `replace` operation may carry a new provider key, and that key is consumed by the background credential interface rather than returned or logged.
- Expected boundary failures use stable codes such as `forbidden-caller`, `invalid-envelope`, `invalid-input`, and `limit-exceeded`. Raw input and implementation exceptions remain private diagnostics.
- A connection loss after write acceptance cannot be repaired through request-id replay. The Workspace treats the result as indeterminate, reconnects through a new session, and refreshes its Native Bookmark Snapshot before enabling writes.
