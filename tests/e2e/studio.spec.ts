import { expect, test, type Page } from "@playwright/test";

async function openIdeas(page: Page) {
  await page
    .getByRole("button", { name: "Ideas & episodes", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Ideas in motion." }),
  ).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/demo");
  await expect(
    page.getByRole("heading", { name: /Make something unexpected/ }),
  ).toBeVisible();
});

test("creates, edits, filters, and reloads a saved episode", async ({
  page,
}) => {
  const title = "Why the experiment went sideways";
  await openIdeas(page);
  await page.getByRole("button", { name: "New idea", exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: "Every Short starts somewhere.",
  });
  await dialog.getByLabel("Working title").fill(title);
  await dialog.getByRole("button", { name: "Create idea" }).click();
  await expect(
    page.getByRole("heading", { name: title, exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Core concept", { exact: true })
    .fill(
      "A surprising fact turns a simple snack into an absurd science experiment.",
    );
  await page
    .getByLabel("Opening hook", { exact: true })
    .fill("Byte has a question and a button he absolutely should not press.");
  await page
    .getByLabel("Story & unexpected twist")
    .fill(
      "Robo explains the real fact, then Cat unexpectedly solves the fictional problem.",
    );
  await page.getByLabel("Stage", { exact: true }).selectOption("scripting");
  await page.getByRole("button", { name: "Save episode", exact: true }).click();
  await expect(
    page.getByText("All changes saved", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "All ideas", exact: true }).click();
  await page.getByLabel("Search episodes").fill("sideways");
  await expect(page.getByText("1 episode", { exact: true })).toBeVisible();
  await page.getByLabel("Status", { exact: true }).selectOption("ready");
  await expect(
    page.getByRole("heading", { name: "No ideas match just yet" }),
  ).toBeVisible();
  await page.getByLabel("Status", { exact: true }).selectOption("scripting");
  await expect(
    page.getByRole("button", { name: `Open ${title}`, exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: /Make something unexpected/ }),
  ).toBeVisible();
  await openIdeas(page);
  await page
    .getByRole("button", { name: `Open ${title}`, exact: true })
    .click();
  await expect(page.getByLabel("Opening hook", { exact: true })).toHaveValue(
    "Byte has a question and a button he absolutely should not press.",
  );
  await expect(page.getByLabel("Stage", { exact: true })).toHaveValue(
    "scripting",
  );
  await expect(
    page.getByRole("button", { name: "Queue production", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByText("Add and verify a source for each educational claim.", {
      exact: true,
    }),
  ).toBeVisible();
});

test("protects unsaved episode edits when navigating away", async ({
  page,
}) => {
  await openIdeas(page);
  await page
    .getByRole("button", {
      name: "Open What if gravity took a coffee break?",
      exact: true,
    })
    .click();
  const hook = page.getByLabel("Opening hook", { exact: true });
  const original = await hook.inputValue();
  await hook.fill("This edit has not been saved yet.");
  await expect(
    page.getByText("● Unsaved changes", { exact: true }),
  ).toBeVisible();
  page.once("dialog", (dialog) => dialog.dismiss());
  await page
    .getByRole("button", { name: "Resource library", exact: true })
    .click();
  await expect(hook).toHaveValue("This edit has not been saved yet.");
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Resource library", exact: true })
    .click();
  await expect(
    page.getByRole("tablist", { name: "Episode sections" }),
  ).toHaveCount(0);
  await openIdeas(page);
  await page
    .getByRole("button", {
      name: "Open What if gravity took a coffee break?",
      exact: true,
    })
    .click();
  await expect(page.getByLabel("Opening hook", { exact: true })).toHaveValue(
    original,
  );
});

test("protects unsaved channel rules on sidebar and brand navigation", async ({
  page,
}) => {
  await page
    .getByRole("button", { name: "Channel & settings", exact: true })
    .click();
  const channelName = page.getByLabel("Channel name", { exact: true });
  await channelName.fill("Unsaved channel direction");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page
    .getByRole("button", { name: "Resource library", exact: true })
    .click();
  await expect(channelName).toHaveValue("Unsaved channel direction");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByLabel("ShortForge home", { exact: true }).click();
  await expect(channelName).toHaveValue("Unsaved channel direction");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: /Make something unexpected/ }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Channel & settings", exact: true })
    .click();
  await expect(page.getByLabel("Channel name", { exact: true })).toHaveValue(
    "Oops Protocol",
  );
});

test("keyboard tabs expose the storyboard and handoff without pretending to embed ChatGPT", async ({
  page,
}) => {
  await openIdeas(page);
  await page
    .getByRole("button", {
      name: "Open What if gravity took a coffee break?",
      exact: true,
    })
    .click();
  const creative = page.getByRole("tab", {
    name: "Creative brief",
    exact: true,
  });
  await creative.focus();
  await page.keyboard.press("ArrowRight");
  const storyboard = page.getByRole("tab", { name: "Storyboard", exact: true });
  await expect(storyboard).toBeFocused();
  await expect(storyboard).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByLabel("Visual action · Hook", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "ChatGPT handoff", exact: true })
    .click();
  const handoff = page.getByRole("dialog", {
    name: "Take the story to ChatGPT.",
  });
  await expect(handoff.getByLabel("ChatGPT production handoff")).toHaveValue(
    /Use my ShortForge companion/,
  );
  await expect(
    handoff.getByRole("link", { name: "Open ChatGPT" }),
  ).toHaveAttribute("href", "https://chatgpt.com/");
  await expect(
    handoff.getByText(/keep their own sign-in sessions/),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(handoff).not.toBeVisible();
});

test("desktop studio has no horizontal overflow and uses real counts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(page.getByText("Demo studio.", { exact: true })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflow).toBe(false);
  await expect(page.locator(".view-content")).toHaveCSS("opacity", "1");
  await page.screenshot({
    path: "test-results/studio-desktop.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Notifications", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "All quiet in the studio" }),
  ).toBeVisible();
});

test("mobile navigation opens and closes without overflow under reduced motion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page
    .getByRole("button", { name: "Open navigation", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Ideas & episodes", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Ideas in motion." }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open navigation", exact: true }),
  ).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflow).toBe(false);
  await expect(page.locator(".view-content")).toHaveCSS("opacity", "1");
  await page.screenshot({
    path: "test-results/studio-mobile.png",
    fullPage: true,
  });
});

test("mobile navigation traps keyboard focus and returns it on Escape", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const open = page.getByRole("button", {
    name: "Open navigation",
    exact: true,
  });
  await open.focus();
  await page.keyboard.press("Enter");
  const navigation = page.getByRole("complementary", {
    name: "Main navigation",
    exact: true,
  });
  await expect(
    navigation.getByLabel("ShortForge home", { exact: true }),
  ).toBeFocused();
  await expect(page.locator(".sf-workspace")).toHaveAttribute("inert", "");
  await page.keyboard.press("Shift+Tab");
  await expect(
    navigation.getByRole("button", { name: "Channel & settings", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    navigation.getByLabel("ShortForge home", { exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await expect(open).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".sf-workspace")).not.toHaveAttribute("inert", "");
});

test("a valid long episode title stays usable on a narrow screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.getByRole("button", { name: "New idea", exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: "Every Short starts somewhere.",
  });
  await dialog
    .getByLabel("Working title")
    .fill("LongCreativeWorkingTitle".repeat(8));
  await dialog.getByRole("button", { name: "Create idea" }).click();
  await expect(page.getByLabel("Episode title", { exact: true })).toHaveValue(
    "LongCreativeWorkingTitle".repeat(8),
  );
  await expect(page.locator(".view-content")).toHaveCSS("opacity", "1");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    ),
  ).toBe(false);
  await expect(
    page.getByRole("button", { name: "ChatGPT handoff", exact: true }),
  ).toBeVisible();
});
