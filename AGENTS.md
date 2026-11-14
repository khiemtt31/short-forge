# Videlity agent contract

Read this file and the relevant documentation before planning or editing. Preserve the user's scope: Videlity, an English-only, personal Oops Protocol production hub for YouTube Shorts and long-form videos using Next.js, HeroUI, Motion, and Supabase. Use the user's ChatGPT Plus session through the companion integration; do not replace it with a billed OpenAI API or pretend a ChatGPT/Dreamina session is embedded. Preserve legacy drafts and the existing Supabase table/bucket identities when rebranding.

## Delivery and roles

The coordinator owns architecture, shared contracts, integration, and final evidence. Delegate bounded work to the frontend builder, backend builder, integration specialist, QA, and independent reviewer. Assign disjoint files. Keep dependent steps sequential and integrate before verification. Role definitions live in `.codex/agents/` and `docs/agents.md`.

Update relevant docs, backlog status, and verification evidence with each material change. Check security boundaries in both app routes and MCP tools. No privileged key or OAuth token may enter client code, browser storage, logs, documentation, or commits. Real cloud data requires owner authentication; demo mode contains sample data only and never becomes a cloud-auth bypass.

## Verification and completion

Run lint, typecheck, meaningful unit tests, and production build. Run build and typecheck sequentially because Next.js generates types. Verify browser flows at desktop and mobile sizes; test keyboard and reduced motion. Test isolation, concurrency conflicts, cancelled jobs, duplicate callbacks, invalid links, and malformed imports. Record actual results and outstanding credentialed checks in `docs/acceptance.md`. Do not claim live deployment, Supabase migration, ChatGPT consent, or Dreamina generation without observing it.

Use conventional commits if commits are requested. Never overwrite unrelated work or publish/install integrations without authorization. Keep all examples and environment templates free of real credentials.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
