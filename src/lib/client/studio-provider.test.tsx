// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { StudioProvider, useStudio } from "./studio-provider";
import { createWorkspace } from "@/lib/seed";
import type { ProductionRun } from "@/lib/domain";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function wrapper({ children }: { children: ReactNode }) {
  return <StudioProvider>{children}</StudioProvider>;
}

describe("authenticated cloud provider", () => {
  it("never reads untrusted browser storage when signed out", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    localStorage.setItem(
      "videlity:untrusted-local-workspace",
      JSON.stringify({ state: createWorkspace() }),
    );
    const fetchSpy = vi.fn(async () => Response.json({ user: null }));
    vi.stubGlobal("fetch", fetchSpy);

    const { result } = renderHook(() => useStudio(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.mode).toBe("cloud");
    expect(result.current.user).toBeNull();
    expect(result.current.workspace.episodes).toEqual([]);
    expect(
      localStorage.getItem("videlity:untrusted-local-workspace"),
    ).not.toBeNull();
    expect(fetchSpy).toHaveBeenCalledWith("/api/auth", expect.any(Object));
  });

  it("shows configuration failure instead of opening a workspace", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          configured: false,
          user: null,
          error: "Configure Supabase and your approved Google account.",
        }),
      ),
    );

    const { result } = renderHook(() => useStudio(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.mode).toBe("cloud");
    expect(result.current.workspace.episodes).toEqual([]);
    expect(result.current.error).toContain("approved Google account");
  });

  it("refreshes production data without advancing the editor workspace revision", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    const state = createWorkspace();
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
        if (input === "/api/auth")
          return Response.json({ configured: true, user });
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

    const { result } = renderHook(() => useStudio(), { wrapper });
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
  });

  it("keeps the private editor closed if initial workspace loading fails", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) =>
        input === "/api/auth"
          ? Response.json({
              configured: true,
              user: { id: "verified-owner", email: "owner@example.org" },
            })
          : Response.json(
              { error: "Workspace temporarily unavailable." },
              { status: 503 },
            ),
      ),
    );
    const { result } = renderHook(() => useStudio(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.user).toBeNull();
    expect(result.current.error).toContain("temporarily unavailable");
    expect(result.current.mode).toBe("cloud");
  });
});
