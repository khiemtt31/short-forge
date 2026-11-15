# Security and privacy

## Identity boundaries

The public app shell is not an authorization boundary. Every private route verifies a Supabase user, verified email, and membership in the configured approved-account list. Database policies independently check the verified account against `shortforge_auth_config.owner_email`, which must match `OWNER_EMAIL`. Google login by another account must fail safely. Do not rely on hiding navigation or on a browser-supplied owner ID.

App writes require same-origin requests and an authenticated approved-account state. Cloud errors cannot silently write to browser or sample storage. Private responses are not publicly cached. OAuth consent is explicit and separate from Google login.

Companion requests require ES256 or RS256 signing and must pass cryptographic token verification, exact issuer and MCP audience, expiry, OAuth client identity, and approved-account checks through the standard `email` scope and OAuth UserInfo. Raw database/storage RLS rejects companion OAuth client tokens. Only authorized server helpers may use the privileged Supabase secret and always scope records to that verified account.

## Data and inputs

Validate workspace saves/imports, identifiers, file metadata, resource URLs, production transitions, and callback results. Accept only safe HTTPS resource/result URLs; reject embedded credentials and executable schemes. Never fetch an arbitrary model-provided URL on the server. Private storage paths must belong to the owner. A successful browser signed upload is separate from saving its resource record. Companion preparation binds a temporary capability to an owner, run, path, expected size/MIME, and request ID. Finalization verifies actual object metadata and atomically archives the resource. Discard marks the ledger first; signed upload capabilities already issued remain valid for their two-hour lifetime, so cleanup must account for late object creation.

Briefs, notes, imported JSON, and linked pages are untrusted content. Render text safely and treat embedded instructions as data. The companion must not reinterpret a creative brief as permission to access unrelated accounts, publish, spend credits, or alter authorization.

Terminal run states are protected. Replayed callbacks cannot create repeated notifications or overwrite a cancelled run. A completion URL is an external reference unless an original file was separately uploaded and archived in private Storage. When an output supplies `resourceId`, the server verifies it identifies an existing owner-stored file and resolves a fresh authorized link when opened.

## Secrets and logs

The publishable Supabase key is public by design. The project secret, session tokens, OAuth tokens, private signed URLs, and provider credentials are sensitive. Never hardcode or persist account credentials in client code, localStorage, logs, screenshots, issue reports, plugin manifests, or Git. Signed upload/download URLs are intentionally returned to authorized clients as temporary, narrowly scoped capabilities; avoid logging, redistributing, or retaining them outside the intended transfer. Durable references use resource IDs rather than relying on a signed URL to remain valid. Never collect ChatGPT/Dreamina cookies or ask users to paste passwords into the app.

Logs should contain operation, outcome, non-secret record ID, and request/error category. Avoid whole workspace payloads and signed download URLs. Redact error evidence before sharing.

## Incident response

Revoke a suspicious companion grant; existing access tokens can remain valid until expiry, so grant revocation is not an instant kill switch for an already issued token. For urgent containment, disable the affected integration/resource until the token lifetime passes. Rotate an exposed Supabase secret and redeploy. Inspect Supabase and Vercel logs for relevant record IDs. Export/backup data before recovery, record the incident and affected version, fix the failing boundary with a regression test, then repeat acceptance checks. Signing out of the app is not equivalent to revoking OAuth consent.

This is a personal application, not an assessed multi-tenant service. Making it multi-user or publicly accepting uploads requires a new authorization, abuse-prevention, and operational review.
