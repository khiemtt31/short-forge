import "server-only";
import type { User } from "@supabase/supabase-js";
import { requireServerEnv } from "@/lib/env";
import { getServerSupabase } from "@/lib/supabase/server";
import { HttpError } from "./http";

export function assertOwnerUser(user: User): void {
  let ownerEmails: string[];
  try {
    const env = requireServerEnv();
    ownerEmails = env.ownerEmails ?? [env.ownerEmail];
  } catch {
    throw new HttpError(
      503,
      "Configure an approved Google account before signing in.",
      "NOT_CONFIGURED",
    );
  }
  if (
    !user.email ||
    !user.email_confirmed_at ||
    !ownerEmails.includes(user.email.trim().toLowerCase()) ||
    user.is_anonymous
  )
    throw new HttpError(
      403,
      "This workspace is restricted to approved Google accounts.",
      "OWNER_ONLY",
    );
}

export async function requireOwner() {
  const client = await getServerSupabase();
  const { data, error } = await client.auth.getUser();
  if (error || !data.user)
    throw new HttpError(
      401,
      "Sign in to your workspace to continue.",
      "UNAUTHENTICATED",
    );
  assertOwnerUser(data.user);
  const claims = await client.auth.getClaims();
  if (
    claims.error ||
    !claims.data?.claims ||
    claims.data.claims.sub !== data.user.id ||
    claims.data.claims.client_id
  )
    throw new HttpError(
      403,
      "Use the workspace sign-in for this endpoint.",
      "BROWSER_SESSION_REQUIRED",
    );
  return { client, user: data.user };
}

export function requireSameOrigin(request: Request): void {
  let appUrl;
  try {
    appUrl = requireServerEnv().appUrl;
  } catch {
    throw new HttpError(
      503,
      "Cloud configuration is incomplete.",
      "NOT_CONFIGURED",
    );
  }
  const origin = request.headers.get("origin");
  if (
    origin !== appUrl ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    throw new HttpError(
      403,
      "This action must originate from your Videlity app.",
      "ORIGIN_MISMATCH",
    );
}

export function safeNextPath(value: string | null | undefined): string {
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\r\n]/.test(value)
  )
    return "/";
  try {
    const parsed = new URL(value, "https://videlity.invalid");
    return parsed.origin === "https://videlity.invalid"
      ? parsed.pathname + parsed.search + parsed.hash
      : "/";
  } catch {
    return "/";
  }
}
