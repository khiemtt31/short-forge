import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { access, cp, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPlugin } from "../../../companion/build-plugin.mjs";

const companionRoot = fileURLToPath(
  new URL("../../../companion/", import.meta.url),
);
const origin = "https://videlity.example.org";
const endpoint = `${origin}/api/mcp`;
const issuer = "https://project.supabase.co/auth/v1";
const authServerMetadata = {
  issuer,
  authorization_endpoint: `${issuer}/oauth/authorize`,
  token_endpoint: `${issuer}/oauth/token`,
  registration_endpoint: `${issuer}/oauth/register`,
  scopes_supported: ["openid", "email", "profile"],
};
let sourceRoot: string;

beforeEach(async () => {
  sourceRoot = await mkdtemp(join(tmpdir(), "videlity-package-"));
  for (const item of ["plugin.json", "assets", "skills"])
    await cp(join(companionRoot, item), join(sourceRoot, item), {
      recursive: true,
    });
});

afterEach(async () => {
  await rm(sourceRoot, { recursive: true, force: true });
});

describe("Videlity companion packaging", () => {
  it("packages the renamed skill and uploader while preserving OAuth and stored bucket identities", async () => {
    const fetchImpl = vi.fn(async (url: URL | RequestInfo) => {
      const target = url instanceof Request ? url.url : url.toString();
      if (target === `${origin}/.well-known/oauth-protected-resource/api/mcp`) {
        return Response.json({
          resource: endpoint,
          authorization_servers: [issuer],
        });
      }
      if (target === `${issuer}/.well-known/oauth-authorization-server`) {
        return Response.json(authServerMetadata);
      }
      return new Response(null, { status: 404 });
    });
    const built = await buildPlugin(origin, { sourceRoot, fetchImpl });
    const pluginDir = join(sourceRoot, "dist", "videlity-companion");
    const manifest = JSON.parse(
      await readFile(join(pluginDir, "plugin.json"), "utf8"),
    );
    const mcp = JSON.parse(await readFile(join(pluginDir, "mcp.json"), "utf8"));
    const skillDir = join(pluginDir, "skills", "videlity-production");
    const skill = await readFile(join(skillDir, "SKILL.md"), "utf8");
    const uploader = await readFile(
      join(skillDir, "scripts", "upload-result.mjs"),
      "utf8",
    );
    expect(built).toEqual({
      archive: join(sourceRoot, "dist", "videlity-companion.zip"),
      endpoint,
    });
    expect((await stat(built.archive)).size).toBeGreaterThan(0);
    expect(fetchImpl).toHaveBeenCalledWith(
      new URL(`${origin}/.well-known/oauth-protected-resource/api/mcp`),
      expect.objectContaining({ redirect: "error" }),
    );
    expect(fetchImpl).toHaveBeenCalledWith(
      new URL(`${issuer}/.well-known/oauth-authorization-server`),
      expect.objectContaining({ redirect: "error" }),
    );
    expect(manifest.name).toBe("videlity-companion");
    expect(manifest.extensions["com.openai"].interface).toMatchObject({
      displayName: "Videlity Companion",
      shortDescription: expect.any(String),
    });
    expect(
      manifest.extensions["com.openai"].interface.shortDescription.length,
    ).toBeLessThanOrEqual(30);
    expect(mcp.mcpServers).toEqual({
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
    });
    expect(
      JSON.parse(
        await readFile(join(skillDir, "scripts", "storage-config.json"), "utf8"),
      ),
    ).toEqual({ storageOrigin: "https://project.supabase.co" });
    expect(skill).toContain("name: videlity-production");
    expect(skill).toContain("YouTube Short or long-form video");
    expect(skill).toContain("aiScenes");
    expect(skill).toContain("dreamina");
    expect(skill).toContain(
      "${PLUGIN_ROOT}/skills/videlity-production/scripts/upload-result.mjs",
    );
    expect(uploader).toContain("/upload/sign/shortforge-assets/");
    expect(JSON.stringify(mcp)).not.toMatch(
      /clientSecret|access_token|refresh_token|sb_secret_/,
    );
    await expect(
      access(join(pluginDir, "skills", "shortforge-production")),
    ).rejects.toThrow();
  });

  it.each([
    "http://videlity.example.org",
    "https://example.com",
    `${origin}/unexpected-path`,
    "https://user:password@videlity.example.org",
  ])("rejects unsafe or placeholder origins before discovery: %s", async (url) => {
    const fetchImpl = vi.fn();
    await expect(buildPlugin(url, { sourceRoot, fetchImpl })).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
    await expect(access(join(sourceRoot, "dist"))).rejects.toThrow();
  });

  it.each([
    { resource: `${origin}/other`, authorization_servers: [issuer] },
    { resource: endpoint, authorization_servers: [] },
    {
      resource: endpoint,
      authorization_servers: ["http://project.supabase.co/auth/v1"],
    },
  ])(
    "refuses mismatched discovery before generating a package: %j",
    async (metadata) => {
      await expect(
        buildPlugin(origin, {
          sourceRoot,
          fetchImpl: async () => Response.json(metadata),
        }),
      ).rejects.toThrow();
      await expect(access(join(sourceRoot, "dist"))).rejects.toThrow();
    },
  );

  it("supports RFC 8414 path-insertion fallback and rejects invalid authorization-server metadata", async () => {
    const fallbackFetch = vi.fn(async (url: URL | RequestInfo) => {
      const target = url instanceof Request ? url.url : url.toString();
      if (target === `${origin}/.well-known/oauth-protected-resource/api/mcp`) {
        return Response.json({
          resource: endpoint,
          authorization_servers: [issuer],
        });
      }
      if (
        target ===
        "https://project.supabase.co/.well-known/oauth-authorization-server/auth/v1"
      ) {
        return Response.json(authServerMetadata);
      }
      return new Response(null, { status: 404 });
    });
    const built = await buildPlugin(origin, {
      sourceRoot,
      fetchImpl: fallbackFetch,
    });
    expect((await stat(built.archive)).size).toBeGreaterThan(0);

    for (const badAuthMetadata of [
      { ...authServerMetadata, issuer: "https://other.supabase.co/auth/v1" },
      { ...authServerMetadata, authorization_endpoint: "http://insecure.test" },
      { ...authServerMetadata, token_endpoint: "" },
    ]) {
      await expect(
        buildPlugin(origin, {
          sourceRoot,
          fetchImpl: async (url: URL | RequestInfo) => {
            const target = url instanceof Request ? url.url : url.toString();
            if (
              target === `${origin}/.well-known/oauth-protected-resource/api/mcp`
            ) {
              return Response.json({
                resource: endpoint,
                authorization_servers: [issuer],
              });
            }
            return Response.json(badAuthMetadata);
          },
        }),
      ).rejects.toThrow();
    }
  });
});
