# Acceptance evidence

> **Current Phase 2 status (2026-12-07):** `V2-01` through `V2-10`, the UI/UX de-slop modularization pass, and the red-and-dark theme with a continuously shifting center-top ambient aura are implemented and verified locally (`npm run lint -- --max-warnings 0`, `npm run typecheck`, 220 unit/PGlite/daemon tests, Turbopack production builds with both CI keys, and 7/7 Chromium E2E tests including desktop and `390x844` reduced-motion mobile/keyboard suites). Hosted Supabase project `videlity` (`mrvlgbzsfzecgjmmldfi`) migrations and live Vercel production deployment (`https://videlity.vercel.app`) are active on `main`.

## SEO & Search Engine Indexability — 2026-12-13

| Check | Result | Evidence / scope |
| --- | --- | --- |
| Indexable metadata, robots, sitemap & OG image | Completed locally | Replaced root `noindex, nofollow` in `src/app/layout.tsx` with `index: true, follow: true`, `metadataBase`, canonical `/`, OpenGraph, Twitter summary card, optional `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`, and `WebSite`/`SoftwareApplication` JSON-LD via `src/lib/seo.ts`; added `src/app/robots.ts`, `src/app/sitemap.ts`, `src/app/manifest.ts`, `src/app/opengraph-image.tsx`, and `X-Robots-Tag: noindex, nofollow` on `/api/*`, `/auth/*`, and `/connect/*` in `next.config.ts` |
| Strict lint, typecheck & unit tests | Passed | `npm run lint -- --max-warnings 0`, `npm run typecheck`, and `npm run test:coverage`: **27/27 files, 223/223 tests** (including 3 new tests in `src/lib/seo.test.ts`) |
| Production build & browser suite | Passed | `Next.js 16.4.5` (`next build`, 13/13 static pages including `/robots.txt`, `/sitemap.xml`, `/manifest.webmanifest`, `/opengraph-image`) and `VIDELITY_E2E_PRODUCTION=1 npm run test:e2e`: **8/8 Chromium tests passed (6.5s)** including landing SEO metadata, `/robots.txt`, `/sitemap.xml`, and `/api/health` `X-Robots-Tag: noindex, nofollow` |

## Visual architecture & flow diagrams — 2026-12-07

| Check | Result | Evidence / scope |
| --- | --- | --- |
| Mermaid visual reference & links | Passed | Added `docs/visual-architecture.md` (system topology, 3 traffic lanes, and 5 use-case Mermaid diagrams covering Google sign-in allowlist, OPFS offline sync & 409 merge, Local Daemon + FFmpeg + CapCut export, ChatGPT Plus MCP loop, and Dreamina/Flow/Veo scenes) and linked it from `README.md` and `docs/README.md`; verified link targets and route/tool parity |
| Whitespace & index hygiene | Passed | `git diff --check` clean (0 warnings) and `codegraph sync` up to date after final documentation edit |

## Red-dark theme & Gemini center-top ambient aura — 2026-12-07

| Check | Result | Evidence / scope |
| --- | --- | --- |
| Palette & ambient aura implementation | Completed locally | Updated `src/app/layout.tsx`, `src/app/globals.css`, `src/app/connect/consent/consent.module.css`, and `src/app/icon.svg` to a cohesive obsidian-dark + crimson-red palette (`--background: #090708`, `--sf-coral: #e83b4a`, CTA `#c91d2f` / hover `#d61f32` with `#fff6f7` ink, `--sf-subtle: #a68e93` at `5.90:1`–`6.31:1` WCAG AA contrast) behind a 3-lobe GPU-composited center-top blurred aura (`animation: none !important` static fallback under `prefers-reduced-motion: reduce`) |
| Strict lint & typecheck | Passed | `npm run lint -- --max-warnings 0` (0 errors, 0 warnings) and `npm run typecheck` (`next typegen && tsc --noEmit`) |
| Unit, daemon & PostgreSQL tests | Passed | `npm run test:coverage`: **26/26 files, 220/220 tests** (`73.7%` Stmts, `69.57%` Branch, `68.47%` Funcs, `75.18%` Lines) |
| Production builds | Passed | `Next.js 16.4.5` (`next build`): verified cleanly with CI browser E2E env (`ci.invalid.ci`) and standard CI env (`ci-publishable-key`) |
| Production browser suite & visual check | Passed | `VIDELITY_E2E_PRODUCTION=1 npm run test:e2e`: **7/7 Chromium tests passed (5.4s)** across `api.spec.ts`, `auth-gate.spec.ts`, and `phase2-studio.spec.ts` (`390x844` mobile + `prefers-reduced-motion: reduce` drawer focus trap/Escape restore/zero horizontal overflow in `1.7s`, 5-tab keyboard nav in `725ms` with mocked cloud/daemon routes); inspected `1440x900` Welcome, `1440x900` Overview, and `390x844` mobile renders visually |

## UI/UX de-slop & clean-code modularization — 2026-12-04

| Check | Result | Evidence / scope |
| --- | --- | --- |
| Skill & 2-agent execution | Completed locally | Added `.agents/skills/ui-deslop-refiner/SKILL.md` (`web-design-guidelines`, `deslop-skills`, `ui-ux-pro-max`, clean-code rules) and ran `ui-ux-deslop-designer` + `clean-code-ui-refactorer` on disjoint files (`Welcome`/`Overview` visual simplification, dead `.demo-banner*`/hero CSS removal pruning `src/app/globals.css` to `4,426` lines, WCAG AA `--sf-subtle` `#939d8c` + `tabular-nums` + `>= 44px` mobile touch targets, `episodes.tsx` split from `2,548` lines into focused modules plus `list-utils.ts` and `settings-panels.tsx`) |
| Reduced-motion mobile drawer fix | Passed | Playwright E2E caught focus remaining on `body` under `prefers-reduced-motion: reduce` because `* { transition-duration: 0.01ms !important }` put a step-end `visibility` transition on `.sf-brand`; cleared `transition: none !important` on `.sf-sidebar, .sf-sidebar *, .sf-brand` under reduced motion (`src/app/globals.css`) and added visibility check + fallback retry timer in `src/components/studio/studio-app.tsx` |
| Strict lint | Passed | `npm run lint -- --max-warnings 0`; 0 errors, 0 warnings after final code/CSS edits |
| Sequential typecheck | Passed | `npm run typecheck` (`next typegen && tsc --noEmit`) |
| Unit, daemon & PostgreSQL tests | Passed | `npm run test:coverage`: **26/26 files, 220/220 tests** (`73.7%` Stmts, `69.57%` Branch, `68.47%` Funcs, `75.18%` Lines) |
| Production builds | Passed | `Next.js 16.4.5` (`next build`): verified cleanly after final edits with both CI browser E2E env (`ci.invalid.ci`) and standard CI env (`ci-publishable-key`) |
| Production browser suite | Passed | `VIDELITY_E2E_PRODUCTION=1 npm run test:e2e`: **7/7 Chromium tests passed (4.6s)** across `api.spec.ts`, `auth-gate.spec.ts`, and `phase2-studio.spec.ts` (including `390x844` mobile + `prefers-reduced-motion: reduce` drawer focus trap / Escape restore / zero horizontal overflow in `1.8s` and 5-tab keyboard navigation in `628ms` using mocked cloud/daemon routes) |
| Whitespace & index hygiene | Passed | `git diff --check` clean (0 warnings) and `codegraph sync` up to date after final documentation edit |

## Phase 2 Hybrid Studio & Hardening — 2026-11-27

| Check | Result | Evidence / scope |
| --- | --- | --- |
| Strict lint | Passed | `npm run lint -- --max-warnings 0`; 0 errors, 0 warnings after final source edits |
| Sequential typecheck | Passed | `npm run typecheck` (`next typegen && tsc --noEmit`) |
| Unit, daemon & PostgreSQL tests | Passed | `npm run test:coverage`: **26/26 files, 220/220 tests** (`73.7%` Stmts, `69.57%` Branch, `68.47%` Funcs, `75.18%` Lines). Includes 21 PGlite tests across all 5 migrations (including `202611270001_phase2_hardening_and_v2_schema.sql`), 32 domain tests, 11 Local Companion Daemon tests with real `ffmpeg 9.1`/`ffprobe` + symlink cycle + audio/video rough-cut + CapCut export, 9 `/api/ai/veo` (`POST` & `GET`) tests, 7 OPFS/sync provider tests, and 10 Phase 2 UI tests |
| Dependency vulnerability audit | Passed | `npm audit --audit-level=high`: `found 0 vulnerabilities` |
| Production build | Passed | `Next.js 16.4.5` (`next build`): verified cleanly with CI synthetic env (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=ci-publishable-key`) and CI browser E2E env (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=ci.invalid.ci`) |
| Production browser suite | Passed | `VIDELITY_E2E_PRODUCTION=1 npm run test:e2e`: **7/7 Chromium tests passed (4.7s)** covering `api.spec.ts` (no-cloud `503`, MCP origin/auth boundaries), `auth-gate.spec.ts` (signed-out gate, `/demo` 404), and `phase2-studio.spec.ts` (desktop Edit Hub/daemon/URL sync/Rough Cut CapCut export/Veo 503 honesty/409 conflict merge, `390x844` mobile + `prefers-reduced-motion: reduce` drawer focus trap/Escape restore/zero horizontal overflow, and keyboard `ArrowLeft`/`Home`/`End` tabs + dialog Escape). Note: authenticated cloud and daemon calls in `phase2-studio.spec.ts` used Playwright route mocks (`page.route`), not live providers |
| Independent review & remediation | Passed within local scope | All post-review findings resolved and re-verified across domain/migration parity, Veo workspace check + status polling UI, provider non-conflict `409`/OPFS sync, daemon malformed URL/symlink loop/audio-only rough-cut/`--app-url`, UI stale closures/`AbortController`/drawer focus/CSS filter reflow |
| GitHub CI/CD API configuration | Configured; secrets pending | Created GitHub `production` environment (`id: 28708483627`) with `SUPABASE_PROJECT_REF=mrvlgbzsfzecgjmmldfi`; configured `main` branch protection requiring `Lint, types, unit tests, production build`, `Browser acceptance`, and `Supabase migrations and database tests` (`allow_force_pushes: false`, `allow_deletions: false`). Environment reviewer protection rule returned HTTP 422 on GitHub Free private repo; `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD` secrets remain `0` (`no secrets found`) pending owner input |
| Supabase project (`videlity`) | Active; migration pending | `supabase projects list` on 2026-11-29 confirmed project `videlity` (`ref: mrvlgbzsfzecgjmmldfi`, `ap-southeast-2`, Postgres `17.11.0.019`) is `ACTIVE_HEALTHY`. Applying migration `202611270001_phase2_hardening_and_v2_schema.sql` still awaits owner secrets (`SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD`) in GitHub `production` environment or direct CLI push |
| Vercel project (`videlity`) | Aligned for rollout | `vercel api PATCH` on 2026-11-29 updated `prj_zO3MntCniykA5x0BxBkLCmbBS9XZ` `nodeVersion` from `26.x` to `22.x` (matching `.nvmrc` `22`), and repo Git email was corrected to `ttkhiem310503@gmail.com` to prevent blocked auto-deploys; env var names `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `OWNER_EMAIL`, `NEXT_PUBLIC_APP_URL`, `SUPABASE_SECRET_KEY` are configured across `production` and `preview` (`GEMINI_API_KEY` unset per owner choice) |

## CI/CD pipeline — 2026-11-15

| Check | Result | Evidence / scope |
| --- | --- | --- |
| Workflow design | Implemented locally | `application-ci.yml`, `database-ci.yml`, and `production-migrations.yml` split application, database, and protected deployment responsibilities; application/browser/database verification uses synthetic or local-only values |
| Supabase migration deployment boundary | Implemented locally | Production targets the `production` environment for required reviewer approval, then uses `supabase link --project-ref`, a dry run, and `supabase db push --yes`; credentials are referenced only as GitHub secrets/environment variables |
| Dependency update automation | Implemented locally | `.github/dependabot.yml` schedules weekly npm and GitHub Actions update pull requests |
| Local application verification | Passed | `npm run lint`; `npm run typecheck`; `npm run test:coverage` (154 tests, 76.26% statements); `npm audit --audit-level=high` (0 vulnerabilities); synthetic production build; production browser gate (4/4 Chromium tests); targeted migration tests (18/18) |
| Supabase CLI/Docker workflow execution | Not verified | The CLI job is defined but was not run from this workstation; the targeted PGlite migration tests passed separately |
| YAML / hosted execution | Not verified | Workflow syntax was reviewed locally; no GitHub-hosted run has been observed yet |
| Live Supabase migration | Pending owner setup | `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD`, and the protected `production` environment must be configured before the manual job can run; no live migration was claimed |

## Deployment and hosted Actions check — 2026-11-17

| Check | Result | Evidence / scope |
| --- | --- | --- |
| Latest hosted `main` CI | Failed | Run [43672559512](https://github.com/khiemtt31/short-forge/actions/runs/43672559512), commit `8cf2d77476e2a246e4a4efca8d13ff4457332f78`: both jobs passed lint, typecheck, and the 154-test suite, then failed at `npm run build` because the committed workflow supplied none of the required synthetic cloud-shaped environment values |
| Local workflow correction | Passed | The replacement application workflow supplies synthetic non-routable values. Lint with zero warnings, typecheck, coverage (154/154), dependency audit (0 high-or-higher vulnerabilities), production build with the CI fixture, and browser acceptance (4/4 Chromium tests) passed on this workstation; hosted results are listed below |
| Active GitHub Actions | None observed after completed runs | The main push workflows completed; the concurrent Dependabot PR checks also completed |
| Hosted workflows | Passed | Commits `df6445edc7e3ada838d5cbefd79daab1c25af707` and `786d7347db027a000c135ccb3d7cd12280277874`: [Application CI](https://github.com/khiemtt31/short-forge/actions/runs/43917661009) passed lint, typecheck, unit tests, audit, production build, and browser acceptance; [Database CI](https://github.com/khiemtt31/short-forge/actions/runs/43917660836) passed clean migrations, database lint, and PostgreSQL authorization tests |
| Dependabot grouped development update | Incompatible proposal closed; replacement checks passed | [PR #6](https://github.com/khiemtt31/short-forge/pull/6) proposed unsupported ESLint 10 and TypeScript 7 majors and failed lint. After the ignore rules were pushed, Dependabot opened [PR #7](https://github.com/khiemtt31/short-forge/pull/7) with three updates; [Application CI](https://github.com/khiemtt31/short-forge/actions/runs/43918003146) and [Database CI](https://github.com/khiemtt31/short-forge/actions/runs/43918003281) both passed. PR #7 remains open for normal review; it was not merged |
| Public application deployment | Not verified / not observed | The repository has no GitHub deployment records or configured `production` environment; no Vercel CLI is available locally. No production URL or deployed commit could be confirmed |
| Branch protection | Not configured | GitHub returned “Branch not protected” for `main`; configure required CI checks before relying on the pipeline as a merge gate |

## Authenticated-only workspace — 2026-11-15

| Check | Result | Evidence / scope |
| --- | --- | --- |
| Demo route and sample state removal | Passed | `/src/app/demo/page.tsx` deleted; provider no longer reads or writes demo/local workspace state; first authenticated workspace is empty of fictional episodes, characters, resources, and templates; existing Supabase table and bucket identities remain unchanged |
| Approved Google account allowlist | Passed locally | `OWNER_EMAIL` accepts a comma-separated allowlist; server auth, companion auth, fresh SQL policy function, and additive migration `202611150001_approved_google_accounts.sql` compare normalized approved emails; each approved account remains user-row scoped |
| Lint | Passed | `npm run lint` completed without errors or warnings after the authenticated-only changes |
| Typecheck | Passed | `npm run typecheck` completed after clearing stale `.next` route types generated for the deleted route |
| Unit tests and coverage | Passed | `npm run test:coverage`: 154 tests in 20 files; 76.26% statements, 75.66% branches, 76.73% lines. Includes provider no-local-fallback checks, empty workspace checks, allowlist-aware auth contracts, and PostgreSQL migration coverage |
| Production build | Passed | `NEXT_PUBLIC_SUPABASE_URL=https://project.supabase.co NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=local-publishable-key OWNER_EMAIL=owner@local.test NEXT_PUBLIC_APP_URL=http://localhost:3000 SUPABASE_SECRET_KEY=local-secret-key npm run build`; Next.js 16.4.5 emitted `/` plus authenticated API/OAuth/MCP routes and no `/demo` route |
| Browser auth/API gate | Passed | `npm run test:e2e`: 4 Chromium tests; signed-out entry shows Google sign-in, `/demo` returns 404, private routes deny unconfigured access, and MCP origin/auth checks remain enforced |
| Manual desktop/mobile/accessibility review | Passed locally | Synthetic-config dev server reviewed at 1440×1000 and iPhone 13 widths with reduced motion. Google button visible/focusable, storage checklist copy present, no horizontal overflow, `/demo` returned 404; focused button text was `Sign in with Google` |
| Credentialed owner, Google Drive, ChatGPT, Dreamina, and deployment checks | Not verified | No real OAuth session, Supabase project migration, Google Drive integration, ChatGPT companion consent, Dreamina output, or Vercel deployment was claimed |

## CodeGraph integration — 2026-11-15

| Check | Result | Evidence / scope |
| --- | --- | --- |
| Package and scripts | Passed | `@colbymchenry/codegraph@1.6.2` added as a dev dependency with lockfile integrity; `codegraph:init`, `codegraph:status`, `codegraph:sync`, and `codegraph:explore` scripts run from the repository root |
| Local index | Passed | `npm run codegraph:init` indexed 81 files, 856 nodes, and 2,682 edges; `npm run codegraph:status` reported the index up to date |
| CodeGraph query and sync | Passed | `npm run codegraph:explore -- "How does companion authentication reach the MCP route?"` returned the current cross-file flow; `npm run codegraph:sync` reported no changes |
| Telemetry | Disabled | `npm exec -- codegraph telemetry off`; verified with `npm exec -- codegraph telemetry status`. This is a machine-local setting and is not committed |
| OpenCode MCP wiring | Passed locally | CodeGraph installer created `opencode.jsonc`, added its marker-fenced guidance to `AGENTS.md`, and a stdio initialize/`tools/list` handshake advertised `codegraph_explore`; restart OpenCode to load the project configuration |
| Repository verification | Historical baseline | The prior adaptation ledger recorded 160 tests; current 154-test authenticated-only results are recorded above |
| Production build | Passed with synthetic local environment shape | `NEXT_PUBLIC_SUPABASE_URL=https://project.supabase.co NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=local-publishable-key OWNER_EMAIL=owner@local.test NEXT_PUBLIC_APP_URL=http://localhost:3000 npm run build`; no real cloud credentials, migration, provider execution, deployment, or agent configuration was claimed |
| Browser / hosted CodeGraph agent flow | Not verified | The local index and CLI were verified; supported-agent MCP wiring and a fresh agent session remain explicit user-level setup |

## Videlity adaptation — 2026-11-14

Scope confirmed by the owner: rename the app to Videlity and adapt existing functionality for YouTube Shorts plus long-form videos. Pre-adaptation checkpoint: **`2082185`**. [Source diagnosis and boundaries](source-audit.md).

| Check | Result | Evidence / scope |
| --- | --- | --- |
| Recovery checkpoint | Passed | Existing implementation committed before any adaptation; private environment files excluded |
| Environment guards | Passed / expected failure | Missing configuration reports variable names only; production mode and `--require-cloud` exit 1 without opening a workspace |
| Lint | Passed | `npm run lint -- --max-warnings 0`; zero warnings |
| Typecheck | Passed | `npm run typecheck`; completed before production build |
| Unit tests and coverage | Historical baseline | The previous 160-test adaptation ledger is retained for comparison; current authenticated-only results are recorded above |
| PostgreSQL migrations / state | Passed locally | 17 tests execute all three actual migrations in PGlite with modeled Supabase Auth/Storage; includes RLS/isolation, stale saves, cancellation/replay, archival, immutable long-form briefs and the replaced function's permissions |
| Production build | Passed | `npm run build`, Next.js 16.4.5, with Supabase URL/publishable/secret/owner explicitly empty and `NEXT_PUBLIC_APP_URL=http://127.0.0.1:3100`; no cloud credentials or provider execution |
| Production browser flows | Passed | `VIDELITY_E2E_PRODUCTION=1 npm run test:e2e`: **29/29 Chromium tests**, 28.8 seconds. Includes long-form creation/reload, timings beyond 180 seconds, scene add/edit/confirmed removal, format filters, template/duplicate/export behavior, readiness, immutable snapshots, legacy storage/backups, malformed imports, cancellation and fixture-result notifications |
| Desktop / mobile / keyboard / reduced motion | Historical baseline | The previous editor review was performed before demo removal; current signed-out desktop/mobile boundary review is recorded above |
| Independent review | Passed within local scope | Reviewer inspected domain/provider/server/SQL, companion packaging/MCP/auth, editor state, format switching and documentation against `2082185`; no actionable findings. Static review does not prove hosted/provider behavior |
| Credential-pattern scan / whitespace | Passed | No unexpected matches in versionable files; two explicitly synthetic test fixtures reviewed. Private `.env` remains ignored; `git diff --check` passes |
| Hosted migration, OAuth, Dreamina, deployment | Not verified | No credentialed provider/deployment result claimed |

Environment: macOS, Node.js **22.23.1**. The pre-adaptation checkpoint and the verified Videlity adaptation are committed locally; nothing was pushed, installed into ChatGPT, migrated to a hosted database, or deployed.

Browser QA was prepared by the QA specialist and completed by the coordinator after the specialist session was interrupted. The initial browser run found four ambiguous test locators matching the application alert plus Next.js's route announcer (and the import toast). Selectors were scoped to the expected error text; the full suite then passed. No application behavior was changed to suppress those errors.

Screenshot evidence (local generated artifacts, not committed):

- `test-results/studio-desktop.png`, `test-results/studio-mobile.png`
- `test-results/long-editor-desktop-storyboard-viewport.png`, `test-results/long-editor-desktop-scenes-viewport.png`
- `test-results/long-editor-mobile-storyboard-viewport.png`, `test-results/long-editor-mobile-scenes-viewport.png`
- Matching `long-editor-{desktop,mobile}-{storyboard,scenes}.png` full-page captures. Viewport captures confirm fixed desktop navigation, which Chromium can omit from long full-page captures.

The following 2026-11-08 ledger is retained as **historical baseline evidence**, not a claim that the Videlity changes have already passed those checks.

## Historical ShortForge baseline

Local implementation evidence was refreshed on **2026-11-08**. The integrated source passes the checks below. Hosted account connections and deployment remain phase-one acceptance steps after the owner configures the environment; no external pass is inferred from local source or mocks.

## Automated and local evidence

| Check                                 | Result                    | Evidence / scope                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Environment checker, no configuration | Superseded                | Current development behavior reports missing variable names and exposes only the sign-in/setup boundary; it does not permit workspace/sample data                                                                                                                                                                                 |
| Environment checker, strict cloud     | Passed expected failure   | `node scripts/check-env.mjs --require-cloud` exits 1 with empty configuration                                                                                                                                                                                                                                                       |
| Lint                                  | Passed                    | `npm run lint -- --max-warnings 0`; no errors or warnings.                                                                                                                                                                                                                                                                          |
| Typecheck                             | Passed                    | `npm run typecheck`; Next.js type generation and strict TypeScript; run before build.                                                                                                                                                                                                                                               |
| Unit tests and coverage               | Passed                    | `npm run test:coverage`: 101 tests in 16 files. Selected core coverage: 70.72% statements, 71.01% branches, 71.71% lines. Includes domain, owner/auth, MCP protocol, uploader, stale writes and production-env expansion checks. External provider I/O remains unverified.                                                          |
| PostgreSQL migration/state tests      | Passed locally            | 14 tests execute both actual migrations in PostgreSQL WASM (PGlite), with modeled Supabase Auth/Storage schemas. Covers RLS/owner isolation, CAS, duplicate runs, cancellation/replay, metadata-bound archival and preservation of newer drafts. Not a hosted Supabase migration.                                                   |
| Production build                      | Historical baseline        | Previous build evidence mentioned the deleted demo route; current production-build evidence is recorded in the authenticated-only section after rerun.                                                                                                                                                                              |
| Desktop browser flows                 | Passed                    | 17/17 Playwright tests against the production build (`SHORTFORGE_E2E_PRODUCTION=1 npm run test:e2e`), 14.3 seconds. Episode persistence/search, resources, characters, templates, backups, readiness, cancellation, creator-attached result, notifications and draft guards. Desktop screenshot: `test-results/studio-desktop.png`. |
| Mobile, keyboard, reduced motion      | Passed                    | 390×844 mobile and 1440×1000 desktop screenshots inspected; keyboard tabs, navigation focus trap/Escape restoration, reduced motion and 320px long-title reflow checked. Mobile screenshot: `test-results/studio-mobile.png`.                                                                                                       |
| Independent review                    | Passed within local scope | QA reviewed auth, SQL/RPC, storage, callbacks, archival and data-loss paths. Stale refresh, template draft loss, navigation guards, focus, upload cleanup, old active-run visibility, filename rules and live DB owner enforcement for MCP were corrected. No remaining actionable defect found in reviewed source/tested flows.    |
| GitHub CI                             | Not run in GitHub         | Workflow source is not a hosted run                                                                                                                                                                                                                                                                                                 |

## Credentialed cloud checks

These require the owner's configured Supabase/Google accounts and are **not yet verified**.

1. Apply all four migrations listed in [database setup](database.md), including `202611140001_videlity_video_formats.sql` and `202611150001_approved_google_accounts.sql`, to the intended development project and configure `shortforge_auth_config.owner_email` to match `OWNER_EMAIL`; record project/environment, never secret values. An existing installation applies only pending migrations without renaming/resetting cloud data.
2. Configure Google and sign in as `OWNER_EMAIL`. Create/edit a real episode, reload, and confirm persistence. Sign out: private APIs reject access.
3. Sign in with a different verified Google account. Confirm all private workspace/file/run routes deny it and no owner data appears.
4. Upload a supported image and video through direct private storage. Open/download after reload. Try another owner's path, an unreferenced path, unsupported MIME, oversized metadata, and unauthenticated download.
5. Edit the same workspace from two tabs. Save tab A then tab B. Confirm B receives a conflict and retains its local edits; no silent overwrite.
6. Export metadata, change a harmless draft, import the export, and verify the intended restore. Invalid JSON/IDs/URLs must leave existing data intact. Confirm originals remain separately backed up.
7. Complete both a Short's two-part inputs and a long-form video's scene-prompt inputs; save/reload each and verify format, ratio, runtime, and prompts. Queue each, then try queueing it again. Confirm only one active run per episode and immutable brief snapshots. Verify the additive migration permits a brief over 30,000 characters within the new 120,000-character bound.
8. Cancel a run and submit a late progress/completion update. Confirm it stays cancelled. Retry an identical real completion callback and confirm one result/notification.

## Real ChatGPT / Dreamina checks

These require the final HTTPS origin, native OAuth setup, the owner's ChatGPT account, and Dreamina availability. They are **not yet verified**.

1. Fetch protected-resource metadata publicly. Confirm the exact MCP audience and Supabase issuer. Missing/invalid bearer tokens fail private MCP calls.
2. Add the MCP connection in ChatGPT, complete owner consent, and call `get_profile`. Record the returned account match without storing credentials.
3. Read an episode and a private reference through tools; authorize a draft edit and verify its saved revision in the app. A stale revision must conflict.
4. Ask ChatGPT to execute one queued run with the already-authorized Dreamina workflow. Observe real provider progress and return an actual usable output.
5. Keep Videlity open and verify status/notification refresh for both formats. Foreground polling is approximately 15 seconds, with additional focus/visibility refresh; it is not guaranteed push delivery when the browser is closed.
6. Review returned media. If the result is an external link, upload the original to Resources and confirm private stored-file access after reload.
7. Revoke the companion grant and confirm refresh/reconnection is denied without new consent. Existing access tokens may remain valid until expiry; verify denial after that lifetime too. Confirm app sign-out alone is not documented as grant revocation.

## Public deployment checks

Deployment is **not yet verified**. The owner has not supplied/configured production environment values in this repository.

- Record the real Vercel production URL and deployed commit.
- Open the URL from a signed-out/incognito browser; verify the sign-in/setup boundary and confirm no workspace data or `/demo` route is available.
- Complete production owner login and callback, file round-trip, workspace save, and companion consent on the real hostname.
- Confirm production secrets were not attached to untrusted previews or committed to GitHub.
- Confirm the GitHub CI result and Vercel Git deployment correspond to the same reviewed commit.
- Confirm rollback to the previous compatible deployment is available before a later release.

## Release record

| Field                       | Value                                                                                                       |
| --------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Source checkpoint           | `2082185` — pre-Videlity implementation; no push/deployment requested                                        |
| Production URL              | Not deployed; configure accounts and follow the deployment runbook                                          |
| Supabase migration applied  | Pending owner setup                                                                                         |
| Google owner access         | Pending owner setup                                                                                         |
| Companion consent/tool call | Pending owner setup                                                                                         |
| Real Dreamina output        | Pending owner setup                                                                                         |
| Final local verification    | Lint, strict types, 101 tests, both SQL migrations, production build and 17 production browser tests passed |

## Reviewed limits

- Run collections include the most recent 200 plus active runs (up to the 1,000-episode bound). Notifications include the most recent 200 plus up to 1,000 unread entries. Older terminal runs remain in the database and can be fetched by exact MCP run ID; the UI has no unlimited-history pagination.
- HTTP polling checks foreground production state about every 15 seconds and on focus/visibility changes. No closed-browser push, email, renderer, cleanup scheduler, or automatic YouTube publisher is configured.
- The environment guard validates production-specific file priority and variable expansion before compilation, rejects misplaced privileged public keys without printing values, and requires cloud configuration for production builds.
- `npm audit` reports zero known vulnerabilities for the installed lockfile. GitHub Actions references are pinned to verified v7 commit hashes; hosted workflow execution is still unverified.
- The companion package requires a real reachable HTTPS deployment and verified OAuth discovery before packaging. No placeholder package was uploaded or installed.

## Simplified UI, forced-click onboarding, and Google Flow / Flow Music (2026-12-19)

- Removed search inputs, dropdown filters, bin-chip strips, and run status segmented filters from `Ideas`, `Edit Hub`, `Resources`, and `Production`.
- Replaced verbose section subtitles, cheesy headings, and redundant callout banners with concise titles and accessible hover/focus/tap `HelpTip` tooltips across Overview, Ideas, Edit Hub, Resources, Characters, Templates, Production, Settings, and Episode Editor tabs.
- Added an interactive, action-gated 6-step onboarding tutorial (`OnboardingTour`) that spotlights each real control, blocks clicks outside the active target (pulsing the highlight ring), portals cleanly above open `<dialog>` modals, auto-launches once for empty workspaces, supports skipping/local persistence, and can be replayed from the topbar compass button.
- Connected **Google Flow / Veo** (`https://flow.google`) and **Google Flow Music / Lyria** (`https://flowmusic.google`) cleanly via sidebar quick links, Settings setup sections, copyable prompt packs, per-episode `musicCues`, Rough cut audio-track handoff, and an optional server-only `POST /api/ai/lyria` route returning `503 LYRIA_API_UNCONFIGURED` when `GEMINI_API_KEY` is absent (no cookies, embedded consumer sessions, or fabricated outputs).
- **Verified locally:** `npm run lint` passed, `npm run typecheck` passed, `npm test` passed (`28` files, `229` tests including `POST /api/ai/lyria` and `MusicCuesSection`), `npm run build` passed, and `npm run test:e2e` passed (`9` Playwright tests including Edit Hub hover tooltip, removed filters, 390px reduced-motion mobile checks, and the full 6-step forced-click onboarding flow).
- **Still pending live credentials:** Real billed `GEMINI_API_KEY` calls against Google Veo and Lyria APIs, plus owner-authenticated Google Flow / Flow Music sessions.

## Google-only creative ecosystem & 10-step Short build-and-export tutorial (2026-12-20)

- Removed Dreamina and ChatGPT UI, handoff dialogs, companion settings panels, and active AI provider options across the studio (`Welcome`, `Settings`, `Production`, `EditHub`, `CharacterDialog`, `RoughCut`, `ConflictMergeDialog`, `EpisodeEditor`, `BriefDialog`, `AiScenesSection`, and `buildProductionBrief` / `productionReadiness` copy). Retained legacy internal `dreamina` schema compatibility so existing Supabase drafts load safely without destructive migrations.
- Replaced the `Dreamina prompts` tab with **Flow & Music** and **ChatGPT handoff** with **Google Flow handoff** (`https://flow.google` and `https://gemini.google.com/`), keeping the full creative workflow within Google Flow / Veo, Google Flow Music / Lyria, Gemini, YouTube, Supabase private storage, and local rough-cut / CapCut export.
- Upgraded `OnboardingTour` to a 10-step forced-click Short builder tutorial (`New idea` → user-entered title → `Create idea` → user-entered `Opening hook` → `Storyboard` → `Flow & Music` → `Copy Google Flow / Veo prompt pack` → `Rough cut & CapCut` → `Add clip` → `Manifest JSON` export) with a progress bar and `Field` `data-tour` forwarding on multiline inputs.
- **Verified locally:** `npm run lint` passed, `npm run typecheck` passed, `npm test` passed (`29` files, `243` tests), `npm run build` passed, and `npm run test:e2e` passed (`9` Playwright tests including the 10-step Short build-and-export tutorial verifying a real `.json` download).
- **Still pending live credentials:** Real billed `GEMINI_API_KEY` calls against Google Veo/Lyria APIs and owner-authenticated Google Flow / Flow Music sessions.

## UI deslop, collapsible icon rail, sticky readiness bar, and high-contrast neutral dark palette (2026-12-20)

- **Collapsible Icon-Rail Sidebar (`src/components/studio/studio-app.tsx`):** Removed all 4 uppercase `.nav-group` headers (`WORKSPACE`, `CREATE`, `STUDIO`, `GOOGLE STUDIOS`) and redundant `"Private studio"` / `"Personal studio"` labels, replaced group separators with thin `.nav-divider` rules, and added a desktop collapsible icon rail (`68px` collapsed default with floating hover/focus tooltips and expand/collapse toggle) while keeping the full mobile drawer (`#studio-navigation`) focus trap and `Escape` restoration intact.
- **Top Sticky Bar (`src/components/studio/episode-editor.tsx`):** Removed `.editor-aside` and cliché readiness filler copy; replaced the right panel with a full-width `.editor-layout` and `.editor-sticky-bar` containing status/format metadata, a compact `X/7 Ready` pill with hover/click checklist popover, `Save episode`, primary `Queue` (`aria-label="Queue production"`), and a `•••` overflow menu (`Preview handoff`, `Save as template`, `Export episode JSON`).
- **Single-Row Section Headers, Minimal Empty States & Compact Constraints (`ai-scenes-panel.tsx`, `music-panel.tsx`, `episode-prompts-tab.tsx`, `mention-field.tsx`, `ui.tsx`):** Shortened section headings to `Scenes` and `Music` with inline `ⓘ` `HelpTip` triggers and single-row right actions (icon-only `Open External` and `Copy Prompt Pack` with hover/focus tooltips + `+ Add`), replaced empty-state paragraphs with centered `+ Add scene` / `+ Add cue` ghost buttons, and renamed negative constraints to `Constraints` with an `ⓘ` tooltip for the 20-second timing reconciliation note.
- **High-Contrast Neutral Dark Palette (`globals.css`, `layout.tsx`, `consent.module.css`):** Switched surfaces and borders from muted burgundy-on-black to neutral dark (`#0F0F11` background, `#18181B` cards, `#27272A` borders, `#F4F4F5` / `#A1A1AA` WCAG AA text) and reserved crimson (`#C91D2F` / `#E83B4A`) strictly for primary CTAs, focus rings, and destructive/error states.
- **Verified locally:** `npm run lint -- --max-warnings 0` passed, `npm run typecheck` passed, `npm test` passed (**29/29 files, 246/246 tests**), `next build` passed cleanly with CI browser env (`ci.invalid.ci`), `VIDELITY_E2E_PRODUCTION=1 npm run test:e2e` passed (**10/10 Chromium tests** including mocked cloud/daemon workflows, `390x844` reduced-motion mobile drawer, keyboard tab traversal, 10-step Short onboarding tutorial, and `@mention` tagging), and desktop (`1440x900`) plus mobile (`390x844`) UI captures were inspected visually.
- **Still pending live credentials:** Real billed `GEMINI_API_KEY` calls against Google Veo/Lyria APIs and owner-authenticated Google Flow / Flow Music sessions.

## Reusable sources (`model`, `background`, `action`, `voice`, `music`) & `@` prompt tagging (2026-12-20)

- Added first-class `model`, `background`, and `action` resource/bin categories alongside `character`, `voice`, and `music` in `src/lib/domain.ts` and `src/components/studio/edit-hub.tsx`.
- Added `MentionField` (`src/components/studio/mention-field.tsx`), providing accessible `@` autocomplete across Characters and Resources in Flow & Music prompts, AI scenes, music cues, and Storyboard beat visual/dialogue/audio fields, with live tagged-source pills and automatic continuity expansion (`appendMentionContext`, `buildGoogleFlowPromptPack`, `buildGoogleFlowMusicPromptPack`).
- **Verified locally:** `npm run lint` passed, `npm run typecheck` passed, `npm test` passed (`29` files, `245` tests), `npm run build` passed, and `npm run test:e2e` passed (`10` Playwright tests including creating a reusable Background source and tagging it with `@` inside a Flow prompt).
