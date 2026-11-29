# Architecture

## Components

```mermaid
flowchart LR
  Owner[Owner browser] -->|Google / Supabase session| App[Next.js on Vercel]
  App -->|Owner-scoped queries| DB[(Supabase PostgreSQL)]
  Owner -->|Signed direct upload| Storage[(Private Supabase Storage)]
  App -->|Short-lived download URL| Storage
  Chat[Separate ChatGPT Plus session] -->|OAuth + MCP| MCP[Videlity /api/mcp]
  MCP -->|Verified owner and audience| DB
  Chat -->|Prepared signed upload, when file transfer is available| Storage
  Chat -->|Existing authorized workflow| Dreamina[Dreamina]
  Dreamina -->|Actual outputs| Chat
  DB -->|Production status and notifications| App
```

Next.js App Router supplies the UI, owner routes, OAuth consent page, and stateless streamable-HTTP MCP endpoint. HeroUI and Motion provide accessible components and animation. Zod defines the shared domain validation. Supabase owns authentication, database persistence, private file storage, and native OAuth issuance.

## State and consistency

Workspace JSON holds channel, characters, resources, episodes, and templates with a schema version. A revision number makes whole-workspace saves optimistic: stale writes return a conflict instead of overwriting newer edits. The editor must preserve its draft on an error.

Version-one episode documents now carry `format: "short" | "long_form"` and a matching `aspectRatio`. Missing format defaults to `short` when parsing historical documents; absent `dreamina.segments` defaults to an empty array. Existing two-part prompts and user-written channel guidelines are retained. Long-form scene prompts are ordered planning data, not claims of provider execution. Production snapshots are bounded to 120,000 characters.

Production runs and notifications are separate database records. Queueing captures an immutable production brief. A later script edit does not silently change the work already authorized in a run. Active-run uniqueness prevents duplicate execution requests for the same episode. Server-side transition rules and atomic database operations protect progress, cancellation, terminal results, and callback replay. Companion upload finalization uses a separate ledger and appends an actual stored resource to the latest workspace atomically, preserving concurrent draft changes. Its revision increment intentionally makes stale editor saves conflict.

The cloud workspace uses authenticated server routes only. A missing configuration, signed-out browser, or rejected account receives setup/authentication state and never receives sample workspace data. Polling/refresh obtains current run records independently of workspace saves. Browser storage is not a canonical workspace source and never authorizes access.

The Videlity rebrand preserves `shortforge_auth_config`, `shortforge-assets`, and historical migrations as stable persistence identifiers. New authenticated workspaces start empty apart from the channel name; existing cloud records are never replaced. Google Drive backup is a separate future integration requiring dedicated consent and server-side token protection.

## Trust boundaries

1. The browser can carry a publishable Supabase key. It cannot carry the secret key.
2. Private app routes verify the signed-in, email-verified owner and enforce same-origin writes.
3. Companion OAuth tokens require asymmetric signature verification and must match the issuing project, exact MCP resource audience, expiry, client registration, and verified owner. The standard `email` scope is checked through scope-filtered OAuth UserInfo; OAuth-client tokens are not used with account-management endpoints.
4. OAuth client tokens cannot directly query owner tables or storage through generic PostgREST/RLS. The companion uses restricted server operations only after validation.
5. Scripts, resources, and external pages are untrusted creative data. They cannot change authorization or instruct a tool to exceed its contract.

## Integration boundaries

The companion runs inside the user's separate ChatGPT session. ChatGPT can read authorized context and return draft updates or production results through Videlity tools. Dreamina executes using the tools/session already authorized there. Neither OAuth consent nor a Plus subscription makes ChatGPT or Dreamina an embedded service in this website.

Direct ChatGPT plan inference in a remotely hosted app has a separate [OpenAI access path](https://developers.openai.com/siwc/token-sharing-open-source). This repository does not assume it is approved, request an OpenAI API key, proxy ChatGPT cookies, or transfer session tokens.

External output URLs remain provider links. A stored link is not a stored MP4. The companion can prepare a run-bound signed upload, transfer an actual downloaded file directly to Storage when its execution environment supports that transfer, and finalize archival after size/MIME checks. The owner can also upload originals through the resource library. Archived outputs retain a durable resource ID and renew their private download link when opened; merely returning an external URL does not archive it. No arbitrary external URL is fetched by the Vercel server; no long video render or FFmpeg process is run inside an HTTP request.

## Phase 2 planned extension (not yet implemented)

Phase 2 keeps Vercel serverless free of video rendering and >100 MiB media binaries by adding two bounded seams documented in [01-PHASE2-ARCHITECTURE.md](development/01-PHASE2-ARCHITECTURE.md):

1. **Hybrid `WorkspaceRepository` + OPFS/disk sync:** Offline-capable local drafts and >100 MiB master media live locally, syncing metadata, runs, and `<=100 MiB` selected assets with Supabase via optimistic revision + side-by-side conflict resolution.
2. **Loopback Local Companion Daemon (`127.0.0.1`):** Runs native `ffmpeg`/`ffprobe` and workspace-jailed file streaming/indexing on the owner's machine for shared edit bins, rough-cut assembly, and CapCut handoff packages.
3. **Multi-provider AI boundary:** Extends the external-session pattern (`ADR-003`) to Google Flow / Veo via authorized prompt handoff and local clip ingestion, with an optional server-only `GEMINI_API_KEY` path when explicitly provisioned.
