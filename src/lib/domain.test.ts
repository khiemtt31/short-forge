import { describe, expect, it } from "vitest";
import {
  buildProductionBrief,
  canTransitionRun,
  createEpisode,
  episodeSchema,
  productionReadiness,
  removeResource,
  runResultSchema,
  safeUrlSchema,
  workspaceSchema,
  type Episode,
  type Resource,
} from "./domain";
import { createWorkspace } from "./seed";

function productionReady(): {
  episode: Episode;
  workspace: ReturnType<typeof createWorkspace>;
} {
  const workspace = createWorkspace(false);
  const episode = createEpisode("A researched short");
  episode.concept = "One fact and one twist";
  episode.hook = "An immediate visual question";
  episode.synopsis =
    "A setup followed by a sourced explanation and an absurd fictional twist.";
  episode.characterIds = [workspace.characters[0].id];
  episode.facts = [
    {
      id: crypto.randomUUID(),
      claim: "A creator-verified educational claim.",
      sourceUrl: "https://science.nasa.gov/",
      verified: true,
      notes: "Verified before production.",
    },
  ];
  episode.beats = episode.beats.map((beat) => ({
    ...beat,
    visual: "Approved visual action.",
  }));
  episode.dreamina = {
    part1: "Approved opening prompt",
    part2: "Approved continuation prompt",
    negativePrompt: "No continuity drift",
  };
  workspace.episodes = [episode];
  return { episode, workspace };
}

describe("workspace and production safety", () => {
  it("creates valid empty cloud and clearly identified sample workspaces", () => {
    const empty = createWorkspace(false);
    expect(workspaceSchema.safeParse(empty).success).toBe(true);
    expect(empty.episodes).toHaveLength(0);
    const demo = createWorkspace(true);
    expect(workspaceSchema.safeParse(demo).success).toBe(true);
    expect(demo.episodes[0].notes).toContain("SAMPLE EPISODE");
    expect(productionReadiness(demo.episodes[0], demo).length).toBeGreaterThan(
      0,
    );
  });
  it("blocks incomplete briefs and unverified claims", () => {
    const { episode, workspace } = productionReady();
    expect(productionReadiness(episode, workspace)).toEqual([]);
    episode.facts[0].verified = false;
    expect(productionReadiness(episode, workspace)).toContain(
      "Add and verify a source for each educational claim.",
    );
    episode.facts[0].verified = true;
    episode.facts[0].sourceUrl = "";
    expect(productionReadiness(episode, workspace)).toContain(
      "Add and verify a source for each educational claim.",
    );
  });
  it("does not silently retain dangling references or duplicate identifiers in backups", () => {
    const { episode, workspace } = productionReady();
    workspace.episodes.push(structuredClone(episode));
    expect(workspaceSchema.safeParse(workspace).success).toBe(false);
    workspace.episodes.pop();
    episode.resourceIds = [crypto.randomUUID()];
    expect(workspaceSchema.safeParse(workspace).success).toBe(false);
    episode.resourceIds = [];
    episode.characterIds = [crypto.randomUUID()];
    expect(workspaceSchema.safeParse(workspace).success).toBe(false);
  });
  it("rejects overlapping, reversed, and out-of-bounds storyboard times", () => {
    const { episode } = productionReady();
    episode.beats[0].end = 4;
    expect(episodeSchema.safeParse(episode).success).toBe(false);
    episode.beats[0].end = 2;
    episode.beats[0].start = 3;
    expect(episodeSchema.safeParse(episode).success).toBe(false);
    episode.beats[0].start = 0;
    episode.beats.at(-1)!.end = 30;
    expect(episodeSchema.safeParse(episode).success).toBe(false);
  });
  it("requires a real URL for published episodes", () => {
    const { episode } = productionReady();
    episode.status = "published";
    expect(episodeSchema.safeParse(episode).success).toBe(false);
    episode.publishing.publishedUrl = "https://www.youtube.com/shorts/example";
    expect(episodeSchema.safeParse(episode).success).toBe(true);
  });
  it.each([
    "javascript:alert(1)",
    "data:text/html,unsafe",
    "http://example.com/a.mp4",
    "https://user:password@example.com/video.mp4",
    "file:///tmp/video.mp4",
    "sandbox:/mnt/data/fake.mp4",
  ])("rejects unsafe or inaccessible output link %s", (url) => {
    expect(safeUrlSchema.safeParse(url).success).toBe(false);
    expect(
      runResultSchema.safeParse({
        summary: "Result",
        outputs: [{ label: "Short", url, kind: "video" }],
        notes: "",
      }).success,
    ).toBe(false);
  });
  it("accepts real external links without treating them as stored assets", () => {
    const result = runResultSchema.parse({
      summary: "Rendered externally",
      outputs: [
        {
          label: "Final MP4",
          url: "https://example.com/short.mp4?download=true",
          kind: "video",
        },
      ],
      notes: "Archive this into Supabase if it expires.",
    });
    expect(result.outputs[0].url).toContain("https:");
    expect("storagePath" in result.outputs[0]).toBe(false);
    expect(runResultSchema.safeParse({ ...result, outputs: [] }).success).toBe(
      false,
    );
    for (const url of [
      "https://localhost/video.mp4",
      "https://127.0.0.1/video.mp4",
      "https://media.internal/video.mp4",
      "https://[::1]/video.mp4",
    ]) {
      expect(
        runResultSchema.safeParse({
          ...result,
          outputs: [{ ...result.outputs[0], url }],
        }).success,
      ).toBe(false);
    }
  });
  it("keeps cancelled, completed, and failed runs immutable", () => {
    for (const terminal of ["cancelled", "completed", "failed"] as const) {
      for (const next of [
        "queued",
        "in_progress",
        "completed",
        "failed",
        "cancelled",
      ] as const)
        expect(canTransitionRun(terminal, next)).toBe(false);
    }
    expect(canTransitionRun("queued", "in_progress")).toBe(true);
    expect(canTransitionRun("in_progress", "completed")).toBe(true);
    expect(canTransitionRun("in_progress", "queued")).toBe(false);
  });
  it("duplicates templates without retaining publishing state or sharing nested edits", () => {
    const { episode } = productionReady();
    episode.status = "published";
    episode.publishing.publishedUrl = "https://www.youtube.com/shorts/example";
    episode.publishing.scheduledAt = "2026-11-08T10:00";
    episode.metrics.views = 120;
    const duplicate = createEpisode("A new episode", episode);
    duplicate.beats[0].visual = "A different opening";
    expect(duplicate.id).not.toBe(episode.id);
    expect(duplicate.status).toBe("idea");
    expect(duplicate.publishing.publishedUrl).toBe("");
    expect(duplicate.publishing.scheduledAt).toBe("");
    expect(duplicate.metrics.views).toBe(0);
    expect(episode.beats[0].visual).toBe("Approved visual action.");
  });
  it("removes resource references from episodes, characters, and templates", () => {
    const { episode, workspace } = productionReady();
    const resource: Resource = {
      id: crypto.randomUUID(),
      title: "Approved model sheet",
      kind: "image",
      category: "character",
      url: "https://example.com/model.png",
      notes: "Approved",
      tags: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    workspace.resources = [resource];
    episode.resourceIds = [resource.id];
    workspace.characters[0].resourceIds = [resource.id];
    workspace.templates[0].episode.resourceIds = [resource.id];
    const next = removeResource(workspace, resource.id);
    expect(next.resources).toHaveLength(0);
    expect(next.episodes[0].resourceIds).toEqual([]);
    expect(next.characters[0].resourceIds).toEqual([]);
    expect(next.templates[0].episode.resourceIds).toEqual([]);
    expect(workspace.resources).toHaveLength(1);
  });
  it("exports the approved brief with source attribution and execution boundaries", () => {
    const { episode, workspace } = productionReady();
    const brief = buildProductionBrief(episode, workspace);
    expect(brief).toContain(episode.id);
    expect(brief).toContain("Language: English");
    expect(brief).toContain("https://science.nasa.gov/");
    expect(brief).toContain("Dreamina Part 1 (10 seconds)");
    expect(brief).toContain("Never claim generation succeeded");
    expect(brief).toContain(
      "Ask the creator before spending credits or publishing",
    );
  });
});
