# Videlity agent contract

Read this file and the relevant documentation before planning or editing. Preserve the user's scope: Videlity, an English-only, personal Oops Protocol production hub for YouTube Shorts and long-form videos using Next.js, HeroUI, Motion, and Supabase. Use the user's ChatGPT Plus session through the companion integration; do not replace it with a billed OpenAI API or pretend a ChatGPT/Dreamina session is embedded. Preserve legacy drafts and the existing Supabase table/bucket identities when rebranding.

## Delivery and roles

The coordinator owns architecture, shared contracts, integration, and final evidence. Delegate bounded work to the frontend builder, backend builder, integration specialist, QA, and independent reviewer. Assign disjoint files. Keep dependent steps sequential and integrate before verification. Role definitions live in `.codex/agents/` and `docs/agents.md`.

Update relevant docs, backlog status, and verification evidence with each material change. Check security boundaries in both app routes and MCP tools. No privileged key or OAuth token may enter client code, browser storage, logs, documentation, or commits. Real cloud data requires an explicitly approved Google account; missing setup never becomes a sample-data or cloud-auth bypass.

## Verification, auto-commit, and push workflow

Run lint, typecheck, meaningful unit tests, and production build. Run build and typecheck sequentially because Next.js generates types. Verify browser flows at desktop and mobile sizes; test keyboard and reduced motion. Test isolation, concurrency conflicts, cancelled jobs, duplicate callbacks, invalid links, and malformed imports. Record actual results and outstanding credentialed checks in `docs/acceptance.md`. Do not claim live deployment, Supabase migration, ChatGPT consent, or Dreamina generation without observing it.

Whenever the user asks to code, refactor, fix, or document features, automatically commit the verified changes using Conventional Commits and push them to `origin` once checks pass (`lint`, sequential `typecheck`/`tests`/`build`/browser checks for code changes; `git diff --check` and link/config checks for doc-only edits), unless the user explicitly asks to leave changes uncommitted or local-only. Because `main` enforces required CI status checks, commit on a descriptive branch (`feat/`, `fix/`, `refactor/`, `docs/`), push to `origin`, open a PR with `gh pr create`, wait for all required checks to pass, and merge cleanly to `main` so Vercel and hosted Supabase stay in sync. Before staging, inspect `git status --short` and never include `.env*`, secrets, unrelated dirty work, or unauthorized integrations. Keep all examples and environment templates free of real credentials.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- CODEGRAPH_START -->
## CodeGraph

In repositories indexed by CodeGraph (a `.codegraph/` directory exists at the repo root), reach for it BEFORE grep/find or reading files when you need to understand or locate code:

- **MCP tool** (when available): `codegraph_explore` answers most code questions in one call — the relevant symbols' verbatim source plus the call paths between them, including dynamic-dispatch hops grep can't follow. Name a file or symbol in the query to read its current line-numbered source. If it's listed but deferred, load it by name via tool search.
- **Shell** (always works): `codegraph explore "<symbol names or question>"` prints the same output.

If there is no `.codegraph/` directory, skip CodeGraph entirely — indexing is the user's decision.
<!-- CODEGRAPH_END -->
