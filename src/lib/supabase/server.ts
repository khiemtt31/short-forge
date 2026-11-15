import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { requireServerEnv } from "@/lib/env";
import { HttpError } from "@/lib/server/http";

export async function getServerSupabase() {
  let env;
  try {
    env = requireServerEnv();
  } catch {
    throw new HttpError(
      503,
      "Configure Supabase and an approved Google account before using cloud storage.",
      "NOT_CONFIGURED",
    );
  }
  const store = await cookies();
  return createServerClient(env.supabaseUrl, env.publishableKey, {
    cookieOptions: {
      httpOnly: true,
      sameSite: "lax",
      secure: env.appUrl.startsWith("https:"),
      path: "/",
    },
    cookies: {
      getAll() {
        return store.getAll();
      },
      setAll(values) {
        try {
          for (const { name, value, options } of values)
            store.set(name, value, {
              ...options,
              httpOnly: true,
              sameSite: "lax",
              secure: env.appUrl.startsWith("https:"),
              path: "/",
            });
        } catch {
          /* Server components cannot write cookies. The proxy refreshes them. */
        }
      },
    },
  });
}
