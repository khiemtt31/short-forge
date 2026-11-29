import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getClaims: vi.fn(),
  createClient: vi.fn(),
  getPublicEnv: vi.fn(),
  requireServerEnv: vi.fn(),
  fetch: vi.fn(),
  getAdminSupabase: vi.fn(),
  maybeSingle: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  from: vi.fn(),
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/env", () => ({
  getPublicEnv: mocks.getPublicEnv,
  parseApprovedEmails: (value: string | undefined) =>
    (value || "")
      .split(/[,\n;\s]+/)
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  requireServerEnv: mocks.requireServerEnv,
}));
vi.mock("@/lib/supabase/admin", () => ({
  getAdminSupabase: mocks.getAdminSupabase,
}));

import {
  authenticateCompanion,
  CompanionAuthError,
  companionAuthResponse,
} from "./auth";

const env = {
  supabaseUrl: "https://project.supabase.co",
  publishableKey: "public-key",
  appUrl: "https://videlity.example.org",
};
const claims = {
  iss: `${env.supabaseUrl}/auth/v1`,
  aud: ["authenticated", `${env.appUrl}/api/mcp`],
  exp: Math.floor(Date.now() / 1000) + 3600,
  sub: "verified-owner",
  client_id: "oauth-client",
};
const userInfo = {
  sub: claims.sub,
  email: "owner@example.org",
  email_verified: true,
  name: "Owner",
};
const token = `${Buffer.from(JSON.stringify({ alg: "ES256", kid: "public-key-id" })).toString("base64url")}.payload.signature`;
const request = () =>
  new Request(`${env.appUrl}/api/mcp`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getPublicEnv.mockReturnValue(env);
  mocks.requireServerEnv.mockReturnValue({
    ...env,
    ownerEmail: "owner@example.org",
  });
  mocks.getClaims.mockResolvedValue({ data: { claims }, error: null });
  mocks.createClient.mockReturnValue({ auth: { getClaims: mocks.getClaims } });
  mocks.fetch.mockImplementation(async () => Response.json(userInfo));
  const query = {
    select: mocks.select,
    eq: mocks.eq,
    maybeSingle: mocks.maybeSingle,
  };
  mocks.select.mockReturnValue(query);
  mocks.eq.mockReturnValue(query);
  mocks.from.mockReturnValue(query);
  mocks.getAdminSupabase.mockReturnValue({ from: mocks.from });
  mocks.maybeSingle.mockResolvedValue({
    data: {
      owner_email: "owner@example.org",
      companion_resource: `${env.appUrl}/api/mcp`,
    },
    error: null,
  });
  vi.stubGlobal("fetch", mocks.fetch);
});

describe("companion authentication", () => {
  it("requires authorization before creating any account client", async () => {
    await expect(
      authenticateCompanion(new Request(`${env.appUrl}/api/mcp`)),
    ).rejects.toMatchObject({ status: 401 });
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(mocks.getAdminSupabase).not.toHaveBeenCalled();
  });

  it("denies failed signature verification before the live owner lookup", async () => {
    mocks.getClaims.mockResolvedValue({
      data: null,
      error: new Error("Invalid signature"),
    });
    await expect(authenticateCompanion(request())).rejects.toMatchObject({
      status: 401,
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("rejects legacy symmetric tokens instead of falling back to blocked account APIs", async () => {
    const legacy = `${Buffer.from(JSON.stringify({ alg: "HS256" })).toString("base64url")}.payload.signature`;
    await expect(
      authenticateCompanion(
        new Request(`${env.appUrl}/api/mcp`, {
          headers: { authorization: `Bearer ${legacy}` },
        }),
      ),
    ).rejects.toMatchObject({ status: 401 });
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("rejects JWT scope claims lacking email with 403 insufficient_scope before calling UserInfo", async () => {
    mocks.getClaims.mockResolvedValue({
      data: { claims: { ...claims, scope: "openid profile" } },
      error: null,
    });
    await expect(authenticateCompanion(request())).rejects.toMatchObject({
      status: 403,
      challengeError: "insufficient_scope",
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("denies UserInfo without email with 403 insufficient_scope while keeping unverified email as 401", async () => {
    mocks.fetch.mockImplementation(async () =>
      Response.json({ sub: claims.sub }),
    );
    await expect(authenticateCompanion(request())).rejects.toMatchObject({
      status: 403,
      challengeError: "insufficient_scope",
    });
    mocks.fetch.mockImplementation(async () =>
      Response.json({ ...userInfo, email_verified: false }),
    );
    await expect(authenticateCompanion(request())).rejects.toMatchObject({
      status: 401,
      challengeError: "invalid_token",
    });
  });

  it("rejects generic Supabase tokens lacking the MCP resource audience", async () => {
    mocks.getClaims.mockResolvedValue({
      data: { claims: { ...claims, aud: "authenticated" } },
      error: null,
    });
    await expect(authenticateCompanion(request())).rejects.toMatchObject({
      status: 401,
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("denies a signed token whose current account is not the owner", async () => {
    mocks.fetch.mockImplementation(async () =>
      Response.json({ ...userInfo, email: "stranger@example.org" }),
    );
    await expect(authenticateCompanion(request())).rejects.toMatchObject({
      status: 403,
    });
  });

  it("binds the verified JWT subject to the live account", async () => {
    mocks.fetch.mockImplementation(async () =>
      Response.json({ ...userInfo, sub: "another-user" }),
    );
    await expect(authenticateCompanion(request())).rejects.toMatchObject({
      status: 401,
    });
  });

  it("returns only the verified owner and registered OAuth client identity", async () => {
    const identity = await authenticateCompanion(request());
    expect(identity).toMatchObject({
      user: { id: userInfo.sub, email: userInfo.email, name: "Owner" },
      clientId: claims.client_id,
      expiresAt: claims.exp,
      scopes: ["email"],
    });
    expect(mocks.getClaims).toHaveBeenCalledWith(token);
    expect(mocks.from).toHaveBeenCalledWith("shortforge_auth_config");
    expect(mocks.fetch).toHaveBeenCalledWith(
      `${env.supabaseUrl}/auth/v1/oauth/userinfo`,
      expect.objectContaining({
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: env.publishableKey,
        },
      }),
    );
  });

  it("returns a discoverable challenge without leaking verification details", async () => {
    const response = companionAuthResponse(
      new CompanionAuthError(401, "Reconnect your account."),
      env.appUrl,
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain(
      "/.well-known/oauth-protected-resource/api/mcp",
    );
    expect(response.headers.get("www-authenticate")).toContain(
      'error="invalid_token"',
    );
    expect(await response.text()).not.toContain("verified-token");

    const insufficientScope = companionAuthResponse(
      new CompanionAuthError(
        403,
        "Authorize the email scope.",
        "insufficient_scope",
      ),
      env.appUrl,
    );
    expect(insufficientScope.status).toBe(403);
    expect(insufficientScope.headers.get("www-authenticate")).toContain(
      "/.well-known/oauth-protected-resource/api/mcp",
    );
    expect(insufficientScope.headers.get("www-authenticate")).toContain(
      'error="insufficient_scope"',
    );

    const ownerDenied = companionAuthResponse(
      new CompanionAuthError(403, "Restricted to approved accounts."),
      env.appUrl,
    );
    expect(ownerDenied.status).toBe(403);
    expect(ownerDenied.headers.get("www-authenticate")).toBeNull();
  });

  it("fails closed when the live database owner or audience mapping is removed or changed", async () => {
    for (const data of [
      null,
      {
        owner_email: "new-owner@example.org",
        companion_resource: `${env.appUrl}/api/mcp`,
      },
      {
        owner_email: "owner@example.org",
        companion_resource: "https://another.example.org/api/mcp",
      },
    ]) {
      mocks.maybeSingle.mockResolvedValueOnce({ data, error: null });
      await expect(authenticateCompanion(request())).rejects.toMatchObject({
        status: 403,
      });
    }
  });

  it("redacts failed database checks instead of allowing a service-role bypass", async () => {
    mocks.maybeSingle.mockResolvedValueOnce({
      data: null,
      error: { message: "private database error details" },
    });
    await expect(authenticateCompanion(request())).rejects.toMatchObject({
      status: 503,
    });
    mocks.getAdminSupabase.mockImplementationOnce(() => {
      throw new Error("private server configuration");
    });
    await expect(authenticateCompanion(request())).rejects.toMatchObject({
      status: 503,
    });
  });
});
