import { afterEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  createEpisode,
  type Episode,
  type ProductionRun,
  type Workspace,
} from "@/lib/domain";
import { createWorkspace } from "@/lib/seed";
import { createCompanionServer, type CompanionServices } from "./server";

const episode = createEpisode("A tested draft");
episode.id = "30000000-0000-4000-8000-000000000001";
const state = createWorkspace();
state.episodes = [episode];
const run: ProductionRun = {
  id: "40000000-0000-4000-8000-000000000001",
  episodeId: episode.id,
  status: "queued",
  progress: 0,
  message: "Waiting",
  brief: "IMMUTABLE CREATOR APPROVED BRIEF",
  result: null,
  createdAt: "2026-11-07T00:00:00.000Z",
  updatedAt: "2026-11-07T00:00:00.000Z",
};
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

function longFormEpisode(): Episode {
  return {
    ...structuredClone(episode),
    format: "long_form",
    aspectRatio: "16:9",
    durationSeconds: 900,
    beats: [
      {
        ...episode.beats[0],
        start: 0,
        end: 300,
        visual: "Landscape opening scene.",
      },
    ],
    dreamina: {
      part1: "",
      part2: "",
      negativePrompt: "No unreadable text.",
      segments: [1, 2, 3].map((number) => ({
        id: `70000000-0000-4000-8000-00000000000${number}`,
        label: `Scene ${number}`,
        prompt: `Approved landscape scene ${number} prompt.`,
      })),
    },
  };
}

async function setup(workspace: Workspace = state) {
  const services: CompanionServices = {
    profile: {
      id: "verified-owner",
      email: "owner@example.org",
      name: "Owner",
    },
    readWorkspace: vi.fn(async () => ({
      state: structuredClone(workspace),
      revision: 4,
    })),
    saveWorkspace: vi.fn(async () => 5),
    listRuns: vi.fn(async () => [structuredClone(run)]),
    getRun: vi.fn(async () => structuredClone(run)),
    transitionRun: vi.fn(async (_id, input) => ({
      ...run,
      ...input,
      result: input.result ?? null,
    })),
    resourceDownload: vi.fn(async () => ({
      url: "https://files.example.org/resource",
      expiresIn: 300,
      title: "Reference",
    })),
    prepareResultUpload: vi.fn(async (input) => ({
      uploadId: input.requestId,
      resourceId: "60000000-0000-4000-8000-000000000001",
      runId: input.runId,
      path: "owner/upload/file.mp4",
      signedUrl:
        "https://project.supabase.co/storage/v1/object/upload/sign/shortforge-assets/file.mp4?token=test",
      token: "test",
      expiresAt: new Date(Date.now() + 7200000).toISOString(),
      filename: input.filename,
      mimeType: input.mimeType,
      size: input.size,
    })),
    finalizeResultUpload: vi.fn(),
    discardResultUpload: vi.fn(async () => ({
      discarded: true as const,
      path: "owner/upload/file.mp4",
    })),
  };
  const server = createCompanionServer(services);
  const client = new Client({
    name: "videlity-test-client",
    version: "1.0.0",
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  cleanups.push(async () => {
    await client.close();
    await server.close();
  });
  return { client, services };
}

describe("authenticated companion tool contract", () => {
  it("exposes accurately annotated tools and a stable owner profile", async () => {
    const { client } = await setup();
    const listed = await client.listTools();
    expect(listed.tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        "get_profile",
        "get_production_brief",
        "save_episode_draft",
        "complete_production",
        "fail_production",
        "prepare_result_upload",
        "report_production_progress",
        "discard_result_upload",
      ]),
    );
    const byName = new Map(listed.tools.map((tool) => [tool.name, tool]));
    expect(byName.get("get_profile")?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
    });
    for (const destructiveTool of [
      "save_episode_draft",
      "complete_production",
      "fail_production",
      "discard_result_upload",
    ]) {
      expect(byName.get(destructiveTool)?.annotations).toMatchObject({
        readOnlyHint: false,
        destructiveHint: true,
      });
    }
    for (const nonDestructiveWrite of [
      "prepare_result_upload",
      "finalize_result_upload",
      "report_production_progress",
    ]) {
      expect(byName.get(nonDestructiveWrite)?.annotations).toMatchObject({
        readOnlyHint: false,
        destructiveHint: false,
      });
    }
    const first = await client.callTool({ name: "get_profile", arguments: {} });
    const second = await client.callTool({
      name: "get_profile",
      arguments: {},
    });
    expect(first.structuredContent).toEqual(second.structuredContent);
    expect(first.structuredContent).toMatchObject({ id: "verified-owner" });
  });

  it("returns the saved production snapshot and never rebuilds it from a mutable draft", async () => {
    const { client, services } = await setup();
    const result = await client.callTool({
      name: "get_production_brief",
      arguments: { runId: run.id },
    });
    expect(result.structuredContent).toMatchObject({
      run: { brief: run.brief },
    });
    expect(services.readWorkspace).not.toHaveBeenCalled();
  });

  it("rejects stale brainstorming saves without changing the workspace", async () => {
    const { client, services } = await setup();
    const result = await client.callTool({
      name: "save_episode_draft",
      arguments: { expectedRevision: 3, episode },
    });
    expect(result.isError).toBe(true);
    expect(services.saveWorkspace).not.toHaveBeenCalled();
  });

  it("saves one validated draft with optimistic concurrency", async () => {
    const { client, services } = await setup();
    const updated = { ...episode, title: "The creator's revised concept" };
    const result = await client.callTool({
      name: "save_episode_draft",
      arguments: { expectedRevision: 4, episode: updated },
    });
    expect(result.structuredContent).toMatchObject({
      saved: true,
      revision: 5,
    });
    expect(services.saveWorkspace).toHaveBeenCalledWith(
      expect.objectContaining({
        episodes: [
          expect.objectContaining({
            id: episode.id,
            title: updated.title,
            createdAt: episode.createdAt,
          }),
        ],
      }),
      4,
    );
  });

  it("preserves long-form format, landscape runtime and every scene prompt through MCP saves", async () => {
    const longForm = longFormEpisode();
    const { client, services } = await setup({
      ...state,
      episodes: [longForm],
    });
    const read = await client.callTool({
      name: "get_episode",
      arguments: { episodeId: longForm.id },
    });
    expect(read.structuredContent).toMatchObject({ episode: longForm });
    const updated = { ...longForm, title: "Revised long-form title" };
    const saved = await client.callTool({
      name: "save_episode_draft",
      arguments: { expectedRevision: 4, episode: updated },
    });
    expect(saved.isError).not.toBe(true);
    expect(services.saveWorkspace).toHaveBeenCalledWith(
      expect.objectContaining({
        episodes: [
          expect.objectContaining({
            title: updated.title,
            format: "long_form",
            aspectRatio: "16:9",
            durationSeconds: 900,
            beats: longForm.beats,
            dreamina: longForm.dreamina,
          }),
        ],
      }),
      4,
    );
  });

  it("advertises format and runtime in context for Short and long-form drafts", async () => {
    const longForm = {
      ...longFormEpisode(),
      id: "30000000-0000-4000-8000-000000000002",
    };
    const { client } = await setup({
      ...state,
      episodes: [episode, longForm],
    });
    const context = await client.callTool({
      name: "get_workspace_context",
      arguments: {},
    });
    expect(context.structuredContent).toMatchObject({
      episodes: [
        {
          id: episode.id,
          format: "short",
          aspectRatio: "9:16",
          durationSeconds: episode.durationSeconds,
        },
        {
          id: longForm.id,
          format: "long_form",
          aspectRatio: "16:9",
          durationSeconds: 900,
        },
      ],
    });
  });

  it("accepts legacy version-1 Short saves without dropping the original prompts", async () => {
    const { client, services } = await setup();
    const legacy: Partial<Episode> = structuredClone(episode);
    delete legacy.format;
    const prompts: Partial<Episode["dreamina"]> = {
      ...episode.dreamina,
      part1: "Original Short opening.",
      part2: "Original Short ending.",
    };
    delete prompts.segments;
    const saved = await client.callTool({
      name: "save_episode_draft",
      arguments: {
        expectedRevision: 4,
        episode: { ...legacy, dreamina: prompts },
      },
    });
    expect(saved.isError).not.toBe(true);
    expect(services.saveWorkspace).toHaveBeenCalledWith(
      expect.objectContaining({
        episodes: [
          expect.objectContaining({
            format: "short",
            aspectRatio: "9:16",
            dreamina: expect.objectContaining({
              part1: prompts.part1,
              part2: prompts.part2,
              segments: [],
            }),
          }),
        ],
      }),
      4,
    );
  });

  it.each([
    { format: "long_form", aspectRatio: "9:16", durationSeconds: 900 },
    { format: "short", aspectRatio: "16:9", durationSeconds: 60 },
    { format: "short", aspectRatio: "9:16", durationSeconds: 181 },
    { format: "long_form", aspectRatio: "16:9", durationSeconds: 43201 },
  ])("rejects invalid format settings without saving: %j", async (settings) => {
    const { client, services } = await setup();
    const saved = await client.callTool({
      name: "save_episode_draft",
      arguments: {
        expectedRevision: 4,
        episode: { ...episode, ...settings },
      },
    });
    expect(saved.isError).toBe(true);
    expect(services.saveWorkspace).not.toHaveBeenCalled();
  });

  it("does not let a draft edit start production", async () => {
    const { client, services } = await setup();
    const result = await client.callTool({
      name: "save_episode_draft",
      arguments: {
        expectedRevision: 4,
        episode: { ...episode, status: "in_production" },
      },
    });
    expect(result.isError).toBe(true);
    expect(services.saveWorkspace).not.toHaveBeenCalled();
  });

  it("rejects private or local result links before a completion mutation", async () => {
    const { client, services } = await setup();
    const result = await client.callTool({
      name: "complete_production",
      arguments: {
        runId: run.id,
        result: {
          summary: "Finished",
          outputs: [
            {
              label: "Video",
              kind: "video",
              url: "https://127.0.0.1/video.mp4",
            },
          ],
          notes: "",
        },
      },
    });
    expect(result.isError).toBe(true);
    expect(services.transitionRun).not.toHaveBeenCalled();
  });

  it("delivers a real HTTPS result and keeps archival status explicit", async () => {
    const { client, services } = await setup();
    const productionResult = {
      summary: "The provider finished the requested clip.",
      outputs: [
        {
          label: "Part 1",
          kind: "video",
          url: "https://dreamina.capcut.com/result/part-1",
        },
      ],
      notes:
        "Provider login may be needed. Original file has not been archived.",
    };
    const result = await client.callTool({
      name: "complete_production",
      arguments: { runId: run.id, result: productionResult },
    });
    expect(result.isError).not.toBe(true);
    expect(services.transitionRun).toHaveBeenCalledWith(
      run.id,
      expect.objectContaining({
        status: "completed",
        progress: 100,
        result: productionResult,
      }),
    );
    expect(result.structuredContent).toMatchObject({
      delivery: expect.stringContaining("Upload original files"),
    });
  });

  it("delivers several approved scene clips with explicit remaining assembly", async () => {
    const { client, services } = await setup();
    const productionResult = {
      summary: "The three requested scene clips are ready for the creator.",
      outputs: [1, 2, 3].map((number) => ({
        label: `Scene ${number}`,
        kind: "video",
        url: `https://dreamina.capcut.com/result/scene-${number}`,
      })),
      notes:
        "Clip-only handoff as requested. Final landscape assembly, captions and export have not been performed.",
    };
    const delivered = await client.callTool({
      name: "complete_production",
      arguments: { runId: run.id, result: productionResult },
    });
    expect(delivered.isError).not.toBe(true);
    expect(services.transitionRun).toHaveBeenCalledWith(
      run.id,
      expect.objectContaining({ result: productionResult }),
    );
  });

  it("prepares a byte-transfer capability without claiming an uploaded file", async () => {
    const { client, services } = await setup();
    const input = {
      runId: run.id,
      requestId: "60000000-0000-4000-8000-000000000003",
      filename: "actual.mp4",
      mimeType: "video/mp4",
      size: 50,
      title: "Approved scene clip",
    };
    const prepared = await client.callTool({
      name: "prepare_result_upload",
      arguments: input,
    });
    expect(prepared.isError).not.toBe(true);
    expect(services.prepareResultUpload).toHaveBeenCalledWith(input);
    expect(prepared.structuredContent).toMatchObject({
      next: expect.stringContaining("Do not claim archival"),
    });
    expect(services.finalizeResultUpload).not.toHaveBeenCalled();
  });

  it("reports incomplete upload finalization as a tool error without completing production", async () => {
    const { client, services } = await setup();
    vi.mocked(services.finalizeResultUpload).mockRejectedValue(
      new Error("The original file has not finished uploading."),
    );
    const finalized = await client.callTool({
      name: "finalize_result_upload",
      arguments: { uploadId: "60000000-0000-4000-8000-000000000003" },
    });
    expect(finalized.isError).toBe(true);
    expect(services.transitionRun).not.toHaveBeenCalled();
  });

  it("surfaces optional aiScenes, roughCut, and their referenced resources in get_episode and preserves them on save", async () => {
    const refResourceId = "60000000-0000-4000-8000-000000000010";
    const takeResourceId = "60000000-0000-4000-8000-000000000011";
    const takeId = "70000000-0000-4000-8000-000000000012";
    const now = "2026-11-26T00:00:00.000Z";
    const richEpisode: Episode = {
      ...longFormEpisode(),
      aiScenes: [
        {
          id: "70000000-0000-4000-8000-000000000011",
          label: "Veo Opening",
          provider: "google_flow_veo",
          prompt: "Orbit around Saturn rings.",
          referenceResourceIds: [refResourceId],
          takes: [
            {
              id: takeId,
              label: "Take 1",
              provider: "google_flow_veo",
              resourceId: takeResourceId,
              notes: "Sharp render",
              createdAt: now,
            },
          ],
          winningTakeId: takeId,
        },
      ],
      roughCut: {
        clips: [
          {
            id: "70000000-0000-4000-8000-000000000013",
            label: "Opening take",
            track: "video",
            beatId: episode.beats[0].id,
            resourceId: takeResourceId,
            inMs: 0,
            outMs: 3000,
            timelineStartMs: 0,
            volume: 1,
          },
        ],
        captions: [
          {
            id: "70000000-0000-4000-8000-000000000014",
            startMs: 0,
            endMs: 2500,
            text: "Watch what happens to Saturn.",
          },
        ],
      },
    };
    const workspaceWithRefs: Workspace = {
      ...state,
      resources: [
        {
          id: refResourceId,
          title: "Saturn reference",
          kind: "image",
          category: "reference",
          url: "",
          notes: "Reference frame",
          tags: ["saturn"],
          createdAt: now,
          updatedAt: now,
        },
        {
          id: takeResourceId,
          title: "Veo take",
          kind: "video",
          category: "other",
          url: "",
          localRelativePath: "episodes/ep/takes/take1.mp4",
          notes: "",
          tags: [],
          createdAt: now,
          updatedAt: now,
        },
      ],
      episodes: [richEpisode],
    };
    const { client, services } = await setup(workspaceWithRefs);
    const read = await client.callTool({
      name: "get_episode",
      arguments: { episodeId: richEpisode.id },
    });
    expect(read.isError).not.toBe(true);
    expect(read.structuredContent).toMatchObject({
      episode: richEpisode,
      aiScenes: richEpisode.aiScenes,
      roughCut: richEpisode.roughCut,
    });
    const returnedResources = (
      read.structuredContent as { resources: { id: string }[] }
    ).resources;
    expect(returnedResources.map((item) => item.id)).toEqual(
      expect.arrayContaining([refResourceId, takeResourceId]),
    );

    const saved = await client.callTool({
      name: "save_episode_draft",
      arguments: {
        expectedRevision: 4,
        episode: { ...richEpisode, title: "Updated Phase 2 draft" },
      },
    });
    expect(saved.isError).not.toBe(true);
    expect(services.saveWorkspace).toHaveBeenCalledWith(
      expect.objectContaining({
        episodes: [
          expect.objectContaining({
            aiScenes: richEpisode.aiScenes,
            roughCut: richEpisode.roughCut,
          }),
        ],
      }),
      4,
    );
  });

  it("reports progress and production blockers cleanly", async () => {
    const { client, services } = await setup();
    const progress = await client.callTool({
      name: "report_production_progress",
      arguments: { runId: run.id, progress: 45, message: "Scene 1 rendered." },
    });
    expect(progress.isError).not.toBe(true);
    expect(services.transitionRun).toHaveBeenCalledWith(run.id, {
      status: "in_progress",
      progress: 45,
      message: "Scene 1 rendered.",
    });

    const failed = await client.callTool({
      name: "fail_production",
      arguments: {
        runId: run.id,
        message: "Dreamina unavailable in this session.",
      },
    });
    expect(failed.isError).not.toBe(true);
    expect(services.transitionRun).toHaveBeenCalledWith(run.id, {
      status: "failed",
      progress: 0,
      message: "Dreamina unavailable in this session.",
    });
  });
});
