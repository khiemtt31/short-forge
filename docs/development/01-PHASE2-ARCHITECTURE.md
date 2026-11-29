# Videlity Phase 2 target architecture

> **Status:** Planned target specification (2026-11-26). None of the Phase 2 components below are implemented in the audited Phase 1 codebase (`47ec07a`). See [00-CURRENT-STATE.md](00-CURRENT-STATE.md) for what exists today.

## 1. Goals and scope

Phase 2 evolves Videlity from a cloud-only pre-production planning hub into a **hybrid local-first production and edit-elevation studio** for Oops Protocol YouTube Shorts (`9:16`) and long-form videos (`16:9`):

1. **Hybrid local-first storage & sync:** Local disk (via a lightweight local companion daemon) and browser OPFS/IndexedDB store large media binaries and offline workspace drafts, while Supabase remains the cloud sync hub for metadata, production runs, notifications, and selected assets under `100 MiB`.
2. **Centralized cross-format edit hub:** Unify B-roll, SFX, music beds, overlays, hooks, character continuity, and AI video takes in shared cross-format bins usable across both Shorts and long-form episodes.
3. **Hybrid rough-cut assembly & CapCut handoff:** Pair the Next.js studio UI with a **lightweight local companion daemon** running native FFmpeg for proxies, thumbnails, waveform/media probing, and rough-cut previews/exports, plus packaged **CapCut** handoff exports (relinkable media folder + timeline/EDL/manifest).
4. **Multi-provider AI video pipeline:** Unify AI scene prompts and generation runs across **Dreamina** (via ChatGPT MCP) and **Google Flow / Veo** (via authorized external handoff + clip re-import), with an **optional** server-side BYO Gemini / Vertex AI API key path. Never spoof consumer Google sessions or scrape cookies.

All Phase 1 preservation rules remain mandatory: strictly **owner-only access** (`OWNER_EMAIL` + `shortforge_auth_config` allowlist) so the public Vercel deployment serves exclusively as the creator's daily-driver personal testbed, English-only UI and generated briefs, zero fictional sample data, backward-compatible parsing of schema v1 Shorts/long-form drafts, and unchanged Supabase identities (`shortforge_auth_config`, `shortforge-assets`, `shortforge:file-cleanup:…`, and existing migration files). Multi-user / public creator onboarding is explicitly deferred beyond Phase 2.

## 2. System topology

```mermaid
flowchart LR
  Owner["Owner Browser (Next.js UI + OPFS Cache)"] -->|HTTPS / Owner Cookie| Web["Next.js App (Vercel or Local)"]
  Owner -->|Loopback HTTP + Pairing Token| Daemon["Local Companion Daemon (Disk + FFmpeg)"]
  Daemon -->|Read / Write Media & Proxies| Disk["Local Workspace Folder (Shorts / Long-form / Shared Bins)"]
  Daemon -->|Export Package| CapCut["CapCut Project / Media Package"]
  Web -->|Owner-scoped Sync & Runs| DB[("Supabase PostgreSQL")]
  Web -->|Signed Direct Upload <= 100 MiB| Storage[("Supabase Storage: shortforge-assets")]
  Chat["Separate ChatGPT Plus Session"] -->|OAuth + MCP| Web
  Web -->|Authorized Brief / Prompt Plan| Flow["Separate Google Flow / Veo Session (Owner Browser)"]
  Flow -->|Downloaded Clips| Disk
  Web -.->|Optional Server-Only BYO Key| GeminiAPI["Official Gemini / Vertex AI Veo API"]
```

## 3. Architectural seams

### Seam A — `WorkspaceRepository` abstraction

Phase 1 couples `StudioProvider` (`src/lib/client/studio-provider.tsx`) directly to `/api/workspace`. Phase 2 introduces a `WorkspaceRepository` interface with:

- **Local store:** Local Companion Daemon workspace JSON/SQLite store when connected, or browser OPFS/IndexedDB store when offline without the daemon.
- **Cloud adapter:** Existing authenticated `/api/workspace`, `/api/runs`, `/api/notifications`, and `/api/assets` endpoints.
- **Sync coordinator:** Tracks `baseRevision`, `localRevision`, dirty flags, and sync status (`synced`, `local_ahead`, `remote_ahead`, `conflict`), surfacing a side-by-side merge/conflict dialog whenever local offline edits collide with newer Supabase or ChatGPT MCP revisions.

See [02-PHASE2-DATA-AND-STORAGE-SPEC.md](02-PHASE2-DATA-AND-STORAGE-SPEC.md).

### Seam B — Local Companion Daemon (disk + FFmpeg)

Vercel serverless functions cannot hold persistent local media folders, run long FFmpeg jobs, or proxy >100 MiB video masters. Instead:

- The Next.js web app stays deployable to Vercel (or self-hosted locally).
- An optional, lightweight **Local Companion Daemon** runs on `127.0.0.1` on the creator's workstation.
- The daemon exposes paired, origin-checked loopback endpoints for:
  1. Indexing and streaming files inside the user-approved local workspace root.
  2. Generating lightweight edit proxies, filmstrip thumbnails, audio waveforms, and `ffprobe` metadata.
  3. Rendering rough-cut timeline previews/MP4s via native FFmpeg.
  4. Assembling portable **CapCut** handoff packages (organized bins + timeline manifest/EDL).
- When the daemon is offline, the web app falls back gracefully to browser OPFS cache for drafts/small assets and disables native-only disk/FFmpeg actions with explicit status copy.

See [03-PHASE2-DAEMON-AND-EDITOR-SPEC.md](03-PHASE2-DAEMON-AND-EDITOR-SPEC.md).

### Seam C — Multi-provider AI video boundary

Google consumer subscriptions (Google AI Pro / Ultra with **Flow / Veo / Gemini web**) do not include free programmatic API video-generation quotas, and Videlity must never bypass login/anti-bot boundaries or transfer browser cookies. Phase 2 therefore supports two honest integration modes alongside Dreamina:

1. **Authorized External Handoff (Primary for Google subscription & ChatGPT Plus):**
   - Episodes carry a unified `aiProduction` / provider-aware scene plan (`dreamina`, `google_flow_veo`, `gemini_api`, `custom`) while retaining legacy `dreamina` fields for v1/v1.5 compatibility.
   - Videlity builds copyable/exportable Veo/Flow prompt packs (shot framing, motion, duration, negative cues, reference stills) and tracks generation runs/takes.
   - The creator runs generation in their own authorized Google Flow / Veo or ChatGPT / Dreamina browser session, drops or saves the resulting clips into the episode's local take folder (or archives clips <=100 MiB to Supabase), and links them directly to storyboard beats.
2. **Optional BYO Official Gemini / Vertex AI API (Future / Opt-In):**
   - Only if the owner explicitly supplies a server-side `GEMINI_API_KEY` (or GCP service configuration), server routes can submit official Veo API jobs and stream outputs into local/cloud storage. Missing keys keep this path disabled without faking output.

## 4. Phase 1 hardening prerequisites

Before or at the start of Phase 2 implementation, resolve the Phase 1 security, integrity, and release-gate findings documented in [00-CURRENT-STATE.md](00-CURRENT-STATE.md):

1. **Two-stage production migration gate (High):** Split `supabase db push --dry-run` and `supabase db push --yes` in `.github/workflows/production-migrations.yml` into separate jobs gated by human approval after inspecting the dry-run output; configure GitHub `production` environment and `main` branch protection.
2. **Sign-in `login_hint` removal (Medium):** Stop inserting the first `OWNER_EMAIL` into the public `POST /api/auth/sign-in` Google OAuth URL response.
3. **SQL vs. Zod parity & import validation (Medium):** Complete `workspaceSchema` validation for character-resource and template-episode references in `src/lib/domain.ts`, and either tighten PostgreSQL validation functions or restrict direct approved-user mutation RPCs so malformed documents cannot bypass app invariants.
4. **MCP safety & OAuth interoperability (Medium/Low):** Mark destructive MCP tools (`save_episode_draft` full replacement, `complete_production`, `fail_production`) with accurate `destructiveHint: true` annotations, return `403 insufficient_scope` when `email` scope is missing, and reconcile `companion/build-plugin.mjs` OAuth discovery validation.
5. **Atomic asset deletion & upload resilience (Low/Medium):** Prevent concurrent workspace saves from re-attaching a path during `DELETE /api/assets`, and refresh mounted cleanup UI state cleanly on upload failure/cleanup.
6. **Authenticated browser QA restoration:** Add Playwright coverage for authenticated workspace persistence, conflict resolution, mobile/keyboard/reduced-motion behavior, and local daemon/OPFS flows using test fixtures.
