import { describe, expect, it } from "vitest";
import {
  appendMentionContext,
  buildCapCutManifest,
  buildGoogleFlowMusicPromptPack,
  buildGoogleFlowPromptPack,
  buildProductionBrief,
  buildSrtSubtitles,
  buildTimelineEdl,
  canTransitionRun,
  collectMentionableSources,
  computeWorkspaceDiff,
  createEpisode,
  episodeSchema,
  extractPromptMentions,
  getResourceBinCategory,
  getResourceFormatScope,
  MAX_PRODUCTION_BRIEF_LENGTH,
  productionReadiness,
  productionRunSchema,
  removeResource,
  runResultSchema,
  safeUrlSchema,
  videoFormats,
  videoFormatSettings,
  workspaceSchema,
  type Episode,
  type Resource,
} from "./domain";
import { createWorkspace } from "./seed";

function productionReady(): {
  episode: Episode;
  workspace: ReturnType<typeof createWorkspace>;
} {
  const workspace = createWorkspace();
  workspace.characters = [
    {
      id: crypto.randomUUID(),
      name: "Test character",
      role: "Lead",
      personality: "Creator-approved test characterization.",
      visualNotes: "Creator-approved test visual notes.",
      voiceNotes: "Creator-approved test voice notes.",
      color: "#a78bfa",
      resourceIds: [],
    },
  ];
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
    segments: [],
  };
  workspace.episodes = [episode];
  workspace.templates = [
    {
      id: crypto.randomUUID(),
      name: "Test formula",
      description: "",
      episode: structuredClone(episode),
    },
  ];
  return { episode, workspace };
}

describe("workspace and production safety", () => {
  it("creates a valid empty cloud workspace without sample content", () => {
    const workspace = createWorkspace();
    expect(workspaceSchema.safeParse(workspace).success).toBe(true);
    expect(workspace.episodes).toHaveLength(0);
    expect(workspace.characters).toHaveLength(0);
    expect(workspace.templates).toHaveLength(0);
    expect(workspace.channel.tagline).toBe("");
    expect(workspace.channel.guidelines).toBe("");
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
    expect(brief).toContain("Google Flow Shot 1 (10 seconds)");
    expect(brief).toContain("Never claim generation succeeded");
    expect(brief).toContain("https://flow.google");
    expect(brief).toContain("https://flowmusic.google");
  });
});

describe("backward-compatible Shorts and long-form contracts", () => {
  it.each(videoFormats)(
    "creates a valid %s with format-specific defaults and storyboard",
    (format) => {
      const episode = createEpisode(undefined, undefined, format);
      const settings = videoFormatSettings[format];
      expect(episode.title).toBe("Untitled video");
      expect(episode.format).toBe(format);
      expect(episode.durationSeconds).toBe(settings.defaultDuration);
      expect(episode.aspectRatio).toBe(settings.aspectRatio);
      expect(episode.beats[0].start).toBe(0);
      expect(episode.beats.at(-1)!.end).toBe(settings.defaultDuration);
      expect(episodeSchema.safeParse(episode).success).toBe(true);
      expect(episode.checklist.at(-1)!.label).toContain(settings.aspectRatio);
    },
  );

  it("normalizes old v1 episodes and templates without replacing creator content", () => {
    const legacy = JSON.parse(JSON.stringify(createWorkspace())) as {
      episodes: Record<string, unknown>[];
      templates: { episode: Record<string, unknown> }[];
      channel: Record<string, unknown>;
    };
    legacy.episodes = [
      JSON.parse(JSON.stringify(createEpisode("Legacy Short"))),
    ];
    legacy.templates = legacy.templates.slice(0, 1);
    const drafts = [
      ...legacy.episodes,
      ...legacy.templates.map((template) => template.episode),
    ];
    for (const draft of drafts) {
      delete draft.format;
      delete (draft.dreamina as Record<string, unknown>).segments;
      draft.notes = "Original ShortForge notes and the creator's own wording.";
      (draft.dreamina as Record<string, unknown>).part1 =
        "The creator's existing first prompt.";
    }
    legacy.channel.guidelines = "My original Shorts-only creative guidelines.";
    const original = structuredClone(legacy);
    const parsed = workspaceSchema.parse(legacy);
    expect(legacy).toEqual(original);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.channel.guidelines).toBe(legacy.channel.guidelines);
    for (const draft of [
      ...parsed.episodes,
      ...parsed.templates.map((template) => template.episode),
    ]) {
      expect(draft.format).toBe("short");
      expect(draft.aspectRatio).toBe("9:16");
      expect(draft.dreamina.segments).toEqual([]);
      expect(draft.dreamina.part1).toBe("The creator's existing first prompt.");
      expect(draft.notes).toBe(
        "Original ShortForge notes and the creator's own wording.",
      );
    }
    expect(parsed.episodes[0].id).toBe(legacy.episodes[0].id);
    expect(parsed.episodes[0].createdAt).toBe(legacy.episodes[0].createdAt);
    expect(workspaceSchema.parse(parsed)).toEqual(parsed);
  });

  it.each(videoFormats)(
    "enforces %s duration bounds and the matching aspect ratio",
    (format) => {
      const settings = videoFormatSettings[format];
      const episode = createEpisode("A duration boundary", undefined, format);
      episode.beats = [];
      for (const duration of [settings.minDuration, settings.maxDuration]) {
        episode.durationSeconds = duration;
        expect(episodeSchema.safeParse(episode).success).toBe(true);
      }
      for (const duration of [
        settings.minDuration - 1,
        settings.maxDuration + 1,
        5.5,
        Number.NaN,
        Number.POSITIVE_INFINITY,
      ]) {
        episode.durationSeconds = duration;
        expect(episodeSchema.safeParse(episode).success).toBe(false);
      }
      episode.durationSeconds = settings.defaultDuration;
      episode.aspectRatio = format === "short" ? "16:9" : "9:16";
      expect(episodeSchema.safeParse(episode).success).toBe(false);
    },
  );

  it("rejects unknown formats and never infers long-form from an invalid old Short", () => {
    const episode = createEpisode();
    expect(
      episodeSchema.safeParse({ ...episode, format: "long" }).success,
    ).toBe(false);
    expect(
      episodeSchema.safeParse({ ...episode, format: null }).success,
    ).toBe(false);
    expect(
      episodeSchema.safeParse({
        ...episode,
        format: undefined,
        durationSeconds: 600,
        aspectRatio: "16:9",
      }).success,
    ).toBe(false);
  });

  it("round-trips mixed-format episodes and templates with all scene prompts intact", () => {
    const workspace = createWorkspace();
    const longForm = createEpisode("A long-form import", undefined, "long_form");
    longForm.dreamina.segments[0].prompt = "The creator's preserved scene.";
    const short = createEpisode("A Short");
    workspace.episodes = [short, longForm];
    workspace.templates = [
      {
        id: crypto.randomUUID(),
        name: "Short formula",
        description: "",
        episode: structuredClone(short),
      },
      {
        id: crypto.randomUUID(),
        name: "Long-form formula",
        description: "",
        episode: structuredClone(longForm),
      },
    ];
    const restored = workspaceSchema.parse(
      JSON.parse(JSON.stringify(workspace)),
    );
    expect(restored).toEqual(workspace);
    expect(restored.episodes.map((episode) => episode.format)).toEqual(
      videoFormats,
    );
  });

  it("accepts 200 long-form storyboard beats but rejects overlap, overflow, and excess beats", () => {
    const episode = createEpisode("An extended timeline", undefined, "long_form");
    episode.durationSeconds = 43200;
    episode.beats = Array.from({ length: 200 }, (_, index) => ({
      id: crypto.randomUUID(),
      label: `Scene ${index + 1}`,
      start: index * 216,
      end: (index + 1) * 216,
      visual: "A planned shot",
      dialogue: "",
      audio: "",
    }));
    expect(episodeSchema.safeParse(episode).success).toBe(true);
    episode.beats[1].start = 215;
    expect(episodeSchema.safeParse(episode).success).toBe(false);
    episode.beats[1].start = 216;
    episode.durationSeconds = 43199;
    expect(episodeSchema.safeParse(episode).success).toBe(false);
    episode.durationSeconds = 43200;
    episode.beats.at(-1)!.end = 43201;
    expect(episodeSchema.safeParse(episode).success).toBe(false);
    episode.beats.at(-1)!.end = 43200;
    episode.beats.push({
      ...episode.beats[0],
      id: crypto.randomUUID(),
    });
    expect(episodeSchema.safeParse(episode).success).toBe(false);
  });

  it("bounds scene prompts and rejects duplicate or malformed scene identifiers", () => {
    const episode = createEpisode("Many scenes", undefined, "long_form");
    episode.dreamina.segments = Array.from({ length: 200 }, (_, index) => ({
      id: crypto.randomUUID(),
      label: `Scene ${index + 1}`,
      prompt: "The creator's planned scene.",
    }));
    expect(episodeSchema.safeParse(episode).success).toBe(true);
    episode.dreamina.segments[1].id = episode.dreamina.segments[0].id;
    expect(episodeSchema.safeParse(episode).success).toBe(false);
    episode.dreamina.segments[1].id = "not-a-uuid";
    expect(episodeSchema.safeParse(episode).success).toBe(false);
    episode.dreamina.segments[1].id = crypto.randomUUID();
    episode.dreamina.segments[1].label = " ";
    expect(episodeSchema.safeParse(episode).success).toBe(false);
    episode.dreamina.segments[1].label = "Scene 2";
    episode.dreamina.segments.push({
      id: crypto.randomUUID(),
      label: "One scene too many",
      prompt: "",
    });
    expect(episodeSchema.safeParse(episode).success).toBe(false);
  });

  it("requires long-form scene prompts instead of the legacy two-clip workflow", () => {
    const { episode, workspace } = productionReady();
    episode.format = "long_form";
    episode.aspectRatio = "16:9";
    episode.durationSeconds = 600;
    expect(productionReadiness(episode, workspace)).toContain(
      "Prepare a Google Flow / Veo prompt for every planned scene.",
    );
    episode.dreamina.segments = [
      {
        id: crypto.randomUUID(),
        label: "The opening scene",
        prompt: "A planned opening shot, assembled with other material.",
      },
      { id: crypto.randomUUID(), label: "The next scene", prompt: " " },
    ];
    expect(productionReadiness(episode, workspace)).toContain(
      "Prepare a Google Flow / Veo prompt for every planned scene.",
    );
    episode.dreamina.segments[1].prompt = "A continuation shot.";
    episode.dreamina.part1 = "";
    episode.dreamina.part2 = "";
    expect(productionReadiness(episode, workspace)).toEqual([]);
    episode.format = "short";
    episode.aspectRatio = "9:16";
    episode.durationSeconds = 25;
    expect(productionReadiness(episode, workspace)).toContain(
      "Prepare both Google Flow / Veo prompts.",
    );
  });

  it("clones a long-form template without shared scene edits or retained publishing state", () => {
    const template = createEpisode("A long-form template", undefined, "long_form");
    template.status = "published";
    template.publishing.publishedUrl = "https://www.youtube.com/watch?v=example";
    template.publishing.scheduledAt = "2026-11-14T10:00";
    template.metrics.views = 200;
    template.dreamina.segments[0].prompt = "Approved opening.";
    const clone = createEpisode("A new investigation", template);
    expect(clone.format).toBe("long_form");
    expect(clone.aspectRatio).toBe("16:9");
    expect(clone.durationSeconds).toBe(600);
    expect(clone.status).toBe("idea");
    expect(clone.publishing.publishedUrl).toBe("");
    expect(clone.publishing.scheduledAt).toBe("");
    expect(clone.metrics).toEqual({ views: 0, likes: 0, retention: 0 });
    clone.dreamina.segments[0].prompt = "An independently edited opening.";
    expect(template.dreamina.segments[0].prompt).toBe("Approved opening.");
    expect(episodeSchema.safeParse(clone).success).toBe(true);
  });

  it("exports format-specific prompts and never describes scene clips as a full-length render", () => {
    const workspace = createWorkspace();
    const episode = createEpisode("An extended brief", undefined, "long_form");
    episode.dreamina.segments[0].prompt =
      "The creator's first landscape scene prompt.";
    episode.dreamina.part1 = "Preserved legacy prompt, not a long-form scene.";
    const brief = buildProductionBrief(episode, workspace);
    expect(brief).toContain("Format: YouTube video");
    expect(brief).toContain("Aspect ratio: 16:9");
    expect(brief).toContain("Target runtime: 600 seconds");
    expect(brief).toContain("Scene 1: Opening hook");
    expect(brief).toContain(episode.dreamina.segments[0].id);
    expect(brief).toContain(episode.dreamina.segments[0].prompt);
    expect(brief).not.toContain("Google Flow Shot 1 (10 seconds)");
    expect(brief).not.toContain(episode.dreamina.part1);
    expect(brief).toContain("not a single full-length render");
    expect(brief).toContain("Report delivered clips as clips");
    expect(brief).toContain("Only report a full-length final video");
    expect(brief).toContain("authorized Google Flow");
    const short = buildProductionBrief(createEpisode(), workspace);
    expect(short).toContain("Format: YouTube Short");
    expect(short).toContain("Aspect ratio: 9:16");
    expect(short).toContain("Google Flow Shot 2 (10 seconds)");
  });

  it("accepts bounded extended snapshots without expanding unrelated text fields", () => {
    const run = {
      id: crypto.randomUUID(),
      episodeId: crypto.randomUUID(),
      status: "queued",
      progress: 0,
      message: "Waiting for the creator's authorized session.",
      brief: "B".repeat(MAX_PRODUCTION_BRIEF_LENGTH),
      result: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    expect(MAX_PRODUCTION_BRIEF_LENGTH).toBe(120000);
    expect(productionRunSchema.safeParse(run).success).toBe(true);
    expect(
      productionRunSchema.safeParse({ ...run, brief: run.brief + "B" }).success,
    ).toBe(false);
    const episode = createEpisode();
    episode.notes = "N".repeat(30001);
    expect(episodeSchema.safeParse(episode).success).toBe(false);
    episode.notes = "";
    episode.dreamina.segments = [
      {
        id: crypto.randomUUID(),
        label: "A scene prompt",
        prompt: "P".repeat(30001),
      },
    ];
    expect(episodeSchema.safeParse(episode).success).toBe(false);
  });
});

describe("Phase 2 reference integrity, edit hub, rough-cut, and AI scene contracts", () => {
  it("rejects dangling resource references in characters, templates, rough cuts, and AI scenes", () => {
    const { episode, workspace } = productionReady();
    const missingId = crypto.randomUUID();

    workspace.characters[0].resourceIds = [missingId];
    expect(workspaceSchema.safeParse(workspace).success).toBe(false);
    workspace.characters[0].resourceIds = [];

    workspace.templates[0].episode.characterIds = [missingId];
    expect(workspaceSchema.safeParse(workspace).success).toBe(false);
    workspace.templates[0].episode.characterIds = [workspace.characters[0].id];

    workspace.templates[0].episode.resourceIds = [missingId];
    expect(workspaceSchema.safeParse(workspace).success).toBe(false);
    workspace.templates[0].episode.resourceIds = [];

    episode.roughCut = {
      clips: [
        {
          id: crypto.randomUUID(),
          label: "B-roll cut",
          track: "video",
          resourceId: missingId,
          inMs: 0,
          outMs: 2000,
          timelineStartMs: 0,
          volume: 1,
        },
      ],
      captions: [],
    };
    expect(workspaceSchema.safeParse(workspace).success).toBe(false);

    episode.roughCut = undefined;
    episode.aiScenes = [
      {
        id: crypto.randomUUID(),
        label: "Flow shot",
        provider: "google_flow_veo",
        prompt: "Orbit around space station.",
        referenceResourceIds: [missingId],
        takes: [],
      },
    ];
    expect(workspaceSchema.safeParse(workspace).success).toBe(false);
  });

  it("rejects traversal in localRelativePath and maps shared bin categories safely", () => {
    const resource: Resource = {
      id: crypto.randomUUID(),
      title: "Whoosh SFX",
      kind: "audio",
      category: "sfx",
      url: "",
      notes: "",
      tags: ["transition"],
      localRelativePath: "shared-bins/sfx/whoosh.wav",
      binCategory: "sfx",
      formatScope: "both",
      durationMs: 1200,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    expect(workspaceSchema.safeParse({ ...createWorkspace(), resources: [resource] }).success).toBe(true);
    expect(getResourceBinCategory(resource)).toBe("sfx");
    expect(getResourceFormatScope(resource)).toBe("both");

    for (const badPath of ["../secret.txt", "/etc/passwd", "C:\\clip.mp4", "a/../../b"]) {
      expect(
        workspaceSchema.safeParse({
          ...createWorkspace(),
          resources: [{ ...resource, localRelativePath: badPath }],
        }).success,
      ).toBe(false);
    }

    const largeLocalMaster: Resource = {
      ...resource,
      id: crypto.randomUUID(),
      size: 500 * 1024 * 1024,
      localRelativePath: "episodes/ep-1/takes/4k-master.mov",
    };
    expect(
      workspaceSchema.safeParse({
        ...createWorkspace(),
        resources: [largeLocalMaster],
      }).success,
    ).toBe(true);
    expect(
      workspaceSchema.safeParse({
        ...createWorkspace(),
        resources: [
          {
            ...largeLocalMaster,
            storagePath: "50000000-0000-4000-8000-000000000001/60000000-0000-4000-8000-000000000001/4k.mov",
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("generates CapCut manifests, SRT subtitles, EDLs, Flow prompt packs, and workspace diffs", () => {
    const { episode, workspace } = productionReady();
    const resId = crypto.randomUUID();
    const resource: Resource = {
      id: resId,
      title: "Mars B-roll",
      kind: "video",
      category: "other",
      binCategory: "broll",
      formatScope: "both",
      url: "",
      localRelativePath: "shared-bins/broll/mars.mp4",
      filename: "mars.mp4",
      notes: "4K vertical/crop friendly",
      tags: ["mars"],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    workspace.resources = [resource];
    episode.beats[0].dialogue = "What happens if gravity vanishes?";
    episode.roughCut = {
      clips: [
        {
          id: crypto.randomUUID(),
          label: "Hook B-roll",
          track: "video",
          beatId: episode.beats[0].id,
          resourceId: resId,
          inMs: 0,
          outMs: 2000,
          timelineStartMs: 0,
          volume: 1,
        },
      ],
      captions: [
        { id: crypto.randomUUID(), startMs: 0, endMs: 1900, text: "What if gravity vanished?" },
      ],
    };
    const takeId = crypto.randomUUID();
    episode.aiScenes = [
      {
        id: crypto.randomUUID(),
        label: "Veo Hook Shot",
        provider: "google_flow_veo",
        prompt: "9:16 vertical slow motion floating coffee mug in space.",
        referenceResourceIds: [resId],
        takes: [
          {
            id: takeId,
            label: "Veo Take 1",
            provider: "google_flow_veo",
            resourceId: resId,
            notes: "Clean physics",
            createdAt: new Date().toISOString(),
          },
        ],
        winningTakeId: takeId,
      },
    ];

    const manifest = buildCapCutManifest(episode, workspace);
    expect(manifest.folders).toContain("02_B-Roll_and_Overlays");
    expect(manifest.assets[0]).toMatchObject({
      folder: "02_B-Roll_and_Overlays",
      localRelativePath: "shared-bins/broll/mars.mp4",
    });
    expect(buildSrtSubtitles(episode)).toContain("00:00:00,000 --> 00:00:01,900");
    expect(buildTimelineEdl(episode, workspace)).toContain("FROM CLIP NAME: Hook B-roll");
    expect(buildGoogleFlowPromptPack(episode, workspace)).toContain("Google Flow / Veo Prompt Pack");
    expect(buildGoogleFlowPromptPack(episode, workspace)).toContain("floating coffee mug");

    const remote = structuredClone(workspace);
    remote.episodes[0].title = "Remote MCP Edit";
    const diff = computeWorkspaceDiff(workspace, remote);
    expect(diff.totalConflicts).toBe(1);
    expect(diff.episodes[0]).toMatchObject({ status: "modified" });

    const cleaned = removeResource(workspace, resId);
    expect(cleaned.episodes[0].roughCut?.clips).toEqual([]);
    expect(cleaned.episodes[0].aiScenes?.[0].referenceResourceIds).toEqual([]);
    expect(cleaned.episodes[0].aiScenes?.[0].takes[0].resourceId).toBeUndefined();
    expect(workspaceSchema.safeParse(cleaned).success).toBe(true);
  });

  it("supports reusable model, background, action, voice, and music sources with @mention extraction and prompt-pack resolution", () => {
    const { episode, workspace } = productionReady();
    const now = "2026-12-20T08:00:00.000Z";
    workspace.resources = [
      {
        id: crypto.randomUUID(),
        title: "Neon Lab Background",
        kind: "link",
        category: "background",
        url: "",
        notes: "Dark crimson lab with holographic orbital charts.",
        tags: ["lab", "sci-fi"],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: crypto.randomUUID(),
        title: "Zero-G Flip",
        kind: "link",
        category: "action",
        url: "",
        notes: "Character tumbles backward slowly while dropping a brass wrench.",
        tags: ["motion"],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: crypto.randomUUID(),
        title: "Warm Narrator Voice",
        kind: "link",
        category: "voice",
        url: "",
        notes: "Crisp upbeat science host cadence.",
        tags: ["voice"],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: crypto.randomUUID(),
        title: "Cosmic Pluck Bed",
        kind: "link",
        category: "music",
        url: "",
        notes: "118 BPM playful pizzicato synth underscore.",
        tags: ["music"],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: crypto.randomUUID(),
        title: "Astronaut Rig v2",
        kind: "link",
        category: "model",
        url: "",
        notes: "White retro suit with coral visor reflection.",
        tags: ["model"],
        createdAt: now,
        updatedAt: now,
      },
    ];

    expect(workspaceSchema.safeParse(workspace).success).toBe(true);
    expect(getResourceBinCategory(workspace.resources[0])).toBe("background");
    expect(getResourceBinCategory(workspace.resources[1])).toBe("action");
    expect(getResourceBinCategory(workspace.resources[4])).toBe("character_ref");

    const sources = collectMentionableSources(workspace);
    expect(sources.map((s) => s.label)).toEqual([
      "Test character",
      "Neon Lab Background",
      "Zero-G Flip",
      "Warm Narrator Voice",
      "Cosmic Pluck Bed",
      "Astronaut Rig v2",
    ]);

    episode.dreamina.part1 =
      "@[Astronaut Rig v2] inside @[Neon Lab Background] performing @[Zero-G Flip] narrated by @[Warm Narrator Voice].";
    episode.musicCues = [
      {
        id: crypto.randomUUID(),
        label: "Hook Bed",
        provider: "google_flow_music",
        prompt: "Build around @[Cosmic Pluck Bed] with rising marimba.",
        notes: "",
      },
    ];

    const mentions = extractPromptMentions(episode.dreamina.part1, workspace);
    expect(mentions).toHaveLength(4);

    const expanded = appendMentionContext(episode.dreamina.part1, workspace);
    expect(expanded).toContain("Tagged sources:");
    expect(expanded).toContain("Dark crimson lab with holographic orbital charts.");

    const flowPack = buildGoogleFlowPromptPack(episode, workspace);
    expect(flowPack).toContain("## Tagged Reusable Sources (@mentions)");
    expect(flowPack).toContain("@[Neon Lab Background] (Background)");
    expect(flowPack).toContain("@[Zero-G Flip] (Action)");

    const musicPack = buildGoogleFlowMusicPromptPack(episode, workspace);
    expect(musicPack).toContain("## Tagged Reusable Audio & Sources (@mentions)");
    expect(musicPack).toContain("@[Cosmic Pluck Bed] (Music)");
  });
});
