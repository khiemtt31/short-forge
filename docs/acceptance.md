# Acceptance evidence

Local implementation evidence was refreshed on **2026-11-08**. The integrated source passes the checks below. Hosted account connections and deployment remain phase-one acceptance steps after the owner configures the environment; no external pass is inferred from local source or mocks.

## Automated and local evidence

| Check                                 | Result                    | Evidence / scope                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Environment checker, no configuration | Passed                    | Default command reports missing variable names without values and permits sample/demo use                                                                                                                                                                                                                                           |
| Environment checker, strict cloud     | Passed expected failure   | `node scripts/check-env.mjs --require-cloud` exits 1 with empty configuration                                                                                                                                                                                                                                                       |
| Lint                                  | Passed                    | `npm run lint -- --max-warnings 0`; no errors or warnings.                                                                                                                                                                                                                                                                          |
| Typecheck                             | Passed                    | `npm run typecheck`; Next.js type generation and strict TypeScript; run before build.                                                                                                                                                                                                                                               |
| Unit tests and coverage               | Passed                    | `npm run test:coverage`: 101 tests in 16 files. Selected core coverage: 70.72% statements, 71.01% branches, 71.71% lines. Includes domain, owner/auth, MCP protocol, uploader, stale writes and production-env expansion checks. External provider I/O remains unverified.                                                          |
| PostgreSQL migration/state tests      | Passed locally            | 14 tests execute both actual migrations in PostgreSQL WASM (PGlite), with modeled Supabase Auth/Storage schemas. Covers RLS/owner isolation, CAS, duplicate runs, cancellation/replay, metadata-bound archival and preservation of newer drafts. Not a hosted Supabase migration.                                                   |
| Production build                      | Passed                    | `npm run build`, Next.js 16.4.5; static app/demo and dynamic owner/API/OAuth/MCP routes generated without credentials.                                                                                                                                                                                                              |
| Desktop browser flows                 | Passed                    | 17/17 Playwright tests against the production build (`SHORTFORGE_E2E_PRODUCTION=1 npm run test:e2e`), 14.3 seconds. Episode persistence/search, resources, characters, templates, backups, readiness, cancellation, creator-attached result, notifications and draft guards. Desktop screenshot: `test-results/studio-desktop.png`. |
| Mobile, keyboard, reduced motion      | Passed                    | 390×844 mobile and 1440×1000 desktop screenshots inspected; keyboard tabs, navigation focus trap/Escape restoration, reduced motion and 320px long-title reflow checked. Mobile screenshot: `test-results/studio-mobile.png`.                                                                                                       |
| Independent review                    | Passed within local scope | QA reviewed auth, SQL/RPC, storage, callbacks, archival and data-loss paths. Stale refresh, template draft loss, navigation guards, focus, upload cleanup, old active-run visibility, filename rules and live DB owner enforcement for MCP were corrected. No remaining actionable defect found in reviewed source/tested flows.    |
| GitHub CI                             | Not run in GitHub         | Workflow source is not a hosted run                                                                                                                                                                                                                                                                                                 |

## Credentialed cloud checks

These require the owner's configured Supabase/Google accounts and are **not yet verified**.

1. Apply `202611070001_initial.sql` and `202611070002_companion_uploads.sql` to the intended development project and configure `shortforge_auth_config.owner_email` to match `OWNER_EMAIL`; record project/environment, never secret values.
2. Configure Google and sign in as `OWNER_EMAIL`. Create/edit a real episode, reload, and confirm persistence. Sign out: private APIs reject access.
3. Sign in with a different verified Google account. Confirm all private workspace/file/run routes deny it and no owner data appears.
4. Upload a supported image and video through direct private storage. Open/download after reload. Try another owner's path, an unreferenced path, unsupported MIME, oversized metadata, and unauthenticated download.
5. Edit the same workspace from two tabs. Save tab A then tab B. Confirm B receives a conflict and retains its local edits; no silent overwrite.
6. Export metadata, change a harmless draft, import the export, and verify the intended restore. Invalid JSON/IDs/URLs must leave existing data intact. Confirm originals remain separately backed up.
7. Complete an episode's readiness inputs, queue it, then try queueing it again. Confirm only one active run and an immutable brief snapshot.
8. Cancel a run and submit a late progress/completion update. Confirm it stays cancelled. Retry an identical real completion callback and confirm one result/notification.

## Real ChatGPT / Dreamina checks

These require the final HTTPS origin, native OAuth setup, the owner's ChatGPT account, and Dreamina availability. They are **not yet verified**.

1. Fetch protected-resource metadata publicly. Confirm the exact MCP audience and Supabase issuer. Missing/invalid bearer tokens fail private MCP calls.
2. Add the MCP connection in ChatGPT, complete owner consent, and call `get_profile`. Record the returned account match without storing credentials.
3. Read an episode and a private reference through tools; authorize a draft edit and verify its saved revision in the app. A stale revision must conflict.
4. Ask ChatGPT to execute one queued run with the already-authorized Dreamina workflow. Observe real provider progress and return an actual usable output.
5. Keep ShortForge open and verify status/notification refresh. Foreground polling is approximately 15 seconds, with additional focus/visibility refresh; it is not guaranteed push delivery when the browser is closed.
6. Review returned media. If the result is an external link, upload the original to Resources and confirm private stored-file access after reload.
7. Revoke the companion grant and confirm refresh/reconnection is denied without new consent. Existing access tokens may remain valid until expiry; verify denial after that lifetime too. Confirm app sign-out alone is not documented as grant revocation.

## Public deployment checks

Deployment is **not yet verified**. The owner has not supplied/configured production environment values in this repository.

- Record the real Vercel production URL and deployed commit.
- Open the URL from a signed-out/incognito browser; verify the sign-in/setup boundary and safe demo.
- Complete production owner login and callback, file round-trip, workspace save, and companion consent on the real hostname.
- Confirm production secrets were not attached to untrusted previews or committed to GitHub.
- Confirm the GitHub CI result and Vercel Git deployment correspond to the same reviewed commit.
- Confirm rollback to the previous compatible deployment is available before a later release.

## Release record

| Field                       | Value                                                                                                       |
| --------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Source commit               | Implementation remains uncommitted; no implementation push requested                                        |
| Production URL              | Not deployed; configure accounts and follow the deployment runbook                                          |
| Supabase migration applied  | Pending owner setup                                                                                         |
| Google owner access         | Pending owner setup                                                                                         |
| Companion consent/tool call | Pending owner setup                                                                                         |
| Real Dreamina output        | Pending owner setup                                                                                         |
| Final local verification    | Lint, strict types, 101 tests, both SQL migrations, production build and 17 production browser tests passed |

## Reviewed limits

- Run collections include the most recent 200 plus active runs (up to the 1,000-episode bound). Notifications include the most recent 200 plus up to 1,000 unread entries. Older terminal runs remain in the database and can be fetched by exact MCP run ID; the UI has no unlimited-history pagination.
- HTTP polling checks foreground production state about every 15 seconds and on focus/visibility changes. No closed-browser push, email, renderer, cleanup scheduler, or automatic YouTube publisher is configured.
- The environment guard validates production-specific file priority and variable expansion before compilation, rejects misplaced privileged public keys without printing values, and deliberately permits empty demo configuration.
- `npm audit` reports zero known vulnerabilities for the installed lockfile. GitHub Actions references are pinned to verified v7 commit hashes; hosted workflow execution is still unverified.
- The companion package requires a real reachable HTTPS deployment and verified OAuth discovery before packaging. No placeholder package was uploaded or installed.
