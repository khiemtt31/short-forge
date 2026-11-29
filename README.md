# Videlity

An English-only production hub for **Oops Protocol YouTube Shorts and long-form videos**: ideas, characters, reference assets, sourced facts, storyboards, Dreamina prompts, production handoffs, and returned results in one workspace.

Built with Next.js App Router, TypeScript, HeroUI, Motion, and Supabase. The hosted workspace is private to the explicitly approved Google accounts.

## Run locally

Use Node.js 22.12 or newer within the Node 22 line and npm. From the repository root:

```sh
npm install
cp .virtual.env .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Review [`.virtual.env`](.virtual.env) before adding credentials. The app does not open a sample workspace when cloud configuration is missing; configure Supabase and sign in with an approved Google account. Follow [environment setup](docs/environment.md) and [database setup](docs/database.md) for the private workspace.

Supabase is the canonical store for workspace records, production state, and private assets. The app does not use browser `localStorage` as workspace storage and does not currently request Google Drive access. A future Drive backup can use a dedicated OAuth flow and an app-owned `/videlity` folder without placing Google tokens in browser storage.

## ChatGPT Plus and Dreamina

The companion links your **separate ChatGPT session** to Videlity through authenticated MCP tools. Prepare a brief here, brainstorm and execute in ChatGPT using your authorized Dreamina workflow, then report actual progress/results back to the app. Where the external session can transfer downloaded files, the companion can archive originals directly into private Supabase Storage and return durable resource IDs. [Connect the companion](docs/companion.md).

ChatGPT itself is not embedded. Hosted use of ChatGPT plan inference requires OpenAI access; having a Plus subscription alone does not provision that access. No OpenAI API key, ChatGPT cookies, or Dreamina credentials are collected by this repository. See [integration boundaries](docs/architecture.md#integration-boundaries).

## Two video formats, one workspace

- **YouTube Shorts:** vertical 9:16, 5–180 seconds, retaining the existing two-part prompt workflow.
- **Long-form YouTube:** landscape 16:9, a 10-minute starting template, longer storyboards, and an expandable scene-prompt list. Planning supports up to 12 hours; this is not a renderer or a guarantee of provider/account upload limits.
- Format is preserved in templates, duplicates, backups, and production snapshots. Changing format never silently truncates a storyboard.
- Existing version-one Shorts backups remain readable. Existing authenticated Supabase records are preserved during the Videlity rebrand.
- Existing Supabase table and bucket names stay unchanged. Apply the new additive migration in [database setup](docs/database.md); do not rename or reset cloud storage.

Long-form production requires provider-supported clips and external editing/assembly. Private uploads remain limited to **100 MiB per file**; larger masters can be retained externally as HTTPS references. Videlity does not automatically render, upload, schedule, or publish videos to YouTube.

## Verify changes

```sh
npm run lint
npm run typecheck
npm run test:coverage
npm run build
```

Run typecheck and build sequentially. [Acceptance evidence](docs/acceptance.md) distinguishes automated/local verification from Supabase, OAuth, ChatGPT, Dreamina, and public deployment checks.

## Deploy and maintain

- [Documentation index and SDLC](docs/README.md)
- [Source audit and Videlity adaptation](docs/source-audit.md)
- [GitHub → Vercel deployment](docs/deployment.md)
- [Agent roles and handoffs](docs/agents.md)
- [Product requirements and acceptance criteria](docs/product.md)
- [Agile backlog](docs/backlog.md)
- [Operations and recovery](docs/operations.md)
- [Current-state audit (2026-11-24)](docs/development/00-CURRENT-STATE.md)
- [Phase 2 target architecture (hybrid storage, edit hub, daemon, CapCut, Flow/Veo)](docs/development/01-PHASE2-ARCHITECTURE.md)

The repository includes GitHub CI and project-local Codex roles. No deployment or provider account connection should be treated as complete until its credentialed acceptance checks have passed. Phase 2 specifications under `docs/development/` describe planned updates not yet implemented in source code.
