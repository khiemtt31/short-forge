#!/usr/bin/env node
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const root = dirname(fileURLToPath(import.meta.url));
/** Build only after discovery succeeds; injectable boundaries keep packaging tests offline. */
export async function buildPlugin(
  appUrl,
  { sourceRoot = root, fetchImpl = fetch } = {},
) {
  const app = new URL(appUrl);
  if (
    app.protocol !== "https:" ||
    app.username ||
    app.password ||
    app.search ||
    app.hash ||
    app.pathname !== "/"
  ) {
    throw new Error(
      "Use the HTTPS origin of your deployed Videlity app, without a path, credentials, or query.",
    );
  }
  const host = app.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".invalid") ||
    host === "example.com" ||
    host.endsWith(".example.com") ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
    host.includes(":")
  ) {
    throw new Error(
      "Supply a real publicly deployed hostname, not a placeholder or IP address.",
    );
  }
  const endpoint = new URL("/api/mcp", app).href;
  const metadataUrl = new URL(
    "/.well-known/oauth-protected-resource/api/mcp",
    app,
  );
  const response = await fetchImpl(metadataUrl, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw new Error(
      `OAuth metadata is unreachable (${response.status}); deploy and configure the app first.`,
    );
  const metadata = await response.json();
  if (
    metadata.resource !== endpoint ||
    !Array.isArray(metadata.authorization_servers) ||
    !metadata.authorization_servers.length
  ) {
    throw new Error(
      "The deployed app did not return the expected Videlity OAuth metadata.",
    );
  }
  const manifest = JSON.parse(
    await readFile(join(sourceRoot, "plugin.json"), "utf8"),
  );
  if (manifest.extensions["com.openai"].interface.shortDescription.length > 30)
    throw new Error("Plugin subtitle exceeds 30 characters.");
  const storageIssuer = new URL(metadata.authorization_servers[0]);
  if (
    storageIssuer.protocol !== "https:" ||
    storageIssuer.username ||
    storageIssuer.password ||
    storageIssuer.pathname !== "/auth/v1"
  )
    throw new Error(
      "The deployed OAuth metadata did not provide a trusted Supabase issuer.",
    );
  const outputRoot = join(sourceRoot, "dist");
  const pluginDir = join(outputRoot, manifest.name);
  await rm(pluginDir, { recursive: true, force: true });
  await mkdir(pluginDir, { recursive: true });
  for (const item of ["plugin.json", "assets", "skills"])
    await cp(join(sourceRoot, item), join(pluginDir, item), { recursive: true });
  await writeFile(
    join(
      pluginDir,
      "skills",
      "videlity-production",
      "scripts",
      "storage-config.json",
    ),
    JSON.stringify({ storageOrigin: storageIssuer.origin }) + "\n",
  );
  await writeFile(
    join(pluginDir, "mcp.json"),
    JSON.stringify(
      {
        $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
        mcpServers: {
          videlity: {
            type: "streamable-http",
            url: endpoint,
            extensions: {
              "com.openai": {
                auth: {
                  type: "oauth",
                  client: { mode: "dcr" },
                  baseScopes: ["email"],
                  resource: endpoint,
                },
              },
            },
          },
        },
      },
      null,
      2,
    ) + "\n",
  );
  const archive = join(outputRoot, `${manifest.name}.zip`);
  await rm(archive, { force: true });
  const zipped = spawnSync("zip", ["-qr", archive, manifest.name], {
    cwd: outputRoot,
    encoding: "utf8",
  });
  if (zipped.status !== 0)
    throw new Error(
      zipped.stderr ||
        "zip failed. Install a zip utility or package the generated plugin directory manually.",
    );
  return { archive, endpoint };
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const argument = process.argv
    .slice(2)
    .find((value) => value.startsWith("--url="));
  if (!argument) {
    throw new Error(
      "Supply your deployed URL: node companion/build-plugin.mjs --url=https://your-deployed-app.vercel.app",
    );
  }
  const { archive, endpoint } = await buildPlugin(argument.slice(6));
  console.log(
    `Created ${archive}\nEndpoint: ${endpoint}\nOAuth discovery verified. Account authorization and live tool calls still require testing in ChatGPT.`,
  );
}
