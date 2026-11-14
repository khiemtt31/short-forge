import { expect, test } from "@playwright/test";
import {
  DEMO_KEY,
  LEGACY_DEMO_KEY,
  legacyDemoSnapshot,
  readyWorkspace,
  seedDemo,
  type DemoSnapshot,
} from "./fixtures";

test("loads a legacy v1 draft and history, saves under Videlity, and leaves the original untouched", async ({
  page,
}) => {
  const original = legacyDemoSnapshot();
  const legacy = JSON.parse(original) as DemoSnapshot;
  await page.addInitScript(
    ({ key, value }) => {
      if (localStorage.getItem(key) === null)
        localStorage.setItem(key, value);
    },
    { key: LEGACY_DEMO_KEY, value: original },
  );
  await page.goto("/demo");
  await expect(
    page.getByRole("heading", { name: /Make something unexpected/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Notifications, 1 unread", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Ideas & episodes", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Open A saved ShortForge draft", exact: true })
    .click();
  await expect(page.getByLabel("Opening hook", { exact: true })).toHaveValue(
    legacy.state.episodes[0].hook,
  );
  await expect(page.getByLabel("Creator notes", { exact: true })).toHaveValue(
    legacy.state.episodes[0].notes,
  );
  await page
    .getByLabel("Creator notes", { exact: true })
    .fill("A legacy idea, safely updated in Videlity.");
  await page.getByRole("button", { name: "Save episode", exact: true }).click();
  await expect(
    page.getByText("All changes saved", { exact: true }),
  ).toBeVisible();

  const saved = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    DEMO_KEY,
  ) as DemoSnapshot;
  expect(saved.state.episodes[0]).toMatchObject({
    title: "A saved ShortForge draft",
    format: "short",
    aspectRatio: "9:16",
    durationSeconds: 25,
    dreamina: {
      part1: legacy.state.episodes[0].dreamina.part1,
      part2: legacy.state.episodes[0].dreamina.part2,
      segments: [],
    },
    metrics: legacy.state.episodes[0].metrics,
    notes: "A legacy idea, safely updated in Videlity.",
  });
  expect(saved.state.episodes[0].beats).toEqual(legacy.state.episodes[0].beats);
  expect(saved.state.episodes[0].checklist).toEqual(
    legacy.state.episodes[0].checklist,
  );
  expect(saved.state.episodes[0].publishing).toEqual(
    legacy.state.episodes[0].publishing,
  );
  expect(saved.state.templates[0].episode.format).toBe("short");
  expect(saved.state.templates[0].episode.dreamina.segments).toEqual([]);
  expect(saved.runs).toEqual(legacy.runs);
  expect(saved.notifications).toEqual(legacy.notifications);
  expect(await page.evaluate(
    (key) => localStorage.getItem(key),
    LEGACY_DEMO_KEY,
  )).toBe(original);

  await page.reload();
  await expect(
    page.getByRole("heading", { name: /Make something unexpected/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Production", exact: true }).click();
  await expect(
    page.getByRole("link", { name: /Historical fixture clip/ }),
  ).toHaveAttribute("href", "https://example.org/legacy-fixture.mp4");
  await page
    .getByRole("button", { name: "Ideas & episodes", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Open A saved ShortForge draft", exact: true })
    .click();
  await expect(page.getByLabel("Creator notes", { exact: true })).toHaveValue(
    "A legacy idea, safely updated in Videlity.",
  );
});

test("prefers Videlity demo data when both storage keys exist", async ({ page }) => {
  const legacy = readyWorkspace();
  legacy.episodes[0].title = "Legacy draft must remain backed up";
  const current = readyWorkspace("long_form");
  current.episodes[0].title = "Current Videlity draft";
  await seedDemo(page, legacy, { key: LEGACY_DEMO_KEY });
  await seedDemo(page, current);
  await page.goto("/demo");
  await expect(
    page.getByRole("heading", { name: /Make something unexpected/ }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Ideas & episodes", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Open Current Videlity draft", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Open Legacy draft must remain backed up",
      exact: true,
    }),
  ).toHaveCount(0);
  const oldSaved = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    LEGACY_DEMO_KEY,
  );
  expect(oldSaved.state).toEqual(legacy);
});

test("does not silently substitute legacy data for a malformed Videlity save", async ({
  page,
}) => {
  await seedDemo(page, readyWorkspace(), { key: LEGACY_DEMO_KEY });
  await page.addInitScript(
    (key) => localStorage.setItem(key, "not valid JSON"),
    DEMO_KEY,
  );
  await page.goto("/demo");
  await expect(
    page.getByRole("alert").filter({ hasText: /Unexpected token|not valid JSON/ }),
  ).toBeVisible();
  expect(await page.evaluate(
    (key) => localStorage.getItem(key),
    DEMO_KEY,
  )).toBe("not valid JSON");
  await page
    .getByRole("button", { name: "Ideas & episodes", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Open An approved production test", exact: true }),
  ).toHaveCount(0);
  expect(await page.evaluate(
    (key) => localStorage.getItem(key),
    LEGACY_DEMO_KEY,
  )).not.toBeNull();
});
