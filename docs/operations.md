# Operations and maintenance

## Normal operation

Use the app for resources, scripts, and production state. Use the separate authorized ChatGPT/Dreamina session for generation. Keep the web app open for foreground updates: it polls authenticated run/notification endpoints about every 15 seconds and refreshes on browser focus/visibility. Closing the browser stops that observation; the database remains the source of truth when reopened.

`/api/health` reports application/configuration shape only. It does not probe database migrations, Google consent, ChatGPT access, or Dreamina generation. Use the credentialed acceptance sequence to verify those dependencies.

## Backup and restore

Export workspace JSON before broad edits or schema changes. It contains creative metadata, not original media files, run history, OAuth tokens, or a full database backup. Retain original character models, voices, outro, clips, and final exports separately. Use Supabase database backups/export procedures appropriate to your plan and keep storage originals backed up independently.

Validate an import before replacing the current workspace. When restoring between projects, private storage paths may reference missing files or a different owner's path; re-upload/relink assets rather than assuming metadata moved the binaries. Never put service keys into a backup archive shared with collaborators.

## Common failures

| Symptom                                | Check / recovery                                                                                                                                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| App shows setup/demo                   | Review `.env.local`/Vercel settings, restart/redeploy after public environment changes, run `env:check`                                                                                                |
| Google sign-in denied                  | Verify the exact owner email, email verification, Google test user, Supabase provider and callback allowlists                                                                                          |
| Workspace unavailable                  | Confirm all migrations, including the additive Videlity migration, were applied to the same project as the configured URL/key; inspect redacted provider logs                                                                                     |
| Save conflict                          | Keep the unsaved draft, inspect the newer cloud revision, then intentionally reconcile and save; do not blindly retry stale data                                                                       |
| File upload/download fails             | Check bucket, MIME/size, owner path, resource reference, and expired signed link; regenerate a link after authorization                                                                                |
| File remains after resource deletion   | Retry safe cleanup only after confirming the object is unreferenced; preserve the cleanup error for diagnosis                                                                                          |
| Companion consent fails                | Verify OAuth server/DCR, issuer discovery, asymmetric signing, consent path, exact resource audience and Auth Hook                                                                                     |
| Wrong-audience token                   | Correct the configured MCP origin/audience and re-authorize; do not disable audience validation                                                                                                        |
| Run is queued indefinitely             | Confirm the external ChatGPT session actually read/executed it; no server-side Dreamina worker starts automatically                                                                                    |
| Cancelled run still renders externally | Cancel/check the provider job separately; Videlity cancellation only blocks further accepted app updates                                                                                             |
| Result link expires                    | For an archived resource, reopen its durable resource ID to renew the private link. For an external provider URL, recover/download the original if possible; metadata cannot recreate unarchived bytes |

## Pending and orphaned upload cleanup

Companion upload preparation creates a `production_uploads` record and a signed direct-upload capability. Finalization attaches only a real object whose stored byte size and MIME match that record. The ledger is server-only; use the Supabase SQL editor to inspect it as an administrator, without copying signed URLs into reports.

```sql
select id, run_id, storage_path, expires_at, discarded_at
from public.production_uploads
where finalized_at is null
  and expires_at < now()
order by expires_at;
```

Review these entries against the current workspace resource paths. Use the Storage dashboard or supported Storage API to remove an object only after verifying it is unreferenced and its upload capability has expired. Do not delete rows directly from `storage.objects` as a substitute for deleting actual stored bytes.

`discard_result_upload` tombstones an unfinalized entry before attempting cleanup. It cannot delete a finalized archive. A cleanup failure is retryable with the same upload ID. Already issued signed upload capabilities remain usable for their documented two-hour lifetime even after discard; a late upload can recreate an orphan, so inspect again after `expires_at`. Expired/discarded entries cannot be finalized. Retaining the ledger helps explain retries and cleanup decisions.

No automatic cleanup schedule, background renderer, or provider watcher is configured. Review storage usage and pending uploads as part of maintenance; create a separately reviewed automation if that operational need develops.

## Maintenance cycle

Dependabot proposes npm and GitHub Actions updates weekly. Review release notes and run the required checks before merging, especially for Next.js, HeroUI, Supabase, MCP, and OAuth changes. The lockfile is authoritative. Keep preview secrets separate, remove unused OAuth grants, and review storage usage/orphans.

For each defect: capture a minimal reproduction and version, assign the relevant builder, add a regression check that would catch it, review the fix independently, update docs if behavior changed, and run integrated verification. Record any new migration or environment change explicitly.

## Retiring or moving the app

Export workspace metadata and back up original files. Revoke companion grants, remove the custom ChatGPT connection, rotate/revoke server keys, and disconnect the Vercel Git integration as appropriate. If the origin changes, update Vercel environment values, Supabase redirects/Site URL, the MCP audience configuration, and the companion endpoint, then re-authorize and repeat acceptance.
