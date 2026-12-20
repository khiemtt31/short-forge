# Videlity

A private, English-only production hub for **Oops Protocol YouTube Shorts (`9:16`) and long-form (`16:9`) videos** — combining hybrid offline-first storage, centralized edit bins, a local FFmpeg companion daemon, rough-cut timeline + CapCut handoff, and multi-provider AI scene planning.

Built with Next.js App Router, TypeScript, HeroUI, Motion, and Supabase, locked down to approved owner accounts (`OWNER_EMAIL`).

## Quick access links

| Resource | Link | Notes |
| --- | --- | --- |
| **Production App** | [videlity.vercel.app](https://videlity.vercel.app) | Owner Google sign-in required; private workspace |
| **Local Studio** | [localhost:3000](http://localhost:3000) | After `npm run dev` with `.env.local` |
| **GitHub Repo & Actions** | [khiemtt31/short-forge](https://github.com/khiemtt31/short-forge/actions) | PR checks (`Application CI`, `Database CI`) & manual migrations |
| **Vercel Project** | [videlity on Vercel](https://vercel.com/ttkhiem310503-gmailcoms-projects/videlity) | Auto-deploys `main` on Node.js 22 |
| **Supabase Project** | [videlity (`mrvlgbzsfzecgjmmldfi`)](https://supabase.com/dashboard/project/mrvlgbzsfzecgjmmldfi) | Postgres, Auth, Storage (`shortforge-assets`), OAuth |

## Run locally

Requires **Node.js 22** (`.nvmrc`) and `npm`. Optional local video processing also uses `ffmpeg` and `ffprobe`.

```sh
npm install
cp .virtual.env .env.local   # Add your Supabase URL, keys, and OWNER_EMAIL
npm run dev                  # Interactive foreground Next.js dev server
```

Or manage background dev services with `./dev.sh` (validates `.env*`, tracks PIDs/ports in `.artifacts/dev/`, and redacts sensitive tokens from logs):

```sh
./dev.sh start               # Start Next.js dev server in background (default port 3000)
./dev.sh start --daemon      # Start Next.js + Local Companion Daemon together
./dev.sh status              # Show running/stopped status, PIDs, URLs, and log paths
./dev.sh logs                # Print redacted web/daemon logs (add --follow to stream)
./dev.sh restart             # Restart managed services cleanly (preserves daemon state)
./dev.sh stop                # Stop all managed dev services and child workers
```

To run the **Local Companion Daemon** standalone (files over `100 MiB` up to `50 GiB`, FFmpeg proxy/rough-cut rendering, and two-layer CapCut export packages) from either localhost or production:

```sh
npm run daemon -- --app-url=https://videlity.vercel.app
```

Copy the loopback URL (`http://127.0.0.1:47821`) and pairing token (`~/.videlity-daemon/token`, mode `0600`) into **Studio → Channel & settings**.

## Key capabilities

- **Hybrid storage & offline sync:** Drafts save to browser OPFS/IndexedDB when offline (`Local ahead`) and sync cleanly with Supabase using optimistic revisions + side-by-side merge UI (`ConflictMergeDialog`).
- **Centralized Edit Hub:** Reusable cross-format bins (`B-roll`, `SFX`, `Music`, `Overlay`, `Hook`, `Character ref`, `AI take`, `Voiceover`, `Other`) shared across Shorts (`5–180s`) and long-form (`5–43,200s`) episodes.
- **Rough-cut timeline & CapCut export:** Non-destructive storyboard-linked clips, local FFmpeg MP4 preview renders, `.srt` subtitles, `timeline.edl`, ordered asset folders, and manifest JSON.
- **AI workflow & integrations:** Separate ChatGPT Plus MCP integration for Dreamina (`POST /api/mcp`), copyable Google Flow / Veo prompt packs, and optional server-only `GEMINI_API_KEY` Veo 2 polling (`/api/ai/veo`, disabled cleanly without API billing when unset).

## Checks & CI/CD pipeline

```sh
npm run lint
npm run typecheck
npm run test:coverage
npm run build
VIDELITY_E2E_PRODUCTION=1 npm run test:e2e
```

1. **Pull requests → `main`:** Protected by GitHub branch rules requiring `Application CI` (lint, sequential typecheck, coverage, dependency audit, build, Chromium E2E) and `Database CI` (ephemeral Postgres migrations, lint, PostgreSQL policy tests).
2. **Merge → `main`:** Triggers Vercel Production build on Node.js 22 **and** `Database CI`'s `Push migrations to hosted Supabase` job (`supabase db push --remote --yes` using `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, and `production` `SUPABASE_PROJECT_REF`).
3. **Manual fallback:** **Actions → Production database migrations** (`workflow_dispatch`) stays available for standalone dry-run/apply checks.

## Documentation

- [Visual architecture & flows](docs/visual-architecture.md) · [Documentation index](docs/README.md) · [Architecture](docs/architecture.md) · [Phase 2 specs](docs/development/01-PHASE2-ARCHITECTURE.md)
- [Environment setup](docs/environment.md) · [Supabase database](docs/database.md) · [API contracts](docs/api.md)
- [ChatGPT companion](docs/companion.md) · [Local daemon guide](docs/development/03-PHASE2-DAEMON-AND-EDITOR-SPEC.md)
- [Deployment runbook](docs/deployment.md) · [Testing strategy](docs/testing.md) · [Acceptance evidence](docs/acceptance.md)
- [Agile backlog](docs/backlog.md) · [Operations & recovery](docs/operations.md)
