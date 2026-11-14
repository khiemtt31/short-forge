import { getPublicEnv, requireServerEnv } from "@/lib/env";
import { json } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export async function GET() {
  let ownerConfigured = false;
  let companionConfigured = false;
  try {
    const env = requireServerEnv();
    ownerConfigured = true;
    companionConfigured = Boolean(env.secretKey);
  } catch {
    /* Readiness only; never expose values. */
  }
  return json({
    status: "ok",
    app: "shortforge",
    configuration: {
      supabase: Boolean(getPublicEnv()),
      owner: ownerConfigured,
      companionServerKey: companionConfigured,
    },
    checks: {
      database: "not_probed",
      chatgpt: "external_session",
      dreamina: "external_session",
    },
  });
}
