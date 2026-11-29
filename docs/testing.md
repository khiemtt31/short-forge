# Testing strategy

Test behavior where failure would lose data, violate authorization, or misrepresent production. Keep unit tests focused on useful decisions and edge cases instead of repeating implementation details. Coverage reports reveal gaps; a high percentage alone is not release proof.

## Required checks

```sh
npm run lint
npm run typecheck
npm run test:coverage
npm run build
npx playwright install chromium
npm run test:e2e
```

Typecheck and build run sequentially because Next.js generates route types. For local production-server browser testing after `npm run build`, run `VIDELITY_E2E_PRODUCTION=1 npm run test:e2e`. CI installs Chromium with OS dependencies and runs browser tests separately. The sign-in/setup boundary suite must not need real secrets, cloud account access, or a paid model.

## Layers

| Layer                   | Useful coverage                                                                                                                           | What it does not prove                                                       |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Domain unit tests       | Schema limits, unsafe URLs, reference integrity, readiness, snapshot context, status transitions, template reset behavior                 | Browser interaction or deployed persistence                                  |
| Server/policy tests     | Owner checks, same-origin writes, body bounds, storage path isolation, OAuth claims, callback validation, atomic deletion claims, Veo `503`/polling redaction | Actual Google/Supabase consent or external token issuance                    |
| Local daemon tests      | Loopback binding, origin/PNA allowlist, pairing token auth, `realpath` traversal & symlink cycle protection, range streaming, FFmpeg proxy/rough-cut/audio mix, CapCut export | Live browser pairing on production HTTPS origins                             |
| PostgreSQL tests        | All 5 migrations, RLS, revision conflicts, uniqueness, atomic cancellation/completion/replay, `asset_deletion_claims`, SQL v2 parity & upload archival using a PostgreSQL engine | Hosted Supabase configuration, Storage service, Auth Hooks activation        |
| Playwright              | Auth gate, private-route denial, route removal, mocked Phase 2 cloud/daemon workflows (bins, rough cut, CapCut export, Veo 503, 409 merge), responsiveness, keyboard/focus, reduced motion | Real provider login, cloud media upload, ChatGPT access, Dreamina/Flow generation |
| Credentialed acceptance | Real owner/non-owner sessions, storage, OAuth, MCP, external generation, production URL                                                   | Future uptime or provider feature availability                               |

## Regression priorities

- Invalid or malicious imports do not replace the current workspace.
- A stale tab cannot overwrite another saved edit; the losing draft remains recoverable.
- Resource deletion does not leave dangling references; file-cleanup errors stay visible.
- Incomplete storyboards/facts/prompts cannot queue production.
- A duplicate active run is rejected. Progress cannot go backward.
- A late callback cannot revive a cancelled or failed run. Identical completion replay is idempotent, with one notification.
- Wrong-owner, expired, wrong-issuer/audience, HS256, non-OAuth, or missing-email grants cannot call private tools.
- A missing/mismatched upload object cannot be archived; preparation/finalization retries are idempotent and preserve newer workspace edits.
- A discarded upload cannot finalize, and a creator-deleted archived resource cannot be resurrected by a retry.
- Older active runs stay discoverable outside the recent-history window; stored result IDs open with fresh private links.
- Signed-out/configuration-failure state never opens sample data or reads browser workspace storage.
- Legacy authenticated Shorts saves/backups load without dropping text/history; existing Supabase identifiers remain unchanged.
- Both formats retain their runtime, aspect ratio, scene prompts, and template settings after save/reload/export. Long-form timings beyond 180 seconds work; invalid format/ratio pairs and overlong Shorts fail without data loss.
- A larger long-form brief is bounded consistently across client, server validation, and PostgreSQL; oversized queue attempts do not create broken saved runs.
- Browser refresh/focus observes asynchronous results without resetting unsaved editor content.
- Hybrid OPFS/IndexedDB offline saves retain `local_ahead` across safe refreshes, surface side-by-side merge UI only on version conflicts (not non-conflict 409 business errors), and enforce `100 MiB` cloud cap vs. `50 GiB` local daemon assets.
- `DELETE /api/assets` claims paths before Storage removal and blocks concurrent attachments until cleanup succeeds or releases safely.
- `/api/ai/veo` validates workspace episode ownership, never leaks `GEMINI_API_KEY`, returns `503 VEO_API_UNCONFIGURED` when unset, and supports explicit status polling via `GET /api/ai/veo?operationName=...`.
- The Local Companion Daemon rejects untrusted origins/URLs/symlinks/traversal, terminates cleanly on directory loops, and handles mixed video/audio-only rough-cut timelines.

## Evidence discipline

Record exact commands, observed results, environment, and scope in [acceptance](acceptance.md). Identify mocked responses and synthetic tokens explicitly. Never describe a unit-test stub as a completed ChatGPT or Dreamina integration. Rerun relevant checks after fixes; broaden testing when a new failure or unresolved concern warrants it.
