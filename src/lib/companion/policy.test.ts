import { describe, expect, it } from "vitest";
import {
  bearerToken,
  isAllowedMcpOrigin,
  oauthChallenge,
  protectedResourceMetadata,
  safeExternalResultUrl,
  validateCompanionClaims,
} from "./policy";

const claims = {
  iss: "https://project.supabase.co/auth/v1",
  aud: ["authenticated", "https://shortforge.example.org/api/mcp"],
  exp: 2000,
  sub: "owner-id",
  client_id: "registered-client",
};
const options = {
  issuer: claims.iss,
  resource: "https://shortforge.example.org/api/mcp",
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

  it("advertises a resource-specific OAuth challenge without bearer tokens", () => {
    expect(oauthChallenge("https://shortforge.example.org")).toBe(
      'Bearer resource_metadata="https://shortforge.example.org/.well-known/oauth-protected-resource/api/mcp"',
    );
    expect(
      protectedResourceMetadata(
        "https://shortforge.example.org",
        "https://project.supabase.co/",
      ).authorization_servers,
    ).toEqual([claims.iss]);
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
    expect(isAllowedMcpOrigin(null, "https://shortforge.example.org")).toBe(
      true,
    );
    expect(
      isAllowedMcpOrigin(
        "https://chatgpt.com",
        "https://shortforge.example.org",
      ),
    ).toBe(true);
    expect(
      isAllowedMcpOrigin(
        "https://chatgpt.com.evil.example",
        "https://shortforge.example.org",
      ),
    ).toBe(false);
    expect(isAllowedMcpOrigin("null", "https://shortforge.example.org")).toBe(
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
