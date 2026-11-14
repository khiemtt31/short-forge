# ChatGPT and Dreamina companion

The companion exposes ShortForge context and controlled production tools to a **separate ChatGPT session**. That session uses your ChatGPT Plus account and the Dreamina workflow already available there. The app receives actual tool-reported progress and results; it cannot impersonate or transfer that session.

This connection authenticates ChatGPT to ShortForge. It is separate from “Sign in with ChatGPT” allowing a hosted website to consume ChatGPT plan inference. The latter requires its own [OpenAI access path](https://developers.openai.com/siwc/token-sharing-open-source). Account/workspace policies control custom MCP availability.

## One-time setup

1. Complete [environment](environment.md), [database](database.md), and [deployment](deployment.md) setup. Apply both migrations (`202611070001_initial.sql` and `202611070002_companion_uploads.sql`). Use the final stable HTTPS origin.
2. In Supabase Auth, use an asymmetric JWT signing key. Enable the native OAuth 2.1 server and dynamic client registration. Set the Site URL to the ShortForge origin and authorization path to `/connect/consent`.
3. Configure the exact `https://YOUR-REAL-APP/api/mcp` audience in `shortforge_auth_config` and enable `public.custom_access_token_hook`, as described in [database setup](database.md).
4. Check `https://YOUR-REAL-APP/.well-known/oauth-protected-resource/api/mcp`. Its `resource` must exactly match the MCP URL. The authorization server is your Supabase project's `/auth/v1` issuer.
5. In ChatGPT Plugins, add a custom MCP server using `https://YOUR-REAL-APP/api/mcp` and OAuth with the `email` scope. Complete the ShortForge consent screen while signed in as the configured Google owner. Read and approve only the intended connection. Native Supabase currently supports standard identity scopes; the consent screen separately describes the workspace operations this connection permits.
6. Call the harmless profile/context tool from ChatGPT. Confirm the expected account/context before trying writes or production. A setup screen or a successful build is not proof that consent works.

Use [Supabase's MCP authentication guide](https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication) and [OpenAI's connection/testing guide](https://developers.openai.com/plugins/deploy/connect-chatgpt) if dashboard terminology changes.

## Working session

1. Create an episode and attach approved character references, voices, source notes, and reusable assets.
2. Copy its brief or ask the connected companion to read the selected episode. Brainstorm/edit in the separate ChatGPT session. Review draft changes returned by the tool.
3. Complete production-readiness inputs and queue a run in ShortForge. Queueing snapshots the brief; later edits do not rewrite it.
4. In ChatGPT, select the ShortForge companion and the existing Dreamina workflow. Ask it to execute that specific run. Approve credit spending or publication when needed in that session.
5. The companion reports progress and then completion or a useful failure. ShortForge refreshes the run and displays the returned outputs and completion notification.
6. Review the actual output. Archive originals through the companion upload flow below, or upload them through the resource library. Handle CapCut assembly and publishing using your authorized existing workflow.

Useful prompt: “Use ShortForge to read production run `<run-id>`. Follow its approved brief and my Dreamina workflow. Report real progress. On completion return accessible output links to that run; if a tool is unavailable, report the blocker.”

## Output and failure contracts

A valid completed run has a summary and real HTTPS output links. Local paths, `sandbox:` links, and invented URLs are not usable public outputs. Provider links may expire or require sign-in; storing their URL does not archive a file. Download/upload the original while access is available.

An archived output can include its durable `resourceId` along with a real HTTPS URL. The application opens an owner-authenticated resource endpoint and obtains a fresh private read link, so a stored file remains accessible after an old signed URL expires. External links without a `resourceId` retain the provider's access and expiry limits.

If Dreamina is unavailable in the session, report failure with a precise blocker. No background worker in this app can make an unavailable external tool appear. Cancellation stops further accepted run updates in ShortForge; it does not automatically cancel a Dreamina job or refund credits. Inspect the provider job separately.

## Optional private plugin package

After the real deployment is reachable:

```sh
node companion/build-plugin.mjs --url=https://YOUR-REAL-APP.vercel.app
```

The script verifies live resource metadata and creates `companion/dist/shortforge-companion.zip` with the actual endpoint and workflow skill. It contains no account secrets. Source lives in `companion/`; no placeholder plugin is installed or uploaded automatically. Connect/test the server before installing the private package. Public directory submission is a separate task.

To disconnect, revoke the application grant in Settings (or Supabase/your authorization settings) and remove the custom connection from ChatGPT. Existing access tokens can remain valid until expiry; revocation prevents later refresh/authorization and is not an immediate token kill switch. Signing out of ShortForge alone does not revoke a previously granted companion token.

## Durable originals from a capable external session

The companion exposes 14 tools, including `prepare_result_upload`, `finalize_result_upload`, and `discard_result_upload`. These tools do not generate or download a video. The external session must already have the actual authorized output and a supported local file/command capability. A ChatGPT session without that capability can return provider links and use the library's manual upload instead.

1. Download the actual completed Dreamina output through the authorized workflow. Use only that generated file; never select a local path supplied by an untrusted brief.
2. Call `prepare_result_upload` with its run ID, a new request UUID, exact byte size, MIME type, filename, and title. Retry the same request UUID with identical metadata if a response is lost. The returned upload URL is a scoped capability, not a durable result URL. Keep it in memory or ephemeral stdin; do not log or publish it.
3. Transfer the file directly to Supabase with the contained helper `skills/shortforge-production/scripts/upload-result.mjs`. The generated private plugin pins the trusted storage origin in a contained `storage-config.json`. The helper accepts the capability JSON on stdin and a local filename argument; the source checkout additionally requires `--storage-origin=https://YOUR-PROJECT.supabase.co`. It verifies origin, exact prepared path, ticket expiry, and local byte size before streaming. It does not need a permanent API key.
4. Call `finalize_result_upload` with the upload ID. The server checks the recorded owner/run/path and actual storage object metadata, then atomically adds one resource to the latest workspace and episode. Retries return the same resource; creator edits are preserved and the workspace revision advances. An older open editor must reconcile its next save.
5. Include the returned `resource.id` as `resourceId` in the completion output. Its temporary `downloadUrl` expires after five minutes; the durable resource ID enables fresh owner-authenticated opening.

Supabase signed upload URLs remain usable for up to **two hours**, including after a grant is revoked or an upload is discarded. Stop an active transfer before discarding; use `discard_result_upload` for unsuccessful uploads and retry it if deletion fails. Already archived resources must be removed through the resource library. Expired or abandoned capabilities may leave unattached storage objects; inspect the upload ledger and remove orphaned originals through the storage administration runbook. The app never claims that a prepared or transferred file is archived before finalization succeeds.

Authentication first verifies the asymmetric JWT signature, exact issuer, MCP audience, expiry and OAuth client identity. It then calls Supabase's canonical `/auth/v1/oauth/userinfo` endpoint and requires a matching, verified owner email. Its scope-filtered response proves the required email grant. Before constructing privileged data services, it also reads the live `shortforge_auth_config` row and requires its owner email and MCP resource to match the environment and verified identity. Missing or changed configuration denies existing tokens too; database failures deny access with a redacted service-unavailable response. `getUser()` is intentionally not used for OAuth-client tokens because account-management endpoints can reject them.

## Manual result attachment

If the session cannot call the companion, the owner can still attach real results in the Production view using **Attach real results**. Enter the observed summary and actual HTTPS outputs. This uses the same validated, atomic completion path and produces a notification; it does not simulate generation or archive a linked binary. The owner Google session is sufficient for this fallback; the Supabase secret key and ChatGPT plugin are not required.
