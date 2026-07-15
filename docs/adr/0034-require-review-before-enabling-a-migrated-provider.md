# Require review before enabling a migrated provider

TabFolio will preserve a valid legacy `tabfolio.aiSettings` credential only by migrating it inside Background into a disabled Provider Configuration with `pending-review` status. Prior provider enablement is not consent for the new background network boundary: no request may leave the browser until the user reviews the normalized destination and disclosure, then explicitly grants that exact optional host permission.

## Considered Options

- Keep using the legacy object in the popup: preserves behavior, but returns the secret to UI state and bypasses the background-only boundary accepted in ADR 0023.
- Silently enable a migrated provider: is convenient, but turns an extension upgrade into an undisclosed network-permission and data-sharing transition.
- Delete every existing key: minimizes secret retention, but unnecessarily forces valid users to re-enter a credential they already chose to store.
- Preserve valid credentials in a disabled, review-required aggregate: maintains continuity without making any request or widening authority automatically.

## Consequences

- Only Background reads the legacy object. A bounded strict decoder validates field types and lengths, the model, and the provider URL rules from ADR 0023 before any new record is written; the raw object and API key never cross the runtime Port.
- A valid Base URL is normalized into an HTTPS provider origin and endpoint base, except for permitted HTTP loopback hosts. URLs containing user information, query, or fragment, unsupported schemes, missing required fields, and oversized or malformed values are rejected.
- A valid API key is stored in the Background-owned Provider Configuration and bound to the normalized origin. The migrated public view contains origin, endpoint base, model, `credentialPresent: true`, and `pending-review`; it never contains the key.
- Migration always sets provider execution to disabled, regardless of the legacy `enabled` value. The local deterministic baseline remains available while review is pending, denied, or later revoked.
- Review is an explicit extension-origin user action that shows the normalized origin and the accepted field-level disclosure before requesting optional permission for that exact origin. Only a successful grant and explicit enable command make provider requests eligible.
- Denial or revocation returns typed `permission-required` and sends zero provider requests. It does not expose the credential, restore UI-side fetches, request broad host access, or copy the key elsewhere; the user can retry permission, replace the credential, or clear the configuration.
- Model or endpoint-path changes within the same normalized origin may use the `unchanged` credential command. Changing origin requires `replace` with a new credential; TabFolio never sends the migrated key to a different origin.
- Invalid or insecure legacy configuration does not preserve its API key. Background records a non-secret invalid disposition, presents a fresh-configuration state, and removes the legacy object only after the Migration Ledger commit rules in ADR 0033 are satisfied.
- For a valid migration, Background writes and production-decodes the complete new Provider Configuration, records `migrated:pending-review`, and then deletes `tabfolio.aiSettings`. A crash before the ledger conclusion reruns the deterministic migration; a conclusion prevents replay even if legacy-key cleanup must be retried.
- Diagnostics and migration results may include the normalized origin, disposition, and validation code. They never include the API key, Authorization header, legacy object, provider payload, response body, bookmark content, or search text.
