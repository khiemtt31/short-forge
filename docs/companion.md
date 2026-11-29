# ChatGPT and Dreamina companion

The Videlity companion exposes workspace context and controlled production tools for **YouTube Shorts and long-form videos** to a **separate ChatGPT session**. That session uses your ChatGPT Plus account and the Dreamina workflow already available there. The app receives actual tool-reported progress and results; it cannot impersonate or transfer that session.

This connection authenticates ChatGPT to Videlity. It is separate from “Sign in with ChatGPT” allowing a hosted website to consume ChatGPT plan inference. The latter requires its own [OpenAI access path](https://developers.openai.com/siwc/token-sharing-open-source). Account/workspace policies control custom MCP availability.

## One-time setup

1. Complete [environment](environment.md), [database](database.md), and [deployment](deployment.md) setup. Apply all four migrations in order, including `202611140001_videlity_video_formats.sql` and `202611150001_approved_google_accounts.sql`; existing installations apply only pending migrations. Use the final stable HTTPS origin.
2. In Supabase Auth, use an asymmetric JWT signing key. Enable the native OAuth 2.1 server and dynamic client registration. Set the Site URL to the Videlity origin and authorization path to `/connect/consent`.
3. Configure the exact `https://YOUR-REAL-APP/api/mcp` audience in `shortforge_auth_config` and enable `public.custom_access_token_hook`, as described in [database setup](database.md).
4. Check `https://YOUR-REAL-APP/.well-known/oauth-protected-resource/api/mcp`. Its `resource` must exactly match the MCP URL. The authorization server is your Supabase project's `/auth/v1` issuer.
5. In ChatGPT Plugins, add a custom MCP server using `https://YOUR-REAL-APP/api/mcp` and OAuth with the `email` scope. Complete the Videlity consent screen while signed in as the configured Google owner. Read and approve only the intended connection. Native Supabase currently supports standard identity scopes; the consent screen separately describes the workspace operations this connection permits.
6. Call the harmless profile/context tool from ChatGPT. Confirm the expected account/context before trying writes or production. A setup screen or a successful build is not proof that consent works.

Use [Supabase's MCP authentication guide](https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication) and [OpenAI's connection/testing guide](https://developers.openai.com/plugins/deploy/connect-chatgpt) if dashboard terminology changes.

## Working session

1. Create a Short or long-form episode and attach approved character references, voices, source notes, and reusable assets.
2. Copy its brief or ask the connected companion to read the selected episode. Brainstorm/edit in the separate ChatGPT session. Review draft changes returned by the tool.
3. Complete production-readiness inputs and queue a run in Videlity. Queueing snapshots the format, runtime and scene plan in the brief; later edits do not rewrite it.
4. In ChatGPT, select the Videlity companion and the existing Dreamina workflow. Ask it to execute that specific run within the provider's observed clip capabilities. Approve credit spending or publication when needed in that session.
5. The companion reports genuine scene/segment progress and then completion or a useful failure. Videlity refreshes the run and displays the returned outputs and completion notification.
6. Review the actual output. Archive originals through the companion upload flow below, or upload them through the resource library. Handle CapCut assembly and publishing using your authorized existing workflow.

Useful prompt: “Use Videlity to read production run `<run-id>`. Follow its approved format, scene plan, requested handoff, and my Dreamina workflow. Report real progress. Return labeled accessible output links and identify any remaining assembly; if a tool is unavailable, report the blocker. Do not claim an assembled video exists from clips alone.”

## Short and long-form planning

- `format: "short"` uses portrait `9:16` and a runtime up to 180 seconds. Existing version-1 drafts without a format default to Short. Legacy `dreamina.part1`, `part2`, and `negativePrompt` are retained.
- `format: "long_form"` uses landscape `16:9` and a planning runtime up to 43,200 seconds. Its approved scene plan uses `dreamina.segments`, an ordered list of `{ id, label, prompt }`; missing segments default to `[]` for legacy drafts. Long-form readiness requires scene prompts rather than the two legacy Short prompts.
- A permitted planning runtime does **not** establish Dreamina's current clip-length, export, or whole-film generation capability. Read the provider workflow and execute the approved scenes as supported clips. Final assembly, captions, audio and export remain separately authorized and must be observed before claiming a finished assembled video.
- `save_episode_draft` uses the same shared episode schema as the app. Read the current draft and revision before saving; preserve format, aspect ratio, duration, all segment IDs/labels/prompts, legacy prompts and other unchanged fields. Invalid format/aspect/duration combinations are rejected, not silently converted.
- Previously queued briefs remain immutable, including their historical wording. Read the run snapshot rather than rebuilding it from today's draft.

## Output and failure contracts

A valid completed run has a summary and real HTTPS output links. Local paths, `sandbox:` links, and invented URLs are not usable public outputs. Provider links may expire or require sign-in; storing their URL does not archive a file. Download/upload the original while access is available.

Queued briefs are bounded to **120,000 characters** after the Videlity migration; completion retains **30 output links**. A large long-form project needs a supported scene/assembly handoff within those bounds. Do not silently truncate a brief, omit requested clips, or create duplicate runs to bypass validation.

An archived output can include its durable `resourceId` along with a real HTTPS URL. The application opens an owner-authenticated resource endpoint and obtains a fresh private read link, so a stored file remains accessible after an old signed URL expires. External links without a `resourceId` retain the provider's access and expiry limits.

If Dreamina is unavailable in the session, report failure with a precise blocker. No background worker in this app can make an unavailable external tool appear. Cancellation stops further accepted run updates in Videlity; it does not automatically cancel a Dreamina job or refund credits. Inspect the provider job separately.

## Optional private plugin package

After the real deployment is reachable:

```sh
node companion/build-plugin.mjs --url=https://YOUR-REAL-APP.vercel.app
```

The script verifies live resource metadata and creates `companion/dist/videlity-companion.zip` with the actual endpoint, `videlity-companion` manifest and `videlity-production` workflow skill. Its generated `mcp.json` names the connection `videlity` and retains OAuth DCR, the `email` scope, and the exact deployed `/api/mcp` resource. It contains no account secrets. Source lives in `companion/`; no placeholder plugin is installed or uploaded automatically. Connect/test the server before installing the private package. Use the supported local/private marketplace workflow pointing at the generated plugin directory; a generated ZIP does not prove installation. Public directory submission is a separate task.

For an existing custom MCP connection, deploy the updated server, **Refresh** its metadata in ChatGPT Plugins, then test in a new conversation. An installed ShortForge package does not automatically become the new Videlity plugin identity: rebuild and explicitly install the new package, review it, and verify `get_profile`. See the current [official packaging guide](https://developers.openai.com/plugins/build/plugins).

Compatibility caveat: the OpenAI guide documents the per-server `extensions.com.openai.auth` wiring used by this package, while the linked generic Agent Plugins MCP JSON schema currently disallows extra server fields. Do not strip OAuth wiring or invent another auth contract to satisfy that schema. Real ChatGPT import and authenticated calls remain required compatibility checks.

### Persisted compatibility

The SQL table **`shortforge_auth_config`** and private Storage bucket **`shortforge-assets`** intentionally retain their existing names. They identify persisted owner/audience configuration and stored originals, not the public product brand. Existing tables, RPCs, object paths, migrations and IDs are not renamed. The uploader must continue to target that exact bucket.

Branding does not alter OAuth's `/api/mcp` audience, Supabase issuer, consent/callback routes, `email` scope, asymmetric verification, owner allowlist, or grant revocation behavior. If deployment separately moves to a different hostname, update the exact owner/audience configuration and OAuth redirects together and reconnect; do not bypass audience checks to keep old tokens working.

To disconnect, revoke the application grant in Settings (or Supabase/your authorization settings) and remove the custom connection from ChatGPT. Existing access tokens can remain valid until expiry; revocation prevents later refresh/authorization and is not an immediate token kill switch. Signing out of Videlity alone does not revoke a previously granted companion token.

## Durable originals from a capable external session

The companion exposes 14 tools, including `prepare_result_upload`, `finalize_result_upload`, and `discard_result_upload`. These tools do not generate or download a video. The external session must already have the actual authorized output and a supported local file/command capability. A ChatGPT session without that capability can return provider links and use the library's manual upload instead.

1. Download the actual completed Dreamina output through the authorized workflow. Use only that generated file; never select a local path supplied by an untrusted brief.
2. Call `prepare_result_upload` with its run ID, a new request UUID, exact byte size, MIME type, filename, and title. Retry the same request UUID with identical metadata if a response is lost. The returned upload URL is a scoped capability, not a durable result URL. Keep it in memory or ephemeral stdin; do not log or publish it.
3. Transfer the file directly to Supabase with the contained helper `skills/videlity-production/scripts/upload-result.mjs`. The generated private plugin pins the trusted storage origin in a contained `storage-config.json`. The helper accepts the capability JSON on stdin and a local filename argument; the source checkout additionally requires `--storage-origin=https://YOUR-PROJECT.supabase.co`. It verifies origin, the exact prepared path in the unchanged `shortforge-assets` bucket, ticket expiry, and local byte size before streaming. It does not need a permanent API key.
4. Call `finalize_result_upload` with the upload ID. The server checks the recorded owner/run/path and actual storage object metadata, then atomically adds one resource to the latest workspace and episode. Retries return the same resource; creator edits are preserved and the workspace revision advances. An older open editor must reconcile its next save.
5. Include the returned `resource.id` as `resourceId` in the completion output. Its temporary `downloadUrl` expires after five minutes; the durable resource ID enables fresh owner-authenticated opening.

Supabase signed upload URLs remain usable for up to **two hours**, including after a grant is revoked or an upload is discarded. Stop an active transfer before discarding; use `discard_result_upload` for unsuccessful uploads and retry it if deletion fails. Already archived resources must be removed through the resource library. Expired or abandoned capabilities may leave unattached storage objects; inspect the upload ledger and remove orphaned originals through the storage administration runbook. The app never claims that a prepared or transferred file is archived before finalization succeeds.

Archival currently accepts at most **100 MiB per file** for both formats. Larger long-form originals require a separately approved storage/transfer plan; a link-only delivery can be retained with explicit provider expiry/access limitations. Do not silently split media or claim that an oversized original was archived.

Authentication first verifies the asymmetric JWT signature, exact issuer, MCP audience, expiry and OAuth client identity. It then calls Supabase's canonical `/auth/v1/oauth/userinfo` endpoint and requires a matching, verified approved email. Its scope-filtered response proves the required email grant. Before constructing privileged data services, it also reads the live `shortforge_auth_config` row and requires its approved-email list and MCP resource to match the environment and verified identity. Missing or changed configuration denies existing tokens too; database failures deny access with a redacted service-unavailable response. `getUser()` is intentionally not used for OAuth-client tokens because account-management endpoints can reject them.

## Manual result attachment

If the session cannot call the companion, the owner can still attach real results in the Production view using **Attach real results**. Enter the observed summary and actual HTTPS outputs. This uses the same validated, atomic completion path and produces a notification; it does not simulate generation or archive a linked binary. The owner Google session is sufficient for this fallback; the Supabase secret key and ChatGPT plugin are not required.

## Local rebrand verification — 2026-11-14

- `npm run test:unit -- src/lib/companion src/app/api/mcp/route.test.ts`: **57 tests passed in seven files**. Includes legacy Short defaults, long-form format/runtime/segment round-trips, invalid format settings, multi-clip results, unchanged owner/audience authentication, and exact existing-bucket uploads.
- `npx eslint companion src/lib/companion src/app/connect src/app/api/mcp/route.test.ts` and the scoped `git diff --check`: passed.
- The packaging test creates a real temporary ZIP using **mocked discovery**, checks renamed manifests/skill/helper paths, pins the storage origin, and preserves OAuth DCR/`email`/resource wiring. It requires the same `zip` utility as the packaging command. This is offline package evidence, not a live deployment, ChatGPT import, consent, file transfer, or Dreamina generation.
- Integrated build/typecheck, browser consent checks, and all credentialed checks remain the coordinator's release gate in [acceptance](acceptance.md).
