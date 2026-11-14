import { z } from "zod";
import { requireOwner, requireSameOrigin } from "@/lib/server/auth";
import { errorResponse, json, readJson } from "@/lib/server/http";
import {
  listNotifications,
  markNotificationsRead,
} from "@/lib/server/repository";

export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const { client, user } = await requireOwner();
    return json({
      notifications: await listNotifications(client, user.id),
      user: { id: user.id, email: user.email! },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
export async function PATCH(request: Request) {
  try {
    requireSameOrigin(request);
    const { client, user } = await requireOwner();
    const { ids } = z
      .object({ ids: z.array(z.string().uuid()).min(1).max(200) })
      .parse(await readJson(request, 16384));
    await markNotificationsRead(client, user.id, ids);
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
