import type { Page } from "@playwright/test";
import {
  createEpisode,
  type ProductionRun,
  type VideoFormat,
  type Workspace,
  type WorkspaceNotification,
} from "../../src/lib/domain";
import { createWorkspace } from "../../src/lib/seed";

export const DEMO_KEY = "videlity:demo:v1";
export const LEGACY_DEMO_KEY = "shortforge:demo:v1";

export type DemoSnapshot = {
  state: Workspace;
  runs: ProductionRun[];
  notifications: WorkspaceNotification[];
  savedAt?: string;
};

export async function seedDemo(
  page: Page,
  state: Workspace,
  {
    key = DEMO_KEY,
    runs = [],
    notifications = [],
  }: {
    key?: string;
    runs?: ProductionRun[];
    notifications?: WorkspaceNotification[];
  } = {},
) {
  await page.addInitScript(
    ({ key, snapshot }) => {
      // Do not overwrite a later browser save when the test reloads the page.
      if (localStorage.getItem(key) === null)
        localStorage.setItem(key, snapshot);
    },
    { key, snapshot: JSON.stringify({ state, runs, notifications }) },
  );
}

export function readyWorkspace(format: VideoFormat = "short") {
  const workspace = createWorkspace(true);
  if (format === "long_form") {
    const original = workspace.episodes[0];
    workspace.episodes = [
      {
        ...createEpisode("An approved production test", undefined, format),
        concept: original.concept,
        hook: original.hook,
        synopsis: original.synopsis,
        characterIds: original.characterIds,
      },
    ];
  }
  const episode = workspace.episodes[0];
  episode.title = "An approved production test";
  episode.facts = [
    {
      id: crypto.randomUUID(),
      claim: "Creator-approved claim for an isolated demo test.",
      sourceUrl: "https://science.nasa.gov/",
      verified: true,
      notes: "Fixture only; no actual generation occurs.",
    },
  ];
  episode.beats = episode.beats.map((beat) => ({
    ...beat,
    visual: `Approved action for ${beat.label}.`,
  }));
  episode.dreamina.part1 =
    "Approved first ten-second prompt for the local demo.";
  episode.dreamina.part2 = "Approved continuation prompt for the local demo.";
  episode.dreamina.segments = episode.dreamina.segments.map((segment) => ({
    ...segment,
    prompt: `Approved 16:9 scene plan for ${segment.label}; generate supported-length clips and assemble externally.`,
  }));
  return workspace;
}

export function legacyDemoSnapshot() {
  const state = readyWorkspace();
  const episode = state.episodes[0];
  episode.title = "A saved ShortForge draft";
  episode.notes = "Existing creative notes must survive the Videlity rebrand.";
  episode.metrics = { views: 425, likes: 29, retention: 87.5 };
  episode.publishing.publishedUrl = "https://www.youtube.com/watch?v=fixture";
  episode.checklist[0].done = true;
  state.templates = state.templates.filter(
    (template) => template.episode.format === "short",
  );
  // Model the actual v1 shape, rather than supplying modern defaults ourselves.
  for (const draft of [
    ...state.episodes,
    ...state.templates.map((template) => template.episode),
  ]) {
    Reflect.deleteProperty(draft, "format");
    Reflect.deleteProperty(draft.dreamina, "segments");
  }
  const now = "2026-11-08T10:00:00.000Z";
  const run: ProductionRun = {
    id: crypto.randomUUID(),
    episodeId: episode.id,
    status: "completed",
    progress: 100,
    message: "Historical creator-reported fixture result.",
    brief: "Saved ShortForge production brief; preserve this immutable history.",
    result: {
      summary: "Historical fixture, not an actual generated video.",
      outputs: [
        {
          label: "Historical fixture clip",
          url: "https://example.org/legacy-fixture.mp4",
          kind: "video",
        },
      ],
      notes: "",
    },
    createdAt: now,
    updatedAt: now,
  };
  const notifications: WorkspaceNotification[] = [
    {
      id: crypto.randomUUID(),
      runId: run.id,
      episodeId: episode.id,
      title: "Your Short is ready for review",
      message: "Historical fixture notification.",
      read: false,
      createdAt: now,
    },
  ];
  return JSON.stringify({
    state,
    runs: [run],
    notifications,
    savedAt: now,
  });
}
