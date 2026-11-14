import { z } from "zod";
import { requireOwner } from "@/lib/server/auth";
import { errorResponse, HttpError } from "@/lib/server/http";
import { readWorkspace } from "@/lib/server/repository";
import { ASSET_BUCKET, isOwnerStoragePath } from "@/lib/server/storage";
import { safeUrlSchema } from "@/lib/domain";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { client, user } = await requireOwner();
    const id = z
      .string()
      .uuid()
      .parse((await context.params).id);
    const { state } = await readWorkspace(client, user.id);
    const resource = state.resources.find((item) => item.id === id);
    if (!resource)
      throw new HttpError(
        404,
        "This resource was removed or does not belong to your workspace.",
      );
    let url: string;
    if (resource.storagePath) {
      if (!isOwnerStoragePath(resource.storagePath, user.id))
        throw new HttpError(
          403,
          "This file does not belong to your workspace.",
        );
      const result = await client.storage
        .from(ASSET_BUCKET)
        .createSignedUrl(resource.storagePath, 300);
      if (result.error || !result.data)
        throw new HttpError(
          404,
          "The original file is no longer available in Storage.",
        );
      url = result.data.signedUrl;
    } else {
      if (!resource.url)
        throw new HttpError(404, "This resource contains notes only.");
      url = safeUrlSchema.parse(resource.url);
    }
    return new Response(null, {
      status: 303,
      headers: {
        Location: url,
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
