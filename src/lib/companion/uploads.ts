import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { resourceSchema, type Resource } from "@/lib/domain";
import {
  ASSET_BUCKET,
  isOwnerStoragePath,
  makeStoragePath,
  uploadSchema,
} from "@/lib/server/storage";

export const prepareResultUploadSchema = uploadSchema.extend({
  runId: z.string().uuid(),
  requestId: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
});
export type PrepareResultUpload = z.infer<typeof prepareResultUploadSchema>;
export type PreparedResultUpload = {
  uploadId: string;
  resourceId: string;
  runId: string;
  path: string;
  signedUrl: string;
  token: string;
  expiresAt: string;
  filename: string;
  mimeType: string;
  size: number;
};
export type ArchivedResultUpload = {
  resource: Resource;
  revision: number;
  alreadyArchived: boolean;
  downloadUrl: string;
  downloadExpiresIn: number;
};
const rowSchema = z.object({
  id: z.string().uuid(),
  run_id: z.string().uuid(),
  resource_id: z.string().uuid(),
  storage_path: z.string(),
  mime_type: z.string(),
  byte_size: z.number(),
  expires_at: z.string(),
  finalized_at: z.string().nullable(),
  discarded_at: z.string().nullable(),
});

function databaseFailure(error: { message: string } | null): void {
  if (!error) return;
  const reasons: Record<string, string> = {
    UPLOAD_REQUEST_CONFLICT:
      "This upload request ID was already used for a different file. Use a new request ID.",
    UPLOAD_NOT_PENDING:
      "This upload expired or was finalized/discarded. Prepare a new upload for a new file.",
    UPLOAD_NOT_FOUND: "This upload does not belong to the connected workspace.",
    UPLOAD_INCOMPLETE:
      "The original file has not finished uploading. Upload the actual file before finalizing.",
    UPLOAD_METADATA_MISMATCH:
      "The stored file does not match the prepared size or MIME type. Discard it and prepare the correct file.",
    UPLOAD_ALREADY_ARCHIVED:
      "This file is already archived. Remove it through the resource library if you intend to delete it.",
    ARCHIVED_RESOURCE_REMOVED:
      "The archived resource was removed by the creator. A retry will not restore deleted content.",
    TOO_MANY_PENDING_UPLOADS:
      "Too many uploads are pending. Finish or discard pending uploads before preparing another.",
    RESOURCE_LIMIT:
      "The resource library is full. Remove unused resources before archiving more.",
  };
  for (const [key, message] of Object.entries(reasons))
    if (error.message.includes(key)) throw new Error(message);
  throw new Error(
    "The upload could not be recorded. Check the companion-upload migration and retry.",
  );
}
function firstRow(value: unknown) {
  return Array.isArray(value) ? value[0] : value;
}
function kindFromMime(mime: string): "video" | "image" | "audio" | "document" {
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";
  return "document";
}

/** Uses only a client obtained after companion identity, owner and scope checks. */
export function createUploadServices(admin: SupabaseClient, userId: string) {
  return {
    async prepare(input: PrepareResultUpload): Promise<PreparedResultUpload> {
      const parsed = prepareResultUploadSchema.parse(input);
      const registered = await admin.rpc("prepare_production_upload", {
        p_user_id: userId,
        p_run_id: parsed.runId,
        p_id: parsed.requestId,
        p_resource_id: crypto.randomUUID(),
        p_storage_path: makeStoragePath(userId, parsed.filename),
        p_filename: parsed.filename,
        p_mime_type: parsed.mimeType,
        p_byte_size: parsed.size,
        p_title: parsed.title,
        p_kind: kindFromMime(parsed.mimeType),
      });
      databaseFailure(registered.error);
      const row = rowSchema.parse(firstRow(registered.data));
      if (!isOwnerStoragePath(row.storage_path, userId))
        throw new Error(
          "The upload path does not belong to the connected workspace.",
        );
      const prepared = await admin.storage
        .from(ASSET_BUCKET)
        .createSignedUploadUrl(row.storage_path, { upsert: false });
      if (prepared.error || !prepared.data)
        throw new Error(
          "The upload target could not be created. Retry with the same request ID before it expires.",
        );
      return {
        uploadId: row.id,
        resourceId: row.resource_id,
        runId: row.run_id,
        path: row.storage_path,
        signedUrl: prepared.data.signedUrl,
        token: prepared.data.token,
        expiresAt: row.expires_at,
        filename: parsed.filename,
        mimeType: parsed.mimeType,
        size: parsed.size,
      };
    },
    async finalize(uploadId: string): Promise<ArchivedResultUpload> {
      z.string().uuid().parse(uploadId);
      const selected = await admin
        .from("production_uploads")
        .select("*")
        .eq("user_id", userId)
        .eq("id", uploadId)
        .maybeSingle();
      databaseFailure(selected.error);
      if (!selected.data)
        throw new Error(
          "This upload does not belong to the connected workspace.",
        );
      const row = rowSchema.parse(selected.data);
      if (!isOwnerStoragePath(row.storage_path, userId))
        throw new Error(
          "The upload path does not belong to the connected workspace.",
        );
      if (!row.finalized_at) {
        if (row.discarded_at || Date.parse(row.expires_at) <= Date.now())
          throw new Error(
            "This upload expired or was discarded. Prepare a new upload.",
          );
        const stored = await admin.storage
          .from(ASSET_BUCKET)
          .info(row.storage_path);
        if (stored.error || !stored.data)
          throw new Error(
            "The original file has not finished uploading. Upload the actual file before finalizing.",
          );
        if (
          stored.data.size !== row.byte_size ||
          stored.data.contentType !== row.mime_type
        )
          throw new Error(
            "The stored file does not match the prepared size or MIME type. Discard it and prepare the correct file.",
          );
      }
      const archived = await admin.rpc("finalize_production_upload", {
        p_user_id: userId,
        p_upload_id: uploadId,
      });
      databaseFailure(archived.error);
      const result = z
        .object({
          resource: resourceSchema,
          revision: z.number().int(),
          alreadyArchived: z.boolean(),
        })
        .parse(archived.data);
      const readLink = await admin.storage
        .from(ASSET_BUCKET)
        .createSignedUrl(row.storage_path, 300);
      // The archive is committed even if a temporary URL cannot be issued. The
      // resource ID remains durable and can be opened in the library after reload.
      return {
        ...result,
        downloadUrl: readLink.data?.signedUrl || "",
        downloadExpiresIn: readLink.data?.signedUrl ? 300 : 0,
      };
    },
    async discard(
      uploadId: string,
    ): Promise<{ discarded: true; path: string }> {
      z.string().uuid().parse(uploadId);
      // Tombstone first: a racing finalize must not attach bytes we are deleting.
      const discarded = await admin.rpc("discard_production_upload", {
        p_user_id: userId,
        p_upload_id: uploadId,
      });
      databaseFailure(discarded.error);
      const path = z.string().parse(discarded.data);
      if (!isOwnerStoragePath(path, userId))
        throw new Error(
          "The upload path does not belong to the connected workspace.",
        );
      const removed = await admin.storage.from(ASSET_BUCKET).remove([path]);
      if (removed.error)
        throw new Error(
          "The upload is discarded but file cleanup failed. Retry discard with the same upload ID.",
        );
      return { discarded: true, path };
    },
  };
}
