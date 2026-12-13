import { test, expect } from "@playwright/test";

test.describe("private workspace entry", () => {
  test("requires configuration and never exposes a demo route", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(
      page.getByRole("button", { name: "Sign in with Google" }),
    ).toBeVisible();
    await expect(page.getByText("Explore the demo")).toHaveCount(0);
    await expect(
      page.getByText(
        "Approved Google account · Private Supabase workspace · Your ChatGPT Plus session",
        { exact: true },
      ),
    ).toBeVisible();

    const demoResponse = await page.request.get("/demo");
    expect(demoResponse.status()).toBe(404);
  });

  test("publishes indexable landing SEO metadata while keeping private routes noindex", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /index,\s*follow/,
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
      "content",
      /Videlity/,
    );
    const jsonLd = await page
      .locator('script[type="application/ld+json"]')
      .textContent();
    expect(jsonLd).toContain("SoftwareApplication");
    expect(jsonLd).toContain("Videlity");

    const robotsRes = await page.request.get("/robots.txt");
    expect(robotsRes.status()).toBe(200);
    const robotsTxt = await robotsRes.text();
    expect(robotsTxt).toContain("Allow: /");
    expect(robotsTxt).toContain("Disallow: /api/");
    expect(robotsTxt).toContain("Disallow: /connect/");
    expect(robotsTxt).toContain("Sitemap:");

    const sitemapRes = await page.request.get("/sitemap.xml");
    expect(sitemapRes.status()).toBe(200);
    expect(await sitemapRes.text()).toContain("<urlset");

    const apiRes = await page.request.get("/api/health");
    expect(apiRes.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  });
});
