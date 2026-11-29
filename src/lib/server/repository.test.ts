import { describe, expect, it, vi } from "vitest";
import { PostgrestError, type SupabaseClient } from "@supabase/supabase-js";
import {
  checkDatabaseError,
  claimAssetDeletion,
  completeRun,
  createRun,
  listNotifications,
  listRuns,
  releaseAssetDeletion,
  saveWorkspace,
} from "./repository";
import { MAX_PRODUCTION_BRIEF_LENGTH } from "@/lib/domain";
import { createWorkspace } from "@/lib/seed";

function mockClient(recent: unknown[], outstanding: unknown[]) {
  let index = 0;
  return {
    from: vi.fn(() => {
      const data = index++ === 0 ? recent : outstanding;
      const query = {
        select: () => query,
        eq: () => query,
        in: () => query,
        order: () => query,
        limit: async () => ({ data, error: null }),
      };
      return query;
    }),
  } as unknown as SupabaseClient;
}
const ownerId = "50000000-0000-4000-8000-000000000001";
const row = (id: string, date: string, status = "queued") => ({
  id,
  episode_id: "50000000-0000-4000-8000-000000000002",
  status,
  progress: 0,
  message: "Waiting",
  brief: "Approved brief",
  result: null,
  created_at: date,
  updated_at: date,
});

describe("production history retrieval and error recovery", () => {
  it("queues a bounded long-form brief larger than the former Shorts limit", async () => {
    const brief = "x".repeat(MAX_PRODUCTION_BRIEF_LENGTH);
    const run = row(
      "60000000-0000-4000-8000-000000000001",
      "2026-11-14T00:00:00Z",
    );
    const rpc = vi.fn(async () => ({
      data: [{ ...run, brief }],
      error: null,
    }));
    const client = { rpc } as unknown as SupabaseClient;
    const result = await createRun(client, ownerId, run.episode_id, brief, 3);
    expect(result.brief).toBe(brief);
    expect(rpc).toHaveBeenCalledWith("create_production_run", {
      p_user_id: ownerId,
      p_episode_id: run.episode_id,
      p_brief: brief,
      p_expected_revision: 3,
    });
  });
  it("rejects an oversized production brief before making a database call", async () => {
    const rpc = vi.fn();
    await expect(
      createRun(
        { rpc } as unknown as SupabaseClient,
        ownerId,
        "50000000-0000-4000-8000-000000000002",
        "x".repeat(MAX_PRODUCTION_BRIEF_LENGTH + 1),
        3,
      ),
    ).rejects.toMatchObject({ status: 400, code: "BRIEF_TOO_LARGE" });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("keeps an old active job discoverable after newer history fills the recent window", async () => {
    const recent = row(
      "60000000-0000-4000-8000-000000000001",
      "2026-11-08T00:00:00Z",
    );
    const old = row(
      "60000000-0000-4000-8000-000000000002",
      "2026-10-01T00:00:00Z",
    );
    const runs = await listRuns(mockClient([recent], [recent, old]), ownerId);
    expect(runs.map((run) => run.id)).toEqual([recent.id, old.id]);
  });
  it("preserves unread notifications outside recent history without duplicates", async () => {
    const base = {
      user_id: ownerId,
      run_id: "60000000-0000-4000-8000-000000000001",
      episode_id: "50000000-0000-4000-8000-000000000002",
      title: "Result ready",
      message: "Review the output",
      read: false,
    };
    const recent = {
      ...base,
      id: "70000000-0000-4000-8000-000000000001",
      created_at: "2026-11-08T00:00:00Z",
    };
    const old = {
      ...base,
      id: "70000000-0000-4000-8000-000000000002",
      created_at: "2026-10-01T00:00:00Z",
    };
    const notes = await listNotifications(
      mockClient([recent], [recent, old]),
      ownerId,
    );
    expect(notes.map((note) => note.id)).toEqual([recent.id, old.id]);
  });
  it.each([
    ["WORKSPACE_CONFLICT", "P0001", 409, "WORKSPACE_CONFLICT"],
    ["RUN_TERMINAL", "P0001", 409, "RUN_TERMINAL"],
    ["INVALID_PROGRESS", "P0001", 409, "INVALID_PROGRESS"],
    ["RUN_NOT_FOUND", "P0001", 404, "NOT_FOUND"],
    ["ASSET_REFERENCED", "P0001", 409, "ASSET_REFERENCED"],
    ["INVALID_RESULT_RESOURCE", "22023", 400, "INVALID_RESULT_RESOURCE"],
  ])(
    "maps %s (%s) to an actionable HTTP %s error",
    (message, code, status, expectedCode) => {
      try {
        checkDatabaseError(
          new PostgrestError({ code, message, hint: "", details: "" }),
        );
        throw new Error("Expected a failure");
      } catch (error) {
        expect(error).toMatchObject({ status, code: expectedCode });
      }
    },
  );
  it("claims and releases owner storage deletion paths while rejecting foreign paths", async () => {
    const validPath = `${ownerId}/60000000-0000-4000-8000-000000000001/clip.mp4`;
    const foreignPath =
      "50000000-0000-4000-8000-000000000002/60000000-0000-4000-8000-000000000001/clip.mp4";
    const rpc = vi.fn<
      (
        fn: string,
        args: Record<string, unknown>,
      ) => Promise<{ data: unknown; error: PostgrestError | null }>
    >(async () => ({ data: null, error: null }));
    const client = { rpc } as unknown as SupabaseClient;

    await expect(
      claimAssetDeletion(client, ownerId, foreignPath),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      releaseAssetDeletion(client, ownerId, foreignPath),
    ).rejects.toMatchObject({ status: 403 });
    expect(rpc).not.toHaveBeenCalled();

    await claimAssetDeletion(client, ownerId, validPath);
    expect(rpc).toHaveBeenCalledWith("claim_asset_deletion", {
      p_user_id: ownerId,
      p_path: validPath,
    });

    await releaseAssetDeletion(client, ownerId, validPath);
    expect(rpc).toHaveBeenCalledWith("release_asset_deletion", {
      p_user_id: ownerId,
      p_path: validPath,
    });

    rpc.mockResolvedValueOnce({
      data: null,
      error: new PostgrestError({
        code: "P0001",
        message: "ASSET_REFERENCED",
        hint: "",
        details: "",
      }),
    });
    await expect(
      claimAssetDeletion(client, ownerId, validPath),
    ).rejects.toMatchObject({ status: 409, code: "ASSET_REFERENCED" });
  });
  it("surfaces SQL ASSET_REFERENCED on saveWorkspace and INVALID_RESULT_RESOURCE on completeRun", async () => {
    const rpc = vi.fn<
      (
        fn: string,
        args: Record<string, unknown>,
      ) => Promise<{ data: unknown; error: PostgrestError | null }>
    >(async () => ({
      data: null,
      error: new PostgrestError({
        code: "P0001",
        message: "ASSET_REFERENCED",
        hint: "",
        details: "",
      }),
    }));
    const client = { rpc } as unknown as SupabaseClient;

    await expect(
      saveWorkspace(client, ownerId, createWorkspace(), 0),
    ).rejects.toMatchObject({ status: 409, code: "ASSET_REFERENCED" });

    rpc.mockResolvedValueOnce({
      data: null,
      error: new PostgrestError({
        code: "22023",
        message: "INVALID_RESULT_RESOURCE",
        hint: "",
        details: "",
      }),
    });
    await expect(
      completeRun(client, ownerId, "60000000-0000-4000-8000-000000000001", {
        summary: "Ready",
        outputs: [
          {
            label: "Final",
            kind: "video",
            url: "https://media.example.org/final.mp4",
          },
        ],
        notes: "",
      }),
    ).rejects.toMatchObject({ status: 400, code: "INVALID_RESULT_RESOURCE" });
  });
});
