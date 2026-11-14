import { z } from "zod";
import { workspaceSchema } from "@/lib/domain";
import { requireOwner, requireSameOrigin } from "@/lib/server/auth";
import { errorResponse, json, readJson } from "@/lib/server/http";
import {
  listNotifications,
  listRuns,
  readWorkspace,
  saveWorkspace,
} from "@/lib/server/repository";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { client, user } = await requireOwner();
    const [workspace, runs, notifications] = await Promise.all([
      readWorkspace(client, user.id),
      listRuns(client, user.id),
      listNotifications(client, user.id),
    ]);
    return json({
      ...workspace,
      runs,
      notifications,
      user: { id: user.id, email: user.email! },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: Request) {
  try {
    requireSameOrigin(request);
    const { client, user } = await requireOwner();
    const body = z
      .object({
        state: workspaceSchema,
        expectedRevision: z.number().int().nonnegative(),
      })
      .parse(await readJson(request));
    const revision = await saveWorkspace(
      client,
      user.id,
      body.state,
      body.expectedRevision,
    );
    return json({ revision });
  } catch (error) {
    return errorResponse(error);
  }
}
