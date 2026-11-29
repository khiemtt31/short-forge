# Videlity Companion

This companion gives a separate ChatGPT session tools to read Videlity production briefs for **YouTube Shorts and long-form videos**, and report progress, failures, and completed results. The app stores the returned records and creates completion notifications. Dreamina continues to run through the tools and signed-in browser available in that ChatGPT session.

The companion does not embed chatgpt.com, transfer ChatGPT Plus usage to the hosted app, read unrelated ChatGPT conversations, copy Dreamina credentials, or automatically publish to YouTube.

## Connect after deployment

1. Configure Supabase, the owner allowlist, and the app URL. Apply all four migrations in order, including `202611140001_videlity_video_formats.sql` and `202611150001_approved_google_accounts.sql`, then configure the Supabase OAuth server as described in the project’s deployment documentation. Existing installations apply only pending migrations.
2. Use asymmetric ES256 or RS256 signing keys. Enable Supabase OAuth 2.1 Server and dynamic client registration. Set the authorization path to `/connect/consent`, Site URL to the deployed Videlity origin, and required identity scope to `email`. Scope-filtered OAuth UserInfo verifies the current owner; dashboard sessions and hosted ChatGPT inference remain separate authorizations.
3. In ChatGPT Plugins, add a custom MCP server at `https://YOUR_DEPLOYED_HOST/api/mcp`. Choose OAuth and authorize the owner account on the Videlity consent screen. Review the permissions before approving.
4. Start a separate ChatGPT conversation with the Videlity Companion and your existing Dreamina workflow enabled. Ask it to read a selected production run, execute the approved scene plan within the provider's observed capabilities, and return the actual results.
5. Keep the Videlity app open to receive progress and completion updates. Verify the returned output and any remaining assembly before marking the episode published.

ChatGPT account and workspace policies control availability of custom MCP connections. Linking is verified only after a real authenticated tool call succeeds. The setup instructions are not evidence of a connected account.

## Build the private plugin package

After the real HTTPS deployment and OAuth metadata work:

```sh
node companion/build-plugin.mjs --url=https://YOUR_DEPLOYED_HOST
```

The script rejects placeholder origins, verifies live OAuth discovery, and creates `companion/dist/videlity-companion.zip`. It contains the `videlity-companion` manifest, `videlity-production` workflow skill, icon, and a `videlity` OAuth MCP connection for the actual deployment. No credentials are packaged. It is not automatically uploaded or installed in your account. Local installation uses a marketplace pointing to the generated plugin directory; a ZIP alone is not proof of a working installation.

When updating an existing connection, deploy the new metadata, refresh the custom MCP connection in ChatGPT, and test in a new conversation. The new plugin/skill identity is not an automatic in-place update of an installed ShortForge package. Rebuild and explicitly install the Videlity package through the supported private/local workflow.

## Formats and compatibility

Shorts use `format: "short"`, portrait `9:16`, and up to 180 seconds. Long-form videos use `format: "long_form"`, landscape `16:9`, and a planning runtime up to 43,200 seconds. These app limits are not claims about Dreamina's supported generation length. Existing version-1 drafts without `format` remain Shorts; missing `dreamina.segments` defaults to an empty list. Short prompts (`part1`, `part2`, `negativePrompt`) remain compatible.

Read and preserve the complete draft when making an authorized save, including format, dimensions, runtime, and every `dreamina.segments` ID, label, and prompt. Long-form generation follows the approved scene list through as many supported clips as necessary, then a separately authorized assembly/export workflow. Only complete the requested handoff: clips alone do not prove that a requested assembled film exists. Previously queued briefs remain immutable.

The SQL table **`shortforge_auth_config`** and private Storage bucket **`shortforge-assets`** deliberately keep their persisted identities. Do not rename them, existing tables/RPCs, object paths, or OAuth configuration as part of the rebrand. The `/api/mcp` resource, issuer verification, `email` scope, consent route, and owner checks are unchanged. A hostname change is separate deployment work requiring matching OAuth audience configuration and reconnection, not a branding replacement.

## Delivery boundaries

An HTTPS provider link can be returned as an external result. It remains subject to provider access and expiration. Upload the original file into the resource library for durable storage. A browser download, local file path, or ChatGPT `sandbox:` link alone is not a file stored in Supabase.

For external sessions with real file-transfer capability, use `prepare_result_upload`, stream the actual downloaded file to its exact signed target, then call `finalize_result_upload`. Finalization verifies the prepared binding and actual storage metadata before adding a durable resource atomically. The run is completed separately with that `resourceId`; the app can then refresh private read links when opened. Preparation and byte transfer alone are not archival success.

The plugin contains `skills/videlity-production/scripts/upload-result.mjs`. It takes the local generated filename as an argument and prepared capability JSON on stdin. Packaging pins the trusted Supabase origin in `storage-config.json`; from the source checkout, supply `--storage-origin=https://YOUR-PROJECT.supabase.co`. It refuses a different destination, changed file size, or expired ticket and prints no capability values. Its pinned path still uses the existing `shortforge-assets` bucket. Use `discard_result_upload` for failed unfinished uploads; retry cleanup after storage errors. An issued upload URL can remain usable for two hours, even after discard or OAuth-grant revocation. Review abandoned upload records and orphaned storage objects during maintenance.

The current archival limit is **100 MiB per file**, for either format. A larger long-form original needs a separately approved storage/transfer plan; do not promise automatic archival, silently split an export, or treat an external provider link as a stored binary.

After the Videlity migration, a queued brief is at most 120,000 characters; completion still accepts at most 30 output links. Plan a supported scene/assembly handoff for larger projects rather than truncating creative inputs or silently omitting requested clips.

## Reference

- [Connect and test a custom MCP server](https://developers.openai.com/plugins/deploy/connect-chatgpt)
- [Supabase OAuth for MCP](https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication)
- [Hosted ChatGPT plan usage requirements](https://developers.openai.com/siwc/token-sharing-open-source)
