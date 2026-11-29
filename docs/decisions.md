# Architecture decisions

## ADR-001 — Next.js App Router and animated component library

**Accepted.** Use the current stable Next.js package at initialization, TypeScript, HeroUI, and Motion. Initial resolved versions are Next.js 16.4.5, React 19.3.0, and HeroUI 3.2.7; the lockfile is authoritative. This meets the requested Vercel deployment path and avoids introducing shadcn. Updates go through CI and browser regression checks; never float the production lockfile to an untested canary.

## ADR-002 — Supabase as the persistent store

**Accepted.** Use Supabase Auth, PostgreSQL, and private Storage. Keep related creative workspace data in one validated/versioned document for atomic saves. Keep asynchronous run/notification records separate to avoid clobbering callback updates. This favors a personal workspace with straightforward export; a large multi-user collaboration product would need a fresh concurrency/data-model decision.

## ADR-003 — External ChatGPT companion

**Accepted.** Keep ChatGPT Plus and Dreamina execution in the user's separately authorized session, with MCP tools connecting it to Videlity. Do not silently substitute paid OpenAI API usage or simulate embedded chat. Hosted inference access and external Dreamina availability cannot be provisioned from source code alone.

## ADR-004 — Native OAuth instead of custom tokens

**Accepted.** Use Supabase's OAuth server, dynamic registration, PKCE, and consent APIs. Bind tokens to the exact MCP audience with a custom access-token hook. Avoid an application-built token/refresh-token database. This requires dashboard configuration and credentialed consent testing. The app's Google login and the companion grant remain separate authorizations.

## ADR-005 — Durable assets through direct private uploads

**Accepted.** Upload browser files directly to private Supabase Storage using an authorized signed upload target. This avoids Vercel request-body limits for video files. Keep original file paths as metadata; generate short-lived download URLs on demand. HTTPS provider result links are not automatically archived binaries. Companion upload tools can transfer actual local outputs directly to Storage, verify them, and atomically archive one resource per prepared request. Durable result IDs resolve fresh private links on open.

## ADR-006 — Evidence-based release gate

**Accepted.** Local automated checks, browser checks, cloud migration, provider consent, real generation, and public deployment are distinct evidence. Record each separately. A build without credentials is useful deployment proof for source compatibility; it does not prove account access or a successful production run.

## ADR-007 — Narrow patched lint dependency

**Accepted.** Override `minimatch` only beneath `@typescript-eslint/typescript-estree` to `^11.0.5`. The initializer resolves an affected 10.x version; the upstream advisory GHSA-g3hv-75wg-m249 identifies 11.0.1 as patched. The parser uses the compatible named `minimatch` export. Preserve Next.js 16.4.5 instead of the audit tool's proposed major downgrade. Lint and type checks verify this override; remove it when the upstream dependency includes a patched version.

## ADR-008 — Videlity and explicit video formats

**Accepted, 2026-11-14.** The owner confirmed adapting the existing app for both Shorts and long-form YouTube, not replacing the working stack. Preserve the pre-adaptation implementation at commit `2082185`. Add a format discriminator, paired aspect ratio, format-aware runtime bounds, and long-form scene prompts. Retain v1 import compatibility through parse defaults and keep historical prompt fields. Keep database/bucket identifiers and existing owner authorization stable; use an additive migration for notification copy and the larger bounded brief. A format change must not silently delete content. This expands planning and handoff, not hosted rendering, automatic YouTube publishing, or embedded paid inference.

## ADR-009 — Hybrid local-first storage and optimistic conflict resolution

**Accepted (Target Phase 2), 2026-11-26.** Evolve persistence behind a `WorkspaceRepository` seam. Local disk (via the Local Companion Daemon) or browser OPFS stores offline workspace drafts and >100 MiB media files, while Supabase remains the cloud sync store for workspace metadata, runs, notifications, and selected assets `<=100 MiB`. Preserve `shortforge_auth_config`, `shortforge-assets`, `shortforge:file-cleanup:…`, and schema v1 compatibility. Concurrent local edits and Supabase/ChatGPT MCP updates must never silently overwrite one another: surface a side-by-side merge/conflict UI using optimistic revisions. See [02-PHASE2-DATA-AND-STORAGE-SPEC.md](development/02-PHASE2-DATA-AND-STORAGE-SPEC.md).

## ADR-010 — Lightweight local companion daemon for disk and native FFmpeg

**Accepted (Target Phase 2), 2026-11-26.** Keep the Next.js web app deployable on Vercel (and locally), and delegate disk folder indexing, byte-range media streaming, proxy/thumbnail generation, and rough-cut FFmpeg rendering to an optional loopback-bound (`127.0.0.1`) Local Companion Daemon. Require pairing-token auth, strict `Origin` validation, and canonical path jailing inside the owner-chosen workspace directory. Never place Supabase secret keys, OAuth refresh tokens, or provider cookies in the daemon. See [03-PHASE2-DAEMON-AND-EDITOR-SPEC.md](development/03-PHASE2-DAEMON-AND-EDITOR-SPEC.md).

## ADR-011 — Centralized cross-format edit hub, rough-cut assembly, and CapCut handoff

**Accepted (Target Phase 2), 2026-11-26.** Elevate editing through shared cross-format media bins (B-roll, SFX, music beds, overlays, hooks, character refs, AI takes) reusable across both 9:16 Shorts and 16:9 long-form episodes, paired with a storyboard-linked rough-cut timeline and take comparison. Primary final editing targets **CapCut** via a portable two-layer export package (ordered asset folders + `.srt` captions + timeline interchange/manifest) rather than relying solely on undocumented CapCut internal project formats.

## ADR-012 — Multi-provider AI video pipeline (Dreamina + Google Flow/Veo)

**Accepted (Target Phase 2), 2026-11-26.** Support both Dreamina (via ChatGPT MCP) and Google Flow/Veo through a unified per-scene prompt/take data model while preserving legacy `dreamina` fields. Consumer Google AI subscriptions are handled through authorized external handoff (structured prompt packs, reference frames, and local clip re-import) without cookie scraping or session spoofing. Direct in-app Veo API generation is an optional future path requiring an explicit server-side `GEMINI_API_KEY` / Vertex AI configuration.

## ADR-013 — Two-stage reviewed migration gate and Phase 1 hardening

**Accepted (Target Phase 2), 2026-11-26.** Address the security, data-integrity, and CI findings from [00-CURRENT-STATE.md](development/00-CURRENT-STATE.md) as Phase 2 prerequisites: split production migration dry-run and apply into separately approved stages with GitHub `production` environment and branch protection, remove `login_hint` owner email disclosure from `POST /api/auth/sign-in`, align PostgreSQL/import reference validation with `src/lib/domain.ts`, fix MCP `destructiveHint` and `403 insufficient_scope` responses, make asset cleanup atomic with references, and restore authenticated Playwright QA coverage.
