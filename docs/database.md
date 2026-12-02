# Supabase database and storage

## Apply the migrations

Use a fresh development project first. In Supabase's SQL editor, run these complete files in order:

1. `supabase/migrations/202611070001_initial.sql` — workspace, owner authorization, runs, notifications, private bucket, and OAuth audience hook.
2. `supabase/migrations/202611070002_companion_uploads.sql` — run-bound upload ledger and atomic archival operations.
3. `supabase/migrations/202611140001_videlity_video_formats.sql` — format-neutral completion notifications and 120,000-character production briefs.
4. `supabase/migrations/202611150001_approved_google_accounts.sql` — allows the existing authorization row to contain an explicit comma-separated Google-account allowlist.
5. `supabase/migrations/202611270001_phase2_hardening_and_v2_schema.sql` — Phase 1 hardening + Phase 2 v2 SQL/Zod parity: `asset_deletion_claims` ledger with `claim_asset_deletion`/`release_asset_deletion` atomic helpers, SQL `resourceId` ownership/attach enforcement inside `apply_run_transition`, `is_safe_relative_path`, and v2 constraint checks (`binCategory`, `formatScope`, `syncPolicy`, `roughCut`, `aiScenes`).

Keep all applied migrations in Git. If using Supabase CLI, link the intended project and inspect the pending diff before `supabase db push`; never use a reset command on production data. An existing installation applies only the new migration; historical migrations are not rewritten.

GitHub Actions validates this chain without cloud credentials on every PR and push: `.github/workflows/database-ci.yml` uses the official `supabase/setup-cli@v3` action with CLI `3.1.0`, creates a temporary local CLI configuration, applies every migration to a clean local database, runs `supabase db lint --fail-on error`, and runs the PostgreSQL authorization/concurrency tests. On pushes (or manual `main` dispatches) after local tests succeed, its `deploy` job links the `production` environment's `SUPABASE_PROJECT_REF` and applies pending migrations with `supabase db push --remote --yes`. `.github/workflows/production-migrations.yml` remains available for manual two-stage dry-run/apply checks.

The migrations create the application tables, indexes, authorization helpers, revision/run operations, private storage bucket/policies, custom OAuth audience hook, and companion upload operations. Local unit tests cannot prove that it has been applied to your project.

## Data model

| Entity                                  | Persistent role                                                                                                                                |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `workspaces`                            | One owner document containing schema-versioned channel, characters, resources, episodes, and templates; integer revision for optimistic saves  |
| `production_runs`                       | Immutable brief snapshot, episode reference, status, reported progress/message, real result links, timestamps                                  |
| `notifications`                         | Owner-scoped production outcome messages and read state                                                                                        |
| `production_uploads`                    | Server-only owner/run-bound upload ledger with exact path, expected bytes/MIME, expiration, finalized/discarded state, and durable resource ID |
| `asset_deletion_claims`                 | Server-only per-owner path claim table preventing TOCTOU races between `DELETE /api/assets` and concurrent workspace attaches/saves            |
| `shortforge_auth_config`                | Server/admin-only singleton containing the approved Google email allowlist and exact MCP resource audience                                  |
| `storage.objects` / `shortforge-assets` | Private original resource files under owner-specific paths                                                                                     |

Workspace imports are validated against `src/lib/domain.ts`. Duplicate identifiers, invalid references, malformed timelines, and unsafe URLs are rejected. Deleting an attached resource must remove its character/episode/template references. Import/export covers metadata, not file binaries, account credentials, run history, or OAuth tokens.

The Videlity rebrand intentionally keeps `shortforge_auth_config` and `shortforge-assets`: these are storage identities, not visible product branding. Do not rename them or copy private objects as part of the rebrand. Episodes/templates remain schema version one; missing `format` and scene-prompt arrays receive backward-compatible Shorts defaults at the application validation boundary. No SQL rewrite of existing owner content is needed.

## Authorization

RLS permits a normal browser session from an explicitly approved verified Google account to operate only on that account's own rows. The verified account email must also match the database allowlist, protecting raw API access independently of the web app. Browser policies reject OAuth client tokens (`client_id`) so a companion grant cannot become generic database/storage access. The MCP endpoint verifies the token, audience, and approved account before using privileged, user-scoped helpers. Secret keys must stay server-side.

Before the first cloud login, configure the approved accounts in the SQL editor. The comma-separated value must match `OWNER_EMAIL`. Use `null` for `companion_resource` until the stable HTTPS origin is known:

```sql
insert into public.shortforge_auth_config (id, owner_email, companion_resource)
values (true, 'YOUR-APPROVED-EMAIL[,ANOTHER-APPROVED-EMAIL]', null)
on conflict (id) do update
set owner_email = excluded.owner_email,
    companion_resource = excluded.companion_resource;
```

Replace the approved-email placeholder before execution. Database access fails closed without this row. Each approved account receives its own user-scoped workspace; accounts cannot read one another's data. For the companion, set `companion_resource` to the real HTTPS origin plus `/api/mcp`, use asymmetric ES256 or RS256 signing keys, and enable `public.custom_access_token_hook` in Supabase Auth Hooks. For OAuth client tokens, this adds the exact MCP resource to the audience. The hook/configuration is restricted to the authentication service and server administrators. Normal Google login remains a different path. [Companion setup](companion.md) explains the remaining steps.

## Files and limits

`shortforge-assets` is private and limited to 100 MiB per file. Request an authorized upload target, upload directly to Supabase Storage, then save the resource metadata. This avoids sending large files through a Vercel API request. Download URLs are short-lived and regenerated after owner authorization. Result records can retain a durable `resourceId`; `/api/resources/:id/open` resolves that current resource and issues a fresh private link when opened. Link-only resources remain external. `DELETE /api/assets` claims the unreferenced path in `asset_deletion_claims` before removing the Storage object and releases the claim if storage removal fails, blocking racing attaches while deletion is in flight.

Long-form support does not increase this cloud file limit. Keep larger masters (>100 MiB, up to 50 GiB metadata bound) in the hybrid Local Companion Daemon workspace (`localRelativePath`, optionally generating a <=100 MiB proxy or external HTTPS reference) without setting `storagePath`.

For companion files, preparation records an owner/run-bound path and a retry-safe request ID. Finalization checks the actual Storage object metadata against the expected byte size and MIME type, appends the resource to the latest workspace under a database lock, links it to the episode if present, and increments the revision. Identical retries return the existing resource; a retry never restores a resource the creator deleted. Draft editors with an older revision receive a conflict instead of overwriting the archive. Discarding tombstones an unfinalized upload before cleanup so a racing finalization cannot attach deleted bytes.

An interrupted upload can leave an unreferenced object. Review orphaned objects against workspace resource paths and the upload ledger before removing them. Signed upload capabilities last two hours; discarding a ledger entry does not revoke a capability already issued. There is no automatic orphan-cleanup job. Follow the wait-and-review procedure in [operations](operations.md#pending-and-orphaned-upload-cleanup). A workspace JSON export is not a storage backup; retain original media separately. [Operations](operations.md) covers backup and recovery.
