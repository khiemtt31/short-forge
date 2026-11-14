import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import {
  DEMO_KEY,
  legacyDemoSnapshot,
  readyWorkspace,
  seedDemo,
  type DemoSnapshot,
} from "./fixtures";

test("exports records and rejects malformed backups before applying a valid restore", async ({
  page,
}) => {
  await page.goto("/demo");
  await expect(
    page.getByRole("heading", { name: /Make something unexpected/ }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Channel & settings", exact: true })
    .click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON", exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(
    /^videlity-backup-\d{4}-\d{2}-\d{2}\.json$/,
  );
  const downloadedPath = await download.path();
  expect(downloadedPath).toBeTruthy();
  const exported = JSON.parse(await readFile(downloadedPath!, "utf8"));
  expect(exported.schemaVersion).toBe(1);
  expect(exported.channel.name).toBe("Oops Protocol");
  expect(exported.episodes).toHaveLength(1);
  expect(exported.episodes[0]).toMatchObject({
    format: "short",
    aspectRatio: "9:16",
    durationSeconds: 25,
    dreamina: { segments: [] },
  });
  expect(exported).not.toHaveProperty("access_token");
  expect(exported).not.toHaveProperty("runs");
  const input = page.getByLabel("Choose workspace backup", { exact: true });
  await input.setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"schemaVersion":999}'),
  });
  await expect(
    page.getByText(/This workspace backup is invalid:/),
  ).toBeVisible();
  await expect(page.getByLabel("Channel name", { exact: true })).toHaveValue(
    "Oops Protocol",
  );
  const replacement = readyWorkspace();
  replacement.channel.name = "Recovered creative studio";
  replacement.episodes = [];
  page.once("dialog", (dialog) => dialog.accept());
  await input.setInputFiles({
    name: "valid.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(replacement)),
  });
  await expect(page.getByLabel("Channel name", { exact: true })).toHaveValue(
    "Recovered creative studio",
  );
  await page
    .getByRole("button", { name: "Ideas & episodes", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "A blank page. So much possibility.",
      exact: true,
    }),
  ).toBeVisible();
});

test("restores a legacy ShortForge v1 backup with Short defaults and original creative content", async ({
  page,
}) => {
  const legacy = JSON.parse(legacyDemoSnapshot()) as DemoSnapshot;
  await page.goto("/demo");
  await expect(
    page.getByRole("heading", { name: /Make something unexpected/ }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Channel & settings", exact: true })
    .click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByLabel("Choose workspace backup", { exact: true }).setInputFiles({
    name: "shortforge-backup-2026-11-08.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(legacy.state)),
  });
  await expect
    .poll(async () => page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!)?.state.episodes[0]?.title,
      DEMO_KEY,
    ))
    .toBe("A saved ShortForge draft");
  // Read again after the asynchronous file import, not before it has applied.
  const restored = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    DEMO_KEY,
  ) as DemoSnapshot;
  expect(restored.state.episodes[0]).toMatchObject({
    format: "short",
    durationSeconds: 25,
    aspectRatio: "9:16",
    hook: legacy.state.episodes[0].hook,
    notes: legacy.state.episodes[0].notes,
    dreamina: {
      part1: legacy.state.episodes[0].dreamina.part1,
      part2: legacy.state.episodes[0].dreamina.part2,
      segments: [],
    },
  });
  expect(restored.state.episodes[0].beats).toEqual(legacy.state.episodes[0].beats);
  expect(restored.state.templates[0].episode.format).toBe("short");
  expect(restored.runs).toEqual([]);
  expect(restored.notifications).toEqual([]);
});

test("rejects invalid format, timing, scenes, and URLs without replacing a saved workspace", async ({
  page,
}) => {
  const original = readyWorkspace("long_form");
  await seedDemo(page, original);
  await page.goto("/demo");
  await expect(
    page.getByRole("heading", { name: /Make something unexpected/ }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Channel & settings", exact: true })
    .click();
  const before = await page.evaluate(
    (key) => localStorage.getItem(key),
    DEMO_KEY,
  );
  const invalidCases = [
    {
      name: "mismatched format and ratio",
      mutate: (state: DemoSnapshot["state"]) => {
        state.episodes[0].aspectRatio = "9:16";
      },
      message: "16:9 aspect ratio",
    },
    {
      name: "overlong Short",
      mutate: (state: DemoSnapshot["state"]) => {
        state.episodes[0].format = "short";
        state.episodes[0].aspectRatio = "9:16";
      },
      message: "between 5 and 180 seconds",
    },
    {
      name: "overlapping storyboard",
      mutate: (state: DemoSnapshot["state"]) => {
        state.episodes[0].beats[1].start = 15;
      },
      message: "cannot overlap",
    },
    {
      name: "duplicate scene identifiers",
      mutate: (state: DemoSnapshot["state"]) => {
        state.episodes[0].dreamina.segments[1].id =
          state.episodes[0].dreamina.segments[0].id;
      },
      message: "Duplicate Dreamina scene identifiers",
    },
    {
      name: "unsafe published URL",
      mutate: (state: DemoSnapshot["state"]) => {
        state.episodes[0].publishing.publishedUrl =
          "https://user:password@example.org/private";
      },
      message: "HTTPS URL without embedded credentials",
    },
  ];
  for (const invalid of invalidCases) {
    await test.step(invalid.name, async () => {
      const state = structuredClone(original);
      state.channel.name = "This malformed workspace must never replace the draft";
      invalid.mutate(state);
      await page.getByLabel("Choose workspace backup", { exact: true }).setInputFiles({
        name: "invalid-format-backup.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(state)),
      });
      await expect(
        page.getByRole("alert").filter({ hasText: invalid.message }),
      ).toBeVisible();
      await expect(page.getByLabel("Channel name", { exact: true })).toHaveValue(
        "Oops Protocol",
      );
      expect(await page.evaluate(
        (key) => localStorage.getItem(key),
        DEMO_KEY,
      )).toBe(before);
    });
  }
});
