import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import type { Episode, Workspace } from "../../src/lib/domain";
import {
  DEMO_KEY,
  readyWorkspace,
  seedDemo,
  type DemoSnapshot,
} from "./fixtures";

async function openDemo(page: Page) {
  await page.goto("/demo");
  await expect(
    page.getByRole("heading", { name: /Make something unexpected/ }),
  ).toBeVisible();
}

async function openIdeas(page: Page) {
  const navigation = page.getByRole("button", {
    name: "Open navigation",
    exact: true,
  });
  if (await navigation.isVisible()) await navigation.click();
  await page
    .getByRole("button", { name: "Ideas & episodes", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Ideas in motion." }),
  ).toBeVisible();
}

async function openEpisode(page: Page, title: string) {
  await openIdeas(page);
  await page.getByRole("button", { name: `Open ${title}`, exact: true }).click();
  await expect(page.getByLabel("Episode title", { exact: true })).toHaveValue(
    title,
  );
}

async function savedDemo(page: Page): Promise<DemoSnapshot> {
  return page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    DEMO_KEY,
  );
}

async function exportEpisode(page: Page): Promise<Episode> {
  const pending = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export episode JSON", exact: true })
    .click();
  const download = await pending;
  const path = await download.path();
  expect(path).toBeTruthy();
  return JSON.parse(await readFile(path!, "utf8"));
}

async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  )).toBe(false);
  await expect(page.locator(".view-content")).toHaveCSS("opacity", "1");
}

test("creates a long-form idea, edits beats beyond 180 seconds and scene prompts, and reloads its saved format", async ({
  page,
}) => {
  await openDemo(page);
  await page.getByRole("button", { name: "New idea", exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: "Every video starts somewhere.",
  });
  await expect(dialog.getByLabel("Video format", { exact: true })).toHaveValue(
    "short",
  );
  await dialog.getByLabel("Video format", { exact: true }).selectOption("long_form");
  await expect(dialog.getByText(/16:9, starting at 10:00/)).toBeVisible();
  await expect(
    dialog.getByRole("option", { name: "The Oops Protocol formula", exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("option", { name: "The Oops Protocol deep dive", exact: true }),
  ).toHaveCount(1);
  const title = "A longer investigation into questionable science";
  await dialog.getByLabel("Working title", { exact: true }).fill(title);
  await dialog.getByRole("button", { name: "Create idea", exact: true }).click();
  await expect(page.getByLabel("Video format", { exact: true })).toHaveValue(
    "long_form",
  );
  await expect(page.getByLabel("Duration in seconds", { exact: true })).toHaveValue(
    "600",
  );
  await expect(page.getByLabel("Duration in seconds", { exact: true })).toHaveAttribute(
    "max", "43200",
  );
  await page.getByLabel("Duration in seconds", { exact: true }).fill("720");
  await page.getByLabel("Opening hook", { exact: true }).fill(
    "One small button launches a twelve-minute investigation.",
  );
  await page.getByRole("tab", { name: "Storyboard", exact: true }).click();
  await expect(page.getByLabel("End (s)", { exact: true }).nth(2)).toHaveValue("330");
  await page.getByLabel("End (s)", { exact: true }).nth(2).fill("320");
  await page.getByLabel("End (s)", { exact: true }).last().fill("720");
  await page.getByLabel("Visual action · Sourced explanation", { exact: true }).fill(
    "Robo explains the researched evidence using landscape diagrams.",
  );
  await page.getByRole("tab", { name: "Dreamina prompts", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Long-form scene prompts", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Scene 1 label", { exact: true }).fill("The opening question");
  await page.getByLabel("Scene 1 prompt", { exact: true }).fill(
    "16:9 landscape, approved cast, supported-length opening clips for external assembly.",
  );
  await page.getByRole("button", { name: "Add scene prompt", exact: true }).click();
  await page.getByLabel("Scene 7 label", { exact: true }).fill("Temporary ending");
  await page.getByLabel("Scene 7 prompt", { exact: true }).fill(
    "Keep this scene when removal is cancelled.",
  );
  page.once("dialog", (confirmation) => confirmation.dismiss());
  await page.getByRole("button", { name: "Remove scene prompt 7", exact: true }).click();
  await expect(page.getByLabel("Scene 7 prompt", { exact: true })).toHaveValue(
    "Keep this scene when removal is cancelled.",
  );
  page.once("dialog", (confirmation) => confirmation.accept());
  await page.getByRole("button", { name: "Remove scene prompt 7", exact: true }).click();
  await expect(page.getByLabel("Scene 7 prompt", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Add scene prompt", exact: true }).click();
  await page.getByLabel("Scene 7 label", { exact: true }).fill("Closing assembly");
  await page.getByLabel("Scene 7 prompt", { exact: true }).fill(
    "Assemble the actual supported-length clips, narration, captions, and approved outro.",
  );
  await page.getByRole("button", { name: "Save episode", exact: true }).click();
  await expect(page.getByText("All changes saved", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("tab", { name: "Dreamina prompts", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  const saved = (await savedDemo(page)).state.episodes.find(
    (episode) => episode.title === title,
  )!;
  expect(saved).toMatchObject({
    format: "long_form", aspectRatio: "16:9", durationSeconds: 720,
  });
  expect(saved.dreamina.segments).toHaveLength(7);
  expect(saved.beats[2].end).toBe(320);
  expect(saved.beats.at(-1)?.end).toBe(720);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: /Make something unexpected/ }),
  ).toBeVisible();
  await openEpisode(page, title);
  await expect(page.getByLabel("Video format", { exact: true })).toHaveValue("long_form");
  await expect(page.getByLabel("Duration in seconds", { exact: true })).toHaveValue("720");
  await expect(page.getByLabel("Opening hook", { exact: true })).toHaveValue(saved.hook);
  await page.getByRole("tab", { name: "Storyboard", exact: true }).click();
  await expect(page.getByLabel("End (s)", { exact: true }).nth(2)).toHaveValue("320");
  await expect(page.getByLabel("End (s)", { exact: true }).last()).toHaveValue("720");
  await page.getByRole("tab", { name: "Dreamina prompts", exact: true }).click();
  await expect(page.getByLabel("Scene 1 prompt", { exact: true })).toHaveValue(
    saved.dreamina.segments[0].prompt,
  );
  await expect(page.getByLabel("Scene 7 label", { exact: true })).toHaveValue("Closing assembly");
  await page.getByRole("button", { name: "All ideas", exact: true }).click();
  await page.getByLabel("Format", { exact: true }).selectOption("short");
  await expect(page.getByRole("button", { name: `Open ${title}`, exact: true })).toHaveCount(0);
  await page.getByLabel("Format", { exact: true }).selectOption("long_form");
  await expect(page.getByRole("button", { name: `Open ${title}`, exact: true })).toContainText(
    /YouTube video.*12:00.*16:9/,
  );
  await expect(page.getByText("1 episode", { exact: true })).toBeVisible();
});

test("an invalid switch to Short preserves runtime, beats, both prompt styles, and unsaved content", async ({
  page,
}) => {
  const workspace = readyWorkspace("long_form");
  const episode = workspace.episodes[0];
  await seedDemo(page, workspace);
  await openDemo(page);
  await openEpisode(page, episode.title);
  const before = await page.evaluate((key) => localStorage.getItem(key), DEMO_KEY);
  const hook = "An unsaved opening that must survive an invalid format switch.";
  await page.getByLabel("Opening hook", { exact: true }).fill(hook);
  await page.getByLabel("Video format", { exact: true }).selectOption("short");
  await expect(page.getByLabel("Duration in seconds", { exact: true })).toHaveValue("600");
  await expect(page.getByLabel("Duration in seconds", { exact: true })).toHaveAttribute(
    "aria-invalid", "true",
  );
  await expect(page.getByText(/Nothing is automatically shortened or rewritten/)).toBeVisible();
  await page.getByRole("button", { name: "Save episode", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "between 5 and 180 seconds" }),
  ).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), DEMO_KEY)).toBe(before);
  await expect(page.getByLabel("Opening hook", { exact: true })).toHaveValue(hook);
  await expect(page.getByText("● Unsaved changes", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Dreamina prompts", exact: true }).click();
  await expect(page.getByLabel("Dreamina Part 1 prompt", { exact: true })).toHaveValue(
    episode.dreamina.part1,
  );
  await expect(page.getByLabel("Dreamina Part 2 prompt", { exact: true })).toHaveValue(
    episode.dreamina.part2,
  );
  await expect(page.getByLabel("Scene 1 prompt", { exact: true })).toHaveValue(
    episode.dreamina.segments[0].prompt,
  );
  await page.getByRole("tab", { name: "Storyboard", exact: true }).click();
  for (const [index, beat] of episode.beats.entries()) {
    await expect(page.getByLabel("Start (s)", { exact: true }).nth(index)).toHaveValue(String(beat.start));
    await expect(page.getByLabel("End (s)", { exact: true }).nth(index)).toHaveValue(String(beat.end));
  }
  await page.getByRole("tab", { name: "Creative brief", exact: true }).click();
  await page.getByLabel("Video format", { exact: true }).selectOption("long_form");
  await page.getByRole("button", { name: "Save episode", exact: true }).click();
  await expect(page.getByText("All changes saved", { exact: true })).toBeVisible();
  const saved = (await savedDemo(page)).state.episodes[0];
  expect(saved).toMatchObject({
    format: "long_form", aspectRatio: "16:9", durationSeconds: 600, hook,
  });
  expect(saved.beats).toEqual(episode.beats);
  expect(saved.dreamina).toEqual(episode.dreamina);
  await page.getByRole("tab", { name: "Dreamina prompts", exact: true }).click();
  await expect(page.getByLabel("Dreamina Part 1 prompt", { exact: true })).not.toBeVisible();
  await page.getByText(
    "Preserved Short prompts · not used for long-form readiness", { exact: true },
  ).click();
  await expect(page.getByLabel("Dreamina Part 1 prompt", { exact: true })).toHaveValue(
    episode.dreamina.part1,
  );
});

test("rejects overlapping and out-of-runtime long-form beats without losing the working timeline", async ({
  page,
}) => {
  const workspace = readyWorkspace("long_form");
  await seedDemo(page, workspace);
  await openDemo(page);
  await openEpisode(page, workspace.episodes[0].title);
  await page.getByRole("tab", { name: "Storyboard", exact: true }).click();
  const before = await page.evaluate((key) => localStorage.getItem(key), DEMO_KEY);
  await page.getByLabel("Start (s)", { exact: true }).nth(1).fill("15");
  await page.getByRole("button", { name: "Save episode", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "cannot overlap" }),
  ).toBeVisible();
  await expect(page.getByLabel("Start (s)", { exact: true }).nth(1)).toHaveValue("15");
  expect(await page.evaluate((key) => localStorage.getItem(key), DEMO_KEY)).toBe(before);
  await page.getByLabel("Start (s)", { exact: true }).nth(1).fill("30");
  await page.getByLabel("End (s)", { exact: true }).last().fill("601");
  await page.getByRole("button", { name: "Save episode", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Beats must fit the episode duration" }),
  ).toBeVisible();
  await expect(page.getByLabel("End (s)", { exact: true }).last()).toHaveValue("601");
  expect(await page.evaluate((key) => localStorage.getItem(key), DEMO_KEY)).toBe(before);
  await page.getByLabel("End (s)", { exact: true }).last().fill("600");
  await page.getByRole("button", { name: "Save episode", exact: true }).click();
  await expect(page.getByText("All changes saved", { exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Storyboard", exact: true })).toHaveAttribute(
    "aria-selected", "true",
  );
  expect((await savedDemo(page)).state.episodes[0].beats).toEqual(workspace.episodes[0].beats);
});

test("long-form templates, duplicates, episode exports, and backups retain format while resetting publication results", async ({
  page,
}) => {
  const workspace = readyWorkspace("long_form");
  const original = workspace.episodes[0];
  original.status = "published";
  original.publishing.scheduledAt = "2026-11-14T10:00";
  original.publishing.publishedUrl = "https://www.youtube.com/watch?v=fixture";
  original.metrics = { views: 1234, likes: 99, retention: 73 };
  await seedDemo(page, workspace);
  await openDemo(page);
  await openEpisode(page, original.title);
  await page.getByRole("button", { name: "Save as template", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Bottle the good formula." });
  const templateName = "The landscape investigation formula";
  await dialog.getByLabel("Template name", { exact: true }).fill(templateName);
  await dialog.getByRole("button", { name: "Save template", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole("button", { name: "Templates", exact: true }).click();
  const template = page.getByRole("article").filter({
    has: page.getByRole("heading", { name: templateName, exact: true }),
  });
  await expect(template).toContainText(/YouTube video.*16:9.*10:00/);
  await template.getByRole("button", { name: "Use template", exact: true }).click();
  const reused = await exportEpisode(page);
  expect(reused).toMatchObject({
    title: `${original.title} (new idea)`,
    format: "long_form", aspectRatio: "16:9", durationSeconds: 600, status: "idea",
    publishing: { scheduledAt: "", publishedUrl: "" },
    metrics: { views: 0, likes: 0, retention: 0 },
  });
  expect(reused.id).not.toBe(original.id);
  expect(reused.beats).toEqual(original.beats);
  expect(reused.dreamina).toEqual(original.dreamina);
  await page.getByRole("button", { name: "All ideas", exact: true }).click();
  await page.getByRole("button", { name: `Duplicate ${original.title}`, exact: true }).click();
  const duplicated = await exportEpisode(page);
  expect(duplicated).toMatchObject({
    title: `${original.title} (copy)`,
    format: "long_form", aspectRatio: "16:9", durationSeconds: 600, status: "idea",
    publishing: { scheduledAt: "", publishedUrl: "" },
    metrics: { views: 0, likes: 0, retention: 0 },
  });
  expect(duplicated.id).not.toBe(original.id);
  expect(duplicated.dreamina).toEqual(original.dreamina);
  await page.getByRole("button", { name: "All ideas", exact: true }).click();
  await page.getByRole("button", { name: "New idea", exact: true }).click();
  const creation = page.getByRole("dialog", { name: "Every video starts somewhere." });
  await creation.getByLabel("Video format", { exact: true }).selectOption("long_form");
  await creation.getByLabel("Start from a template", { exact: true }).selectOption({ label: templateName });
  await creation.getByLabel("Video format", { exact: true }).selectOption("short");
  await expect(creation.getByLabel("Start from a template", { exact: true })).toHaveValue("");
  await creation.getByLabel("Video format", { exact: true }).selectOption("long_form");
  await creation.getByLabel("Start from a template", { exact: true }).selectOption({ label: templateName });
  await creation.getByLabel("Working title", { exact: true }).fill("A new landscape investigation");
  await creation.getByRole("button", { name: "Create idea", exact: true }).click();
  await expect(page.getByLabel("Video format", { exact: true })).toHaveValue("long_form");
  await expect(page.getByLabel("Duration in seconds", { exact: true })).toHaveValue("600");
  await page.getByRole("button", { name: "Channel & settings", exact: true }).click();
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON", exact: true }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(/^videlity-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const path = await download.path();
  const backup = JSON.parse(await readFile(path!, "utf8")) as Workspace;
  expect(backup.episodes).toHaveLength(4);
  expect(backup.episodes.every((episode) =>
    episode.format === "long_form" && episode.aspectRatio === "16:9" &&
    episode.durationSeconds === 600 && episode.dreamina.segments.length === 6,
  )).toBe(true);
  expect(backup.templates.find((item) => item.name === templateName)?.episode).toEqual(original);
  expect(backup.episodes.find((episode) => episode.id === original.id)).toEqual(original);
});

for (const viewport of [
  { name: "desktop", width: 1440, height: 1000 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test(`${viewport.name} long-form storyboard and scene editor support keyboard and reduced motion without overflow`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const workspace = readyWorkspace("long_form");
    const episode = workspace.episodes[0];
    episode.title = "A landscape investigation, from question to final assembly";
    episode.beats = [
      { ...episode.beats[0], end: 210 },
      { ...episode.beats[5], start: 210 },
    ];
    episode.dreamina.segments = [
      episode.dreamina.segments[0], episode.dreamina.segments[5],
    ];
    await seedDemo(page, workspace);
    await openDemo(page);
    expect(await page.evaluate(
      () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    )).toBe(true);
    await openEpisode(page, episode.title);
    await page.getByLabel("Duration in seconds", { exact: true }).fill("720");
    await page.getByRole("tab", { name: "Creative brief", exact: true }).focus();
    await page.keyboard.press("ArrowRight");
    const storyboard = page.getByRole("tab", { name: "Storyboard", exact: true });
    await expect(storyboard).toBeFocused();
    await expect(storyboard).toHaveAttribute("aria-selected", "true");
    await page.getByLabel("End (s)", { exact: true }).first().fill("240");
    await page.getByLabel("Start (s)", { exact: true }).last().fill("240");
    await page.getByLabel("End (s)", { exact: true }).last().fill("660");
    await page.getByRole("button", { name: "Save episode", exact: true }).click();
    await expect(page.getByText("All changes saved", { exact: true })).toBeVisible();
    await expect(storyboard).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("img", {
      name: "Episode timeline preview, target 12:00. Exact times are editable below.",
      exact: true,
    })).toBeVisible();
    await expectNoOverflow(page);
    await page.getByRole("button", { name: "Dismiss notification", exact: true }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    if (viewport.name === "desktop")
      await expect(page.getByLabel("Videlity home", { exact: true })).toBeInViewport();
    await page.screenshot({
      path: `test-results/long-editor-${viewport.name}-storyboard-viewport.png`,
    });
    await page.screenshot({
      path: `test-results/long-editor-${viewport.name}-storyboard.png`,
      fullPage: true,
    });
    await storyboard.focus();
    await page.keyboard.press("ArrowRight");
    const dreamina = page.getByRole("tab", { name: "Dreamina prompts", exact: true });
    await expect(dreamina).toBeFocused();
    await expect(dreamina).toHaveAttribute("aria-selected", "true");
    const label = page.getByLabel("Scene 1 label", { exact: true });
    await label.fill("The opening landscape experiment");
    await label.focus();
    await page.keyboard.press("Tab");
    const prompt = page.getByLabel("Scene 1 prompt", { exact: true });
    await expect(prompt).toBeFocused();
    await prompt.fill("16:9, approved character continuity, real supported-length clips; assemble the twelve-minute final externally.");
    await page.getByRole("button", { name: "Add scene prompt", exact: true }).focus();
    await page.keyboard.press("Enter");
    await page.getByLabel("Scene 3 label", { exact: true }).fill("External assembly");
    await page.getByLabel("Scene 3 prompt", { exact: true }).fill(
      "Review actual clips, narration, captions, transitions, and the existing outro.",
    );
    await page.getByRole("button", { name: "Save episode", exact: true }).click();
    await expect(page.getByText("All changes saved", { exact: true })).toBeVisible();
    await expect(dreamina).toHaveAttribute("aria-selected", "true");
    await expectNoOverflow(page);
    await page.getByRole("button", { name: "Dismiss notification", exact: true }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    if (viewport.name === "desktop")
      await expect(page.getByLabel("Videlity home", { exact: true })).toBeInViewport();
    await page.screenshot({
      path: `test-results/long-editor-${viewport.name}-scenes-viewport.png`,
    });
    await page.screenshot({
      path: `test-results/long-editor-${viewport.name}-scenes.png`,
      fullPage: true,
    });
    const saved = (await savedDemo(page)).state.episodes[0];
    expect(saved.beats.map((beat) => [beat.start, beat.end])).toEqual([[0, 240], [240, 660]]);
    expect(saved.dreamina.segments).toHaveLength(3);
  });
}
