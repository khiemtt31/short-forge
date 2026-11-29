/** Pure policy helpers shared by the MCP handler and its security tests. */
// Native Supabase currently supports standard identity scopes, not custom data
// scopes. Verified, scope-filtered UserInfo must include email before data access.
export const COMPANION_SCOPES = ["email"] as const;

export interface CompanionClaims {
  iss?: unknown;
  aud?: unknown;
  sub?: unknown;
  client_id?: unknown;
  exp?: unknown;
  scope?: unknown;
  [key: string]: unknown;
}

export type CompanionChallengeError = "invalid_token" | "insufficient_scope";

export class CompanionClaimError extends Error {
  constructor(
    message: string,
    public readonly code: CompanionChallengeError = "invalid_token",
  ) {
    super(message);
    this.name = "CompanionClaimError";
  }
}

export function companionResource(appUrl: string): string {
  const origin = new URL(appUrl);
  return new URL("/api/mcp", origin).href;
}

export function protectedResourceMetadata(appUrl: string, supabaseUrl: string) {
  return {
    resource: companionResource(appUrl),
    authorization_servers: [`${supabaseUrl.replace(/\/$/, "")}/auth/v1`],
    scopes_supported: [...COMPANION_SCOPES],
    bearer_methods_supported: ["header"],
    resource_name: "Videlity Companion",
  };
}

export function oauthChallenge(
  appUrl: string,
  error?: CompanionChallengeError,
): string {
  const metadata = new URL(
    "/.well-known/oauth-protected-resource/api/mcp",
    appUrl,
  ).href;
  return `Bearer resource_metadata="${metadata}"${error ? `, error="${error}"` : ""}`;
}

/** Run only after the Supabase SDK has verified the JWT signature. */
export function validateCompanionClaims(
  claims: CompanionClaims,
  options: { issuer: string; resource: string; nowSeconds?: number },
): { userId: string; clientId: string } {
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (claims.iss !== options.issuer)
    throw new CompanionClaimError("Unexpected token issuer.", "invalid_token");
  const audience = typeof claims.aud === "string" ? [claims.aud] : claims.aud;
  if (!Array.isArray(audience) || !audience.includes(options.resource)) {
    throw new CompanionClaimError(
      "This token was not issued for the Videlity Companion resource.",
      "invalid_token",
    );
  }
  if (typeof claims.exp !== "number" || claims.exp <= now)
    throw new CompanionClaimError(
      "The companion authorization has expired.",
      "invalid_token",
    );
  if (typeof claims.sub !== "string" || !claims.sub)
    throw new CompanionClaimError(
      "The token has no account identity.",
      "invalid_token",
    );
  if (typeof claims.client_id !== "string" || !claims.client_id) {
    throw new CompanionClaimError(
      "Use an OAuth client grant to connect the companion.",
      "invalid_token",
    );
  }
  if (claims.scope !== undefined) {
    const scopes =
      typeof claims.scope === "string"
        ? claims.scope.split(/\s+/).filter(Boolean)
        : Array.isArray(claims.scope)
          ? claims.scope.filter(
              (value): value is string => typeof value === "string",
            )
          : null;
    if (!scopes)
      throw new CompanionClaimError(
        "The companion token scope claim is invalid.",
        "invalid_token",
      );
    if (!scopes.includes("email"))
      throw new CompanionClaimError(
        "The email scope is required.",
        "insufficient_scope",
      );
  }
  return { userId: claims.sub, clientId: claims.client_id };
}

export function isAllowedMcpOrigin(
  origin: string | null,
  appUrl: string,
): boolean {
  if (!origin) return true; // Server-to-server MCP clients normally omit Origin.
  try {
    const parsed = new URL(origin);
    return (
      parsed.origin === origin &&
      [
        new URL(appUrl).origin,
        "https://chatgpt.com",
        "https://chat.openai.com",
      ].includes(origin)
    );
  } catch {
    return false;
  }
}

export function bearerToken(header: string | null): string | null {
  if (!header) return null;
  const match = /^Bearer ([^\s,]+)$/i.exec(header);
  return match?.[1] ?? null;
}

export function safeExternalResultUrl(value: string): string {
  const parsed = new URL(value);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password)
    throw new Error("Results need a public HTTPS URL.");
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.includes(":") ||
    /^\d+(\.\d+){0,3}$/.test(host)
  ) {
    throw new Error(
      "Local and private network URLs cannot be delivered to the web app.",
    );
  }
  return parsed.href;
}
