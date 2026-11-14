import { z } from "zod";
import { requireOwner, requireSameOrigin } from "@/lib/server/auth";
import { errorResponse, json, readJson } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const { client } = await requireOwner();
    const { data, error } = await client.auth.oauth.listGrants();
    if (error)
      return json({
        available: false,
        grants: [],
        message:
          "Enable Supabase OAuth Server to manage companion connections.",
      });
    return json({
      available: true,
      grants: (data || []).map((grant) => ({
        clientId: grant.client.id,
        name: grant.client.name,
        grantedAt: grant.granted_at,
        scopes: grant.scopes,
      })),
      message:
        "These clients are authorized. A grant alone does not prove a live ChatGPT or Dreamina session.",
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    requireSameOrigin(request);
    const { client } = await requireOwner();
    const { clientId } = z
      .object({ clientId: z.string().uuid() })
      .parse(await readJson(request, 4096));
    const { error } = await client.auth.oauth.revokeGrant({ clientId });
    if (error)
      return json(
        {
          error:
            "The connection could not be revoked. Try again from Supabase Auth.",
        },
        502,
      );
    return json({
      revoked: true,
      message:
        "The OAuth grant and refresh sessions were revoked. Existing access tokens can remain valid until they expire.",
    });
  } catch (error) {
    return errorResponse(error);
  }
}
