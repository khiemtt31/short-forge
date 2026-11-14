# ShortForge Companion

This companion gives a separate ChatGPT session tools to read ShortForge production briefs and report progress, failures, and completed results. The app stores the returned records and creates completion notifications. Dreamina continues to run through the tools and signed-in browser available in that ChatGPT session.

The companion does not embed chatgpt.com, transfer ChatGPT Plus usage to the hosted app, read unrelated ChatGPT conversations, copy Dreamina credentials, or automatically publish to YouTube.

## Connect after deployment

1. Configure Supabase, the owner allowlist, and the app URL. Apply both `202611070001_initial.sql` and `202611070002_companion_uploads.sql`, then configure the Supabase OAuth server as described in the project’s deployment documentation.
2. Use asymmetric ES256 or RS256 signing keys. Enable Supabase OAuth 2.1 Server and dynamic client registration. Set the authorization path to `/connect/consent`, Site URL to the deployed ShortForge origin, and required identity scope to `email`. Scope-filtered OAuth UserInfo verifies the current owner; dashboard sessions and hosted ChatGPT inference remain separate authorizations.
3. In ChatGPT Plugins, add a custom MCP server at `https://YOUR_DEPLOYED_HOST/api/mcp`. Choose OAuth and authorize the owner account on the ShortForge consent screen. Review the permissions before approving.
4. Start a separate ChatGPT conversation with the ShortForge Companion and your existing Dreamina workflow enabled. Ask it to read a selected production run, execute the approved brief, and return the actual results.
5. Keep the ShortForge app open to receive progress and completion updates. Verify the returned output before marking the episode published.

ChatGPT account and workspace policies control availability of custom MCP connections. Linking is verified only after a real authenticated tool call succeeds. The setup instructions are not evidence of a connected account.

## Build the private plugin package

After the real HTTPS deployment and OAuth metadata work:

```sh
node companion/build-plugin.mjs --url=https://YOUR_DEPLOYED_HOST
```

The script rejects placeholder origins, verifies live OAuth discovery, and creates `companion/dist/shortforge-companion.zip`. It contains the portable manifest, workflow skill, icon, and an OAuth MCP connection for the actual deployment. No credentials are packaged. It is not automatically uploaded or installed in your account.

## Delivery boundaries

An HTTPS provider link can be returned as an external result. It remains subject to provider access and expiration. Upload the original file into the resource library for durable storage. A browser download, local file path, or ChatGPT `sandbox:` link alone is not a file stored in Supabase.

For external sessions with real file-transfer capability, use `prepare_result_upload`, stream the actual downloaded file to its exact signed target, then call `finalize_result_upload`. Finalization verifies the prepared binding and actual storage metadata before adding a durable resource atomically. The run is completed separately with that `resourceId`; the app can then refresh private read links when opened. Preparation and byte transfer alone are not archival success.

The plugin contains `skills/shortforge-production/scripts/upload-result.mjs`. It takes the local generated filename as an argument and prepared capability JSON on stdin. Packaging pins the trusted Supabase origin in `storage-config.json`; from the source checkout, supply `--storage-origin=https://YOUR-PROJECT.supabase.co`. It refuses a different destination, changed file size, or expired ticket and prints no capability values. Use `discard_result_upload` for failed unfinished uploads; retry cleanup after storage errors. An issued upload URL can remain usable for two hours, even after discard or OAuth-grant revocation. Review abandoned upload records and orphaned storage objects during maintenance.

## Reference

- [Connect and test a custom MCP server](https://developers.openai.com/plugins/deploy/connect-chatgpt)
- [Supabase OAuth for MCP](https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication)
- [Hosted ChatGPT plan usage requirements](https://developers.openai.com/siwc/token-sharing-open-source)
