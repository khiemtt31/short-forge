import "server-only";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  getPublicEnv,
  parseApprovedEmails,
  requireServerEnv,
} from "@/lib/env";
import { getAdminSupabase } from "@/lib/supabase/admin";
import {
  bearerToken,
  CompanionClaimError,
  companionResource,
  oauthChallenge,
  validateCompanionClaims,
  type CompanionChallengeError,
} from "./policy";

export type CompanionIdentity = {
  user: { id: string; email: string; name: string };
  clientId: string;
  token: string;
  expiresAt: number;
  scopes: string[];
};

export class CompanionAuthError extends Error {
  constructor(
    public status: number,
    message: string,
    public challengeError?: CompanionChallengeError,
  ) {
    super(message);
  }
}

export async function authenticateCompanion(
  request: Request,
): Promise<CompanionIdentity> {
  const env = getPublicEnv();
  if (!env)
    throw new CompanionAuthError(
      503,
      "Configure Supabase and the app URL before connecting ChatGPT.",
    );
  const token = bearerToken(request.headers.get("authorization"));
  if (!token || token.length > 16384)
    throw new CompanionAuthError(
      401,
      "Connect your Videlity account through OAuth to use these tools.",
    );
  // Supabase's legacy HS256 verification falls back to GET /user, which rejects
  // OAuth-client tokens. Require asymmetric signing and local JWKS verification.
  try {
    const header = JSON.parse(
      Buffer.from(token.split(".")[0], "base64url").toString("utf8"),
    );
    if (
      !["RS256", "ES256"].includes(header.alg) ||
      typeof header.kid !== "string" ||
      !header.kid
    )
      throw new Error("Unsupported JWT key");
  } catch {
    throw new CompanionAuthError(
      401,
      "Use Supabase asymmetric JWT signing keys (ES256 or RS256), then reconnect the companion.",
    );
  }
  // New client for every request: no session or credentials survive a warm Vercel invocation.
  const authClient = createClient(env.supabaseUrl, env.publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  const { data, error } = await authClient.auth.getClaims(token);
  if (error || !data?.claims)
    throw new CompanionAuthError(
      401,
      "The companion authorization is invalid or expired. Reconnect the account.",
    );
  let validated: { userId: string; clientId: string };
  try {
    validated = validateCompanionClaims(data.claims, {
      issuer: `${env.supabaseUrl.replace(/\/$/, "")}/auth/v1`,
      resource: companionResource(env.appUrl),
    });
  } catch (claimError) {
    if (
      claimError instanceof CompanionClaimError &&
      claimError.code === "insufficient_scope"
    ) {
      throw new CompanionAuthError(
        403,
        "Authorize the email scope to connect the Videlity companion.",
        "insufficient_scope",
      );
    }
    throw new CompanionAuthError(
      401,
      "The token is not an active Videlity Companion grant. Check the OAuth audience hook and reconnect.",
      "invalid_token",
    );
  }
  // OAuth clients use UserInfo. Supabase deliberately rejects these tokens on
  // account-management endpoints, including auth.getUser()/GET /user.
  const userInfoResponse = await fetch(
    `${env.supabaseUrl}/auth/v1/oauth/userinfo`,
    {
      headers: { Authorization: `Bearer ${token}`, apikey: env.publishableKey },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!userInfoResponse.ok)
    throw new CompanionAuthError(
      401,
      "The connected account is no longer available. Reconnect it.",
      "invalid_token",
    );
  let rawUserInfo: unknown;
  try {
    rawUserInfo = await userInfoResponse.json();
  } catch {
    throw new CompanionAuthError(
      401,
      "The connected account is no longer available. Reconnect it.",
      "invalid_token",
    );
  }
  const baseUserInfo = z
    .object({
      sub: z.string(),
      email: z.string().nullish(),
    })
    .safeParse(rawUserInfo);
  if (!baseUserInfo.success || baseUserInfo.data.sub !== validated.userId)
    throw new CompanionAuthError(
      401,
      "Authorize the email scope with a verified approved Videlity account.",
      "invalid_token",
    );
  if (!baseUserInfo.data.email)
    throw new CompanionAuthError(
      403,
      "Authorize the email scope to connect the Videlity companion.",
      "insufficient_scope",
    );
  const account = z
    .object({
      sub: z.string(),
      email: z.string().email(),
      email_verified: z.literal(true),
      name: z.string().optional(),
    })
    .safeParse(rawUserInfo);
  if (!account.success)
    throw new CompanionAuthError(
      401,
      "Authorize the email scope with a verified approved Videlity account.",
      "invalid_token",
    );
  let ownerEmail: string;
  let ownerEmails: string[];
  try {
    const serverEnv = requireServerEnv();
    ownerEmail = serverEnv.ownerEmail;
    ownerEmails = serverEnv.ownerEmails ?? [ownerEmail];
  } catch {
    throw new CompanionAuthError(
      503,
      "Configure an approved account before connecting the companion.",
    );
  }
  if (!ownerEmails.includes(account.data.email.trim().toLowerCase()))
    throw new CompanionAuthError(
      403,
      "This workspace is restricted to approved verified accounts.",
    );
  // Check the live DB allowlist after signature, identity, scope and ENV-owner
  // verification, before constructing privileged user-scoped service closures.
  // Configuration removal or reassignment must stop already-issued JWTs too.
  let configuration;
  try {
    // Keep the existing SQL identity so the rebrand preserves owner/audience configuration.
    configuration = await getAdminSupabase()
      .from("shortforge_auth_config")
      .select("owner_email,companion_resource")
      .eq("id", true)
      .maybeSingle();
  } catch {
    throw new CompanionAuthError(
      503,
      "The companion could not verify workspace authorization. Check the server configuration.",
    );
  }
  if (configuration.error)
    throw new CompanionAuthError(
      503,
      "The companion could not verify workspace authorization. Check the database configuration.",
    );
  const configuredEmails = parseApprovedEmails(
    configuration.data?.owner_email,
  );
  if (
    !configuration.data ||
    configuredEmails.length !== ownerEmails.length ||
    !ownerEmails.every((email) => configuredEmails.includes(email)) ||
    configuration.data.companion_resource !== companionResource(env.appUrl)
  ) {
    throw new CompanionAuthError(
      403,
      "This companion is no longer authorized by the workspace owner configuration. Review the owner and audience settings before reconnecting.",
    );
  }
  // Supabase UserInfo omits email/email_verified without an email scope grant.
  // Successful validated fields therefore prove the effective scope even on
  // providers that do not repeat the grant's scopes inside the access JWT.
  return {
    user: {
      id: account.data.sub,
      email: account.data.email,
      name: account.data.name || "Videlity owner",
    },
    clientId: validated.clientId,
    token,
    expiresAt: Number(data.claims.exp),
    scopes: ["email"],
  };
}

export function companionAuthResponse(
  error: unknown,
  appUrl: string,
): Response {
  const status = error instanceof CompanionAuthError ? error.status : 503;
  const message =
    error instanceof CompanionAuthError
      ? error.message
      : "The companion could not verify its connection. Check the server configuration.";
  const challengeError =
    error instanceof CompanionAuthError && error.challengeError
      ? error.challengeError
      : status === 401
        ? "invalid_token"
        : undefined;
  return Response.json(
    { error: message },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        ...(challengeError && (status === 401 || status === 403)
          ? { "WWW-Authenticate": oauthChallenge(appUrl, challengeError) }
          : {}),
      },
    },
  );
}
