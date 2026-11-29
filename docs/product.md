# Product requirements

## Outcome

Give the owner one reliable place to develop an Oops Protocol YouTube Short or long-form video from a rough idea into an executable production brief, retain reusable creative resources, and receive real production results from a separate authorized ChatGPT/Dreamina workflow. The product is named **Videlity**; Oops Protocol remains the owner's channel.

The interface and generated brief are English-only. A public deployment URL serves a private workspace for explicitly approved Google accounts. There is no demo workspace or local browser workspace fallback.

## User journeys and acceptance

| ID  | Journey                    | Acceptance criterion                                                                                                                                                                                                                                                                                                                                        |
| --- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P01 | Approved access            | Google sign-in opens the approved account's private cloud workspace. An unauthenticated request or different account cannot read or mutate it.                                                                                                                                                                                                           |
| P02 | Channel context            | The owner edits channel description, audience, tone, guidelines, and channel URL; changes survive reload in the selected mode.                                                                                                                                                                                                                              |
| P03 | Idea backlog               | Create, search/filter, edit, duplicate, and delete episodes. A new cloud workspace has no invented production history.                                                                                                                                                                                                                                      |
| P04 | Detailed execution         | Edit concept, hook, synopsis, character/resource links, sourced facts, storyboard timing/action/dialogue/audio, Dreamina prompts, checklist, notes, and publishing draft. Invalid timelines or unsafe URLs are rejected.                                                                                                                                    |
| P05 | Resource library           | Save links/notes and upload supported files to private storage; organize by kind/category/tags, edit, preview/download, attach, and remove references safely.                                                                                                                                                                                               |
| P06 | Character continuity       | The creator adds the actual cast with editable visual/voice/personality notes and reusable resource references. No fictional starter cast is inserted.                                                                                                                                                                                                      |
| P07 | Reuse                      | Save and reuse an episode template without carrying over published links or performance metrics.                                                                                                                                                                                                                                                            |
| P08 | Brainstorm handoff         | Copy/export a useful brief before production is ready. Open ChatGPT and use the companion to read/update a draft in the separate session. No fabricated chat responses.                                                                                                                                                                                     |
| P09 | Production readiness       | Queue only when the required creative brief, characters, sourced/verified claims, storyboard visuals, and both Dreamina prompts exist. Queue snapshots the brief.                                                                                                                                                                                           |
| P10 | Execution and results      | The companion reads a selected run, reports progress/failure, returns actual HTTPS outputs, and can archive downloaded files through run-bound direct uploads when its environment supports file transfer. Archived outputs retain durable resource IDs. Completion produces one app notification. Cancelled/terminal runs reject conflicting late updates. |
| P11 | Backup and portability     | Export validated workspace JSON; import rejects malformed or incompatible data. File binaries, production history, and account tokens are excluded.                                                                                                                                                                                                         |
| P12 | Deployment and maintenance | Secret-free CI passes; the app builds without credentials. Environment placeholders, migration/runbooks, agent roles, tests, and acceptance evidence are maintained.                                                                                                                                                                                        |
| P13 | Two-format production | Choose Shorts (9:16, 5–180 seconds) or long-form (16:9, 5–43,200 seconds). Creation supplies suitable defaults; editing never silently discards timing/content. Storyboards reject overlaps and out-of-runtime beats. Long-form uses expandable scene prompts, not a fixed two-clip film. Templates, backups, MCP drafts, and immutable briefs retain the format. Legacy v1 Shorts load without destructive conversion. |

The 12-hour planning ceiling is an application bound, not a verified YouTube account or Dreamina capability. Long-form output requires external clip generation, editing, narration, and assembly. Uploading a private original still has a 100 MiB per-file ceiling; larger originals require a separate storage workflow or link.

## Publishing and metrics

The application retains title, description, hashtags, a planning date, published URL, and manually entered metrics. A planning date does not schedule a YouTube upload. The owner reviews and publishes through their existing workflow; marking published requires an actual URL. Values shown in the app are stored owner inputs, not a claimed YouTube Analytics connection.

## External dependencies

Supabase configuration, Google consent, ChatGPT custom-connection availability, and Dreamina access require the owner's accounts. The companion connects tools to the separate ChatGPT session. It does not transfer ChatGPT cookies, embed chatgpt.com, or grant the Vercel app ChatGPT inference rights. [Architecture](architecture.md) records this boundary.

## Phase 2 planned journeys (target, not yet implemented)

Owner-confirmed Phase 2 capabilities are specified in [Phase 2 target architecture](development/01-PHASE2-ARCHITECTURE.md). Phase 2 remains strictly **owner-only** on Vercel (`OWNER_EMAIL` allowlist) as a daily personal production testbed before any future multi-user expansion:

| ID  | Journey | Target acceptance criterion |
| --- | --- | --- |
| P14 | Hybrid local-first storage & conflict resolution | Drafts and media save locally (daemon disk or browser OPFS) and sync with Supabase using optimistic revisions. Concurrent local/cloud edits trigger a non-destructive side-by-side merge prompt rather than silent overwrites. |
| P15 | Centralized cross-format edit hub | B-roll, SFX, music beds, overlays, hooks, and AI takes live in shared cross-format bins reusable across both Shorts (9:16) and long-form (16:9) episodes, with multi-take comparison and rough-cut beat mapping. |
| P16 | Local FFmpeg daemon & CapCut handoff | A paired loopback daemon (`127.0.0.1`) indexes >100 MiB local files, builds proxies/thumbnails/rough-cut MP4 previews via native FFmpeg, and exports a structured CapCut handoff package (organized bins, `.srt` captions, timeline interchange, and manifest). |
| P17 | Multi-provider AI video (Dreamina + Google Flow/Veo) | Episodes support unified per-scene prompt plans for Dreamina (via ChatGPT MCP) and Google Flow/Veo (via authorized external session handoff + clip re-import), plus an optional server-only BYO Gemini/Vertex AI API path without spoofing consumer Google sessions. |
