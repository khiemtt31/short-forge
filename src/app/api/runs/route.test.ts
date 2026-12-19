import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEpisode } from "@/lib/domain";
import { createWorkspace } from "@/lib/seed";
import { HttpError } from "@/lib/server/http";

const mocks = vi.hoisted(() => ({
  requireOwner: vi.fn(),
  readWorkspace: vi.fn(),
  createRun: vi.fn(),
}));
vi.mock("@/lib/server/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/auth")>()),
  requireOwner: mocks.requireOwner,
}));
vi.mock("@/lib/server/repository", () => ({
  readWorkspace: mocks.readWorkspace,
  createRun: mocks.createRun,
  listRuns: vi.fn(),
}));
import { POST } from "./route";

const origin = "https://videlity.example.org";
const ownerId = "50000000-0000-4000-8000-000000000001";
function readyLongForm() {
  const state = createWorkspace();
  state.characters = [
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
  const episode = createEpisode("An approved deep dive", undefined, "long_form");
  episode.concept = "A sourced investigation.";
  episode.hook = "An opening question.";
  episode.synopsis = "Investigate the question, then explain the result.";
  episode.characterIds = [state.characters[0].id];
  episode.facts = [
    {
      id: crypto.randomUUID(),
      claim: "A creator-approved test claim.",
      sourceUrl: "https://science.nasa.gov/",
      verified: true,
      notes: "Test data, not an actual generated video.",
    },
  ];
  episode.beats = episode.beats.map((beat) => ({
    ...beat,
    visual: `Approved visual for ${beat.label}.`,
  }));
  episode.dreamina.segments = episode.dreamina.segments.map((segment) => ({
    ...segment,
    prompt: `Approved landscape clip plan for ${segment.label}.`,
  }));
  state.episodes = [episode];
  return state;
}
function request(episodeId: string) {
  return new Request(`${origin}/api/runs`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ episodeId }),
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", origin);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  vi.stubEnv("OWNER_EMAIL", "owner@example.org");
  mocks.requireOwner.mockResolvedValue({ user: { id: ownerId }, client: {} });
  mocks.createRun.mockResolvedValue({ id: crypto.randomUUID() });
});
afterEach(() => vi.unstubAllEnvs());

describe("format-aware production queue route", () => {
  it("snapshots long-form scenes and the landscape timeline without requiring two legacy prompts", async () => {
    const state = readyLongForm();
    const episode = state.episodes[0];
    mocks.readWorkspace.mockResolvedValue({ state, revision: 9 });
    const response = await POST(request(episode.id));
    expect(response.status).toBe(201);
    const [client, userId, episodeId, brief, revision] =
      mocks.createRun.mock.calls[0];
    expect(client).toEqual({});
    expect(userId).toBe(ownerId);
    expect(episodeId).toBe(episode.id);
    expect(revision).toBe(9);
    expect(brief).toContain("Aspect ratio: 16:9");
    expect(brief).toContain("Target runtime: 600 seconds");
    expect(brief).toContain(episode.dreamina.segments[0].prompt);
    expect(brief).toContain("not a single full-length render");
    expect(brief).not.toContain("## Google Flow Shot 1");
    expect(brief).not.toContain("## Dreamina Part 1");
  });
  it("rejects long-form production without scene prompts even if legacy prompts are filled", async () => {
    const state = readyLongForm();
    const episode = state.episodes[0];
    episode.dreamina.segments = [];
    episode.dreamina.part1 = "A legacy opening.";
    episode.dreamina.part2 = "A legacy continuation.";
    mocks.readWorkspace.mockResolvedValue({ state, revision: 9 });
    const response = await POST(request(episode.id));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: "NOT_READY" });
    expect(mocks.createRun).not.toHaveBeenCalled();
  });
  it("denies a queue attempt before reading data if owner authentication fails", async () => {
    mocks.requireOwner.mockRejectedValue(new HttpError(401, "Sign in."));
    expect((await POST(request(crypto.randomUUID()))).status).toBe(401);
    expect(mocks.readWorkspace).not.toHaveBeenCalled();
    expect(mocks.createRun).not.toHaveBeenCalled();
  });
  it("does not queue an episode outside the authenticated owner's workspace", async () => {
    mocks.readWorkspace.mockResolvedValue({
      state: readyLongForm(),
      revision: 9,
    });
    expect((await POST(request(crypto.randomUUID()))).status).toBe(404);
    expect(mocks.createRun).not.toHaveBeenCalled();
  });
});
