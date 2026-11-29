import "server-only";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  MAX_PRODUCTION_BRIEF_LENGTH,
  productionRunSchema,
  notificationSchema,
  workspaceSchema,
  runResultSchema,
  type ProductionRun,
  type RunResult,
  type Workspace,
} from "@/lib/domain";
import { createWorkspace } from "@/lib/seed";
import { HttpError } from "./http";
import { isOwnerStoragePath } from "./storage";

const workspaceRowSchema = z.object({
  data: workspaceSchema,
  revision: z.number().int().nonnegative(),
});
const runRowSchema = z.object({
  id: z.string(),
  episode_id: z.string(),
  status: z.string(),
  progress: z.number(),
  message: z.string(),
  brief: z.string(),
  result: z.unknown().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
const notificationRowSchema = z.object({
  id: z.string(),
  run_id: z.string(),
  episode_id: z.string(),
  title: z.string(),
  message: z.string(),
  read: z.boolean(),
  created_at: z.string(),
});

export function checkDatabaseError(error: PostgrestError | null): void {
  if (!error) return;
  if (error.code === "23505")
    throw new HttpError(
      409,
      "An active production run already exists for this episode.",
      "ACTIVE_RUN_EXISTS",
    );
  if (error.message.includes("WORKSPACE_CONFLICT"))
    throw new HttpError(
      409,
      "Your workspace changed in another tab. Reload the latest version before saving.",
      "WORKSPACE_CONFLICT",
    );
  if (error.message.includes("ACTIVE_EPISODE_REMOVED"))
    throw new HttpError(
      409,
      "Cancel the episode's active production run before deleting it.",
      "ACTIVE_RUN_EXISTS",
    );
  if (error.message.includes("RUN_TERMINAL"))
    throw new HttpError(
      409,
      "This production run has already finished or was cancelled.",
      "RUN_TERMINAL",
    );
  if (
    error.message.includes("RUN_NOT_FOUND") ||
    error.message.includes("EPISODE_NOT_FOUND")
  )
    throw new HttpError(
      404,
      "The production run or episode was not found.",
      "NOT_FOUND",
    );
  if (error.message.includes("INVALID_PROGRESS"))
    throw new HttpError(
      409,
      "Progress cannot move backwards.",
      "INVALID_PROGRESS",
    );
  if (error.message.includes("ASSET_REFERENCED"))
    throw new HttpError(
      409,
      "Remove the resource from the workspace before deleting or re-attaching its stored file.",
      "ASSET_REFERENCED",
    );
  if (error.message.includes("INVALID_RESULT_RESOURCE"))
    throw new HttpError(
      400,
      "A result references a missing archived resource. Finalize the file upload first.",
      "INVALID_RESULT_RESOURCE",
    );
  if (error.code === "22023")
    throw new HttpError(
      400,
      "The workspace or production result contains invalid data.",
      "VALIDATION_ERROR",
    );
  if (error.code === "42501")
    throw new HttpError(403, "This action is not authorized.", "FORBIDDEN");
  throw new HttpError(
    503,
    "Cloud storage is unavailable. Check the Supabase migration and configuration, then try again.",
    "DATABASE_UNAVAILABLE",
  );
}

export function mapRun(row: unknown): ProductionRun {
  const value = runRowSchema.parse(row);
  return productionRunSchema.parse({
    id: value.id,
    episodeId: value.episode_id,
    status: value.status,
    progress: value.progress,
    message: value.message,
    brief: value.brief,
    result: value.result,
    createdAt: new Date(value.created_at).toISOString(),
    updatedAt: new Date(value.updated_at).toISOString(),
  });
}
export const toRun = mapRun;

export function mapNotification(row: unknown) {
  const value = notificationRowSchema.parse(row);
  return notificationSchema.parse({
    id: value.id,
    runId: value.run_id,
    episodeId: value.episode_id,
    title: value.title,
    message: value.message,
    read: value.read,
    createdAt: new Date(value.created_at).toISOString(),
  });
}
export const toNotification = mapNotification;

function firstRow(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

export async function readWorkspace(
  client: SupabaseClient,
  userId: string,
): Promise<{ state: Workspace; revision: number }> {
  const { data, error } = await client
    .from("workspaces")
    .select("data,revision")
    .eq("user_id", userId)
    .maybeSingle();
  checkDatabaseError(error);
  if (data) {
    const row = workspaceRowSchema.parse(data);
    return { state: row.data, revision: row.revision };
  }
  const created = await client.rpc("initialize_workspace", {
    p_user_id: userId,
    p_data: createWorkspace(),
  });
  checkDatabaseError(created.error);
  const row = workspaceRowSchema.parse(firstRow(created.data));
  return { state: row.data, revision: row.revision };
}

export async function saveWorkspace(
  client: SupabaseClient,
  userId: string,
  state: Workspace,
  expectedRevision: number,
): Promise<number> {
  const parsed = workspaceSchema.parse(state);
  const resources = [...parsed.resources];
  if (
    resources.some(
      (resource) =>
        resource.storagePath &&
        !isOwnerStoragePath(resource.storagePath, userId),
    )
  )
    throw new HttpError(
      400,
      "A resource contains an invalid private file path.",
      "INVALID_STORAGE_PATH",
    );
  const result = await client.rpc("save_workspace", {
    p_user_id: userId,
    p_data: parsed,
    p_expected_revision: expectedRevision,
  });
  checkDatabaseError(result.error);
  return z.number().int().parse(result.data);
}

export async function listRuns(
  client: SupabaseClient,
  userId: string,
): Promise<ProductionRun[]> {
  const [recent, active] = await Promise.all([
    client
      .from("production_runs")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(200),
    client
      .from("production_runs")
      .select("*")
      .eq("user_id", userId)
      .in("status", ["queued", "in_progress"])
      .order("created_at", { ascending: false })
      .limit(1000),
  ]);
  checkDatabaseError(recent.error);
  checkDatabaseError(active.error);
  const byId = new Map(
    [...(recent.data || []), ...(active.data || [])].map((row) => {
      const run = mapRun(row);
      return [run.id, run] as const;
    }),
  );
  return [...byId.values()].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
}

export async function listNotifications(
  client: SupabaseClient,
  userId: string,
) {
  const [recent, unread] = await Promise.all([
    client
      .from("notifications")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(200),
    client
      .from("notifications")
      .select("*")
      .eq("user_id", userId)
      .eq("read", false)
      .order("created_at", { ascending: false })
      .limit(1000),
  ]);
  checkDatabaseError(recent.error);
  checkDatabaseError(unread.error);
  const byId = new Map(
    [...(recent.data || []), ...(unread.data || [])].map((row) => {
      const item = mapNotification(row);
      return [item.id, item] as const;
    }),
  );
  return [...byId.values()].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
}

export async function createRun(
  client: SupabaseClient,
  userId: string,
  episodeId: string,
  brief: string,
  expectedRevision: number,
): Promise<ProductionRun> {
  if (brief.length > MAX_PRODUCTION_BRIEF_LENGTH)
    throw new HttpError(
      400,
      "This production brief is too large. Shorten the episode or linked resource notes.",
      "BRIEF_TOO_LARGE",
    );
  const result = await client.rpc("create_production_run", {
    p_user_id: userId,
    p_episode_id: episodeId,
    p_brief: brief,
    p_expected_revision: expectedRevision,
  });
  checkDatabaseError(result.error);
  return mapRun(firstRow(result.data));
}

export type RunTransition = {
  status: ProductionRun["status"];
  progress: number;
  message: string;
  result?: RunResult | null;
};
async function validateResultResources(
  client: SupabaseClient,
  userId: string,
  result: RunResult,
) {
  const ids = result.outputs.flatMap((output) =>
    output.resourceId ? [output.resourceId] : [],
  );
  if (!ids.length) return;
  const { state } = await readWorkspace(client, userId);
  if (
    ids.some(
      (id) =>
        !state.resources.some(
          (resource) => resource.id === id && resource.storagePath,
        ),
    )
  ) {
    throw new HttpError(
      400,
      "A result references a missing archived resource. Finalize the file upload first.",
      "INVALID_RESULT_RESOURCE",
    );
  }
}
export async function transitionRun(
  client: SupabaseClient,
  userId: string,
  runId: string,
  transition: RunTransition,
): Promise<ProductionRun> {
  if (transition.result)
    await validateResultResources(
      client,
      userId,
      runResultSchema.parse(transition.result),
    );
  const result = await client.rpc("transition_production_run", {
    p_user_id: userId,
    p_run_id: runId,
    p_status: transition.status,
    p_progress: transition.progress,
    p_message: transition.message,
    p_result: transition.result ?? null,
  });
  checkDatabaseError(result.error);
  return mapRun(firstRow(result.data));
}

export async function cancelRun(
  client: SupabaseClient,
  userId: string,
  runId: string,
): Promise<ProductionRun> {
  const result = await client.rpc("cancel_production_run", {
    p_user_id: userId,
    p_run_id: runId,
  });
  checkDatabaseError(result.error);
  return mapRun(firstRow(result.data));
}

export async function completeRun(
  client: SupabaseClient,
  userId: string,
  runId: string,
  result: RunResult,
): Promise<ProductionRun> {
  const parsed = runResultSchema.parse(result);
  await validateResultResources(client, userId, parsed);
  const response = await client.rpc("complete_production_run", {
    p_user_id: userId,
    p_run_id: runId,
    p_result: parsed,
  });
  checkDatabaseError(response.error);
  return mapRun(firstRow(response.data));
}

export async function markNotificationsRead(
  client: SupabaseClient,
  userId: string,
  ids: string[],
): Promise<void> {
  const result = await client.rpc("mark_notifications_read", {
    p_user_id: userId,
    p_ids: ids,
  });
  checkDatabaseError(result.error);
}

/**
 * Atomically locks the owner workspace, ensures `path` is unreferenced, and
 * records an active deletion claim so concurrent saves cannot re-attach it.
 */
export async function claimAssetDeletion(
  client: SupabaseClient,
  userId: string,
  path: string,
): Promise<void> {
  if (!isOwnerStoragePath(path, userId))
    throw new HttpError(
      403,
      "This private file does not belong to your workspace.",
    );
  const result = await client.rpc("claim_asset_deletion", {
    p_user_id: userId,
    p_path: path,
  });
  checkDatabaseError(result.error);
}

/**
 * Releases an active deletion claim after a storage removal failure so the
 * owner can retry cleanup safely.
 */
export async function releaseAssetDeletion(
  client: SupabaseClient,
  userId: string,
  path: string,
): Promise<void> {
  if (!isOwnerStoragePath(path, userId))
    throw new HttpError(
      403,
      "This private file does not belong to your workspace.",
    );
  const result = await client.rpc("release_asset_deletion", {
    p_user_id: userId,
    p_path: path,
  });
  checkDatabaseError(result.error);
}
