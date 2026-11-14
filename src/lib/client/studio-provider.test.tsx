// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { StudioProvider, useStudio } from "./studio-provider";
import { createWorkspace } from "@/lib/seed";
import { createEpisode, type ProductionRun } from "@/lib/domain";

const demoWrapper = ({ children }: { children: ReactNode }) => (
  <StudioProvider mode="demo">{children}</StudioProvider>
);
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("studio persistence and conflict recovery", () => {
  it("restores legacy drafts and history without deleting or rewriting the former backup", async () => {
    const legacyState = JSON.parse(JSON.stringify(createWorkspace(true)));
    legacyState.templates = legacyState.templates.filter(
      (item: { episode: { format: string } }) =>
        item.episode.format !== "long_form",
    );
    for (const episode of [
      ...legacyState.episodes,
      ...legacyState.templates.map((item: { episode: unknown }) => item.episode),
    ]) {
      delete episode.format;
      delete episode.dreamina.segments;
    }
    legacyState.channel.guidelines = "Keep my approved channel direction.";
    const now = new Date().toISOString();
    const run: ProductionRun = {
      id: crypto.randomUUID(),
      episodeId: legacyState.episodes[0].id,
      status: "queued",
      progress: 0,
      message: "Existing demo handoff",
      brief: "Original immutable brief",
      result: null,
      createdAt: now,
      updatedAt: now,
    };
    const legacy = JSON.stringify({
      state: legacyState,
      runs: [run],
      notifications: [],
      savedAt: now,
    });
    localStorage.setItem("shortforge:demo:v1", legacy);
    const { result } = renderHook(() => useStudio(), { wrapper: demoWrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.error).toBeNull();
    expect(result.current.workspace.episodes[0].format).toBe("short");
    expect(result.current.workspace.episodes[0].dreamina.segments).toEqual([]);
    expect(result.current.workspace.channel.guidelines).toBe(
      "Keep my approved channel direction.",
    );
    expect(result.current.runs).toEqual([run]);
    expect(localStorage.getItem("videlity:demo:v1")).toBeNull();
    await act(async () => {
      await result.current.updateWorkspace(result.current.workspace);
    });
    expect(localStorage.getItem("shortforge:demo:v1")).toBe(legacy);
    expect(
      JSON.parse(localStorage.getItem("videlity:demo:v1")!).state.episodes[0]
        .format,
    ).toBe("short");
  });
  it("prefers current Videlity data over the retained legacy backup", async () => {
    const state = createWorkspace(true);
    state.channel.tagline = "Latest Videlity edit";
    localStorage.setItem(
      "videlity:demo:v1",
      JSON.stringify({ state, runs: [], notifications: [] }),
    );
    localStorage.setItem("shortforge:demo:v1", "malformed legacy data");
    const { result } = renderHook(() => useStudio(), { wrapper: demoWrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.error).toBeNull();
    expect(result.current.workspace.channel.tagline).toBe("Latest Videlity edit");
  });
  it("reports damaged current data rather than silently restoring a stale legacy copy", async () => {
    localStorage.setItem("videlity:demo:v1", "malformed current data");
    const legacy = JSON.stringify({
      state: createWorkspace(true),
      runs: [],
      notifications: [],
    });
    localStorage.setItem("shortforge:demo:v1", legacy);
    const { result } = renderHook(() => useStudio(), { wrapper: demoWrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.error).toBeTruthy();
    expect(localStorage.getItem("videlity:demo:v1")).toBe(
      "malformed current data",
    );
    expect(localStorage.getItem("shortforge:demo:v1")).toBe(legacy);
  });
  it("persists a long-form landscape draft and its scene prompts across reloads", async () => {
    const first = renderHook(() => useStudio(), { wrapper: demoWrapper });
    await waitFor(() => expect(first.result.current.isLoading).toBe(false));
    const episode = createEpisode("A long-form story", undefined, "long_form");
    episode.dreamina.segments = [
      { id: crypto.randomUUID(), label: "Opening scene", prompt: "Approved shot." },
    ];
    await act(async () => {
      await first.result.current.updateWorkspace({
        ...first.result.current.workspace,
        episodes: [episode],
      });
    });
    first.unmount();
    const reopened = renderHook(() => useStudio(), { wrapper: demoWrapper });
    await waitFor(() => expect(reopened.result.current.isLoading).toBe(false));
    expect(reopened.result.current.workspace.episodes[0]).toEqual(episode);
    expect(episode.aspectRatio).toBe("16:9");
    expect(episode.durationSeconds).toBe(600);
  });
  it("rejects oversized demo handoffs without persisting an unreadable run", async () => {
    const { result } = renderHook(() => useStudio(), { wrapper: demoWrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    const state = structuredClone(result.current.workspace);
    const episode = state.episodes[0];
    episode.facts = [
      {
        id: crypto.randomUUID(),
        claim: "An isolated test claim.",
        sourceUrl: "https://science.nasa.gov/",
        verified: true,
        notes: "",
      },
    ];
    episode.dreamina.part1 = "Approved opening.";
    episode.dreamina.part2 = "Approved continuation.";
    episode.beats = episode.beats.map((beat) => ({
      ...beat,
      visual: "x".repeat(25000),
    }));
    await act(async () => {
      await result.current.updateWorkspace(state);
    });
    const before = localStorage.getItem("videlity:demo:v1");
    await act(async () => {
      await expect(result.current.queueRun(episode.id)).rejects.toThrow(
        "production brief is too large",
      );
    });
    expect(result.current.runs).toEqual([]);
    expect(localStorage.getItem("videlity:demo:v1")).toBe(before);
  });
  it("persists creator edits and restores them after reopening the demo", async () => {
    const first = renderHook(() => useStudio(), { wrapper: demoWrapper });
    await waitFor(() => expect(first.result.current.isLoading).toBe(false));
    await act(async () => {
      await first.result.current.updateWorkspace({
        ...first.result.current.workspace,
        channel: {
          ...first.result.current.workspace.channel,
          tagline: "A creator's saved direction",
        },
      });
    });
    first.unmount();
    const reopened = renderHook(() => useStudio(), { wrapper: demoWrapper });
    await waitFor(() => expect(reopened.result.current.isLoading).toBe(false));
    expect(reopened.result.current.workspace.channel.tagline).toBe(
      "A creator's saved direction",
    );
    expect(reopened.result.current.mode).toBe("demo");
  });
  it("keeps the previously saved state if browser storage fills up", async () => {
    const { result } = renderHook(() => useStudio(), { wrapper: demoWrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    const original = result.current.workspace.channel.tagline;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });
    await act(async () => {
      await expect(
        result.current.updateWorkspace({
          ...result.current.workspace,
          channel: { ...result.current.workspace.channel, tagline: "Unsaved" },
        }),
      ).rejects.toThrow("could not save");
    });
    expect(result.current.workspace.channel.tagline).toBe(original);
    expect(result.current.isSaving).toBe(false);
    expect(result.current.error).toContain("Export a backup");
  });
  it("rejects invalid imports without overwriting valid creator data", async () => {
    const { result } = renderHook(() => useStudio(), { wrapper: demoWrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    const original = result.current.workspace;
    await act(async () => {
      await expect(
        result.current.updateWorkspace({
          ...original,
          schemaVersion: 99,
        } as unknown as typeof original),
      ).rejects.toThrow();
    });
    expect(result.current.workspace).toEqual(original);
    expect(localStorage.getItem("videlity:demo:v1")).toBeNull();
  });
  it("does not issue network uploads in a demo or pretend files were stored", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const { result } = renderHook(() => useStudio(), { wrapper: demoWrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await expect(
      result.current.uploadFile(
        new File(["test"], "voice.mp3", { type: "audio/mpeg" }),
      ),
    ).rejects.toThrow("requires Supabase");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.current.workspace.resources).toHaveLength(0);
  });
  it("refreshes production data without advancing the editor's workspace revision", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    const state = createWorkspace(false);
    const user = {
      id: "50000000-0000-4000-8000-000000000001",
      email: "owner@example.org",
    };
    const run: ProductionRun = {
      id: crypto.randomUUID(),
      episodeId: crypto.randomUUID(),
      status: "completed",
      progress: 100,
      message: "Actual external result",
      brief: "Saved brief",
      result: {
        summary: "Actual output",
        outputs: [
          {
            label: "Part 1",
            kind: "video",
            url: "https://media.example.org/part1.mp4",
          },
        ],
        notes: "",
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    let savedRevision: number | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, options?: RequestInit) => {
        if (input === "/api/auth") return Response.json({ user });
        if (input === "/api/runs") return Response.json({ runs: [run] });
        if (input === "/api/notifications")
          return Response.json({ notifications: [] });
        if (options?.method === "PUT") {
          savedRevision = JSON.parse(options.body as string).expectedRevision;
          return Response.json({ error: "Conflict" }, { status: 409 });
        }
        return Response.json({
          state,
          revision: 4,
          runs: [],
          notifications: [],
          user,
        });
      }),
    );
    const cloudWrapper = ({ children }: { children: ReactNode }) => (
      <StudioProvider>{children}</StudioProvider>
    );
    const { result } = renderHook(() => useStudio(), { wrapper: cloudWrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.revision).toBe(4);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(result.current.runs).toHaveLength(1));
    expect(result.current.revision).toBe(4);
    expect(result.current.workspace).toEqual(state);
    await act(async () => {
      await expect(
        result.current.updateWorkspace({
          ...state,
          channel: { ...state.channel, tagline: "My unsaved draft" },
        }),
      ).rejects.toThrow("Your edits are still here");
    });
    expect(savedRevision).toBe(4);
    expect(result.current.workspace.channel.tagline).toBe(
      state.channel.tagline,
    );
    expect(result.current.error).toContain("before refreshing");
  });
  it("keeps the private editor closed if initial workspace loading fails", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) =>
        input === "/api/auth"
          ? Response.json({
              user: { id: "verified-owner", email: "owner@example.org" },
            })
          : Response.json(
              { error: "Workspace temporarily unavailable." },
              { status: 503 },
            ),
      ),
    );
    const wrapper = ({ children }: { children: ReactNode }) => (
      <StudioProvider>{children}</StudioProvider>
    );
    const { result } = renderHook(() => useStudio(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.user).toBeNull();
    expect(result.current.error).toContain("temporarily unavailable");
    expect(result.current.mode).toBe("cloud");
  });
  it("never imports legacy demo data into a signed-out cloud workspace", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    localStorage.setItem(
      "shortforge:demo:v1",
      JSON.stringify({ state: createWorkspace(true) }),
    );
    const fetchSpy = vi.fn(async () => Response.json({ user: null }));
    vi.stubGlobal("fetch", fetchSpy);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <StudioProvider>{children}</StudioProvider>
    );
    const { result } = renderHook(() => useStudio(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.mode).toBe("cloud");
    expect(result.current.user).toBeNull();
    expect(result.current.workspace.episodes).toEqual([]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith("/api/auth", expect.any(Object));
  });
});
