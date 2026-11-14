import "server-only";
import { createClient } from "@supabase/supabase-js";
import { requireServerEnv } from "@/lib/env";
import { HttpError } from "@/lib/server/http";

export function getAdminSupabase() {
  let env;
  try {
    env = requireServerEnv();
  } catch {
    throw new HttpError(
      503,
      "Cloud integration is not configured.",
      "NOT_CONFIGURED",
    );
  }
  if (!env.secretKey)
    throw new HttpError(
      503,
      "Configure the server-only Supabase secret key to enable the companion integration.",
      "NOT_CONFIGURED",
    );
  return createClient(env.supabaseUrl, env.secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
