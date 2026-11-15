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
});
