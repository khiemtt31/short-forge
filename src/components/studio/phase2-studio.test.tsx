// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CapCutExportResult,
  DaemonJob,
  DaemonMediaFile,
  DaemonMediaInfo,
} from "@/lib/client/daemon-client";
import type { ConflictState, DaemonState } from "@/lib/client/studio-provider";
import {
  computeWorkspaceDiff,
  createEpisode,
  type Episode,
  type Resource,
  type Workspace,
} from "@/lib/domain";
import { createWorkspace } from "@/lib/seed";
import { ConflictMergeDialog } from "./conflict-dialog";
import { EditHub } from "./edit-hub";
import { EpisodeEditor } from "./episodes";
import { Characters, Resources } from "./library";
import { RoughCutEditor } from "./rough-cut";

const studio = vi.hoisted(() => ({
  workspace: {} as Workspace,
  runs: [] as unknown[],
  user: {
    id: "50000000-0000-4000-8000-000000000001",
    email: "owner@videlity.test",
  },
  conflictVersion: 0,
  isSaving: false,
  daemon: {
    connected: false,
    url: "http://127.0.0.1:47821",
    rootDir: null,
    ffmpegAvailable: false,
    ffprobeAvailable: false,
    hasToken: false,
    error: null,
  } as DaemonState,
  updateWorkspace: vi.fn<(next: Workspace) => Promise<void>>(),
  resolveConflict:
    vi.fn<
      (merged: Workspace, strategy: "use_merged" | "take_remote") => Promise<void>
    >(),
  queueRun: vi.fn(),
  listLocalMedia: vi.fn<() => Promise<DaemonMediaFile[]>>(),
  indexLocalMedia: vi.fn<(relativePath: string) => Promise<DaemonMediaInfo>>(),
  fetchLocalMediaBlobUrl:
    vi.fn<(relativePath: string, signal?: AbortSignal) => Promise<string>>(),
  startProxyJob:
    vi.fn<(relativePath: string, episodeId: string) => Promise<DaemonJob>>(),
  startRoughCutJob: vi.fn(),
  getDaemonJob: vi.fn<(jobId: string) => Promise<DaemonJob>>(),
  cancelDaemonJob: vi.fn<(jobId: string) => Promise<void>>(),
  exportCapCutToDaemon:
    vi.fn<(episode: Episode) => Promise<CapCutExportResult>>(),
  resolveResourceUrl: vi.fn<(resource: Resource) => Promise<string>>(),
  uploadFile: vi.fn(),
  deleteStoredFile: vi.fn(),
}));

vi.mock("@/lib/client/studio-provider", () => ({
  useStudio: () => studio,
}));

function makeResource(overrides: Partial<Resource>): Resource {
  const now = "2026-11-26T12:00:00.000Z";
  return {
    id: crypto.randomUUID(),
    title: "Untitled asset",
    kind: "video",
    category: "other",
    url: "",
    notes: "",
    tags: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

beforeEach(() => {
  if (typeof HTMLDialogElement !== "undefined") {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute("open", "");
    };
    HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute("open");
    };
  }
  studio.workspace = createWorkspace();
  studio.runs = [];
  studio.conflictVersion = 0;
  studio.isSaving = false;
  studio.daemon = {
    connected: false,
    url: "http://127.0.0.1:47821",
    rootDir: null,
    ffmpegAvailable: false,
    ffprobeAvailable: false,
    hasToken: false,
    error: null,
  };
  studio.updateWorkspace.mockReset().mockResolvedValue(undefined);
  studio.resolveConflict.mockReset().mockResolvedValue(undefined);
  studio.queueRun.mockReset().mockResolvedValue(undefined);
  studio.listLocalMedia.mockReset().mockResolvedValue([]);
  studio.indexLocalMedia.mockReset();
  studio.fetchLocalMediaBlobUrl.mockReset();
  studio.startProxyJob.mockReset();
  studio.startRoughCutJob.mockReset();
  studio.getDaemonJob.mockReset();
  studio.cancelDaemonJob.mockReset();
  studio.exportCapCutToDaemon.mockReset();
  studio.resolveResourceUrl.mockReset();
  studio.uploadFile.mockReset();
  studio.deleteStoredFile.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("EditHub cross-format bins and daemon indexing", () => {
  it("renders cross-format assets cleanly without search or filter controls", () => {
    const brollLocal = makeResource({
      title: "Jupiter Storm 4K",
      kind: "video",
      category: "other",
      binCategory: "broll",
      formatScope: "both",
      localRelativePath: "shared-bins/broll/jupiter-storm.mp4",
      tags: ["space", "storm"],
    });
    const sfxCloud = makeResource({
      title: "Sub-bass Whoosh",
      kind: "audio",
      category: "sfx",
      binCategory: "sfx",
      formatScope: "short",
      storagePath: "owner/sfx-whoosh.wav",
      tags: ["impact"],
    });
    const musicExternal = makeResource({
      title: "Ambient Orbit Bed",
      kind: "audio",
      category: "music",
      binCategory: "music",
      formatScope: "long_form",
      url: "https://media.example.org/ambient-orbit.mp3",
      tags: ["calm"],
    });
    const overlayExternal = makeResource({
      title: "HUD Reticle Overlay",
      kind: "image",
      category: "outro",
      binCategory: "overlay",
      formatScope: "both",
      url: "https://media.example.org/hud-reticle.png",
      tags: ["ui"],
    });
    studio.workspace.resources = [
      brollLocal,
      sfxCloud,
      musicExternal,
      overlayExternal,
    ];
    studio.workspace.episodes = [createEpisode("Gravity Oops")];

    render(
      <EditHub
        notify={vi.fn()}
        onOpenEpisode={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    );

    expect(screen.queryByRole("group", { name: "Filter by edit bin" })).toBeNull();
    expect(screen.queryByLabelText("Search edit hub assets")).toBeNull();
    expect(screen.queryByLabelText("Format scope")).toBeNull();
    expect(screen.queryByLabelText("Storage tier")).toBeNull();
    expect(screen.getByRole("heading", { name: "Jupiter Storm 4K" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Sub-bass Whoosh" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Ambient Orbit Bed" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "HUD Reticle Overlay" })).toBeTruthy();
  });

  it("indexes a >100 MiB daemon file preserving exact bytes and attaches it to an episode rough cut", async () => {
    const largeBytes = 500 * 1024 * 1024;
    const episode = createEpisode("Black Hole Short");
    studio.workspace = {
      ...createWorkspace(),
      episodes: [episode],
      resources: [],
    };
    studio.daemon = {
      connected: true,
      url: "http://127.0.0.1:47821",
      rootDir: "/tmp/videlity-workspace",
      ffmpegAvailable: true,
      ffprobeAvailable: true,
      hasToken: true,
      error: null,
    };
    studio.listLocalMedia.mockResolvedValue([
      {
        relativePath: "shared-bins/broll/black-hole-master.mov",
        size: largeBytes,
        modifiedAt: "2026-11-26T12:00:00.000Z",
      },
    ]);
    studio.indexLocalMedia.mockResolvedValue({
      relativePath: "shared-bins/broll/black-hole-master.mov",
      size: largeBytes,
      checksumSha256: "b".repeat(64),
      durationMs: 14200,
      resolution: "3840x2160",
      fps: 60,
      mimeType: "video/quicktime",
    });
    studio.updateWorkspace.mockImplementation(async (next) => {
      studio.workspace = next;
    });

    const notify = vi.fn();
    const { rerender } = render(
      <EditHub
        notify={notify}
        onOpenEpisode={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(
        screen.getByText("shared-bins/broll/black-hole-master.mov"),
      ).toBeTruthy(),
    );
    expect(screen.getByText(/500\.0 MB/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Index to Edit Hub" }));

    await waitFor(() => expect(studio.updateWorkspace).toHaveBeenCalledTimes(1));
    expect(studio.indexLocalMedia).toHaveBeenCalledWith(
      "shared-bins/broll/black-hole-master.mov",
    );
    const indexedResource = studio.workspace.resources[0];
    expect(indexedResource.size).toBe(500 * 1024 * 1024);
    expect(indexedResource.syncPolicy).toBe("local_only");
    expect(indexedResource.binCategory).toBe("broll");
    expect(indexedResource.localRelativePath).toBe(
      "shared-bins/broll/black-hole-master.mov",
    );

    rerender(
      <EditHub
        notify={notify}
        onOpenEpisode={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "black-hole-master" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add to rough cut" }));

    await waitFor(() => expect(studio.updateWorkspace).toHaveBeenCalledTimes(2));
    const updatedEpisode = studio.workspace.episodes[0];
    expect(updatedEpisode.resourceIds).toContain(indexedResource.id);
    expect(updatedEpisode.roughCut?.clips).toHaveLength(1);
    expect(updatedEpisode.roughCut?.clips[0]).toMatchObject({
      resourceId: indexedResource.id,
      localRelativePath: "shared-bins/broll/black-hole-master.mov",
      track: "video",
      inMs: 0,
      outMs: 14200,
    });
  });
});

describe("RoughCutEditor timeline, captions, and CapCut export", () => {
  function RoughCutHarness({
    initialEpisode,
    workspace,
    notify,
  }: {
    initialEpisode: Episode;
    workspace: Workspace;
    notify: (message: string, kind?: "success" | "error") => void;
  }) {
    const [episode, setEpisode] = useState(initialEpisode);
    return (
      <RoughCutEditor
        episode={episode}
        workspace={workspace}
        notify={notify}
        onChange={(roughCut) =>
          setEpisode((prev) => ({ ...prev, roughCut }))
        }
      />
    );
  }

  it("adds a clip, seeds storyboard captions, downloads CapCut manifest/SRT/EDL, and exports to daemon", async () => {
    const episode = createEpisode("Orbital Chaos");
    episode.beats[0].dialogue = "Wait—did Mars just steal Earth's moon?";
    episode.beats[1].dialogue = "Gravity gets weird fast.";
    const localClip = makeResource({
      title: "Moon Shot",
      kind: "video",
      binCategory: "broll",
      localRelativePath: "shared-bins/broll/moon-shot.mp4",
      durationMs: 4000,
    });
    studio.workspace = {
      ...createWorkspace(),
      episodes: [episode],
      resources: [localClip],
    };
    studio.daemon = {
      connected: true,
      url: "http://127.0.0.1:47821",
      rootDir: "/tmp/videlity-workspace",
      ffmpegAvailable: true,
      ffprobeAvailable: true,
      hasToken: true,
      error: null,
    };
    studio.exportCapCutToDaemon.mockResolvedValue({
      exportRelativePath: "exports/capcut/orbital-chaos",
      copiedFiles: ["01_A-Roll_and_AI_Takes/001_moon-shot.mp4"],
      missingFiles: [],
    });

    const downloads: { filename: string; content: string }[] = [];
    const blobByUrl = new Map<string, Blob>();
    let seq = 0;
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      writable: true,
      value: vi.fn((blob: Blob) => {
        const url = `blob:test-${++seq}`;
        blobByUrl.set(url, blob);
        return url;
      }),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      const blob = blobByUrl.get(this.href);
      if (blob) {
        downloads.push({
          filename: this.download,
          content: "",
        });
        void blob.text().then((text) => {
          const target = downloads.find((d) => d.filename === this.download);
          if (target) target.content = text;
        });
      }
    });

    const notify = vi.fn();
    render(
      <RoughCutHarness
        initialEpisode={episode}
        workspace={studio.workspace}
        notify={notify}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Add clip" }));
    expect((screen.getByLabelText("Clip 1 label") as HTMLInputElement).value).toBe(
      "Clip 1",
    );
    fireEvent.change(screen.getByLabelText("Clip 1 workspace resource"), {
      target: { value: localClip.id },
    });
    expect(
      (screen.getByLabelText("Clip 1 local relative path") as HTMLInputElement)
        .value,
    ).toBe("shared-bins/broll/moon-shot.mp4");

    fireEvent.click(
      screen.getByRole("button", {
        name: "Seed captions from storyboard dialogue",
      }),
    );
    expect((screen.getByLabelText("Cue 1 text") as HTMLInputElement).value).toBe(
      "Wait—did Mars just steal Earth's moon?",
    );
    expect((screen.getByLabelText("Cue 2 text") as HTMLInputElement).value).toBe(
      "Gravity gets weird fast.",
    );

    fireEvent.click(screen.getByRole("button", { name: "Manifest JSON" }));
    fireEvent.click(screen.getByRole("button", { name: "SRT captions" }));
    fireEvent.click(screen.getByRole("button", { name: "Timeline EDL" }));

    await waitFor(() =>
      expect(downloads.every((d) => d.content.length > 0)).toBe(true),
    );
    const manifestFile = downloads.find((d) =>
      d.filename.endsWith("-capcut-manifest.json"),
    );
    const srtFile = downloads.find((d) => d.filename.endsWith(".srt"));
    const edlFile = downloads.find((d) => d.filename.endsWith(".edl"));
    expect(manifestFile?.filename).toBe("orbital-chaos-capcut-manifest.json");
    const parsedManifest = JSON.parse(manifestFile!.content);
    expect(parsedManifest.packageVersion).toBe(1);
    expect(parsedManifest.tracks).toHaveLength(1);
    expect(srtFile?.content).toContain("00:00:00,000 --> 00:00:02,000");
    expect(srtFile?.content).toContain(
      "Wait—did Mars just steal Earth's moon?",
    );
    expect(edlFile?.content).toContain("TITLE: Orbital Chaos");
    expect(edlFile?.content).toContain("FROM CLIP NAME: Moon Shot");

    fireEvent.click(
      screen.getByRole("button", { name: "Export CapCut package" }),
    );
    await waitFor(() =>
      expect(studio.exportCapCutToDaemon).toHaveBeenCalledTimes(1),
    );
    const exportedEpisode = studio.exportCapCutToDaemon.mock.calls[0][0];
    expect(exportedEpisode.roughCut?.clips).toHaveLength(1);
    expect(exportedEpisode.roughCut?.captions).toHaveLength(2);
    expect(screen.getByText("exports/capcut/orbital-chaos")).toBeTruthy();
    expect(notify).toHaveBeenCalledWith(
      "CapCut package exported to exports/capcut/orbital-chaos.",
    );
  });
});

describe("ConflictMergeDialog side-by-side resolution", () => {
  function createConflictPair(): {
    conflict: ConflictState;
    ep1Id: string;
    ep2Id: string;
    remoteResId: string;
  } {
    const base = createWorkspace();
    const ep1 = createEpisode("Shared Story One");
    const ep2 = createEpisode("Shared Story Two");
    base.episodes = [ep1, ep2];

    const local: Workspace = {
      ...structuredClone(base),
      channel: { ...base.channel, tagline: "Local Offline Tagline" },
      episodes: [
        { ...structuredClone(ep1), title: "Local Story One" },
        { ...structuredClone(ep2), title: "Local Story Two" },
      ],
    };
    const remoteRes = makeResource({
      title: "Remote MCP Reference",
      kind: "link",
      url: "https://science.nasa.gov/mars",
      notes: "Added by companion",
    });
    const remote: Workspace = {
      ...structuredClone(base),
      channel: { ...base.channel, tagline: "Cloud MCP Tagline" },
      episodes: [
        { ...structuredClone(ep1), title: "Cloud Story One" },
        { ...structuredClone(ep2), title: "Cloud Story Two" },
      ],
      resources: [remoteRes],
    };

    return {
      conflict: {
        local,
        remote,
        baseRevision: 3,
        remoteRevision: 5,
      },
      ep1Id: ep1.id,
      ep2Id: ep2.id,
      remoteResId: remoteRes.id,
    };
  }

  it("displays computeWorkspaceDiff diffs, toggles Keep Local vs Use Cloud/MCP, and resolves with use_merged", async () => {
    const { conflict, ep1Id, ep2Id, remoteResId } = createConflictPair();
    const diff = computeWorkspaceDiff(conflict.local, conflict.remote);
    expect(diff.totalConflicts).toBe(4);

    const onClose = vi.fn();
    const notify = vi.fn();
    render(
      <ConflictMergeDialog
        conflict={conflict}
        onClose={onClose}
        notify={notify}
      />,
    );

    expect(screen.getByText("4 conflicting sections detected")).toBeTruthy();
    expect(screen.getByText("Local Offline Tagline")).toBeTruthy();
    expect(screen.getByText("Cloud MCP Tagline")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Local Story One" }),
    ).toBeTruthy();
    expect(screen.getByText("Cloud Story One")).toBeTruthy();
    expect(screen.getAllByText("Changed: Title")).toHaveLength(2);
    expect(screen.getByText("RESOURCE · Cloud / MCP only")).toBeTruthy();

    const channelGroup = screen.getByRole("group", {
      name: "Channel profile choice",
    });
    fireEvent.click(within(channelGroup).getByRole("button", { name: "Use Cloud/MCP" }));
    expect(
      within(channelGroup)
        .getByRole("button", { name: "Use Cloud/MCP" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      within(channelGroup)
        .getByRole("button", { name: "Keep Local" })
        .getAttribute("aria-pressed"),
    ).toBe("false");

    const ep1Group = screen.getByRole("group", {
      name: "Conflict choice for episode Local Story One",
    });
    fireEvent.click(within(ep1Group).getByRole("button", { name: "Use Cloud/MCP" }));

    const ep2Group = screen.getByRole("group", {
      name: "Conflict choice for episode Local Story Two",
    });
    fireEvent.click(within(ep2Group).getByRole("button", { name: "Use Cloud/MCP" }));
    fireEvent.click(within(ep2Group).getByRole("button", { name: "Keep Local" }));
    expect(
      within(ep2Group)
        .getByRole("button", { name: "Keep Local" })
        .getAttribute("aria-pressed"),
    ).toBe("true");

    fireEvent.click(
      screen.getByRole("button", { name: "Apply merged workspace" }),
    );

    await waitFor(() =>
      expect(studio.resolveConflict).toHaveBeenCalledTimes(1),
    );
    const [merged, strategy] = studio.resolveConflict.mock.calls[0];
    expect(strategy).toBe("use_merged");
    expect(merged.channel.tagline).toBe("Cloud MCP Tagline");
    expect(merged.episodes.find((ep) => ep.id === ep1Id)?.title).toBe(
      "Cloud Story One",
    );
    expect(merged.episodes.find((ep) => ep.id === ep2Id)?.title).toBe(
      "Local Story Two",
    );
    expect(merged.resources.some((res) => res.id === remoteResId)).toBe(true);
    expect(notify).toHaveBeenCalledWith("Merged workspace saved to cloud.");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("calls resolveConflict with take_remote when Take cloud version is confirmed", async () => {
    const { conflict } = createConflictPair();
    const onClose = vi.fn();
    const notify = vi.fn();
    render(
      <ConflictMergeDialog
        conflict={conflict}
        onClose={onClose}
        notify={notify}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Take cloud version" }),
    );

    await waitFor(() =>
      expect(studio.resolveConflict).toHaveBeenCalledWith(
        conflict.remote,
        "take_remote",
      ),
    );
    expect(notify).toHaveBeenCalledWith("Cloud workspace applied.");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("AiScenesSection inside EpisodeEditor", () => {
  it("adds a Google Flow/Veo scene, logs takes, switches winning take, and shows 503 Veo API message without fabricating video", async () => {
    const episode = createEpisode("Veo Shot Plan");
    studio.workspace = {
      ...createWorkspace(),
      episodes: [episode],
    };
    const notify = vi.fn();
    render(
      <EpisodeEditor
        episode={episode}
        onClose={vi.fn()}
        onDirtyChange={vi.fn()}
        notify={notify}
        onProduction={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: "Flow & Music" }));
    fireEvent.click(screen.getByRole("button", { name: "Add AI scene" }));

    const providerSelect = screen.getByLabelText(
      "AI scene 1 provider",
    ) as HTMLSelectElement;
    expect(providerSelect.value).toBe("google_flow_veo");

    fireEvent.change(screen.getByLabelText("AI scene 1 prompt"), {
      target: {
        value: "9:16 vertical slow-motion shot of an astronaut dropping a wrench.",
      },
    });

    fireEvent.click(screen.getByRole("button", { name: "Log take" }));
    fireEvent.change(screen.getByLabelText("Take label"), {
      target: { value: "Flow Take 1" },
    });
    fireEvent.change(screen.getByLabelText("External HTTPS URL (optional)"), {
      target: { value: "https://media.example.org/flow-take-1.mp4" },
    });
    fireEvent.change(screen.getByLabelText("Take notes"), {
      target: { value: "Sharp framing" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Save take to scene" }),
    );

    expect(screen.getByText("Flow Take 1")).toBeTruthy();
    expect(screen.getByText("Winning take")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Log take" }));
    fireEvent.change(screen.getByLabelText("Take label"), {
      target: { value: "Veo Take 2" },
    });
    fireEvent.change(screen.getByLabelText("Take provider"), {
      target: { value: "gemini_api" },
    });
    fireEvent.change(screen.getByLabelText("Take notes"), {
      target: { value: "Better expression" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Save take to scene" }),
    );

    expect(screen.getByText("Veo Take 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pick winner" }));
    expect(screen.getAllByText("Winning take")).toHaveLength(1);
    const take2Card = screen.getByText("Veo Take 2").closest(".take-card")!;
    expect(
      within(take2Card as HTMLElement).getByText("Winning take"),
    ).toBeTruthy();

    const fetchMock = vi.fn(async () =>
      Response.json(
        {
          error:
            "Direct Veo API is disabled because GEMINI_API_KEY is not configured. Use the authorized Google Flow / Veo browser handoff instead.",
          code: "VEO_API_UNCONFIGURED",
        },
        { status: 503 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    fireEvent.click(
      screen.getByRole("button", { name: "Generate via Gemini Veo API" }),
    );

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "GEMINI_API_KEY is not configured",
      ),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/ai/veo",
      expect.objectContaining({ method: "POST" }),
    );
    expect(screen.queryByText(/Gemini Veo 3/)).toBeNull();
    expect(screen.getAllByText(/Selected winner|Pick winner/)).toHaveLength(2);
  });

  it("polls submitted Veo operation via Check Veo status and logs completed output take", async () => {
    const episode = createEpisode("Veo Polling Episode");
    studio.workspace = {
      ...createWorkspace(),
      episodes: [episode],
    };
    const notify = vi.fn();
    render(
      <EpisodeEditor
        episode={episode}
        onClose={vi.fn()}
        onDirtyChange={vi.fn()}
        notify={notify}
        onProduction={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: "Flow & Music" }));
    fireEvent.click(screen.getByRole("button", { name: "Add AI scene" }));
    fireEvent.change(screen.getByLabelText("AI scene 1 prompt"), {
      target: { value: "Astronaut floating above Earth clouds at sunrise." },
    });

    const opName = "models/veo-2.0-generate-001/operations/op-42";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(
          {
            operationName: opName,
            model: "veo-2.0-generate-001",
            status: "submitted",
          },
          { status: 202 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json({
          operationName: opName,
          done: true,
          status: "completed",
          outputUrl: "https://storage.googleapis.com/videlity-veo/op-42.mp4",
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    fireEvent.click(
      screen.getByRole("button", { name: "Generate via Gemini Veo API" }),
    );

    const checkBtn = await screen.findByRole("button", {
      name: "Check Veo status",
    });
    fireEvent.click(checkBtn);

    await waitFor(() =>
      expect(screen.getByText("Gemini Veo 1")).toBeTruthy(),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      `/api/ai/veo?operationName=${encodeURIComponent(opName)}`,
      expect.objectContaining({ cache: "no-store" }),
    );
    expect(screen.getByText("Winning take")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Check Veo status" }),
    ).toBeNull();
  });
});

describe("Unsaved modal draft close confirmation", () => {
  it("keeps ResourceDialog open when window.confirm returns false and closes when true", () => {
    render(<Resources notify={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Add resource" }));
    const titleInput = screen.getByLabelText(
      "Resource title",
    ) as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: "Unsaved Orb" } });

    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(confirmSpy).toHaveBeenCalledWith("Discard unsaved resource changes?");
    expect(
      (screen.getByLabelText("Resource title") as HTMLInputElement).value,
    ).toBe("Unsaved Orb");

    confirmSpy.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Resource title")).toBeNull();
  });

  it("keeps CharacterDialog open when window.confirm returns false and closes when true", () => {
    render(<Characters notify={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Add character" }));
    const nameInput = screen.getByLabelText(
      "Character name",
    ) as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "Unsaved Captain" } });

    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(confirmSpy).toHaveBeenCalledWith(
      "Discard unsaved character changes?",
    );
    expect(
      (screen.getByLabelText("Character name") as HTMLInputElement).value,
    ).toBe("Unsaved Captain");

    confirmSpy.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Character name")).toBeNull();
  });

  it("clears EpisodeEditor dirty state and refreshes draft when conflictVersion increments", async () => {
    const episode = createEpisode("Draft Before Conflict");
    studio.workspace = { ...createWorkspace(), episodes: [episode] };
    const onDirtyChange = vi.fn();
    const props = {
      episode,
      onClose: vi.fn(),
      onDirtyChange,
      notify: vi.fn(),
      onProduction: vi.fn(),
    };
    const { rerender } = render(<EpisodeEditor {...props} />);
    fireEvent.change(screen.getByLabelText("Episode title"), {
      target: { value: "Rejected Local Title" },
    });
    expect(screen.getByText("● Unsaved changes")).toBeTruthy();

    const resolvedEpisode = { ...episode, title: "Cloud Resolved Title" };
    studio.conflictVersion = 1;
    studio.workspace = { ...studio.workspace, episodes: [resolvedEpisode] };
    rerender(<EpisodeEditor {...props} episode={resolvedEpisode} />);

    expect((screen.getByLabelText("Episode title") as HTMLInputElement).value).toBe(
      "Cloud Resolved Title",
    );
    expect(screen.getByText("All changes saved")).toBeTruthy();
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false));
  });

  it("adds a Google Flow Music cue, sends it to the audio rough cut, and shows honest 503 Lyria API error", async () => {
    const episode = createEpisode("Music Studio Episode");
    studio.workspace = { ...createWorkspace(), episodes: [episode] };
    const fetchMock = vi.fn(async () =>
      Response.json(
        {
          error:
            "Direct Lyria API is disabled because GEMINI_API_KEY is not configured. Use the authorized Google Flow Music browser handoff instead.",
          code: "LYRIA_API_UNCONFIGURED",
        },
        { status: 503 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <EpisodeEditor
        episode={episode}
        onClose={vi.fn()}
        onDirtyChange={vi.fn()}
        notify={vi.fn()}
        onProduction={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: "Flow & Music" }));
    fireEvent.click(screen.getByRole("button", { name: "Add music cue" }));
    fireEvent.change(screen.getByLabelText("Music cue 1 prompt"), {
      target: { value: "Playful cosmic synth bed, 118 BPM, instrumental." },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Generate via Gemini Lyria API" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "GEMINI_API_KEY is not configured",
      ),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/ai/lyria",
      expect.objectContaining({ method: "POST" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Send to rough cut" }));
    fireEvent.click(screen.getByRole("tab", { name: "Rough cut & CapCut" }));
    expect((screen.getByLabelText("Clip 1 label") as HTMLInputElement).value).toBe(
      "Music cue 1",
    );
    expect(
      (screen.getByLabelText("Clip 1 track") as HTMLSelectElement).value,
    ).toBe("audio");
  });

  it("autocompletes reusable Model, Background, Action, Voice, and Music sources via @ in prompts", () => {
    const now = "2026-12-20T08:00:00.000Z";
    const episode = createEpisode("Mention Prompt Episode");
    studio.workspace = {
      ...createWorkspace(),
      episodes: [episode],
      characters: [
        {
          id: crypto.randomUUID(),
          name: "Nova Host",
          role: "Host",
          personality: "Curious",
          visualNotes: "Coral flight jacket",
          voiceNotes: "Warm alto",
          color: "#e83b4a",
          resourceIds: [],
        },
      ],
      resources: [
        makeResource({
          title: "Orbital Deck Background",
          kind: "link",
          category: "background",
          notes: "Wide glass observation deck overlooking Earth.",
          createdAt: now,
          updatedAt: now,
        }),
        makeResource({
          title: "Zero-G Spin Action",
          kind: "link",
          category: "action",
          notes: "Slow 360-degree float with floating pen.",
          createdAt: now,
          updatedAt: now,
        }),
      ],
    };

    render(
      <EpisodeEditor
        episode={episode}
        onClose={vi.fn()}
        onDirtyChange={vi.fn()}
        notify={vi.fn()}
        onProduction={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: "Flow & Music" }));
    const shot1 = screen.getByLabelText(
      "Flow Shot 1 prompt",
    ) as HTMLTextAreaElement;

    fireEvent.change(shot1, {
      target: { value: "Inside @Orbital", selectionStart: 15 },
    });
    const option = screen.getByRole("option", {
      name: /@Orbital Deck Background/,
    });
    fireEvent.mouseDown(option);

    expect(shot1.value).toBe("Inside @[Orbital Deck Background] ");
    const taggedRegion = screen.getByLabelText("Tagged reusable sources");
    expect(
      within(taggedRegion).getByText("@Orbital Deck Background"),
    ).toBeTruthy();
    expect(within(taggedRegion).getByText("Background")).toBeTruthy();
  });
});
