// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { StudioProvider, useStudio } from "./studio-provider";
import { readLocalWorkspace, writeLocalWorkspace } from "./opfs-store";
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

  it("populates conflict state on 409 and resolves using the latest remote revision", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    const baseState = createWorkspace();
    const remoteState = {
      ...baseState,
      channel: { ...baseState.channel, tagline: "Remote MCP change" },
    };
    const user = {
      id: "50000000-0000-4000-8000-000000000009",
      email: "owner@example.org",
    };
    let getCount = 0;
    let resolvedExpectedRevision: number | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, options?: RequestInit) => {
        if (input === "/api/auth")
          return Response.json({ configured: true, user });
        if (input === "/api/runs") return Response.json({ runs: [] });
        if (input === "/api/notifications")
          return Response.json({ notifications: [] });
        if (options?.method === "PUT") {
          const body = JSON.parse(options.body as string);
          if (body.expectedRevision === 2) {
            return Response.json({ error: "Conflict" }, { status: 409 });
          }
          resolvedExpectedRevision = body.expectedRevision;
          return Response.json({ revision: 6 });
        }
        getCount += 1;
        return Response.json({
          state: getCount === 1 ? baseState : remoteState,
          revision: getCount === 1 ? 2 : 5,
          runs: [],
          notifications: [],
          user,
        });
      }),
    );

    const { result } = renderHook(() => useStudio(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    const localDraft = {
      ...baseState,
      channel: { ...baseState.channel, tagline: "Local offline edit" },
    };
    await act(async () => {
      await expect(
        result.current.updateWorkspace(localDraft),
      ).rejects.toThrow("Your edits are still here");
    });

    expect(result.current.syncStatus).toBe("conflict");
    expect(result.current.conflict).toMatchObject({
      local: localDraft,
      remote: remoteState,
      remoteRevision: 5,
      baseRevision: 2,
    });

    await act(async () => {
      await result.current.resolveConflict(localDraft, "use_merged");
    });

    expect(resolvedExpectedRevision).toBe(5);
    expect(result.current.revision).toBe(6);
    expect(result.current.syncStatus).toBe("synced");
    expect(result.current.conflict).toBeNull();
    expect(result.current.workspace.channel.tagline).toBe("Local offline edit");
  });

  it("opens verified cached hybrid drafts offline and syncs when Supabase returns", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    const opfsFiles = new Map<string, string>();
    vi.stubGlobal("navigator", {
      ...navigator,
      storage: {
        getDirectory: async () => ({
          getFileHandle: async (name: string, opts?: { create?: boolean }) => {
            if (!opfsFiles.has(name) && !opts?.create) {
              throw new Error("NotFoundError");
            }
            return {
              getFile: async () => ({
                text: async () => opfsFiles.get(name) ?? "",
              }),
              createWritable: async () => {
                let buffer = "";
                return {
                  write: async (chunk: string) => {
                    buffer += chunk;
                  },
                  close: async () => {
                    opfsFiles.set(name, buffer);
                  },
                };
              },
            };
          },
        }),
      },
    });

    const user = {
      id: "50000000-0000-4000-8000-000000000010",
      email: "owner@example.org",
    };
    const cached = createWorkspace();
    cached.channel.tagline = "Saved locally while offline";
    await writeLocalWorkspace({
      userId: user.id,
      state: cached,
      baseRevision: 3,
      dirtyLocal: true,
      updatedAt: new Date().toISOString(),
    });
    let online = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, options?: RequestInit) => {
        if (input === "/api/auth")
          return Response.json({ configured: true, user });
        if (!online) return Response.json({ error: "Offline" }, { status: 503 });
        if (input === "/api/workspace" && options?.method === "PUT") {
          return Response.json({ revision: 4 });
        }
        return Response.json({
          state: cached,
          revision: 4,
          runs: [],
          notifications: [],
          user,
        });
      }),
    );

    const { result } = renderHook(() => useStudio(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.user).toEqual(user);
    expect(result.current.syncStatus).toBe("local_ahead");
    expect(result.current.workspace.channel.tagline).toBe(
      "Saved locally while offline",
    );

    online = true;
    await act(async () => {
      await result.current.syncNow();
    });
    expect(result.current.syncStatus).toBe("synced");
    expect(result.current.revision).toBe(4);
  });

  it("preserves local_ahead edits on refresh() while remote revision matches and ignores non-conflict 409 errors", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    const opfsFiles = new Map<string, string>();
    vi.stubGlobal("navigator", {
      ...navigator,
      storage: {
        getDirectory: async () => ({
          getFileHandle: async (name: string, opts?: { create?: boolean }) => {
            if (!opfsFiles.has(name) && !opts?.create) {
              throw new Error("NotFoundError");
            }
            return {
              getFile: async () => ({
                text: async () => opfsFiles.get(name) ?? "",
              }),
              createWritable: async () => {
                let buffer = "";
                return {
                  write: async (chunk: string) => {
                    buffer += chunk;
                  },
                  close: async () => {
                    opfsFiles.set(name, buffer);
                  },
                };
              },
            };
          },
        }),
      },
    });

    const user = {
      id: "50000000-0000-4000-8000-000000000011",
      email: "owner@example.org",
    };
    const localState = createWorkspace();
    localState.channel.tagline = "Local ahead draft";
    const remoteState = createWorkspace();
    remoteState.channel.tagline = "Remote server draft";

    await writeLocalWorkspace({
      userId: user.id,
      state: localState,
      baseRevision: 3,
      dirtyLocal: true,
      updatedAt: new Date().toISOString(),
    });

    let serverRevision = 3;
    let refreshedRunCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) => {
        if (input === "/api/auth") {
          return Response.json({ configured: true, user });
        }
        refreshedRunCount += 1;
        return Response.json({
          state: remoteState,
          revision: serverRevision,
          runs:
            refreshedRunCount > 1
              ? [
                  {
                    id: crypto.randomUUID(),
                    episodeId: crypto.randomUUID(),
                    status: "completed",
                    progress: 100,
                    message: "Refreshed",
                    brief: "Saved brief",
                    result: null,
                    error: null,
                    externalUrl: null,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                  },
                ]
              : [],
          notifications: [],
          user,
        });
      }),
    );

    const { result } = renderHook(() => useStudio(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.syncStatus).toBe("local_ahead");
    expect(result.current.workspace.channel.tagline).toBe("Local ahead draft");

    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.syncStatus).toBe("local_ahead");
    expect(result.current.conflict).toBeNull();
    expect(result.current.workspace.channel.tagline).toBe("Local ahead draft");
    expect(result.current.runs).toHaveLength(1);

    serverRevision = 4;
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.syncStatus).toBe("conflict");
    expect(result.current.conflict?.remoteRevision).toBe(4);
    expect(result.current.conflict?.local.channel.tagline).toBe(
      "Local ahead draft",
    );

    cleanup();
    const user2 = {
      id: "50000000-0000-4000-8000-000000000012",
      email: "owner@example.org",
    };
    const baseState = createWorkspace();
    baseState.channel.tagline = "Clean cloud state";
    const editedState = {
      ...baseState,
      channel: { ...baseState.channel, tagline: "Rejected edit" },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, options?: RequestInit) => {
        if (input === "/api/auth") {
          return Response.json({ configured: true, user: user2 });
        }
        if (input === "/api/workspace" && options?.method === "PUT") {
          return Response.json(
            {
              error: "Cancel the active run before deleting.",
              code: "ACTIVE_RUN_EXISTS",
            },
            { status: 409 },
          );
        }
        return Response.json({
          state: baseState,
          revision: 2,
          runs: [],
          notifications: [],
          user: user2,
        });
      }),
    );

    const secondHook = renderHook(() => useStudio(), { wrapper });
    await waitFor(() => expect(secondHook.result.current.isLoading).toBe(false));

    await expect(
      act(async () => {
        await secondHook.result.current.updateWorkspace(editedState);
      }),
    ).rejects.toThrow("Cancel the active run before deleting.");

    expect(secondHook.result.current.conflict).toBeNull();
    expect(secondHook.result.current.syncStatus).toBe("synced");
    expect(secondHook.result.current.workspace.channel.tagline).toBe(
      "Clean cloud state",
    );
    const localSnapshot = await readLocalWorkspace(user2.id);
    expect(localSnapshot?.dirtyLocal).toBe(false);
  });
});
