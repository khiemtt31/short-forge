import { getPublicEnv } from "@/lib/env";
import { protectedResourceMetadata } from "@/lib/companion/policy";

export function GET(): Response {
  const env = getPublicEnv();
  if (!env)
    return Response.json(
      {
        error:
          "Configure Supabase and the deployed app URL before connecting the companion.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  return Response.json(protectedResourceMetadata(env.appUrl, env.supabaseUrl), {
    headers: {
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
