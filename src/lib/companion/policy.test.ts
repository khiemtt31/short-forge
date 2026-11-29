import { describe, expect, it } from "vitest";
import {
  bearerToken,
  CompanionClaimError,
  isAllowedMcpOrigin,
  oauthChallenge,
  protectedResourceMetadata,
  safeExternalResultUrl,
  validateCompanionClaims,
} from "./policy";

const claims = {
  iss: "https://project.supabase.co/auth/v1",
  aud: ["authenticated", "https://videlity.example.org/api/mcp"],
  exp: 2000,
  sub: "owner-id",
  client_id: "registered-client",
};
const options = {
  issuer: claims.iss,
  resource: "https://videlity.example.org/api/mcp",
  nowSeconds: 1000,
};

describe("companion token boundaries", () => {
  it("accepts only a verified token bound to the companion audience and OAuth client", () => {
    expect(validateCompanionClaims(claims, options)).toEqual({
      userId: "owner-id",
      clientId: "registered-client",
    });
    for (const change of [
      { iss: "https://attacker.example.org" },
      { aud: "authenticated" },
      { client_id: undefined },
      { exp: 999 },
      { sub: "" },
    ]) {
      expect(() =>
        validateCompanionClaims({ ...claims, ...change }, options),
      ).toThrow();
    }
  });

  it("does not treat a first-party dashboard token as a companion grant", () => {
    expect(() =>
      validateCompanionClaims({ ...claims, client_id: null }, options),
    ).toThrow(/OAuth/);
  });

  it("distinguishes missing email scope from invalid token claims", () => {
    expect(
      validateCompanionClaims({ ...claims, scope: "openid email" }, options),
    ).toEqual({
      userId: "owner-id",
      clientId: "registered-client",
    });

    for (const scope of ["openid profile", "", ["openid"]]) {
      try {
        validateCompanionClaims({ ...claims, scope }, options);
        throw new Error("Expected scope error");
      } catch (error) {
        expect(error).toBeInstanceOf(CompanionClaimError);
        expect((error as CompanionClaimError).code).toBe("insufficient_scope");
      }
    }

    try {
      validateCompanionClaims({ ...claims, iss: "https://other.example" }, options);
      throw new Error("Expected issuer error");
    } catch (error) {
      expect(error).toBeInstanceOf(CompanionClaimError);
      expect((error as CompanionClaimError).code).toBe("invalid_token");
    }
  });

  it("advertises a resource-specific OAuth challenge without bearer tokens", () => {
    expect(oauthChallenge("https://videlity.example.org")).toBe(
      'Bearer resource_metadata="https://videlity.example.org/.well-known/oauth-protected-resource/api/mcp"',
    );
    expect(oauthChallenge("https://videlity.example.org", "invalid_token")).toBe(
      'Bearer resource_metadata="https://videlity.example.org/.well-known/oauth-protected-resource/api/mcp", error="invalid_token"',
    );
    expect(
      oauthChallenge("https://videlity.example.org", "insufficient_scope"),
    ).toBe(
      'Bearer resource_metadata="https://videlity.example.org/.well-known/oauth-protected-resource/api/mcp", error="insufficient_scope"',
    );
    expect(
      protectedResourceMetadata(
        "https://videlity.example.org",
        "https://project.supabase.co/",
      ),
    ).toMatchObject({
      resource_name: "Videlity Companion",
      resource: options.resource,
      authorization_servers: [claims.iss],
      scopes_supported: ["email"],
    });
  });
});

describe("MCP request boundaries", () => {
  it("parses only an Authorization bearer header", () => {
    expect(bearerToken("Bearer secret.token")).toBe("secret.token");
    for (const header of [
      null,
      "Basic secret",
      "Bearer",
      "Bearer one two",
      "Bearer one,one",
    ])
      expect(bearerToken(header)).toBeNull();
  });

  it("rejects unknown browser origins while allowing a server client", () => {
    expect(isAllowedMcpOrigin(null, "https://videlity.example.org")).toBe(
      true,
    );
    expect(
      isAllowedMcpOrigin(
        "https://chatgpt.com",
        "https://videlity.example.org",
      ),
    ).toBe(true);
    expect(
      isAllowedMcpOrigin(
        "https://chatgpt.com.evil.example",
        "https://videlity.example.org",
      ),
    ).toBe(false);
    expect(isAllowedMcpOrigin("null", "https://videlity.example.org")).toBe(
      false,
    );
  });

  it("keeps local files, credentials and private addresses out of result links", () => {
    expect(
      safeExternalResultUrl("https://dreamina.capcut.com/result/verified"),
    ).toBe("https://dreamina.capcut.com/result/verified");
    for (const url of [
      "sandbox:/mnt/data/result.mp4",
      "file:///tmp/result.mp4",
      "http://localhost/result",
      "https://127.0.0.1/result",
      "https://192.168.1.2/result",
      "https://[::1]/result",
      "https://user:password@example.org/result",
    ]) {
      expect(() => safeExternalResultUrl(url)).toThrow();
    }
  });
});
