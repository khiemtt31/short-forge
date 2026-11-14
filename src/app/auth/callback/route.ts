import { requireServerEnv } from "@/lib/env";
import { assertOwnerUser, safeNextPath } from "@/lib/server/auth";
import { getServerSupabase } from "@/lib/supabase/server";

export async function GET(request: Request) {
  let appUrl = new URL(request.url).origin;
  try {
    appUrl = requireServerEnv().appUrl;
    const url = new URL(request.url);
    const code = url.searchParams.get("code");
    if (!code || code.length > 4096) throw new Error("Missing code");
    const client = await getServerSupabase();
    const exchange = await client.auth.exchangeCodeForSession(code);
    if (exchange.error || !exchange.data.user)
      throw new Error("OAuth exchange failed");
    try {
      assertOwnerUser(exchange.data.user);
    } catch {
      await client.auth.signOut({ scope: "local" });
      return Response.redirect(new URL("/?auth_error=owner_only", appUrl), 303);
    }
    return Response.redirect(
      new URL(safeNextPath(url.searchParams.get("next")), appUrl),
      303,
    );
  } catch {
    return Response.redirect(
      new URL("/?auth_error=sign_in_failed", appUrl),
      303,
    );
  }
}
