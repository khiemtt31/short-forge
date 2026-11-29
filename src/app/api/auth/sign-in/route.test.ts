import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  signInWithOAuth: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  getServerSupabase: vi.fn(async () => ({
    auth: {
      signInWithOAuth: mocks.signInWithOAuth,
    },
  })),
}));

import { POST } from "./route";

const origin = "https://videlity.example.org";
const ownerEmail = "owner@example.org";

function makeRequest(
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(`${origin}/api/auth/sign-in`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", origin);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  vi.stubEnv("OWNER_EMAIL", ownerEmail);

  mocks.signInWithOAuth.mockImplementation(
    async ({
      options,
    }: {
      provider: string;
      options: {
        redirectTo: string;
        skipBrowserRedirect: boolean;
        queryParams: Record<string, string>;
      };
    }) => {
      const oauthUrl = new URL(
        "https://project.supabase.co/auth/v1/authorize",
      );
      oauthUrl.searchParams.set("provider", "google");
      oauthUrl.searchParams.set("redirect_to", options.redirectTo);
      for (const [key, value] of Object.entries(options.queryParams || {})) {
        oauthUrl.searchParams.set(key, value);
      }
      return { data: { url: oauthUrl.toString() }, error: null };
    },
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/auth/sign-in", () => {
  it("returns an OAuth URL with prompt=select_account and without login_hint or owner email", async () => {
    const response = await POST(makeRequest({ next: "/studio" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");

    const payload = (await response.json()) as { url: string };
    expect(payload.url).toContain("provider=google");
    expect(payload.url).toContain("prompt=select_account");
    expect(payload.url).not.toContain("login_hint");
    expect(payload.url.toLowerCase()).not.toContain(ownerEmail);

    const parsed = new URL(payload.url);
    expect(parsed.searchParams.get("login_hint")).toBeNull();
    expect(parsed.searchParams.get("prompt")).toBe("select_account");
    expect(parsed.searchParams.get("redirect_to")).toBe(
      `${origin}/auth/callback?next=%2Fstudio`,
    );

    expect(mocks.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: {
        redirectTo: `${origin}/auth/callback?next=%2Fstudio`,
        skipBrowserRedirect: true,
        queryParams: { prompt: "select_account" },
      },
    });
  });

  it("sanitizes unsafe redirect targets in next", async () => {
    const response = await POST(makeRequest({ next: "//evil.example.org" }));
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { url: string };
    const parsed = new URL(payload.url);
    expect(parsed.searchParams.get("redirect_to")).toBe(
      `${origin}/auth/callback?next=%2F`,
    );
  });

  it("rejects cross-origin and cross-site requests before calling Supabase", async () => {
    const crossOrigin = await POST(
      makeRequest({}, { Origin: "https://attacker.example.org" }),
    );
    expect(crossOrigin.status).toBe(403);
    expect(await crossOrigin.json()).toMatchObject({ code: "ORIGIN_MISMATCH" });

    const crossSite = await POST(
      makeRequest({}, { "Sec-Fetch-Site": "cross-site" }),
    );
    expect(crossSite.status).toBe(403);
    expect(await crossSite.json()).toMatchObject({ code: "ORIGIN_MISMATCH" });

    const missingOrigin = await POST(
      new Request(`${origin}/api/auth/sign-in`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(missingOrigin.status).toBe(403);
    expect(mocks.signInWithOAuth).not.toHaveBeenCalled();
  });

  it("returns 503 when Supabase OAuth fails or omits a URL", async () => {
    mocks.signInWithOAuth.mockResolvedValue({
      data: { url: null },
      error: { message: "Provider disabled" },
    });
    const response = await POST(makeRequest({}));
    expect(response.status).toBe(503);
  });
});
