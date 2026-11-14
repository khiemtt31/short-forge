import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEpisode } from "@/lib/domain";
import { createWorkspace } from "@/lib/seed";
import { HttpError } from "@/lib/server/http";

const mocks = vi.hoisted(() => ({
  requireOwner: vi.fn(),
  saveWorkspace: vi.fn(),
}));
vi.mock("@/lib/server/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/auth")>()),
  requireOwner: mocks.requireOwner,
}));
vi.mock("@/lib/server/repository", () => ({
  saveWorkspace: mocks.saveWorkspace,
  listNotifications: vi.fn(),
  listRuns: vi.fn(),
  readWorkspace: vi.fn(),
}));
import { PUT } from "./route";

const origin = "https://videlity.example.org";
const ownerId = "50000000-0000-4000-8000-000000000001";
const client = {};
function request(state: unknown, requestOrigin = origin) {
  return new Request(`${origin}/api/workspace`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Origin: requestOrigin },
    body: JSON.stringify({ state, expectedRevision: 7 }),
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", origin);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  vi.stubEnv("OWNER_EMAIL", "owner@example.org");
  mocks.requireOwner.mockResolvedValue({ user: { id: ownerId }, client });
  mocks.saveWorkspace.mockResolvedValue(8);
});
afterEach(() => vi.unstubAllEnvs());

describe("two-format workspace route validation", () => {
  it("saves a validated landscape draft and scene prompts under the owner revision", async () => {
    const state = createWorkspace();
    const episode = createEpisode("A fuller story", undefined, "long_form");
    episode.dreamina.segments = [
      { id: crypto.randomUUID(), label: "Opening", prompt: "Approved scene." },
    ];
    state.episodes = [episode];
    const response = await PUT(request(state));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ revision: 8 });
    expect(mocks.saveWorkspace).toHaveBeenCalledWith(client, ownerId, state, 7);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it("rejects a format/aspect mismatch instead of saving a malformed import", async () => {
    const state = createWorkspace();
    state.episodes = [createEpisode("Landscape", undefined, "long_form")];
    state.episodes[0].aspectRatio = "9:16";
    expect((await PUT(request(state))).status).toBe(400);
    expect(mocks.saveWorkspace).not.toHaveBeenCalled();
  });
  it("rejects a Shorts timeline beyond its format limit on the server", async () => {
    const state = createWorkspace();
    state.episodes = [createEpisode("Overlong Short")];
    state.episodes[0].durationSeconds = 600;
    expect((await PUT(request(state))).status).toBe(400);
    expect(mocks.saveWorkspace).not.toHaveBeenCalled();
  });
  it("accepts historical v1 Shorts input with defaults and no content rewrite", async () => {
    const state = createWorkspace();
    state.episodes = [createEpisode("My existing Short")];
    const legacy = JSON.parse(JSON.stringify(state));
    legacy.templates = legacy.templates.filter(
      (item: { episode: { format: string } }) =>
        item.episode.format !== "long_form",
    );
    for (const episode of [
      ...legacy.episodes,
      ...legacy.templates.map((item: { episode: unknown }) => item.episode),
    ]) {
      delete episode.format;
      delete episode.dreamina.segments;
    }
    const response = await PUT(request(legacy));
    expect(response.status).toBe(200);
    const saved = mocks.saveWorkspace.mock.calls[0][2];
    expect(saved.episodes[0].format).toBe("short");
    expect(saved.episodes[0].dreamina.segments).toEqual([]);
    expect(saved.episodes[0].title).toBe("My existing Short");
  });
  it("denies cross-origin writes before invoking owner or persistence helpers", async () => {
    expect(
      (await PUT(request(createWorkspace(), "https://elsewhere.example.org")))
        .status,
    ).toBe(403);
    expect(mocks.requireOwner).not.toHaveBeenCalled();
    expect(mocks.saveWorkspace).not.toHaveBeenCalled();
  });
  it("does not let the new format bypass owner authentication", async () => {
    mocks.requireOwner.mockRejectedValue(new HttpError(401, "Sign in."));
    const state = createWorkspace();
    state.episodes = [createEpisode("Private", undefined, "long_form")];
    expect((await PUT(request(state))).status).toBe(401);
    expect(mocks.saveWorkspace).not.toHaveBeenCalled();
  });
  it("preserves revision conflict responses for long-form saves", async () => {
    mocks.saveWorkspace.mockRejectedValue(
      new HttpError(409, "Workspace changed.", "WORKSPACE_CONFLICT"),
    );
    const state = createWorkspace();
    state.episodes = [createEpisode("Concurrent draft", undefined, "long_form")];
    const response = await PUT(request(state));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "WORKSPACE_CONFLICT" });
  });
});
