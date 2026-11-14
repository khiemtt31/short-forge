import { expect, test } from "@playwright/test";

test("unconfigured cloud routes deny access without exposing private data", async ({
  request,
}) => {
  for (const path of [
    "/api/workspace",
    "/api/runs",
    "/api/assets?path=not-a-private-file",
    "/api/resources/50000000-0000-4000-8000-000000000001/open",
    "/api/companion/status",
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(503);
    expect(response.headers()["cache-control"], path).toContain("no-store");
    const data = await response.json();
    expect(data.error, path).toEqual(expect.any(String));
    expect(data).not.toHaveProperty("state");
    expect(data).not.toHaveProperty("runs");
    expect(data).not.toHaveProperty("grants");
    expect(JSON.stringify(data)).not.toMatch(
      /SUPABASE_SECRET_KEY|sb_secret_|access_token|refresh_token/,
    );
  }
});

test("MCP rejects unknown origins and does not accept unauthenticated calls", async ({
  request,
}) => {
  const rpc = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "shortforge-e2e", version: "1.0.0" },
    },
  };
  const forbidden = await request.post("/api/mcp", {
    data: rpc,
    headers: { Origin: "https://untrusted.example.org" },
  });
  expect(forbidden.status()).toBe(403);
  expect((await forbidden.json()).error).toMatch(/Origin/);
  const anonymous = await request.post("/api/mcp", { data: rpc });
  expect(anonymous.status()).toBe(503);
  expect((await anonymous.json()).error).toMatch(/Configure/);
  const stream = await request.get("/api/mcp");
  expect(stream.status()).toBe(405);
  expect(stream.headers().allow).toBe("POST");
});

test("OAuth metadata reports setup requirements instead of inventing a connection", async ({
  request,
}) => {
  const response = await request.get(
    "/.well-known/oauth-protected-resource/api/mcp",
  );
  expect(response.status()).toBe(503);
  const data = await response.json();
  expect(data.error).toMatch(/Configure Supabase/);
  expect(data).not.toHaveProperty("authorization_servers");
  expect(data).not.toHaveProperty("access_token");
});
