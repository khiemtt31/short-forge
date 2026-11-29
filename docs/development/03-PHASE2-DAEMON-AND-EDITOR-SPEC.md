# Phase 2 local daemon, CapCut handoff, and AI video specification

> **Status:** Planned target specification (2026-11-26). None of these capabilities exist in Phase 1 (`47ec07a`).

## 1. Local Companion Daemon

### Why a daemon instead of server-side or Wasm-only FFmpeg

- Vercel serverless functions have strict execution timeouts, ephemeral filesystems, and payload limits unsuitable for >100 MiB video masters or FFmpeg rendering.
- Browser-only `ffmpeg.wasm` cannot read arbitrary multi-gigabyte folders on disk without copying into browser memory and is significantly slower for 1080p/4K long-form timelines.
- A lightweight **Local Companion Daemon** (Node.js CLI/service invoking local `ffmpeg` / `ffprobe`) bridges the hosted or local Next.js UI directly to the creator's workstation disk.

### Security and pairing model

1. **Loopback only:** Binds strictly to `127.0.0.1:<port>` (never `0.0.0.0`).
2. **Origin allowlist:** Rejects requests whose `Origin` does not match `NEXT_PUBLIC_APP_URL` or `http://localhost:3000`.
3. **One-time pairing token:** At startup, the daemon generates a high-entropy bearer secret stored locally (never committed or sent to Supabase). The browser owner pastes/pairs the token once per workstation session.
4. **Strict workspace jail:** All file reads, writes, FFmpeg inputs, and exports are canonicalized (`realpath`) and confined inside the single owner-configured `VidelityWorkspace` root. Path traversal (`..`, symlinks escaping root) is rejected with `403`.
5. **Credential separation:** The daemon never receives `SUPABASE_SECRET_KEY`, `SUPABASE_DB_PASSWORD`, Google OAuth refresh tokens, or ChatGPT/Dreamina cookies.

### Daemon capabilities

| Capability | Endpoint / action | Output |
| --- | --- | --- |
| Health & binary probe | `GET /health` | Daemon version, `ffmpeg`/`ffprobe` availability, workspace root status |
| Media indexing & probe | `POST /media/index` | Codec, resolution, aspect ratio, duration (`durationMs`), fps, audio channels, SHA-256 |
| Safe local streaming | `GET /media/stream?path=…` | HTTP `206` byte-range streaming for instant timeline scrubbing in the browser |
| Proxy & thumbnail generation | `POST /jobs/proxy` | 540p/720p lightweight H.264 edit proxies + sprite thumbnails in `proxies/` |
| Rough-cut render | `POST /jobs/render-rough-cut` | Native FFmpeg trim/concat/audio-mix preview MP4 in `rough-cut/` with cancellable progress |
| CapCut package export | `POST /jobs/export-capcut` | Self-contained or hardlinked CapCut handoff bundle in `exports/` |

## 2. Central Edit Hub & CapCut NLE Handoff

### Edit-elevation workflow

1. **Centralized Cross-Format Bins:** In the web studio, a unified **Edit Hub** view lets the creator browse `B-roll`, `SFX`, `Music`, `Overlays`, `Hooks`, `Characters`, and `AI Takes` across both `9:16` Shorts and `16:9` long-form projects, filter by duration/aspect/tag/sync state, and audition clips instantly via byte-range streaming or cloud signed links.
2. **Storyboard-to-Rough-Cut Timeline:** Each storyboard beat can link directly to one or more takes/B-roll clips, voiceover segments, and SFX/music cues. A lightweight timeline strip lets the creator trim in/out points (`inMs`/`outMs`), audition pacing, and flag missing visual coverage before entering CapCut.
3. **Take Comparison:** Each AI scene supports multiple generated takes (e.g., Dreamina Take 1 vs. Google Flow/Veo Take 2) so the creator selects the winning take while retaining alternates.

### CapCut handoff package contract

Because CapCut's internal desktop database schema can change across CapCut versions without a public stability contract, Videlity treats CapCut handoff as a **two-layer export** inside `episodes/<id>/exports/capcut-<timestamp>/`:

1. **Structured Asset Folders (Guaranteed Universal Import):**
   - `01_A-Roll_and_AI_Takes/` (ordered and prefixed by beat/scene number, e.g. `001_hook_veo_take2.mp4`)
   - `02_B-Roll_and_Overlays/`
   - `03_Voiceover_and_Dialogue/`
   - `04_SFX_and_Music/`
   - `05_Captions_and_Script/` (`.srt` subtitle timing derived from storyboard beats/rough-cut cues + `production-brief.md`)
2. **Timeline Interchange & Manifest:**
   - `timeline.edl` / `timeline.otio` / `timeline.fcpxml` (standard interchange derived from `roughCut` beat timings so CapCut Desktop / NLEs can import cut markers and track order cleanly).
   - `videlity-capcut-manifest.json` documenting episode format (`9:16` vs `16:9`), target FPS, track timings, and exact source filenames.
   - Optional experimental CapCut `draft_content.json` generator gated behind explicit schema-version checks, never relied on as the sole export artifact.

## 3. Multi-Provider AI Video Pipeline (Dreamina + Google Flow/Veo)

### Unified scene prompt and run contract

Episodes preserve legacy `dreamina` fields while supporting a unified `aiScenes[]` plan:

- **Provider choices per scene:**
  - `dreamina`: Executed via the existing ChatGPT Plus + MCP companion workflow (`docs/companion.md`).
  - `google_flow_veo`: Executed by the owner in their authorized **Google Flow / Veo / Gemini** web session using their Google subscription.
  - `gemini_api` *(Optional Phase 2.5)*: Server-side execution only when the owner explicitly configures a billed `GEMINI_API_KEY` / Vertex AI project.

### Google Flow / Veo authorized handoff workflow

1. **Prompt & Reference Packaging:** Videlity formats each scene's prompt, camera motion, aspect ratio (`9:16` or `16:9`), duration target, and linked character/frame reference images into a one-click copyable Flow/Veo prompt card (or downloadable reference pack).
2. **External Execution (No Credential/Cookie Bypass):** The creator opens Google Flow / Veo in their own browser using their Google subscription. Videlity never embeds Flow, scrapes Google auth cookies, or automates anti-bot gates.
3. **Take Ingestion & Linking:** The creator drops downloaded `.mp4` clips into the episode's `takes/` bin (or uploads clips `<= 100 MiB` via the web UI). The local daemon probes resolution/fps/duration, generates a thumbnail proxy, and links the clip to the target scene/beat.
4. **Optional Official Gemini / Veo API:** If enabled later via server-only environment configuration (`GEMINI_API_KEY`), `/api/ai/veo` validates owner auth + same-origin, submits official API generation jobs, tracks operation IDs in `production_runs`, and downloads finished assets into local/cloud storage without exposing API keys to the browser.
