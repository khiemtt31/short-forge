import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ authenticate: vi.fn(), services: vi.fn() }));
vi.mock("@/lib/env", () => ({
  getPublicEnv: () => ({
    appUrl: "https://shortforge.example.org",
    supabaseUrl: "https://project.supabase.co",
    publishableKey: "public-key",
  }),
}));
vi.mock("@/lib/companion/auth", async (original) => ({
  ...(await original<typeof import("@/lib/companion/auth")>()),
  authenticateCompanion: mocks.authenticate,
}));
vi.mock("@/lib/companion/services", () => ({
  createCompanionServices: mocks.services,
}));

import { POST, GET } from "./route";
import { CompanionAuthError } from "@/lib/companion/auth";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.authenticate.mockResolvedValue({
    user: { id: "owner", email: "owner@example.org" },
    clientId: "client",
    token: "secret-token",
    expiresAt: 2000000000,
    scopes: ["email"],
  });
  mocks.services.mockReturnValue({
    profile: { id: "owner", email: "owner@example.org", name: "Owner" },
  });
});

function request(body: unknown, origin?: string) {
  return new Request("https://shortforge.example.org/api/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(origin ? { Origin: origin } : {}),
    },
    body: JSON.stringify(body),
  });
}

describe("MCP HTTP route", () => {
  it("rejects unknown origins before authentication or privileged client creation", async () => {
    const response = await POST(request({}, "https://attacker.example.org"));
    expect(response.status).toBe(403);
    expect(mocks.authenticate).not.toHaveBeenCalled();
    expect(mocks.services).not.toHaveBeenCalled();
  });

  it("requires OAuth before constructing privileged service closures", async () => {
    mocks.authenticate.mockRejectedValue(
      new CompanionAuthError(401, "Connect your account."),
    );
    const response = await POST(request({}));
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain(
      "oauth-protected-resource",
    );
    expect(mocks.services).not.toHaveBeenCalled();
  });

  it("runs the official stateless transport initialization contract", async () => {
    const response = await POST(
      request({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "test", version: "1.0.0" },
        },
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      result: { serverInfo: { name: "shortforge-companion" } },
    });
  });

  it("answers tools/list on another stateless authenticated request", async () => {
    const response = await POST(
      request({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.result.tools).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "get_profile" }),
      ]),
    );
    expect(JSON.stringify(body)).not.toContain("secret-token");
  });

  it("does not hold a Vercel function open for a GET stream", () => {
    expect(GET().status).toBe(405);
  });
});
