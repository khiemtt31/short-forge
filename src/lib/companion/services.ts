import "server-only";
import { getAdminSupabase } from "@/lib/supabase/admin";
import {
  checkDatabaseError,
  listRuns,
  mapRun,
  readWorkspace,
  saveWorkspace,
  transitionRun,
} from "@/lib/server/repository";
import { ASSET_BUCKET, isOwnerStoragePath } from "@/lib/server/storage";
import type { CompanionIdentity } from "./auth";
import type { CompanionServices } from "./server";
import { createUploadServices } from "./uploads";

/** Call only after authenticateCompanion has validated identity, audience, and owner. */
export function createCompanionServices(
  identity: CompanionIdentity,
): CompanionServices {
  const admin = getAdminSupabase();
  const userId = identity.user.id;
  const uploads = createUploadServices(admin, userId);
  return {
    profile: {
      id: userId,
      email: identity.user.email,
      name: identity.user.name,
    },
    readWorkspace: () => readWorkspace(admin, userId),
    saveWorkspace: (state, expectedRevision) =>
      saveWorkspace(admin, userId, state, expectedRevision),
    listRuns: () => listRuns(admin, userId),
    getRun: async (runId) => {
      const { data, error } = await admin
        .from("production_runs")
        .select("*")
        .eq("user_id", userId)
        .eq("id", runId)
        .maybeSingle();
      checkDatabaseError(error);
      return data ? mapRun(data) : null;
    },
    transitionRun: (runId, input) => transitionRun(admin, userId, runId, input),
    prepareResultUpload: uploads.prepare,
    finalizeResultUpload: uploads.finalize,
    discardResultUpload: uploads.discard,
    resourceDownload: async (resourceId) => {
      const { state } = await readWorkspace(admin, userId);
      const resource = state.resources.find((item) => item.id === resourceId);
      if (!resource)
        throw new Error(
          "This resource does not exist in the connected workspace.",
        );
      if (!resource.storagePath) {
        if (!resource.url)
          throw new Error(
            "This resource contains notes only; there is no file to download.",
          );
        return {
          url: resource.url,
          expiresIn: 0,
          title: resource.title,
          filename: resource.filename,
        };
      }
      if (!isOwnerStoragePath(resource.storagePath, userId))
        throw new Error(
          "This resource does not belong to the connected workspace.",
        );
      const { data, error } = await admin.storage
        .from(ASSET_BUCKET)
        .createSignedUrl(resource.storagePath, 300);
      if (error || !data?.signedUrl)
        throw new Error(
          "The stored resource is unavailable. Check the original upload in ShortForge.",
        );
      return {
        url: data.signedUrl,
        expiresIn: 300,
        title: resource.title,
        filename: resource.filename,
      };
    },
  };
}
