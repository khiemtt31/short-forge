import { z } from "zod";
import { requireOwner, requireSameOrigin } from "@/lib/server/auth";
import { errorResponse, HttpError, json, readJson } from "@/lib/server/http";
import {
  claimAssetDeletion,
  readWorkspace,
  releaseAssetDeletion,
} from "@/lib/server/repository";
import {
  ASSET_BUCKET,
  isOwnerStoragePath,
  makeStoragePath,
  uploadSchema,
} from "@/lib/server/storage";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const { client, user } = await requireOwner();
    const input = uploadSchema.parse(await readJson(request, 8192));
    const path = makeStoragePath(user.id, input.filename);
    const { data, error } = await client.storage
      .from(ASSET_BUCKET)
      .createSignedUploadUrl(path, { upsert: false });
    if (error || !data)
      throw new HttpError(
        503,
        "Could not prepare this upload. Check the private storage bucket configuration.",
      );
    return json({ path, token: data.token, signedUrl: data.signedUrl }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function GET(request: Request) {
  try {
    const { client, user } = await requireOwner();
    const path = z
      .string()
      .min(1)
      .max(1024)
      .parse(new URL(request.url).searchParams.get("path"));
    if (!isOwnerStoragePath(path, user.id))
      throw new HttpError(
        403,
        "This private file does not belong to your workspace.",
      );
    const { state } = await readWorkspace(client, user.id);
    if (!state.resources.some((resource) => resource.storagePath === path))
      throw new HttpError(
        404,
        "This file is not attached to a workspace resource.",
      );
    const { data, error } = await client.storage
      .from(ASSET_BUCKET)
      .createSignedUrl(path, 300);
    if (error || !data)
      throw new HttpError(
        404,
        "This file could not be opened. It may have been removed from storage.",
      );
    return json({ url: data.signedUrl, expiresIn: 300 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    requireSameOrigin(request);
    const { client, user } = await requireOwner();
    const { path } = z
      .object({ path: z.string().min(1).max(1024) })
      .parse(await readJson(request, 8192));
    if (!isOwnerStoragePath(path, user.id))
      throw new HttpError(
        403,
        "This private file does not belong to your workspace.",
      );
    await claimAssetDeletion(client, user.id, path);
    let removeError: unknown;
    try {
      const { error } = await client.storage.from(ASSET_BUCKET).remove([path]);
      removeError = error;
    } catch (error) {
      removeError = error;
    }
    if (removeError) {
      try {
        await releaseAssetDeletion(client, user.id, path);
      } catch {
        /* Preserve the 503 cleanup error so the caller can retry safely. */
      }
      throw new HttpError(
        503,
        "The resource was removed, but its stored file could not be deleted. Retry file cleanup.",
      );
    }
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
