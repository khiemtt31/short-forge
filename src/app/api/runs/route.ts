import { z } from "zod";
import { buildProductionBrief, productionReadiness } from "@/lib/domain";
import { requireOwner, requireSameOrigin } from "@/lib/server/auth";
import { errorResponse, HttpError, json, readJson } from "@/lib/server/http";
import { createRun, listRuns, readWorkspace } from "@/lib/server/repository";

export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const { client, user } = await requireOwner();
    return json({ runs: await listRuns(client, user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const { client, user } = await requireOwner();
    const body = z
      .object({ episodeId: z.string().uuid() })
      .parse(await readJson(request, 8192));
    const { state, revision } = await readWorkspace(client, user.id);
    const episode = state.episodes.find((item) => item.id === body.episodeId);
    if (!episode) throw new HttpError(404, "This episode was not found.");
    const issues = productionReadiness(episode, state);
    if (issues.length) throw new HttpError(422, issues.join(" "), "NOT_READY");
    const run = await createRun(
      client,
      user.id,
      episode.id,
      buildProductionBrief(episode, state),
      revision,
    );
    return json({ run }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
