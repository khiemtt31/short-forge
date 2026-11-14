import { describe, expect, it } from "vitest";
import { errorResponse, HttpError, readJson } from "./http";

describe("API request boundaries", () => {
  it("accepts valid JSON and rejects malformed or non-JSON requests", async () => {
    const request = (body: string, type = "application/json") =>
      new Request("https://shortforge.test/api", {
        method: "POST",
        headers: { "Content-Type": type },
        body,
      });
    await expect(readJson(request('{"ok":true}'))).resolves.toEqual({
      ok: true,
    });
    await expect(readJson(request("{bad}"))).rejects.toMatchObject({
      status: 400,
    });
    await expect(readJson(request("{}", "text/plain"))).rejects.toMatchObject({
      status: 415,
    });
  });

  it("bounds streamed JSON even without Content-Length", async () => {
    const request = new Request("https://shortforge.test/api", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payload: "x".repeat(1000) }),
    });
    await expect(readJson(request, 100)).rejects.toMatchObject({ status: 413 });
  });

  it("redacts unexpected backend error details and never caches account responses", async () => {
    const response = errorResponse(new Error("secret-key=do-not-expose"));
    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.text()).not.toContain("do-not-expose");
    const known = errorResponse(
      new HttpError(409, "Reload latest state.", "WORKSPACE_CONFLICT"),
    );
    expect(await known.json()).toEqual({
      error: "Reload latest state.",
      code: "WORKSPACE_CONFLICT",
    });
  });
});
