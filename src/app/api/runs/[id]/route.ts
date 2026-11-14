import { z } from "zod";
import { runResultSchema } from "@/lib/domain";
import { requireOwner, requireSameOrigin } from "@/lib/server/auth";
import { errorResponse, json, readJson } from "@/lib/server/http";
import { cancelRun, completeRun } from "@/lib/server/repository";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    requireSameOrigin(request);
    const { client, user } = await requireOwner();
    const runId = z
      .string()
      .uuid()
      .parse((await context.params).id);
    const input = z
      .discriminatedUnion("action", [
        z.object({ action: z.literal("cancel") }),
        z.object({ action: z.literal("complete"), result: runResultSchema }),
      ])
      .parse(await readJson(request, 200000));
    const run =
      input.action === "cancel"
        ? await cancelRun(client, user.id, runId)
        : await completeRun(client, user.id, runId, input.result);
    return json({ run });
  } catch (error) {
    return errorResponse(error);
  }
}
