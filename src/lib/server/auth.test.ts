import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import {
  assertOwnerUser,
  requireOwner,
  requireSameOrigin,
  safeNextPath,
} from "./auth";

const mockedAuth = vi.hoisted(() => ({ getUser: vi.fn(), getClaims: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  getServerSupabase: async () => ({ auth: mockedAuth }),
}));

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "sb_publishable_test_value",
  );
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://shortforge.test");
  vi.stubEnv("OWNER_EMAIL", "creator@shortforge.test");
});
afterEach(() => vi.unstubAllEnvs());

const user = (overrides: Partial<User> = {}) =>
  ({
    id: "10000000-0000-4000-8000-000000000001",
    email: "creator@shortforge.test",
    email_confirmed_at: "2026-11-07T00:00:00Z",
    is_anonymous: false,
    ...overrides,
  }) as User;

describe("owner authentication", () => {
  it("accepts only the verified configured owner, case-insensitively", () => {
    expect(() =>
      assertOwnerUser(user({ email: "CREATOR@SHORTFORGE.TEST" })),
    ).not.toThrow();
    expect(() =>
      assertOwnerUser(user({ email: "other@shortforge.test" })),
    ).toThrow("restricted");
    expect(() =>
      assertOwnerUser(user({ email_confirmed_at: undefined })),
    ).toThrow("restricted");
    expect(() => assertOwnerUser(user({ is_anonymous: true }))).toThrow(
      "restricted",
    );
    vi.stubEnv("OWNER_EMAIL", "");
    expect(() => assertOwnerUser(user())).toThrow("Configure an approved");
  });
  it("accepts a second explicitly approved Google account without widening access", () => {
    vi.stubEnv(
      "OWNER_EMAIL",
      "creator@shortforge.test, approved@shortforge.test",
    );
    expect(() =>
      assertOwnerUser(user({ email: "APPROVED@SHORTFORGE.TEST" })),
    ).not.toThrow();
    expect(() =>
      assertOwnerUser(user({ email: "other@shortforge.test" })),
    ).toThrow("restricted");
  });

  it("requires an exact configured origin for mutations", () => {
    expect(() =>
      requireSameOrigin(
        new Request("https://shortforge.test/api", {
          headers: { Origin: "https://shortforge.test" },
        }),
      ),
    ).not.toThrow();
    for (const origin of [
      "https://shortforge.test.evil.test",
      "https://evil.test",
      "null",
      "",
    ])
      expect(() =>
        requireSameOrigin(
          new Request("https://shortforge.test/api", {
            headers: origin ? { Origin: origin } : {},
          }),
        ),
      ).toThrow();
    expect(() =>
      requireSameOrigin(
        new Request("https://shortforge.test/api", {
          headers: {
            Origin: "https://shortforge.test",
            "Sec-Fetch-Site": "cross-site",
          },
        }),
      ),
    ).toThrow();
  });

  it("preserves the consent return path without enabling open redirects", () => {
    expect(safeNextPath("/connect/consent?authorization_id=abc")).toBe(
      "/connect/consent?authorization_id=abc",
    );
    for (const value of [
      "https://evil.test",
      "//evil.test",
      "/\\evil.test",
      "/\r\nevil.test",
    ])
      expect(safeNextPath(value)).toBe("/");
  });

  it("rejects missing, nonowner, delegated, and mismatched browser identities", async () => {
    mockedAuth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await expect(requireOwner()).rejects.toMatchObject({ status: 401 });
    mockedAuth.getUser.mockResolvedValue({
      data: { user: user({ email: "other@shortforge.test" }) },
      error: null,
    });
    await expect(requireOwner()).rejects.toMatchObject({ status: 403 });
    mockedAuth.getUser.mockResolvedValue({
      data: { user: user() },
      error: null,
    });
    for (const claims of [
      undefined,
      { sub: "different-user" },
      { sub: user().id, client_id: "delegated-client" },
    ]) {
      mockedAuth.getClaims.mockResolvedValue({
        data: claims ? { claims } : null,
        error: null,
      });
      await expect(requireOwner()).rejects.toMatchObject({ status: 403 });
    }
    mockedAuth.getClaims.mockResolvedValue({
      data: { claims: { sub: user().id } },
      error: null,
    });
    await expect(requireOwner()).resolves.toMatchObject({
      user: { id: user().id },
    });
  });
});
