import { z } from "zod";
import { requireServerEnv } from "@/lib/env";
import { requireSameOrigin, safeNextPath } from "@/lib/server/auth";
import { errorResponse, HttpError, json, readJson } from "@/lib/server/http";
import { getServerSupabase } from "@/lib/supabase/server";

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const input = z
      .object({ next: z.string().max(2048).optional() })
      .parse(await readJson(request, 8192));
    const env = requireServerEnv();
    const client = await getServerSupabase();
    const callback = new URL("/auth/callback", env.appUrl);
    callback.searchParams.set("next", safeNextPath(input.next));
    const { data, error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: callback.toString(),
        skipBrowserRedirect: true,
        queryParams: { prompt: "select_account", login_hint: env.ownerEmail },
      },
    });
    if (error || !data.url)
      throw new HttpError(
        503,
        "Google sign-in is unavailable. Check the Supabase provider configuration.",
      );
    return json({ url: data.url });
  } catch (error) {
    return errorResponse(error);
  }
}
