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
