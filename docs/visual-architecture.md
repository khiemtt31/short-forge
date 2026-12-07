# Videlity Visual Architecture & Use-Case Flows

This visual reference maps the complete **Phase 2 hybrid architecture** and the **5 primary user workflows** at a glance. Every route, table, daemon endpoint, and MCP tool matches the live codebase.

---

## 1. System Architecture Map

```mermaid
flowchart TB
  subgraph Browser["Zone 1 · Owner Browser (Next.js App + Local Draft Cache)"]
    UI["Videlity Studio UI — Overview, Editor Tabs, EditHub, RoughCut, AiScenes, Settings"]
    OPFS["OPFS / IndexedDB Cache — readLocalWorkspace & writeLocalWorkspace"]
    Merge["ConflictMergeDialog — computeWorkspaceDiff"]
    UI <--> OPFS
    UI --> Merge
  end

  subgraph Server["Zone 2 · Vercel Next.js Server (/api/*)"]
    OwnerAPI["Owner Routes (OWNER_EMAIL + Same-Origin) — auth, workspace, assets, runs, notifications"]
    VeoAPI["/api/ai/veo — Optional GEMINI_API_KEY proxy or 503"]
    MCPRoute["/api/mcp + /connect/consent — 14 Companion Tools (ES256/RS256 JWT)"]
  end

  subgraph Supabase["Zone 3 · Supabase Cloud (mrvlgbzsfzecgjmmldfi)"]
    Auth["Google Auth + Native OAuth 2.1 (custom_access_token_hook)"]
    DB["PostgreSQL + RLS (workspaces, runs, notifications, uploads, claims, auth_config)"]
    Bucket["Private Storage: shortforge-assets (Signed Direct Upload <= 100 MiB)"]
  end

  subgraph LocalAI["Zone 4 · Your Machine & External AI Sessions"]
    Daemon["Local Companion Daemon (127.0.0.1:47821) — workspace, media, proxy, render, export-capcut"]
    Disk["Local Disk + FFmpeg / ffprobe (Masters > 100 MiB up to 50 GiB · CapCut Folders)"]
    ChatGPT["Separate ChatGPT Plus Session -> Dreamina"]
    Flow["Authorized Google Flow / Veo Browser Tab"]
    Daemon <--> Disk
  end

  UI -->|"Owner HTTPS JSON"| OwnerAPI
  UI -->|"Prompt or poll status"| VeoAPI
  UI -.->|"Copy formatted prompt pack"| Flow
  UI <-->|"Loopback HTTP + Bearer Token"| Daemon
  UI -->|"Signed URL upload / download <= 100 MiB"| Bucket
  OwnerAPI <--> Auth
  OwnerAPI <--> DB
  OwnerAPI -->|"Create signed URLs"| Bucket
  ChatGPT <-->|"OAuth 2.1 + MCP"| MCPRoute
  MCPRoute <--> DB
  ChatGPT -->|"Prepared signed upload <= 100 MiB"| Bucket
```

---

## 2. Where Data & Video Bytes Flow (3 Lanes)

| Traffic lane | Size / type | Path | Never crosses |
| --- | --- | --- | --- |
| **1. Workspace & scripts** | JSON (`<= 120k` brief snapshot) | Browser ↔ OPFS ↔ `/api/workspace` ↔ Postgres | Unauthenticated public routes |
| **2. Cloud media files** | `<= 100 MiB` images / audio / clips | Signed URL from `/api/assets` or `prepare_result_upload` → direct to `shortforge-assets` | Vercel API request bodies |
| **3. Heavy studio video** | `> 100 MiB` up to `50 GiB` | Local folder ↔ FFmpeg Daemon (`127.0.0.1:47821`) ↔ Browser stream / CapCut folder | Cloud Storage or Vercel |

---

## 3. Flow A · Owner Google Sign-In & Allowlist Gate

```mermaid
sequenceDiagram
  autonumber
  actor Owner as Owner Browser
  participant App as Next.js (/api/auth/*)
  participant Supa as Supabase Auth (mrvlgbzsfzecgjmmldfi)
  participant Google as Google OAuth
  participant DB as Postgres RLS

  Owner->>App: Click "Sign in with Google" -> POST /api/auth/sign-in
  App-->>Owner: Returns Supabase authorize URL (redirect_to=/auth/callback)
  Owner->>Supa: Navigate to /auth/v1/authorize?provider=google
  Supa->>Google: Authenticate Google account
  Google-->>Supa: Redirect to .../auth/v1/callback
  Supa-->>Owner: Forward PKCE code to /auth/callback
  Owner->>App: GET /auth/callback?code=...
  App->>Supa: exchangeCodeForSession(code)
  alt Email matches OWNER_EMAIL
    App-->>Owner: Set session cookies & redirect to /
    Owner->>App: GET /api/workspace
    App->>DB: Read workspace via public.is_workspace_owner()
    DB-->>Owner: Private workspace hydrated (+ OPFS cache)
  else Unapproved Google account
    App->>Supa: signOut({ scope: "local" })
    App-->>Owner: Redirect /?auth_error=owner_only
  end
```

---

## 4. Flow B · Offline-First Editing & 409 Conflict Merge

```mermaid
flowchart LR
  A["Edit script, beats, or rough cut (dirty guard active)"] --> B["Save immediately to OPFS / IndexedDB (Local ahead)"]
  B --> C{"Online & Sync now / PUT /api/workspace?"}
  C -->|"Revision matches"| D["Postgres saves new revision (Synced)"]
  C -->|"ChatGPT or another tab bumped revision (409)"| E["Fetch remote · Keep unsaved editor draft via conflictVersion"]
  E --> F["ConflictMergeDialog (computeWorkspaceDiff)"]
  F --> G["Pick Local vs Cloud/MCP per item and apply merged workspace"]
  G --> D
```

---

## 5. Flow C · Edit Hub, >100 MiB Local Daemon & CapCut Export

```mermaid
sequenceDiagram
  autonumber
  actor Owner as Owner
  participant UI as Studio (EditHub / RoughCut)
  participant Daemon as Local Daemon (127.0.0.1:47821)
  participant FFmpeg as Native ffprobe / ffmpeg
  participant Disk as Local Media & Export Folder

  Owner->>Daemon: npm run daemon -- --app-url=https://videlity.vercel.app
  Owner->>UI: Save loopback URL & Bearer token in Settings
  UI->>Daemon: POST /media/index { relativePath }
  Daemon->>FFmpeg: Run ffprobe + compute SHA-256 (path-jailed)
  FFmpeg-->>UI: Attach resolution, fps, durationMs to EditHub bin
  Owner->>UI: Arrange clips & captions in RoughCutEditor
  UI->>Daemon: POST /jobs/render-rough-cut -> FFmpeg preview MP4
  UI->>Daemon: POST /jobs/export-capcut { episodeId, manifest }
  Daemon->>Disk: Copy assets into video/, overlay/, audio/ + subtitles.srt, timeline.edl, manifest.json
```

---

## 6. Flow D · ChatGPT Plus + Dreamina Production Loop (MCP)

```mermaid
sequenceDiagram
  autonumber
  actor Owner as Owner
  participant Studio as Videlity Studio
  participant MCP as /api/mcp (14 Tools)
  participant Supa as Supabase Auth + Storage + DB
  participant Chat as Separate ChatGPT Plus + Dreamina

  Owner->>Studio: Complete /connect/consent for ChatGPT MCP
  Supa-->>Chat: Issue OAuth 2.1 ES256/RS256 token (audience + email)
  Owner->>Studio: Click "Queue production" -> POST /api/runs
  Studio->>Supa: Store immutable 120k-char brief snapshot
  Chat->>MCP: Call get_production_brief & get_resource_download
  MCP-->>Chat: Return approved episode brief & signed download URLs
  Chat->>Chat: Execute authorized Dreamina session & inspect results
  Chat->>MCP: prepare_result_upload (<= 100 MiB, safe MIME)
  MCP-->>Chat: Return run-bound signed upload URL
  Chat->>Supa: Direct upload binary to shortforge-assets
  Chat->>MCP: finalize_result_upload -> complete_production
  MCP->>Supa: Append asset atomically & insert notification
  Supa-->>Studio: Foreground poll shows finished output & alert
```

---

## 7. Flow E · Multi-Provider AI Scenes (Dreamina, Flow / Veo)

```mermaid
flowchart TB
  Start["Dreamina Prompts & AI Scenes Tab (AiScenesSection)"] --> Choose{"Provider on AI Scene?"}
  Choose -->|"dreamina"| D1["Send queued brief to ChatGPT MCP or log Dreamina takes"]
  Choose -->|"google_flow_veo"| F1["Copy buildGoogleFlowPromptPack() into Google Flow browser tab"]
  Choose -->|"gemini_api"| V1["POST /api/ai/veo"]
  V1 -->|"GEMINI_API_KEY set"| V2["Poll GET /api/ai/veo?name=... until sample video returns"]
  V1 -->|"Key omitted (default)"| V3["Honest 503 VEO_API_UNCONFIGURED (no API billing; use Flow)"]
  D1 --> Log["Log candidate AiTake (resourceId, localRelativePath, or externalUrl)"]
  F1 --> Log
  V2 --> Log
  Log --> Winner["Pick Winner -> Send to Rough Cut timeline"]
```
