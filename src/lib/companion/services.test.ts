import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEpisode, type ProductionRun, type Workspace } from "@/lib/domain";
import { createWorkspace } from "@/lib/seed";
import type { CompanionIdentity } from "./auth";

const mocks = vi.hoisted(() => ({
  getAdminSupabase: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  getAdminSupabase: mocks.getAdminSupabase,
}));

import { createCompanionServices } from "./services";

const userId = "50000000-0000-4000-8000-000000000001";
const otherUserId = "50000000-0000-4000-8000-000000000099";
const uploadId = "60000000-0000-4000-8000-000000000001";
const storedResourceId = "60000000-0000-4000-8000-000000000002";
const linkResourceId = "60000000-0000-4000-8000-000000000003";
const notesResourceId = "60000000-0000-4000-8000-000000000004";
const foreignResourceId = "60000000-0000-4000-8000-000000000005";
const runId = "60000000-0000-4000-8000-000000000006";

const now = "2026-11-26T12:00:00.000Z";
const storedPath = `${userId}/${uploadId}/final.mp4`;
const foreignPath = `${otherUserId}/${uploadId}/secret.mp4`;

const identity: CompanionIdentity = {
  user: { id: userId, email: "owner@example.org", name: "Owner" },
  clientId: "oauth-client",
  token: "oauth-token",
  expiresAt: Math.floor(Date.now() / 1000) + 3600,
  scopes: ["email"],
};

function makeWorkspace(includeForeign = false): Workspace {
  const ws = createWorkspace();
  const ep = createEpisode("Episode 1");
  ws.episodes = [ep];
  ws.resources = [
    {
      id: storedResourceId,
      title: "Archived clip",
      kind: "video",
      category: "other",
      url: "",
      storagePath: storedPath,
      filename: "final.mp4",
      mimeType: "video/mp4",
      size: 42,
      notes: "Uploaded output",
      tags: ["clip"],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: linkResourceId,
      title: "External reference",
      kind: "link",
      category: "reference",
      url: "https://science.example.org/paper",
      filename: "paper.html",
      notes: "Source paper",
      tags: ["source"],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: notesResourceId,
      title: "Director notes",
      kind: "document",
      category: "other",
      url: "",
      notes: "Keep pacing punchy.",
      tags: ["notes"],
      createdAt: now,
      updatedAt: now,
    },
    ...(includeForeign
      ? [
          {
            id: foreignResourceId,
            title: "Foreign file",
            kind: "video" as const,
            category: "other" as const,
            url: "",
            storagePath: foreignPath,
            filename: "secret.mp4",
            notes: "Wrong owner",
            tags: [],
            createdAt: now,
            updatedAt: now,
          },
        ]
      : []),
  ];
  return ws;
}

const runRow = {
  id: runId,
  episode_id: "30000000-0000-4000-8000-000000000001",
  status: "queued",
  progress: 0,
  message: "Waiting",
  brief: "Approved brief",
  result: null,
  created_at: now,
  updated_at: now,
};

function setupAdmin(workspace: Workspace = makeWorkspace()) {
  const storageBucket = {
    createSignedUrl: vi.fn(async (path: string) => ({
      data: {
        signedUrl: `https://project.supabase.co/storage/v1/object/sign/shortforge-assets/${path}?token=read`,
      },
      error: null,
    })),
    createSignedUploadUrl: vi.fn(async (path: string) => ({
      data: {
        signedUrl: `https://project.supabase.co/storage/v1/object/upload/sign/shortforge-assets/${path}?token=up`,
        token: "up",
      },
      error: null,
    })),
    info: vi.fn(async () => ({
      data: { size: 42, contentType: "video/mp4" },
      error: null,
    })),
    remove: vi.fn(async () => ({ data: [], error: null })),
  };

  const uploadRow = {
    id: uploadId,
    run_id: runId,
    resource_id: storedResourceId,
    storage_path: storedPath,
    mime_type: "video/mp4",
    byte_size: 42,
    expires_at: new Date(Date.now() + 7200000).toISOString(),
    finalized_at: null,
    discarded_at: null,
  };

  const workspaceQuery = {
    eqCalls: [] as [string, unknown][],
    select: vi.fn(),
    eq: vi.fn(),
    maybeSingle: vi.fn(async () => ({
      data: { data: workspace, revision: 4 },
      error: null,
    })),
  };
  workspaceQuery.select.mockReturnValue(workspaceQuery);
  workspaceQuery.eq.mockImplementation((col: string, val: unknown) => {
    workspaceQuery.eqCalls.push([col, val]);
    return workspaceQuery;
  });

  const runsQuery = {
    eqCalls: [] as [string, unknown][],
    select: vi.fn(),
    eq: vi.fn(),
    in: vi.fn(),
    order: vi.fn(),
    limit: vi.fn(async () => ({ data: [runRow], error: null })),
    maybeSingle: vi.fn(async () => ({
      data: runRow as typeof runRow | null,
      error: null,
    })),
  };
  runsQuery.select.mockReturnValue(runsQuery);
  runsQuery.eq.mockImplementation((col: string, val: unknown) => {
    runsQuery.eqCalls.push([col, val]);
    return runsQuery;
  });
  runsQuery.in.mockReturnValue(runsQuery);
  runsQuery.order.mockReturnValue(runsQuery);

  const uploadsQuery = {
    eqCalls: [] as [string, unknown][],
    select: vi.fn(),
    eq: vi.fn(),
    maybeSingle: vi.fn(async () => ({ data: uploadRow, error: null })),
  };
  uploadsQuery.select.mockReturnValue(uploadsQuery);
  uploadsQuery.eq.mockImplementation((col: string, val: unknown) => {
    uploadsQuery.eqCalls.push([col, val]);
    return uploadsQuery;
  });

  const rpc = vi.fn(async (name: string) => {
    if (name === "save_workspace") return { data: 5, error: null };
    if (name === "initialize_workspace")
      return { data: [{ data: workspace, revision: 1 }], error: null };
    if (name === "transition_production_run") {
      return {
        data: [
          {
            ...runRow,
            status: "completed",
            progress: 100,
            message: "Done",
            result: {
              summary: "Finished",
              outputs: [
                {
                  label: "Clip",
                  kind: "video",
                  url: "https://dreamina.capcut.com/result/1",
                  resourceId: storedResourceId,
                },
              ],
              notes: "",
            },
          },
        ],
        error: null,
      };
    }
    if (name === "prepare_production_upload")
      return { data: [uploadRow], error: null };
    if (name === "finalize_production_upload")
      return {
        data: {
          resource: workspace.resources[0],
          revision: 6,
          alreadyArchived: false,
        },
        error: null,
      };
    if (name === "discard_production_upload")
      return { data: storedPath, error: null };
    return { data: null, error: null };
  });

  const from = vi.fn((table: string) => {
    if (table === "workspaces") return workspaceQuery;
    if (table === "production_runs") return runsQuery;
    if (table === "production_uploads") return uploadsQuery;
    throw new Error(`Unexpected table: ${table}`);
  });

  const admin = {
    from,
    rpc,
    storage: { from: vi.fn(() => storageBucket) },
  };
  mocks.getAdminSupabase.mockReturnValue(admin);
  return {
    admin,
    storageBucket,
    workspaceQuery,
    runsQuery,
    uploadsQuery,
    rpc,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("createCompanionServices", () => {
  it("exposes verified profile and reads/saves user-scoped workspaces", async () => {
    const workspace = makeWorkspace();
    const { workspaceQuery, rpc } = setupAdmin(workspace);
    const services = createCompanionServices(identity);

    expect(services.profile).toEqual({
      id: userId,
      email: identity.user.email,
      name: identity.user.name,
    });

    const read = await services.readWorkspace();
    expect(read.revision).toBe(4);
    expect(read.state.episodes[0].title).toBe("Episode 1");
    expect(workspaceQuery.eqCalls).toContainEqual(["user_id", userId]);

    const nextRevision = await services.saveWorkspace(workspace, 4);
    expect(nextRevision).toBe(5);
    expect(rpc).toHaveBeenCalledWith(
      "save_workspace",
      expect.objectContaining({
        p_user_id: userId,
        p_expected_revision: 4,
      }),
    );

    const badWorkspace = makeWorkspace();
    badWorkspace.resources[0].storagePath = foreignPath;
    await expect(services.saveWorkspace(badWorkspace, 5)).rejects.toThrow(
      /invalid private file path/i,
    );
  });

  it("lists, reads, and transitions owner-bound production runs", async () => {
    const { runsQuery, rpc } = setupAdmin();
    const services = createCompanionServices(identity);

    const listed = await services.listRuns();
    expect(listed).toHaveLength(1);
    expect(listed[0].id).toBe(runId);

    const found = await services.getRun(runId);
    expect(found).toMatchObject({ id: runId, status: "queued" });
    expect(runsQuery.eqCalls).toContainEqual(["user_id", userId]);
    expect(runsQuery.eqCalls).toContainEqual(["id", runId]);

    runsQuery.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    expect(await services.getRun(runId)).toBeNull();

    runsQuery.maybeSingle.mockResolvedValueOnce({
      data: null,
      error: { message: "RUN_NOT_FOUND", code: "P0001" },
    } as never);
    await expect(services.getRun(runId)).rejects.toThrow(/not found/i);

    const transitioned: ProductionRun = await services.transitionRun(runId, {
      status: "completed",
      progress: 100,
      message: "Done",
      result: {
        summary: "Finished",
        outputs: [
          {
            label: "Clip",
            kind: "video",
            url: "https://dreamina.capcut.com/result/1",
            resourceId: storedResourceId,
          },
        ],
        notes: "",
      },
    });
    expect(transitioned.status).toBe("completed");
    expect(rpc).toHaveBeenCalledWith(
      "transition_production_run",
      expect.objectContaining({
        p_user_id: userId,
        p_run_id: runId,
        p_status: "completed",
      }),
    );
  });

  it("handles resourceDownload for stored, link, notes-only, missing, and wrong-owner resources", async () => {
    const { storageBucket } = setupAdmin(makeWorkspace(true));
    const services = createCompanionServices(identity);

    const stored = await services.resourceDownload(storedResourceId);
    expect(stored).toMatchObject({
      expiresIn: 300,
      title: "Archived clip",
      filename: "final.mp4",
    });
    expect(stored.url).toContain(storedPath);
    expect(storageBucket.createSignedUrl).toHaveBeenCalledWith(storedPath, 300);

    const link = await services.resourceDownload(linkResourceId);
    expect(link).toEqual({
      url: "https://science.example.org/paper",
      expiresIn: 0,
      title: "External reference",
      filename: "paper.html",
    });
    expect(storageBucket.createSignedUrl).toHaveBeenCalledTimes(1);

    await expect(services.resourceDownload(notesResourceId)).rejects.toThrow(
      /notes only/i,
    );
    await expect(
      services.resourceDownload("60000000-0000-4000-8000-000000000999"),
    ).rejects.toThrow(/does not exist/i);
    await expect(services.resourceDownload(foreignResourceId)).rejects.toThrow(
      /does not belong/i,
    );
    expect(storageBucket.createSignedUrl).toHaveBeenCalledTimes(1);

    storageBucket.createSignedUrl.mockResolvedValueOnce({
      data: null,
      error: new Error("Sign failed"),
    } as never);
    await expect(services.resourceDownload(storedResourceId)).rejects.toThrow(
      /unavailable/i,
    );
  });

  it("wires upload helpers (prepare, finalize, discard) scoped to the authenticated owner", async () => {
    const { rpc, storageBucket } = setupAdmin();
    const services = createCompanionServices(identity);

    const prepared = await services.prepareResultUpload({
      runId,
      requestId: uploadId,
      filename: "final.mp4",
      mimeType: "video/mp4",
      size: 42,
      title: "Final output",
    });
    expect(prepared).toMatchObject({
      uploadId,
      resourceId: storedResourceId,
      path: storedPath,
    });
    expect(rpc).toHaveBeenCalledWith(
      "prepare_production_upload",
      expect.objectContaining({ p_user_id: userId, p_run_id: runId }),
    );

    const finalized = await services.finalizeResultUpload(uploadId);
    expect(finalized).toMatchObject({
      revision: 6,
      alreadyArchived: false,
      downloadExpiresIn: 300,
    });
    expect(storageBucket.info).toHaveBeenCalledWith(storedPath);

    const discarded = await services.discardResultUpload(uploadId);
    expect(discarded).toEqual({ discarded: true, path: storedPath });
    expect(storageBucket.remove).toHaveBeenCalledWith([storedPath]);
  });
});
