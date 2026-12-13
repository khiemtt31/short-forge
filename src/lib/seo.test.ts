import { describe, expect, it } from "vitest";
import {
  buildJsonLd,
  DEFAULT_SITE_URL,
  getGoogleSiteVerification,
  getSiteUrl,
  SITE_NAME,
} from "./seo";

describe("SEO metadata helpers", () => {
  it("normalizes valid https and loopback origins and falls back safely", () => {
    expect(getSiteUrl("https://videlity.vercel.app/path?foo=1")).toBe(
      "https://videlity.vercel.app",
    );
    expect(getSiteUrl("http://localhost:3000/")).toBe("http://localhost:3000");
    expect(getSiteUrl("")).toBe(DEFAULT_SITE_URL);
    expect(getSiteUrl("not-a-url")).toBe(DEFAULT_SITE_URL);
    expect(getSiteUrl("http://videlity.vercel.app")).toBe(DEFAULT_SITE_URL);
    expect(getSiteUrl("https://user:pass@videlity.vercel.app")).toBe(
      DEFAULT_SITE_URL,
    );
  });

  it("ignores empty or placeholder Google Search Console verification tokens", () => {
    expect(getGoogleSiteVerification("")).toBeUndefined();
    expect(getGoogleSiteVerification("your-verification-token")).toBeUndefined();
    expect(getGoogleSiteVerification("abc123XYZ_token")).toBe(
      "abc123XYZ_token",
    );
  });

  it("builds valid WebSite and SoftwareApplication JSON-LD without private fields", () => {
    const schema = buildJsonLd("https://videlity.vercel.app");
    expect(schema["@context"]).toBe("https://schema.org");
    expect(schema["@graph"]).toHaveLength(2);
    expect(schema["@graph"][0].name).toBe(SITE_NAME);
    expect(schema["@graph"][0].url).toBe("https://videlity.vercel.app");
    expect(schema["@graph"][1]["@type"]).toBe("SoftwareApplication");
  });
});
