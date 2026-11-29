# API contracts

Normal app endpoints use the verified owner session. Mutating browser requests require the configured same origin. JSON success/error responses are private and non-cacheable. The shared payload schemas are in `src/lib/domain.ts`; server request validation is authoritative.

| Method / path                  | Request                                                    | Result                                                                                                                       |
| ------------------------------ | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/auth`                | None                                                       | Configuration flag and current authorized owner or `null`                                                                    |
| `POST /api/auth/sign-in`       | Same-origin request                                        | Google OAuth URL; PKCE callback is `/auth/callback`                                                                          |
| `POST /api/auth/sign-out`      | Same-origin request                                        | End the current app session                                                                                                  |
| `GET /api/workspace`           | Owner session                                              | `{ state, revision, runs, notifications, user }`                                                                             |
| `PUT /api/workspace`           | `{ state, expectedRevision }`                              | `{ revision }`; stale revision returns `409`                                                                                 |
| `GET /api/runs`                | Owner session                                              | Latest 200 runs plus up to 1,000 active runs, deduplicated; older active work stays visible                                  |
| `POST /api/runs`               | `{ episodeId }`                                            | New `{ run }` after server readiness/revision checks                                                                         |
| `PATCH /api/runs/:id`          | `{ action: "cancel" }` or `{ action: "complete", result }` | Cancel/attach actual owner results; terminal-state rules apply                                                               |
| `GET /api/notifications`       | Owner session                                              | Latest 200 notifications plus up to 1,000 unread notifications, deduplicated                                                 |
| `PATCH /api/notifications`     | `{ ids: ["uuid"] }`                                        | Mark only those owner notifications read                                                                                     |
| `POST /api/assets`             | `{ filename, mimeType, size }`                             | `{ path, token, signedUrl }` for direct upload                                                                               |
| `GET /api/assets?path=…`       | Owner-scoped stored path                                   | Temporary `{ url, expiresIn }` for a referenced resource                                                                     |
| `DELETE /api/assets`           | `{ path }`                                                 | Remove an unreferenced owner file; referenced files return conflict                                                          |
| `GET /api/resources/:id/open`  | Owner session and existing resource ID                     | `303` redirect to a freshly authorized private download or validated external URL; notes-only/missing resources return `404` |
| `POST /api/ai/veo`             | `{ episodeId, sceneId, prompt, aspectRatio, durationSeconds }` | `202` `{ operationName, episodeId, sceneId, model, status: "submitted" }` when `GEMINI_API_KEY` is configured; `404` if episode missing; `503 VEO_API_UNCONFIGURED` when unset |
| `GET /api/ai/veo?operationName=…` | Owner session and `models/<model>/operations/<id>`      | `{ operationName, done, status, outputUrl?, error? }` polling state (redacting `GEMINI_API_KEY` from upstream errors) or `503 VEO_API_UNCONFIGURED` |
| `GET /api/health`              | Public                                                     | Configuration booleans, no credential values or database/provider access claims                                              |
| `GET /api/companion/status`    | Owner session                                              | Native OAuth grants and availability; an authorized grant is not proof of a live ChatGPT/Dreamina connection                 |
| `DELETE /api/companion/status` | `{ clientId }`, owner session                              | Revoke grant/refresh sessions; issued access tokens may remain valid until expiry                                            |

Browser clients receive `{ error, code? }` on failure (including distinct 409 codes such as `WORKSPACE_CONFLICT` vs. `ACTIVE_RUN_EXISTS` and `ASSET_REFERENCED`, plus Veo codes such as `VEO_API_UNCONFIGURED`, `VEO_API_REJECTED`, `VEO_API_RATE_LIMITED`, `VEO_API_INVALID_RESPONSE`, and `VEO_API_UNREACHABLE`). Validation is `400`, unauthorized is `401`, forbidden is `403`, missing data is `404`, stale state/invalid transition is `409`, production readiness is `422`, and missing/unavailable configuration is `503` where applicable. Unexpected failures return a generic error; do not expose provider secrets or SQL internals.

## Companion surface

`POST /api/mcp` uses stateless streamable HTTP with OAuth bearer authorization, independently of browser cookies. Discovery is `/.well-known/oauth-protected-resource/api/mcp`; a root well-known alias is also available. Supabase issues the OAuth tokens and handles registration, PKCE, refresh, and consent. The required identity scope is `email`. The companion requires ES256 or RS256 signing, verifies the JWT signature/issuer/audience/client/expiry, then uses scope-filtered OAuth UserInfo to require an approved email. It does not call the account-management `GET /user` endpoint with an OAuth-client token.

| Tool                         | Authorized behavior                                                                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `get_profile`                | Identify the connected owner                                                                                                              |
| `get_workspace_context`      | Read channel, characters, resource catalog, and episode summaries                                                                         |
| `get_episode`                | Read one draft with relevant context and current revision                                                                                 |
| `search_workspace`           | Search owner episode/resource/character context by query                                                                                  |
| `save_episode_draft`         | Save explicitly requested changes to an existing draft using its revision; cannot publish or queue generation                             |
| `get_resource_download`      | Obtain a short-lived download link for an existing owner resource ID                                                                      |
| `list_production_runs`       | List runs already queued by the creator                                                                                                   |
| `prepare_result_upload`      | Prepare an owner/run-bound direct private upload with a retry-safe request ID and temporary signed capability                             |
| `finalize_result_upload`     | Verify stored object size/MIME, then atomically archive one resource and attach it to the episode without replacing newer workspace edits |
| `discard_result_upload`      | Tombstone an unfinalized upload and attempt object cleanup; cannot discard a finalized resource                                           |
| `get_production_brief`       | Read the immutable snapshot by owned run ID, including runs outside the recent history window                                             |
| `report_production_progress` | Report observed, monotonic progress for an active run                                                                                     |
| `complete_production`        | Save actual HTTPS outputs; an optional `resourceId` must identify an archived private file in the owner workspace                         |
| `fail_production`            | Record the actual blocker for an active run                                                                                               |

There are 14 tools. MCP tool input/output schemas are defined in `src/lib/companion/server.ts` and discoverable through `tools/list`; use those schemas rather than guessing arguments. Side-effect annotations and creator confirmation guidance supplement server authorization. They never replace it.

## Payload constraints

Workspace JSON is bounded and schema-versioned. The body reader enforces limits while streaming, including requests without `Content-Length`. Asset API requests contain metadata only; the actual binary uploads directly to private Supabase Storage (up to 100 MiB per file), whereas hybrid local-companion assets store a validated `localRelativePath` without `storagePath` and support metadata sizes up to 50 GiB. Phase 2 adds additive fields (`binCategory`, `formatScope`, `syncPolicy`, `localRelativePath`, `proxyRelativePath`, `durationMs`, `resolution`, `fps`, `checksumSha256` on resources, plus `roughCut` and `aiScenes` on episodes and templates) with v1 defaults preserved. Result links require public HTTPS hostnames without embedded credentials or local/private addresses. They are never instructions for the server to fetch arbitrary content. A result with `resourceId` opens through the owner-authorized resource endpoint and obtains a fresh private link; an external URL alone is not archived media. Workspace responses do not constitute an unlimited production-history export.

Episode format is `short` (9:16, 5–180 seconds) or `long_form` (16:9, 5–43,200 seconds). Missing format on legacy v1 input defaults to `short`. Storyboards support up to 200 non-overlapping beats within the episode runtime. Long-form prompts use `dreamina.segments: [{ id, label, prompt }]` (up to 200); missing segments default to `[]`. Shorts retain `part1`/`part2`. All other fields, source/owner checks, revision conflicts, and run-state rules still apply. A production brief is at most 120,000 characters; a larger brief is rejected before queueing.
