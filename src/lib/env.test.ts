import { afterEach, describe, expect, it, vi } from "vitest";
import { getPublicEnv, isPrivilegedPublicKey } from "./env";

afterEach(() => vi.unstubAllEnvs());

describe("environment safety", () => {
  it("rejects modern secret keys and non-anon JWTs from public configuration", () => {
    const jwt = (role: string) =>
      `header.${btoa(JSON.stringify({ role }))}.signature`;
    expect(isPrivilegedPublicKey("sb_secret_this_is_server_only")).toBe(true);
    expect(isPrivilegedPublicKey(jwt("service_role"))).toBe(true);
    expect(isPrivilegedPublicKey(jwt("authenticated"))).toBe(true);
    expect(isPrivilegedPublicKey(jwt("anon"))).toBe(false);
    expect(isPrivilegedPublicKey("sb_publishable_this_is_public")).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "sb_secret_this_is_server_only",
    );
    expect(getPublicEnv()).toBeNull();
  });

  it("does not enable cloud mode for placeholders or insecure nonlocal URLs", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://YOUR-PROJECT.supabase.co");
    vi.stubEnv(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "sb_publishable_valid_test",
    );
    expect(getPublicEnv()).toBeNull();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://project.supabase.co");
    expect(getPublicEnv()).toBeNull();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://shortforge.test");
    expect(getPublicEnv()?.appUrl).toBe("https://shortforge.test");
  });
});
