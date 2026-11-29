# Short Forge / Videlity current-state audit

**Audit date:** 2026-11-24

**Audited commit:** `47ec07adef9722f50128711ad03326eb82ce1344` (`main`)

**Repository state before audit:** clean, tracking `origin/main`

**Scope:** read-only application and infrastructure audit. No application source or dependencies were changed.

## Status definitions

- **Implemented** — present in the current source and supported by current local or hosted evidence.
- **Partially implemented** — useful implementation exists, but a material capability, invariant, test, or operational control is incomplete.
- **Missing** — no implementation was found.
- **Unverified** — source or configuration exists, but the real credentialed/provider/deployed behavior was not observed.

## Executive assessment

This repository is no longer primarily a “Short Forge” application. It is a Videlity-branded, English-only, private production-planning hub for Oops Protocol YouTube Shorts and long-form videos (`README.md:1-5`, `package.json:2-8`). The older name remains intentionally in durable Supabase identities and migration history.

The application is strongest as a structured pre-production and handoff system:

- **Implemented:** idea management, channel/cast/resource libraries, detailed storyboards, Shorts and long-form planning, Dreamina prompt plans, publishing metadata, templates, production readiness, immutable queued briefs, run status/results, notifications, private file storage, and an authenticated MCP server surface.
- **Partially implemented:** metadata import/export has incomplete character/template reference validation; some durable invariants are weaker in directly callable SQL RPCs than in the application schemas; asset deletion is not atomic with workspace references; current browser automation covers only the signed-out/no-cloud boundary; deployment protections are authored but not configured, and the migration dry-run is not separated from apply by a review gate.
- **Missing by current design:** local-first canonical persistence, in-app clip editing, compositing, caption/audio editing, FFmpeg/transcoding, final rendering/export, automatic Dreamina execution, Google Drive backup, YouTube upload/scheduling/Analytics, and a background production worker.
- **Unverified:** the real Supabase project and migrations, Google owner/non-owner login, cloud Storage round trips, native OAuth consent, ChatGPT import/tool calls, Dreamina execution, public deployment, and YouTube-related manual workflow.

The current architecture is **cloud-first, not local-first**. Supabase is canonical and `StudioProvider` hard-codes cloud mode (`src/lib/client/studio-provider.tsx:114-167`). Browser `localStorage` is used only for pending private-file cleanup metadata, not workspace state (`src/components/studio/library.tsx:51-90`). A local-first next phase can reuse much of the domain and editor UI, but it needs a new persistence/file abstraction and an explicit cloud synchronization policy.

## Verification performed during this audit

All commands were non-destructive. The production build and environment checker necessarily consumed the repository's existing ignored environment files; the auditor did not manually inspect, print, or report their values. Passing the environment shape check does not establish live provider access.

| Check | Actual result | Scope and limitations |
| --- | --- | --- |
| `npm run lint -- --max-warnings 0` | **Passed** | ESLint completed with no reported warning or error. |
| `npm run typecheck` | **Passed** | Next.js route types generated; `tsc --noEmit` completed. Run before build as required. |
| `npm run test:coverage` | **Passed** | 20 files, **154/154 tests**. 76.26% statements, 75.66% branches, 68.45% functions, 76.73% lines over the configured narrow coverage scope. |
| `npm run build` | **Passed** | Next.js 16.4.5 production build completed and emitted all expected page/API/OAuth/MCP routes. Environment shape was valid; no database/provider connection was proved. |
| `npm run test:e2e` | **Passed** | **4/4 Chromium tests** against a development server with cloud values blanked by Playwright. Tests cover auth/setup and MCP/API denial boundaries, not the authenticated editor. |
| `npm audit --audit-level=high` | **Passed** | `0 vulnerabilities` reported for the installed lockfile. |
| Targeted tracked credential-pattern scan | **Passed with reviewed fixtures** | Only explicit non-credential `sb_secret_…` test strings in `src/lib/env.test.ts` and `src/test/environment-checker.test.ts` matched. This was not a substitute for provider-side secret inventory/rotation. |
| Hosted Application CI for exact HEAD | **Passed** | GitHub Actions run `43918550079` for `47ec07a`. |
| Hosted Database CI for exact HEAD | **Passed** | GitHub Actions run `43918549758` for `47ec07a`. |
| Git cleanliness after checks | **Passed** | No tracked changes were produced before this report was added; generated `.next`, coverage, and test artifacts are ignored. |

Historical evidence records one corrected hosted build failure caused by missing synthetic environment values (`docs/acceptance.md:15-23`). It is not a current HEAD failure. The migration deployment workflow has never been observed running, and no application deployment record was found.

## 1. Repository structure and technology

### Top-level structure

| Path | Purpose | Status |
| --- | --- | --- |
| `src/app/` | Next.js App Router pages, callback, OAuth discovery, and HTTP routes | **Implemented** |
| `src/components/studio/` | Single-page studio shell, episode editor, libraries, production/settings UI, reusable controls | **Implemented** |
| `src/lib/domain.ts` | Shared Zod domain schemas, format rules, readiness checks, brief generation | **Implemented** |
| `src/lib/client/` | Cloud-only workspace provider and browser API orchestration | **Implemented** |
| `src/lib/server/` | Owner authorization, HTTP validation, repository, and storage helpers | **Implemented** |
| `src/lib/supabase/` | Cookie-backed browser-session client and privileged server client | **Implemented** |
| `src/lib/companion/` | MCP policy/authentication, tools, privileged services, and upload flow | **Implemented** |
| `supabase/migrations/` | Four ordered, data-preserving PostgreSQL/Supabase migrations | **Implemented locally; live state unverified** |
| `companion/` | Private ChatGPT plugin manifest, skill, packaging script, upload helper | **Implemented locally; import unverified** |
| `tests/e2e/` | Current Playwright auth/API boundary suite | **Partial** |
| `.github/workflows/` | Application CI, database CI, manually gated production migrations | **Partial operationally** |
| `docs/` | Product, architecture, security, deployment, operations, acceptance, and role documentation | **Implemented with drift noted below** |

There is no committed `supabase/config.toml`; database CI creates it ephemerally (`.github/workflows/database-ci.yml:33-43`). There is no Dockerfile or application container configuration. Vercel is the documented hosting target, but no deployment workflow or deployment record is present (`docs/deployment.md:50-60`).

### Frameworks and exact installed versions

Declared ranges are in `package.json:35-66`; exact installed versions below came from `npm ls --depth=0`.

| Area | Package/version |
| --- | --- |
| Runtime | Node `22.23.1` locally; project requires `>=22.12.0 <23` (`package.json:7-9`); npm `12.0.2` |
| Web | Next.js `16.4.5`, React/React DOM `19.3.0`, TypeScript `5.9.3` |
| UI | HeroUI React/styles `3.2.7`, Motion `14.10.1`, Lucide React `1.70.0`, Tailwind CSS `4.3.5` |
| Validation | Zod `4.6.7` |
| Supabase | `@supabase/ssr 0.12.7`, `@supabase/supabase-js 2.119.0` |
| MCP | `@modelcontextprotocol/sdk 1.32.2` |
| Unit/integration tests | Vitest/coverage `5.1.0`, Testing Library React `16.3.3`, jsdom `31.0.0`, PGlite `0.5.15` |
| Browser tests | Playwright `1.65.0` |
| Static analysis | ESLint `9.39.5`, `eslint-config-next 16.4.5` |
| Code intelligence | CodeGraph `1.6.2` |

Strict TypeScript is enabled, though `allowJs` and `skipLibCheck` are also enabled (`tsconfig.json:3-16`). Next security headers disable framing and browser camera/microphone/geolocation but do not define an application CSP or HSTS (`next.config.ts:6-20`).

## 2. Pages, routes, and product features

### User-visible pages

| Route/view | Status | Evidence and limits |
| --- | --- | --- |
| `/` | **Implemented** | Renders the Videlity single-page studio (`src/app/page.tsx:1-5`). Signed-out/unconfigured users receive the setup/sign-in boundary; there is no demo fallback (`src/components/studio/studio-app.tsx:221-235`). |
| Studio overview | **Implemented** | Summary/dashboard within local React view state (`src/components/studio/studio-app.tsx:122-220`). |
| Ideas and episode editor | **Implemented** | Create, search/filter, open, duplicate, edit, delete, detailed facts/storyboards/prompts/publishing data, readiness and queueing (`src/components/studio/episodes.tsx:364-403`, `src/components/studio/episodes.tsx:473-1378`). |
| Resources | **Implemented** | Link, notes, file upload, categories/tags, filtering, attachment/reference cleanup, image/video/audio preview (`src/components/studio/library.tsx:76-214`, `217-352`, `443-748`). Document preview/download UX is limited to opening the original. |
| Characters | **Implemented** | Visual, voice, personality, role, color, and reusable resource references (`src/components/studio/library.tsx:752-1030`). |
| Templates | **Implemented** | Save, use, and delete reusable episode structures (`src/components/studio/episodes.tsx:1556-1600`, `src/components/studio/library.tsx:1033-1072`). |
| Production | **Implemented as orchestration** | Run list/status/progress/results, cancellation, manual real-result attachment, and notifications (`src/components/studio/production-settings.tsx:91-500`). It is not a renderer or worker. |
| Settings | **Implemented** | Channel profile, JSON import/export, connection management, and configuration guidance (`src/components/studio/production-settings.tsx:504-976`). |
| `/connect/consent` | **Implemented locally; live OAuth unverified** | Separate native OAuth consent path with owner check (`src/app/connect/consent/page.tsx:15-75`). |
| `/auth/callback` | **Implemented locally; live Google flow unverified** | Supabase PKCE callback; build emits dynamic route. |
| `/demo` | **Missing intentionally** | Removed. Current E2E confirms 404 (`tests/e2e/auth-gate.spec.ts:3-21`). |

Studio navigation is component state rather than URL state. Views and selected episodes are not deep-linkable, and browser Back/Forward does not model studio navigation (`src/components/studio/studio-app.tsx:122-220`).

### Server route surface

The production build emitted the following dynamic route groups:

| Route | Purpose | Status |
| --- | --- | --- |
| `GET /api/auth`; `POST /api/auth/sign-in`; `POST /api/auth/sign-out` | Configuration/current owner and Google session lifecycle | **Implemented locally; live OAuth unverified** |
| `GET/PUT /api/workspace` | Read/save the revisioned owner workspace, runs, notifications, and user envelope | **Implemented** |
| `GET/POST /api/runs`; `PATCH /api/runs/[id]` | List/queue runs and cancel/complete an owned run | **Implemented** |
| `GET/PATCH /api/notifications` | List and mark owner notifications read | **Implemented** |
| `POST/GET/DELETE /api/assets` | Prepare direct upload, create private read URL, delete unreferenced object | **Implemented locally; cloud Storage unverified** |
| `GET /api/resources/[id]/open` | Resolve a durable stored resource or validated external URL | **Implemented locally; cloud Storage unverified** |
| `GET/DELETE /api/companion/status` | List/revoke Supabase native OAuth grants | **Implemented locally; live OAuth unverified** |
| `POST /api/mcp` | Authenticated stateless MCP tool endpoint | **Implemented locally; ChatGPT call unverified** |
| `GET /.well-known/oauth-protected-resource[/api/mcp]` | Public OAuth protected-resource discovery and root alias | **Implemented locally** |
| `GET /api/health` | Configuration booleans only; no provider health proof | **Implemented** |
| `GET /auth/callback` | Supabase PKCE callback and safe redirect | **Implemented locally; live callback unverified** |

Authoritative request/result contracts and status codes are documented in `docs/api.md:1-54`. Private responses are non-cacheable; browser writes require same origin.

### Feature status

| Feature | Status | Evidence |
| --- | --- | --- |
| Shorts and long-form formats | **Implemented** | `short` is 9:16 and 5–180 seconds; `long_form` is 16:9 and 5–43,200 seconds (`src/lib/domain.ts:3-20`). |
| Backward-compatible legacy Shorts | **Implemented** | Missing format and scene arrays receive application defaults; documented preservation boundary (`docs/architecture.md:21-31`). |
| Storyboards | **Implemented as planning data** | Up to 200 timed, non-overlapping beats within runtime; visual/dialogue/audio fields (`src/lib/domain.ts:115-235`, `docs/api.md:50-54`). |
| Dreamina prompts | **Implemented as stored plans** | Two legacy Short prompts and expandable long-form scene prompts; no embedded generation (`src/lib/domain.ts:439-512`). |
| Production readiness | **Implemented** | Requires concept/hook/synopsis, cast, verified sourced claims, visual beats, and format-specific prompts (`src/lib/domain.ts:439-477`). |
| Immutable production briefs | **Implemented** | Server builds and snapshots the brief when queueing (`src/app/api/runs/route.ts:16-35`). |
| Import/export | **Partially implemented for metadata** | Zod-validated workspace JSON excludes files, runs, notifications, and credentials, but character/template reference validation is incomplete (`src/lib/domain.ts:242-282`, `docs/database.md:29-31`). |
| Notifications and refresh | **Implemented** | Foreground polling is about 15 seconds plus focus/visibility refresh; no closed-browser push (`docs/acceptance.md:127`, `docs/operations.md:3-7`). |
| Local workspace fallback | **Missing intentionally** | Cloud mode is fixed; unconfigured state never opens sample data (`src/lib/client/studio-provider.tsx:119-167`). |

### Frontend correctness/accessibility gaps

1. **Partially implemented — unsaved modal drafts are not consistently protected.** Ordinary resource, character, template, and manual-result drafts can close without an unsaved-change warning (`src/components/studio/library.tsx:374-442`, `901-927`, `1020-1025`; `src/components/studio/episodes.tsx:1556-1574`, `1617-1623`; `src/components/studio/production-settings.tsx:339-352`, `486-496`).
2. **Partially implemented — destructive confirmation is inconsistent.** Facts, storyboard beats, and checklist entries are removed immediately, while scene-prompt removal asks for confirmation (`src/components/studio/episodes.tsx:453-466`, `715-729`, `949-959`, `1060-1070`).
3. **Partially implemented — announcements and field association.** Loading and dirty/save indicators are largely visual; aggregate validation alerts are not consistently tied to individual fields (`src/components/studio/ui.tsx:220-243`, `src/components/studio/studio-app.tsx:371-374`).
4. **Unverified — current authenticated accessibility/responsiveness.** Responsive/reduced-motion implementation exists in `src/app/globals.css`, but the retained browser suite does not exercise authenticated mobile, keyboard, focus, or reduced-motion flows.

## 3. Authentication and authorization

### Browser workspace

**Implemented locally:**

- Google OAuth is initiated through Supabase with PKCE; there is no password or custom account database (`src/app/api/auth/sign-in/route.ts:7-30`).
- The server requires an authenticated, non-anonymous, email-confirmed Supabase user whose normalized email appears in `OWNER_EMAIL` (`src/lib/server/auth.ts:7-30`).
- Browser endpoints reject OAuth-client tokens and bind claims to the current user (`src/lib/server/auth.ts:32-54`).
- Mutating routes require the exact configured origin and reject cross-site browser requests (`src/lib/server/auth.ts:57-78`).
- Supabase session cookies are HttpOnly, SameSite=Lax, path-wide, and Secure on HTTPS; the proxy refreshes sessions and marks responses private/no-store (`src/lib/supabase/server.ts:18-44`, `src/proxy.ts:5-50`).
- Database RLS independently requires an approved verified account and owner row. OAuth client tokens containing `client_id` are rejected (`supabase/migrations/202611070001_initial.sql:47-74`, `202611150001_approved_google_accounts.sql:5-15`).

**Security finding — approved email disclosure (medium):** the public same-origin sign-in endpoint inserts the first server-only approved email into the returned Google authorization URL as `login_hint` (`src/app/api/auth/sign-in/route.ts:13-30`). Same-origin validation is not authentication and non-browser clients can supply headers. This exposes the primary approved account identifier and conflicts with `OWNER_EMAIL` being described as server-only (`docs/environment.md:12-18`).

**Unverified:** actual approved and rejected Google accounts, callback allowlists, Supabase Auth settings, and real session refresh were not exercised.

### Companion authorization

**Implemented locally:**

- `/api/mcp` is stateless streamable HTTP with bearer OAuth, separate from browser cookies (`docs/api.md:27-48`).
- Tokens must use ES256/RS256 and pass Supabase signature verification, exact issuer, exact `/api/mcp` audience, expiry, OAuth client identity, and `email` scope/UserInfo checks (`src/lib/companion/auth.ts:34-188`).
- Before privileged access, the implementation rechecks live `shortforge_auth_config` ownership/audience and scopes every admin operation to the verified user (`src/lib/companion/services.ts:16-84`).
- Allowed browser origins are the app origin, `chatgpt.com`, and `chat.openai.com`; server-to-server requests may omit Origin (`src/lib/companion/policy.ts:70-88`).
- The public protected-resource metadata endpoint exposes only issuer/resource/scope metadata and allows discovery CORS (`src/app/.well-known/oauth-protected-resource/api/mcp/route.ts:4-20`).
- The owner can list and revoke OAuth grants, with an explicit warning that issued access tokens may remain valid until expiry (`src/app/api/companion/status/route.ts:7-58`).

**Unverified:** native Supabase OAuth Server configuration, dynamic client registration, Auth Hook activation, ChatGPT consent/import, grant revocation lifetime, and real MCP calls.

## 4. Database, storage, and persistence

### Supabase schema

The four-file chain under `supabase/migrations/` is ordered and intended to preserve existing data. The initial migration is foundational; later files replace authorization/transition functions and alter the brief constraint without rewriting workspace content. The current local PGlite test executes all four files, but no live project state was observed.

| Entity | Current role | Status |
| --- | --- | --- |
| `workspaces` | One JSONB document per `auth.users.id`, optimistic integer revision, timestamp (`202611070001_initial.sql:5-10`) | **Implemented locally** |
| `production_runs` | Episode/run state, immutable brief, progress/message, result JSON, timestamps; one active run per owner/episode (`202611070001_initial.sql:11-25`) | **Implemented locally** |
| `notifications` | Owner/run terminal notifications with unique `(run_id,event)` replay protection (`202611070001_initial.sql:26-38`) | **Implemented locally** |
| `shortforge_auth_config` | Singleton approved-email allowlist and exact MCP resource audience (`202611070001_initial.sql:40-45`) | **Implemented locally; must retain name** |
| `production_uploads` | Service-only upload ledger with owner/run/resource/path, exact MIME/size, expiry, finalized/discarded state (`202611070002_companion_uploads.sql:5-25`) | **Implemented locally** |
| `storage.objects` / `shortforge-assets` | Private 100 MiB owner-prefixed objects and MIME allowlist (`202611070001_initial.sql:258-266`) | **Implemented locally; must retain bucket/name/path identity** |

### Consistency controls

- **Implemented:** compare-and-swap workspace saves lock the row and reject stale revisions (`202611070001_initial.sql:119-133`).
- **Implemented:** active-run uniqueness, terminal-state locks, monotonic progress, replay-safe completion, and one notification per terminal event (`202611070001_initial.sql:24`, `153-224`).
- **Implemented:** upload prepare/finalize/discard operations are service-only, retry-aware, owner/run bound, metadata checked, and preserve concurrent workspace edits through locking/revision increments (`202611070002_companion_uploads.sql:27-102`).
- **Implemented:** the Videlity migration raises the brief bound from 30,000 to 120,000 characters without rewriting saved data (`202611140001_videlity_video_formats.sql:1-53`).
- **Implemented:** the approved-account migration changes authorization to an explicit normalized list without renaming persisted tables (`202611150001_approved_google_accounts.sql:1-18`).

### Durable-data findings

1. **Partially implemented — SQL mutation schemas are weaker than application schemas (medium).** Approved users can call `initialize_workspace`, `save_workspace`, `cancel_production_run`, and `complete_production_run` RPCs directly (`202611070001_initial.sql:107-151`, `206-235`). `validate_workspace_data` checks coarse shape/language/size/storage paths but not the complete Zod schema, duplicate IDs, reference integrity, format pairing, or all URL rules (`202611070001_initial.sql:87-105` versus `src/lib/domain.ts:74-315`). Direct RPC use can persist owner data the application later cannot parse. Completed-result `resourceId` ownership is also checked in TypeScript, not the SQL transition (`src/lib/server/repository.ts:278-324`, `202611140001_videlity_video_formats.sql:25-36`).
2. **Partially implemented — file-reference deletion race (low/medium).** Asset deletion reads the workspace, checks the path is unreferenced, and then separately deletes Storage bytes (`src/app/api/assets/route.ts:66-90`). A concurrent workspace save can attach the path after the check and before deletion. Storage RLS also lets an approved owner delete owner-prefixed objects directly (`202611070001_initial.sql:261-266`).
3. **Missing — automatic orphan cleanup.** Prepared/discarded signed upload capabilities can remain usable for two hours, and no scheduler cleans abandoned objects (`docs/operations.md:31-47`).
4. **Partial — backup is procedural, not enforced.** The production migration workflow asks for confirmation and a protected environment but does not create or verify a backup (`.github/workflows/production-migrations.yml:4-10`, `61-114`; `docs/operations.md:9-13`).
5. **Partially implemented — import reference validation is incomplete (medium).** `workspaceSchema` validates duplicate IDs and normal episode references, but does not reject missing resources referenced by characters or missing character/resource IDs inside template episodes (`src/lib/domain.ts:242-282`). The import path accepts this schema before persistence (`src/components/studio/production-settings.tsx:570-593`), so a malformed backup can be accepted and later fail when a template is cloned (`src/components/studio/studio-app.tsx:1012-1018`).

### Browser storage

The workspace, runs, notifications, sessions, and OAuth grants are not stored in `localStorage`. The only production `localStorage` use retains owner-keyed pending file-cleanup paths/titles (`src/components/studio/library.tsx:51-90`, `423-497`). This legacy cleanup key must be preserved or explicitly migrated so failed deletions are not stranded (`docs/source-audit.md:27-35`).

## 5. Asset management, editing, and rendering

### Assets

- **Implemented:** private signed direct upload to `shortforge-assets`, avoiding Vercel binary proxying (`src/app/api/assets/route.ts:13-31`).
- **Implemented:** accepted image, video, audio, document/text/subtitle MIME types, maximum 100 MiB (`src/lib/server/storage.ts:4-33`).
- **Implemented:** owner/path/reference validation and five-minute signed download URLs (`src/app/api/assets/route.ts:33-64`).
- **Implemented:** link-only and notes-only resources plus tags, categories, cast/episode references, image/video/audio preview (`src/components/studio/library.tsx:217-748`).
- **Partial:** documents do not have a rich inline viewer; opening/downloading delegates to the browser.
- **Partial:** companion archival can prepare and finalize real files only when the external session has actual file-transfer capability. A returned HTTPS provider URL alone is not archived (`docs/companion.md:69-87`).
- **Partial:** browser cleanup intent is recorded only after Storage reports upload success (`src/lib/client/studio-provider.tsx:469-495`, `src/components/studio/library.tsx:459-479`). If bytes were accepted but the response was lost, an object can exist without a resource or cleanup record. The direct `localStorage` update also does not refresh the mounted cleanup-state notice until remount.
- **Missing:** thumbnails/proxies, transcoding, resumable multipart uploads, object versioning, quotas/dashboard, and automated orphan cleanup.

### Video editing/rendering

- **Implemented:** structured storyboard timing, action, dialogue and audio planning; read-only timeline summary; format/runtime/aspect controls; scene prompt planning.
- **Missing:** trimming, clip sequencing on a media timeline, transitions, compositing, caption/subtitle authoring, waveform/audio mixing, voice-over recording, color correction, encoding/transcoding, FFmpeg, render queue, final export, and whole-video assembly.
- **Missing:** background worker or provider watcher. A queued run remains queued until the external companion reports progress (`docs/operations.md:15-29`).

The repository should therefore be described as a **production planning/orchestration studio**, not a video editor or renderer (`docs/architecture.md:41-47`).

## 6. AI integrations and external services

| Integration | Status | Current implementation |
| --- | --- | --- |
| Supabase Auth/Postgres/Storage | **Integration code implemented locally; provider setup unverified** | Source and migrations define canonical identity, data, files, native OAuth integration surfaces, and the server admin boundary. Supabase dashboard/project setup was not observed. |
| Google | **Integration code implemented locally; provider setup unverified** | The app is designed for Google login configured in Supabase, not repository-held Google credentials. Actual provider setup/login was not observed. No Drive or YouTube scopes are requested. |
| ChatGPT Plus | **External/unverified** | The design expects a separate ChatGPT session to connect to the locally implemented MCP surface. No real connection was observed. The app does not embed ChatGPT, transfer cookies, or consume Plus inference in the web app (`docs/architecture.md:41-45`). |
| MCP companion | **Implemented locally; import unverified** | Fourteen tools read context/drafts/runs, save a revisioned episode, report progress/results, and manage run-bound uploads (`docs/api.md:27-48`). |
| Dreamina | **External/unverified** | Prompt plans and companion guidance exist; generation runs only in the user's separately authorized workflow. No Dreamina SDK/API key/browser automation is present (`companion/skills/videlity-production/SKILL.md:17-30`). |
| Private plugin package | **Implemented locally; live packaging/import unverified** | Packaging verifies deployed OAuth metadata, emits `companion/dist/videlity-companion.zip`, pins Storage origin, and includes no credentials (`companion/build-plugin.mjs:8-150`). |
| Vercel | **Documented; deployment unverified** | Intended Next.js host. No observed deployment record or Vercel project linkage. |
| Google Drive | **Missing/future** | Mentioned as a possible dedicated future integration only (`README.md:17-20`). |
| OpenAI API | **Intentionally absent** | No `OPENAI_API_KEY`; no billed API replacement for the user's ChatGPT session (`docs/environment.md:12-20`). |

The companion source itself has a stale migration-count statement: `companion/README.md:9` and `docs/companion.md:9` say “all three migrations,” while four migrations exist and `docs/database.md:5-10` lists them correctly.

The private-package preflight is also **partial**: it fetches protected-resource metadata and validates the authorization-server URL shape, but it does not fetch authorization-server metadata or prove OAuth Server/DCR availability (`companion/build-plugin.mjs:45-77`). Its final “OAuth discovery verified” output (`companion/build-plugin.mjs:146-149`) is therefore broader than the check performed. No generated `companion/dist/` package exists in the audited checkout.

Real package compatibility also remains at risk: the OpenAI-specific per-server OAuth extension generated at `companion/build-plugin.mjs:103-112` is required by the referenced OpenAI workflow, while the generic Agent Plugins MCP JSON schema currently disallows that extra server field (`docs/companion.md:59`). Only an actual ChatGPT import and authenticated tool call can resolve this compatibility question.

MCP safety/interoperability metadata needs correction:

- Generic mutating annotations set `destructiveHint: false`, including draft replacement and irreversible terminal completion/failure (`src/lib/companion/server.ts:54-59`, `255-266`, `471-507`; terminal protection at `supabase/migrations/202611140001_videlity_video_formats.sql:15-21`). Clients may use these hints for confirmation UX.
- A missing `email` scope is surfaced as `401 invalid_token` rather than the supported `403 insufficient_scope` challenge (`src/lib/companion/policy.ts:30-66`, `src/lib/companion/auth.ts:81-91`, `191-208`). This is an interoperability/recovery defect, not an authorization bypass.
- The single `email` OAuth scope gates all 14 tools; consent text supplies the operation detail. A stolen valid token can exercise its full tool surface until expiry, and grant revocation does not immediately invalidate already-issued tokens (`src/app/api/companion/status/route.ts:50-54`).

## 7. YouTube publishing

**Implemented:**

- Channel URL, title, description, hashtags, planning date, published URL, and manually entered metrics.
- Validation that marking an episode published requires an actual URL (`src/components/studio/episodes.tsx:1215-1272`, `src/lib/domain.ts:138-235`).

**Missing:**

- YouTube OAuth scopes/tokens.
- YouTube Data API upload, resumable upload, thumbnail upload, playlist assignment, scheduling, privacy/category controls, or status polling.
- YouTube Analytics ingestion.
- Automatic publication from MCP.

The UI explicitly tells the user that it does not upload to YouTube (`src/components/studio/episodes.tsx:1265-1272`), and the companion explicitly forbids publication (`src/lib/companion/server.ts:87-92`, `companion/skills/videlity-production/SKILL.md:30`). Publishing and metrics are manual owner inputs (`docs/product.md:29-35`).

## 8. Environment variables

No secret values were inspected or included. `.env` and `.env.production` exist locally and are ignored; `.virtual.env` is the only tracked template (`.gitignore:33-35`).

### Application variables

| Name | Exposure/use |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Browser-visible Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser-visible publishable key; checker rejects secret/service-role-shaped values |
| `OWNER_EMAIL` | Server-only comma/space/semicolon-separated approved email list |
| `NEXT_PUBLIC_APP_URL` | Browser-visible canonical app origin and callback base |
| `SUPABASE_SECRET_KEY` | Server-only privileged companion operations |

Source: `.virtual.env:8-44`, `src/lib/env.ts:48-104`.

### CI/migration variables

- `SUPABASE_ACCESS_TOKEN`
- `SUPABASE_DB_PASSWORD`
- `SUPABASE_PROJECT_REF`

These are referenced only by the manually dispatched production migration workflow (`.github/workflows/production-migrations.yml:70-114`).

### Test/control variables

- `NODE_ENV`
- `CI`
- `VIDELITY_E2E_PRODUCTION`
- legacy-compatible `SHORTFORGE_E2E_PRODUCTION`

Google OAuth client credentials live in the Supabase dashboard, not this repository. The project does not require OpenAI, ChatGPT, Dreamina, YouTube, or Google Drive credential variables (`docs/environment.md:20-32`).

## 9. Tests, CI/CD, and known failures

### Current test inventory

- **20 Vitest files / 154 tests:** domain/environment, client provider, episode components, server/auth/http/repository/storage, four route suites, six companion suites, and PGlite migration tests.
- **PGlite:** executes all four actual migrations and exercises RLS/isolation, stale writes, active-run uniqueness, cancellation/replay, upload metadata and archival (`src/test/database.test.ts:47-98`, `109-605`).
- **Playwright:** four Desktop Chromium tests in `tests/e2e/api.spec.ts` and `tests/e2e/auth-gate.spec.ts`.

### Coverage limitations

`vitest.config.ts:10-19` instruments only `src/lib/domain.ts`, `src/lib/server/**/*.ts`, and `src/lib/companion/**/*.ts`; there are no thresholds. It excludes most routes, pages, client provider, components, scripts, and CSS.

Notable current coverage results:

- `src/lib/companion/services.ts`: **0%** despite being the privileged user-scoped admin adapter.
- `src/lib/server/repository.ts`: about **47% lines**.
- `src/lib/companion/server.ts`: about **69% lines**.

There are no direct route tests for assets, notifications, run cancellation/completion, companion grant status/revocation, auth/sign-in/sign-out/callback, or health. `library.tsx` and `studio-app.tsx` also lack direct interaction suites.

### Browser evidence gap

The current Playwright configuration has one Desktop Chromium project (`playwright.config.ts:7-35`). The retained suite verifies:

- no-cloud private-route denial,
- unauthenticated/unknown-origin MCP denial,
- unconfigured OAuth metadata,
- signed-out entry and removed `/demo`.

It does **not** currently verify authenticated persistence, resources/uploads, full editor flows, import failures, conflict preservation, notifications, mobile layout, keyboard navigation, focus restoration, or reduced motion. The 29 editor tests and screenshots cited in `docs/acceptance.md:67-82` are historical and are not present in the current test tree.

`docs/testing.md:7-16` also gives `npm run test:e2e` after build without stating that local production-server mode requires `VIDELITY_E2E_PRODUCTION=1`; CI does set that flag (`.github/workflows/application-ci.yml:69-72`).

### CI/CD

- **Implemented and passing:** Application CI runs install, lint, typecheck, coverage, audit, production build, and browser checks with synthetic values (`.github/workflows/application-ci.yml:1-82`).
- **Implemented and passing:** Database CI starts clean local Supabase, applies migrations, lints SQL, and runs PostgreSQL tests (`.github/workflows/database-ci.yml:1-49`).
- **Implemented but unverified:** Production migrations require exact-commit CI success, manual confirmation, and a `production` environment before dry-run/apply (`.github/workflows/production-migrations.yml:1-114`).
- **Defective release gate:** the protected environment approval occurs before one job that runs `supabase db push --dry-run` and immediately follows with `supabase db push --yes` (`.github/workflows/production-migrations.yml:61-114`). There is no pause or second approval after the actual remote plan. This contradicts the operator sequence documented at `docs/deployment.md:42`.
- **Missing operational controls:** GitHub currently has no configured `production` environment, `main` is unprotected, and no GitHub deployment records were found. The authored approval gate is therefore not an active release control.
- **Missing:** application deployment automation in this repository. Vercel's Git integration is only documented.
- **Implemented:** weekly Dependabot for npm and Actions; incompatible ESLint/TypeScript majors are ignored (`.github/dependabot.yml:1-24`).

### Documentation drift

- `docs/database.md:5-10` correctly lists four migrations, while `docs/companion.md:9`, `companion/README.md:9`, and `docs/acceptance.md:106-110` still say three.
- `docs/acceptance.md:8` describes a protected production migration boundary as implemented, while `docs/acceptance.md:24-25` correctly records that the environment and branch protection are absent.
- Exact-HEAD hosted passes exist but the acceptance ledger names earlier hosted commits.
- Historical screenshot artifacts have expired/are absent; workflow artifact retention is seven days (`.github/workflows/application-ci.yml:43-50`, `73-82`).

## 10. Security, technical debt, and incomplete features

### Ranked findings

| Severity | Finding | Classification |
| --- | --- | --- |
| High | Production migration dry-run and apply execute back-to-back after the same pre-job approval; nobody is forced to inspect the actual remote plan before apply (`.github/workflows/production-migrations.yml:61-114`). | **Defective release control** |
| Medium | Public sign-in response exposes the first approved account via Google `login_hint` (`src/app/api/auth/sign-in/route.ts:13-30`). | **Partial security boundary** |
| Medium | Directly callable approved-user RPCs enforce weaker durable schemas than Zod/application routes, permitting malformed own-workspace/result data that can break later parsing (`202611070001_initial.sql:87-151`, `216-224`). | **Partial data integrity** |
| Medium | Workspace import validation permits dangling character-resource and template episode references despite documentation claiming invalid references are rejected (`src/lib/domain.ts:242-282`). | **Partial data integrity** |
| Medium | MCP metadata marks draft replacement and terminal completion/failure as non-destructive (`src/lib/companion/server.ts:54-59`, `255-266`, `471-507`). | **Partial consent/safety metadata** |
| Medium | Current browser suite does not reproduce authenticated editor/mobile/keyboard/reduced-motion acceptance; historical evidence should not be treated as current coverage. | **Verification gap** |
| Medium | Production migration environment and branch protection are not configured; authored workflows are not active merge/deploy gates. | **Missing operational control** |
| Medium | Unsaved modal drafts and some destructive item removals are not consistently guarded. | **Partial data-loss UX** |
| Low/Medium | Asset reference check and Storage deletion are not atomic, so a concurrent save can create a broken reference (`src/app/api/assets/route.ts:66-90`). | **Partial concurrency safety** |
| Low/Medium | Ambiguous browser upload responses can leave untracked private objects and a mounted cleanup notice can remain stale until remount. | **Partial upload resilience** |
| Low | No CSP/HSTS is defined in application configuration (`next.config.ts:6-20`). Hosting-layer HSTS was not verified. | **Partial hardening** |
| Low | Plugin packaging overstates OAuth discovery, and insufficient OAuth scope is reported as an invalid token. | **Partial integration interoperability** |
| Operational | No automatic orphan cleanup, background worker, closed-browser notification delivery, or provider watcher (`docs/operations.md:31-47`). | **Missing** |
| Technical debt | Privileged `createCompanionServices` has 0% configured coverage; repository and route mutation paths are sparsely covered. | **Partial tests** |
| Technical debt | Studio views are not URL-addressable; large feature components and cloud provider coupling increase migration cost. | **Partial maintainability** |
| Documentation | Migration counts, release-control claims, and historical browser artifacts have drifted. | **Partial documentation** |

No critical cross-account authorization bypass or currently failing local verification command was found. A targeted tracked-file credential-pattern scan found only explicit synthetic test fixtures, not a credential. These statements are limited to inspected source and local/synthetic tests; live cloud authorization remains unverified.

## 11. Reuse for a local-first personal production studio

### High-value reusable components

| Component | Reuse value | Migration note |
| --- | --- | --- |
| `src/lib/domain.ts` | **High** | Pure shared schemas, safe URLs, legacy defaults, format constraints, partial reference validation, readiness, run types, and brief generation. Keep as the core portable contract and complete its character/template reference checks. |
| `src/lib/seed.ts` | **High** | Empty English workspace factory with no fictional data. |
| `src/components/studio/ui.tsx` | **High** | Reusable labeled fields, checkbox, dialog, headings, status, loading/error, JSON download/copy helpers. Improve announcement/dirty-state behavior first. |
| `src/components/studio/episodes.tsx` | **High** | Mature episode planning, storyboard, prompts, publishing metadata, templates, validation and conflict-aware save behavior. Currently coupled to `useStudio`. |
| `src/components/studio/library.tsx` | **High** | Resource/cast/template workflows and media previews. Extract file persistence and cleanup behind an adapter. |
| `src/components/studio/production-settings.tsx` | **Medium/high** | Run/result/settings/channel UI is reusable if run execution and persistence become interfaces. |
| `src/lib/client/studio-provider.tsx` API shape | **Medium** | Its context methods form a useful application-service contract, but implementation is fixed to HTTP/Supabase cloud mode. |
| Unit/PGlite tests | **High** | Domain and concurrency cases define useful invariants. Add a second persistence-adapter contract suite for local storage. |
| Companion MCP server | **Medium** | Reusable if a reachable authenticated server remains part of the design. A browser-only local app cannot directly replace its hosted OAuth/MCP endpoint. |

### Required local-first seams

These capabilities are **missing** and should be architectural requirements rather than hidden fallbacks:

1. A versioned `WorkspaceRepository` abstraction with local and cloud implementations.
2. A local binary asset store separate from metadata (for example, an explicitly chosen browser or desktop filesystem mechanism), including durable handles, quotas, backup/export, and missing-file recovery.
3. Atomic local transactions for workspace revisions, asset references, imports, and production state.
4. Explicit offline/sync states and a conflict policy. Reusing the current optimistic revision contract is preferable to last-write-wins.
5. A migration/import pipeline that validates before replacing current data and never treats metadata export as a media backup.
6. Clear trust boundaries: local-only use may not need cloud owner auth, but remote MCP, cross-device sync, Google, and publishing still need separate authenticated services.
7. A real media engine if “studio” is intended to include editing/rendering; the current planning timeline is not such an engine.

## 12. Migration and data-preservation risks

### Must preserve

1. **Stable Supabase identities:** do not rename `shortforge_auth_config`, `shortforge-assets`, existing tables/RPCs, migration filenames, or object paths (`docs/architecture.md:29-31`).
2. **Workspace schema/version semantics:** existing documents are schema version 1; absent `format` means Short and absent `dreamina.segments` means an empty list. Preserve all IDs, text, legacy prompts, guidelines, and references (`docs/source-audit.md:15-35`).
3. **Production history outside workspace JSON:** runs, results, notifications, and upload ledger are separate tables and are not included in workspace export (`docs/database.md:18-31`).
4. **Media binaries:** JSON export is metadata only. Back up/download originals separately; external URLs may expire (`docs/operations.md:9-13`).
5. **Owner-specific paths:** storage paths contain Supabase user IDs. Moving data between projects/accounts requires deliberate binary copy/re-upload and path/reference rewriting under authorization.
6. **OAuth identity/audience:** hostname changes require coordinated app URL, Supabase redirects/Site URL, exact MCP audience, package refresh, and reauthorization (`docs/companion.md:61-67`).
7. **Pending cleanup metadata:** preserve or migrate the legacy `shortforge:file-cleanup:…` local key so failed deletes are not forgotten (`docs/source-audit.md:32-33`).
8. **Run-state invariants:** do not duplicate active runs, mutate immutable briefs, revive terminal/cancelled jobs, or duplicate completion notifications.

### Principal migration risks

- **Split brain:** adding local canonical state without an explicit sync authority can diverge from Supabase revisions and companion writes.
- **Partial backup:** workspace export alone loses binaries, production history, notifications, grants, and upload-ledger state.
- **Rollback incompatibility:** an older ShortForge build cannot safely understand new long-form documents. Application rollback requires data compatibility review, not database reset (`docs/source-audit.md:34-35`).
- **Malformed durable rows:** current SQL validation can accept documents that current Zod parsing rejects; validate and repair before bulk migration.
- **In-flight uploads:** signed capabilities can remain active after discard/revocation; wait for expiry and reconcile the ledger before moving/deleting objects.
- **Concurrent cloud edits:** companion archival increments the workspace revision. A migration must quiesce or reconcile active browser/companion writers.
- **Migration omission:** manual instructions that still say three migrations can omit the approved-account migration and leave authorization inconsistent.
- **Size limits:** 2 MiB workspace JSON, 120,000-character briefs, 30 completion outputs, 100 MiB files, and bounded recent UI history must be accounted for rather than silently truncated.
- **Live-state uncertainty:** no production URL, live migration state, Storage inventory, real OAuth grants, or provider outputs were observed. Inventory and backup must precede any destructive or identity-changing migration.

## Recommended next-phase priorities

These are audit recommendations only; no fixes were implemented.

1. Decide whether “local-first” means browser-local, desktop filesystem, or a local service; define persistence/file/sync contracts before changing UI.
2. Preserve `src/lib/domain.ts` as the shared contract and add durable invariants to the database or remove direct approved-user mutation RPC access.
3. Remove approved-email disclosure from the sign-in URL and make asset cleanup/reference changes transaction-safe.
4. Split migration planning and application into separately approved stages, bind both to the reviewed commit/plan, and verify a backup before production apply.
5. Complete workspace import reference validation with a compatibility/repair path, and use accurate per-tool MCP destructive annotations.
6. Restore current authenticated Playwright coverage for editor, mobile, keyboard, reduced motion, conflicts, imports, files, cancellations, and notifications.
7. Add direct coverage for privileged companion services and untested mutation routes; broaden coverage instrumentation with reasoned thresholds.
8. Configure branch protection and a reviewed GitHub `production` environment before treating migration workflows as release gates.
9. Reconcile four-migration documentation, narrow package preflight claims, and distinguish historical evidence from reproducible current checks.
10. If editing/rendering or YouTube publishing is in scope, treat each as a new subsystem with separate credentials, job processing, storage, cancellation, observability, and acceptance criteria rather than extending the current planning UI implicitly.

## Final disposition

The current repository is a coherent and well-tested **cloud-backed pre-production and companion orchestration application**, with strong owner isolation and concurrency design in its intended route path. It is not yet a local-first studio, media editor/renderer, or YouTube publisher. The safest next phase is an adapter-based evolution that preserves the existing domain schema, cloud identities, IDs, media references, and production history while adding local persistence and media capabilities as explicit, testable subsystems.
