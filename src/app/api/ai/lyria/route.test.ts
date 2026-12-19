import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "@/lib/server/http";

const mocks = vi.hoisted(() => ({
  requireOwner: vi.fn(),
  readWorkspace: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("@/lib/server/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/auth")>()),
  requireOwner: mocks.requireOwner,
}));

vi.mock("@/lib/server/repository", () => ({
  readWorkspace: mocks.readWorkspace,
}));

import { POST } from "./route";

const origin = "https://videlity.example.org";
const ownerId = "50000000-0000-4000-8000-000000000001";
const episodeId = "50000000-0000-4000-8000-000000000002";
const cueId = "50000000-0000-4000-8000-000000000004";
const validBody = {
  episodeId,
  cueId,
  prompt: "Playful bouncy synth underscore for a science Short.",
  model: "lyria-3-clip-preview" as const,
};

function makeRequest(body: unknown, requestOrigin = origin) {
  return new Request(`${origin}/api/ai/lyria`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: requestOrigin },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", mocks.fetch);
  vi.stubEnv("NEXT_PUBLIC_APP_URL", origin);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  vi.stubEnv("OWNER_EMAIL", "owner@example.org");
  mocks.requireOwner.mockResolvedValue({
    user: { id: ownerId },
    client: {},
  });
  mocks.readWorkspace.mockResolvedValue({
    state: { episodes: [{ id: episodeId }] },
    revision: 1,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("POST /api/ai/lyria", () => {
  it("rejects cross-origin requests before checking owner auth", async () => {
    const response = await POST(
      makeRequest(validBody, "https://attacker.example.org"),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "ORIGIN_MISMATCH" });
    expect(mocks.requireOwner).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated callers", async () => {
    mocks.requireOwner.mockRejectedValue(
      new HttpError(401, "Sign in to continue.", "UNAUTHENTICATED"),
    );
    const response = await POST(makeRequest(validBody));
    expect(response.status).toBe(401);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("returns 503 LYRIA_API_UNCONFIGURED without fabricating audio when GEMINI_API_KEY is missing", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const response = await POST(makeRequest(validBody));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error:
        "Direct Lyria API is disabled because GEMINI_API_KEY is not configured. Use the authorized Google Flow Music browser handoff instead.",
      code: "LYRIA_API_UNCONFIGURED",
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("redacts server API keys from upstream error messages", async () => {
    const secret = "AIzaSy-super-secret-test-key";
    vi.stubEnv("GEMINI_API_KEY", secret);
    mocks.fetch.mockResolvedValue(
      Response.json(
        { error: { message: `Invalid key ${secret} provided.` } },
        { status: 400 },
      ),
    );
    const response = await POST(makeRequest(validBody));
    expect(response.status).toBe(400);
    const json = await response.json();
    expect(json.error).toContain("[redacted]");
    expect(json.error).not.toContain(secret);
  });

  it("returns base64 audio payload on successful generation", async () => {
    vi.stubEnv("GEMINI_API_KEY", "server-only-gemini-key-secret");
    mocks.fetch.mockResolvedValue(
      Response.json(
        {
          id: "interaction-123",
          output_audio: {
            data: "SUQzAw==",
            mime_type: "audio/mpeg",
          },
        },
        { status: 200 },
      ),
    );
    const response = await POST(makeRequest(validBody));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      interactionId: "interaction-123",
      episodeId,
      cueId,
      model: "lyria-3-clip-preview",
      mimeType: "audio/mpeg",
      audioBase64: "SUQzAw==",
      status: "completed",
    });
    expect(mocks.fetch).toHaveBeenCalledWith(
      "https://generativelanguage.googleapis.com/v1beta/interactions",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "x-goog-api-key": "server-only-gemini-key-secret",
        }),
      }),
    );
  });
});
