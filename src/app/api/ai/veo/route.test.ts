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

import { GET, POST } from "./route";

const origin = "https://videlity.example.org";
const ownerId = "50000000-0000-4000-8000-000000000001";
const episodeId = "50000000-0000-4000-8000-000000000002";
const sceneId = "50000000-0000-4000-8000-000000000003";
const validBody = {
  episodeId,
  sceneId,
  prompt: "Slow vertical macro shot of a glass beaker glowing softly.",
  aspectRatio: "9:16" as const,
  durationSeconds: 6,
};

function makeRequest(body: unknown, requestOrigin = origin) {
  return new Request(`${origin}/api/ai/veo`, {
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

describe("POST /api/ai/veo", () => {
  it("rejects cross-origin requests before checking owner auth or calling Google", async () => {
    const response = await POST(
      makeRequest(validBody, "https://attacker.example.org"),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "ORIGIN_MISMATCH" });
    expect(mocks.requireOwner).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated callers before reading env or calling Google", async () => {
    mocks.requireOwner.mockRejectedValue(
      new HttpError(401, "Sign in to continue.", "UNAUTHENTICATED"),
    );
    const response = await POST(makeRequest(validBody));
    expect(response.status).toBe(401);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("returns 503 VEO_API_UNCONFIGURED without fabricating outputs when GEMINI_API_KEY is absent or placeholder", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const response = await POST(makeRequest(validBody));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error:
        "Direct Veo API is disabled because GEMINI_API_KEY is not configured. Use the authorized Google Flow / Veo browser handoff instead.",
      code: "VEO_API_UNCONFIGURED",
    });

    vi.stubEnv("GEMINI_API_KEY", "your-gemini-key");
    const placeholderRes = await POST(makeRequest(validBody));
    expect(placeholderRes.status).toBe(503);
    expect(await placeholderRes.json()).toMatchObject({
      code: "VEO_API_UNCONFIGURED",
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("rejects non-JSON content types before reading GEMINI_API_KEY", async () => {
    vi.stubEnv("GEMINI_API_KEY", "server-only-gemini-key-secret");
    const response = await POST(
      new Request(`${origin}/api/ai/veo`, {
        method: "POST",
        headers: { "Content-Type": "text/plain", Origin: origin },
        body: "prompt=test",
      }),
    );
    expect(response.status).toBe(415);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("rejects malformed payloads before calling Google", async () => {
    vi.stubEnv("GEMINI_API_KEY", "server-only-gemini-key-secret");
    expect(
      (await POST(makeRequest({ ...validBody, prompt: "   " }))).status,
    ).toBe(400);
    expect(
      (await POST(makeRequest({ ...validBody, aspectRatio: "4:3" }))).status,
    ).toBe(400);
    expect(
      (await POST(makeRequest({ ...validBody, durationSeconds: 12 }))).status,
    ).toBe(400);
    expect(
      (await POST(makeRequest({ ...validBody, episodeId: "not-a-uuid" })))
        .status,
    ).toBe(400);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("submits validated jobs to the official Veo 2 predictLongRunning endpoint with x-goog-api-key server-side only", async () => {
    const secretKey = "server-only-gemini-key-secret";
    vi.stubEnv("GEMINI_API_KEY", secretKey);
    mocks.fetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          name: "models/veo-2.0-generate-001/operations/op-123",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const response = await POST(makeRequest(validBody));
    expect(response.status).toBe(202);
    expect(response.headers.get("cache-control")).toContain("no-store");

    const payload = await response.json();
    expect(payload).toEqual({
      operationName: "models/veo-2.0-generate-001/operations/op-123",
      episodeId,
      sceneId,
      model: "veo-2.0-generate-001",
      status: "submitted",
    });
    expect(JSON.stringify(payload)).not.toContain(secretKey);

    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = mocks.fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/veo-2.0-generate-001:predictLongRunning",
    );
    expect(url).not.toContain(secretKey);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      "Content-Type": "application/json",
      "x-goog-api-key": secretKey,
    });
    expect(JSON.parse(String(init.body))).toEqual({
      instances: [{ prompt: validBody.prompt }],
      parameters: {
        aspectRatio: "9:16",
        durationSeconds: 6,
        sampleCount: 1,
      },
    });
  });

  it("returns structured errors without exposing GEMINI_API_KEY when Google rejects or returns malformed data", async () => {
    const secretKey = "server-only-gemini-key-secret";
    vi.stubEnv("GEMINI_API_KEY", secretKey);

    mocks.fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: { message: `Invalid prompt near ${secretKey}` },
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      ),
    );
    const badPrompt = await POST(makeRequest(validBody));
    expect(badPrompt.status).toBe(400);
    const badBody = await badPrompt.json();
    expect(badBody).toMatchObject({ code: "VEO_API_REJECTED" });
    expect(JSON.stringify(badBody)).not.toContain(secretKey);

    mocks.fetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: "Quota exceeded" } }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const rateLimited = await POST(makeRequest(validBody));
    expect(rateLimited.status).toBe(429);
    expect(await rateLimited.json()).toMatchObject({
      code: "VEO_API_RATE_LIMITED",
    });

    mocks.fetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ unexpected: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const malformed = await POST(makeRequest(validBody));
    expect(malformed.status).toBe(502);
    expect(await malformed.json()).toMatchObject({
      code: "VEO_API_INVALID_RESPONSE",
    });

    mocks.fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: { message: `Denied for ${secretKey}` } }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      ),
    );
    const denied = await POST(makeRequest(validBody));
    expect(denied.status).toBe(502);
    const deniedBody = await denied.json();
    expect(deniedBody).toMatchObject({ code: "VEO_API_REJECTED" });
    expect(JSON.stringify(deniedBody)).not.toContain(secretKey);

    mocks.fetch.mockRejectedValueOnce(new Error("Upstream network error"));
    const unreachable = await POST(makeRequest(validBody));
    expect(unreachable.status).toBe(502);
    expect(await unreachable.json()).toMatchObject({
      code: "VEO_API_UNREACHABLE",
    });
  });

  it("returns 404 when the requested episode is missing from the workspace", async () => {
    vi.stubEnv("GEMINI_API_KEY", "server-only-gemini-key");
    mocks.readWorkspace.mockResolvedValueOnce({
      state: { episodes: [] },
      revision: 1,
    });

    const response = await POST(makeRequest(validBody));
    expect(response.status).toBe(404);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("polls Veo operation status cleanly and redacts server secrets", async () => {
    const operationName = "models/veo-2.0-generate-001/operations/op-123";
    const pollUrl = `${origin}/api/ai/veo?operationName=${encodeURIComponent(operationName)}`;

    const badOp = await GET(
      new Request(`${origin}/api/ai/veo?operationName=bad/op`),
    );
    expect(badOp.status).toBe(400);

    const unconfigured = await GET(new Request(pollUrl));
    expect(unconfigured.status).toBe(503);
    expect(await unconfigured.json()).toMatchObject({
      code: "VEO_API_UNCONFIGURED",
    });

    const secretKey = "server-only-gemini-key-secret";
    vi.stubEnv("GEMINI_API_KEY", secretKey);

    mocks.fetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ name: operationName, done: false }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const running = await GET(new Request(pollUrl));
    expect(running.status).toBe(200);
    expect(await running.json()).toEqual({
      operationName,
      done: false,
      status: "running",
    });

    mocks.fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          name: operationName,
          done: true,
          response: {
            generateVideoResponse: {
              generatedSamples: [
                {
                  video: {
                    uri: "https://storage.googleapis.com/videlity-veo/take-1.mp4",
                  },
                },
              ],
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const completed = await GET(new Request(pollUrl));
    expect(completed.status).toBe(200);
    expect(await completed.json()).toEqual({
      operationName,
      done: true,
      status: "completed",
      outputUrl: "https://storage.googleapis.com/videlity-veo/take-1.mp4",
    });

    mocks.fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          name: operationName,
          done: true,
          error: { message: `Generation failed using ${secretKey}` },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const failed = await GET(new Request(pollUrl));
    expect(failed.status).toBe(200);
    const failedBody = await failed.json();
    expect(failedBody).toEqual({
      operationName,
      done: true,
      status: "failed",
      error: "Generation failed using [redacted]",
    });
    expect(JSON.stringify(failedBody)).not.toContain(secretKey);

    const [calledUrl, calledInit] = mocks.fetch.mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(calledUrl).toBe(
      `https://generativelanguage.googleapis.com/v1beta/${operationName}`,
    );
    expect(calledInit.headers).toEqual({
      "x-goog-api-key": secretKey,
    });
  });
});
