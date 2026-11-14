import { requireSameOrigin } from "@/lib/server/auth";
import { errorResponse, HttpError, json } from "@/lib/server/http";
import { getServerSupabase } from "@/lib/supabase/server";

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const client = await getServerSupabase();
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error)
      throw new HttpError(503, "Sign-out could not be completed. Try again.");
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
