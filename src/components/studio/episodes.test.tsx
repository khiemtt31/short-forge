// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEpisode, type Episode, type Workspace } from "@/lib/domain";
import { createWorkspace } from "@/lib/seed";
import { EpisodeEditor, Ideas } from "./episodes";
import { Settings } from "./production-settings";
import { formatDuration } from "./ui";

const studio = vi.hoisted(() => ({
  workspace: {} as Workspace,
  updateWorkspace: vi.fn<(next: Workspace) => Promise<void>>(),
  queueRun: vi.fn(),
  runs: [],
  mode: "cloud",
  isSaving: false,
}));
vi.mock("@/lib/client/studio-provider", () => ({
  useStudio: () => studio,
}));

beforeEach(() => {
  studio.workspace = createWorkspace();
  studio.workspace.characters = [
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
  studio.isSaving = false;
  studio.updateWorkspace.mockReset().mockResolvedValue(undefined);
  studio.queueRun.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function editor(episode: Episode) {
  studio.workspace = { ...studio.workspace, episodes: [episode] };
  const props = {
    episode,
    onClose: vi.fn(),
    onDirtyChange: vi.fn(),
    notify: vi.fn(),
    onProduction: vi.fn(),
  };
  return { ...render(<EpisodeEditor {...props} />), props };
}

describe("multi-format video editor", () => {
  it("keeps timing and both prompt styles when changing format, and rejects an oversized Short", async () => {
    const episode = createEpisode("A longer experiment", undefined, "long_form");
    episode.dreamina.part1 = "Keep the approved Short opening.";
    episode.dreamina.part2 = "Keep the approved Short reveal.";
    episode.dreamina.segments[0].prompt = "A long-form scene to preserve.";
    editor(episode);

    fireEvent.change(screen.getByLabelText("Video format"), { target: { value: "short" } });
    const duration = screen.getByLabelText("Duration in seconds") as HTMLInputElement;
    expect(duration.value).toBe("600");
    expect(duration.max).toBe("180");
    expect(duration.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText(/Nothing is automatically shortened or rewritten/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save episode" }));
    expect(studio.updateWorkspace).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("tab", { name: "Flow & Music" }));
    expect((screen.getByLabelText("Flow Shot 1 prompt") as HTMLTextAreaElement).value).toBe(episode.dreamina.part1);
    expect((screen.getByLabelText("Scene 1 prompt") as HTMLTextAreaElement).value).toBe(episode.dreamina.segments[0].prompt);
    fireEvent.click(screen.getByRole("tab", { name: "Creative brief" }));
    fireEvent.change(screen.getByLabelText("Video format"), { target: { value: "long_form" } });
    fireEvent.click(screen.getByRole("button", { name: "Save episode" }));
    await waitFor(() => expect(studio.updateWorkspace).toHaveBeenCalledOnce());
    const saved = studio.updateWorkspace.mock.calls[0][0].episodes[0];
    expect(saved.format).toBe("long_form");
    expect(saved.aspectRatio).toBe("16:9");
    expect(saved.beats).toEqual(episode.beats);
    expect(saved.dreamina).toEqual(episode.dreamina);
  });

  it("edits and removes scene prompts, with cancellation preserving the scene", async () => {
    const episode = createEpisode("Scenes", undefined, "long_form");
    episode.dreamina.segments = [];
    editor(episode);
    fireEvent.click(screen.getByRole("tab", { name: "Flow & Music" }));
    fireEvent.click(screen.getByRole("button", { name: "Add scene prompt" }));
    fireEvent.change(screen.getByLabelText("Scene 1 label"), { target: { value: "The discovery" } });
    fireEvent.change(screen.getByLabelText("Scene 1 prompt"), { target: { value: "16:9, approved cast, a supported-length shot." } });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "Remove scene prompt 1" }));
    expect((screen.getByLabelText("Scene 1 label") as HTMLInputElement).value).toBe("The discovery");
    fireEvent.click(screen.getByRole("button", { name: "Save episode" }));
    await waitFor(() => expect(studio.updateWorkspace).toHaveBeenCalledOnce());
    expect(studio.updateWorkspace.mock.calls[0][0].episodes[0].dreamina.segments).toEqual([
      expect.objectContaining({ label: "The discovery", prompt: "16:9, approved cast, a supported-length shot." }),
    ]);
    expect(screen.getByRole("tab", { name: "Flow & Music" }).getAttribute("aria-selected")).toBe("true");
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Remove scene prompt 1" }));
    expect(screen.queryByLabelText("Scene 1 prompt")).toBeNull();
  });

  it("retains newer edits when an in-flight save and changed source props arrive", async () => {
    const episode = createEpisode("Before saving");
    let finish!: () => void;
    studio.updateWorkspace.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    const { rerender, props } = editor(episode);
    fireEvent.change(screen.getByLabelText("Episode title"), { target: { value: "Submitted title" } });
    fireEvent.click(screen.getByRole("button", { name: "Save episode" }));
    fireEvent.change(screen.getByLabelText("Episode title"), { target: { value: "Newer unsaved title" } });
    const saved = studio.updateWorkspace.mock.calls[0][0].episodes[0];
    rerender(<EpisodeEditor {...props} episode={saved} />);
    await act(async () => finish());
    expect((screen.getByLabelText("Episode title") as HTMLInputElement).value).toBe("Newer unsaved title");
    expect(screen.getByText("● Unsaved changes")).toBeTruthy();
    expect(props.onDirtyChange).not.toHaveBeenCalledWith(false);
  });

  it("keeps failed saves recoverable and accepts refreshed source only when pristine", async () => {
    const episode = createEpisode("Original");
    const { rerender, props } = editor(episode);
    const refreshed = { ...episode, title: "Refreshed title", updatedAt: new Date().toISOString() };
    rerender(<EpisodeEditor {...props} episode={refreshed} />);
    expect((screen.getByLabelText("Episode title") as HTMLInputElement).value).toBe("Refreshed title");
    studio.updateWorkspace.mockRejectedValueOnce(new Error("Workspace conflict; keep this draft."));
    fireEvent.change(screen.getByLabelText("Episode title"), { target: { value: "My unsaved title" } });
    fireEvent.click(screen.getByRole("button", { name: "Save episode" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Workspace conflict"));
    expect((screen.getByLabelText("Episode title") as HTMLInputElement).value).toBe("My unsaved title");
    expect(screen.getByText("● Unsaved changes")).toBeTruthy();
  });

  it("renders all ideas without search or filters and displays their actual ratios and runtimes", () => {
    studio.workspace.episodes = [
      createEpisode("Vertical story"),
      createEpisode("Landscape story", undefined, "long_form"),
    ];
    render(<Ideas onNew={vi.fn()} onOpen={vi.fn()} notify={vi.fn()} />);
    expect(screen.queryByLabelText("Search episodes")).toBeNull();
    expect(screen.queryByLabelText("Format")).toBeNull();
    expect(screen.queryByLabelText("Status")).toBeNull();
    expect(screen.queryByLabelText("Topic")).toBeNull();
    expect(screen.getByRole("button", { name: "Open Vertical story" }).textContent).toContain("9:16");
    expect(screen.getByRole("button", { name: "Open Landscape story" }).textContent).toContain("16:9");
  });

  it("does not navigate away from newer edits made while a saved brief is queuing", async () => {
    const episode = createEpisode("A ready Short");
    episode.concept = "An accurate educational concept.";
    episode.hook = "A curious opening.";
    episode.synopsis = "An unexpected story and payoff.";
    episode.characterIds = [studio.workspace.characters[0].id];
    episode.facts = [{
      id: crypto.randomUUID(),
      claim: "A researched claim.",
      sourceUrl: "https://science.nasa.gov/",
      verified: true,
      notes: "",
    }];
    episode.beats = episode.beats.map((beat) => ({ ...beat, visual: "Approved visual action." }));
    episode.dreamina.part1 = "The opening.";
    episode.dreamina.part2 = "The reveal.";
    let finish!: () => void;
    studio.queueRun.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    const { props } = editor(episode);
    fireEvent.click(screen.getByRole("button", { name: "Queue production" }));
    expect(studio.queueRun).toHaveBeenCalledWith(episode.id);
    fireEvent.change(screen.getByLabelText("Episode title"), { target: { value: "Newer draft title" } });
    await act(async () => finish());
    expect(props.onProduction).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Episode title") as HTMLInputElement).value).toBe("Newer draft title");
    expect(screen.getByText("● Unsaved changes")).toBeTruthy();
  });

  it("renders sticky readiness popover, overflow actions, minimal empty states, and Constraints info", () => {
    const episode = createEpisode("Compact UI check");
    const { container } = editor(episode);

    expect(container.querySelector(".editor-aside")).toBeNull();
    const readinessPill = screen.getByRole("button", { name: /\/7 Ready/ });
    expect(readinessPill).toBeTruthy();
    fireEvent.click(readinessPill);
    expect(
      screen.getByRole("dialog", { name: "Production readiness checklist" }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Episode actions" }));
    expect(screen.getByRole("menuitem", { name: "Preview handoff" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Save as template" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Export episode JSON" })).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Flow & Music" }));
    expect(screen.getByRole("heading", { name: /^Scenes$/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /^Music$/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add scene" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add cue" })).toBeTruthy();
    expect(screen.getByLabelText("Constraints")).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "About constraints and timing reconciliation",
      }),
    ).toBeTruthy();
  });
});

describe("channel draft recovery", () => {
  it("preserves profile edits typed while saving and exposes a separate draft export", async () => {
    let finish!: () => void;
    studio.updateWorkspace.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    const props = { notify: vi.fn(), onDirtyChange: vi.fn() };
    const { rerender } = render(<Settings {...props} />);
    fireEvent.change(screen.getByLabelText("Channel name"), { target: { value: "Submitted channel" } });
    fireEvent.click(screen.getByRole("button", { name: "Save channel profile" }));
    fireEvent.change(screen.getByLabelText("Channel name"), { target: { value: "Newer channel direction" } });
    studio.workspace = studio.updateWorkspace.mock.calls[0][0];
    rerender(<Settings {...props} />);
    await act(async () => finish());
    expect((screen.getByLabelText("Channel name") as HTMLInputElement).value).toBe("Newer channel direction");
    expect(screen.getByText("● Unsaved profile changes")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Export unsaved profile draft" })).toBeTruthy();
    expect(props.onDirtyChange).not.toHaveBeenCalledWith(false);
  });
});

describe("readable runtime labels", () => {
  it("formats seconds, scene fractions, long videos, and invalid input", () => {
    expect(formatDuration(25)).toBe("0:25");
    expect(formatDuration(600)).toBe("10:00");
    expect(formatDuration(3661)).toBe("1:01:01");
    expect(formatDuration(5.1)).toBe("0:05.1");
    expect(formatDuration(59.99)).toBe("1:00");
    expect(formatDuration(Number.NaN)).toBe("—");
  });
});
