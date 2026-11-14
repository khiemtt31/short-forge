import { expect, test, type Page } from "@playwright/test";
import { DEMO_KEY, readyWorkspace, seedDemo, type DemoSnapshot } from "./fixtures";

async function queueApprovedDemo(page: Page) {
  const workspace = readyWorkspace();
  await seedDemo(page, workspace);
  await page.goto("/demo");
  await expect(
    page.getByRole("heading", { name: /Make something unexpected/ }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Ideas & episodes", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: `Open ${workspace.episodes[0].title}`,
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("button", { name: "Queue production", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Queue production", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: /Let.s make it real/ }),
  ).toBeVisible();
  return page
    .getByRole("article")
    .filter({
      has: page.getByRole("heading", {
        name: workspace.episodes[0].title,
        exact: true,
      }),
    });
}

test("an approved demo brief queues without fake generation and cancels permanently", async ({
  page,
}) => {
  const run = await queueApprovedDemo(page);
  await expect(run.getByText("Queued", { exact: true })).toBeVisible();
  await expect(run.getByText("0%", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Demo queue · no external execution", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Check for updates", exact: true })
    .click();
  await expect(run.getByText("Queued", { exact: true })).toBeVisible();
  await expect(
    run.getByRole("heading", { name: "Production result", exact: true }),
  ).toHaveCount(0);
  page.once("dialog", (dialog) => dialog.accept());
  await run
    .getByRole("button", { name: "Cancel production run", exact: true })
    .click();
  await expect(run.getByText("Cancelled", { exact: true })).toBeVisible();
  await expect(
    run.getByRole("button", { name: "Cancel production run", exact: true }),
  ).toHaveCount(0);
  await expect(
    run.getByRole("button", { name: "Attach real results", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "In progress", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: "Nothing in this lane yet.",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Finished", exact: true }).click();
  await expect(run.getByText("Cancelled", { exact: true })).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: /Make something unexpected/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Production", exact: true }).click();
  await expect(run.getByText("Cancelled", { exact: true })).toBeVisible();
});

test("long-form readiness uses scene prompts and queues an immutable landscape assembly brief", async ({
  page,
}) => {
  const workspace = readyWorkspace("long_form");
  const episode = workspace.episodes[0];
  episode.dreamina.segments = [{
    ...episode.dreamina.segments[0],
    prompt: "",
  }];
  await seedDemo(page, workspace);
  await page.goto("/demo");
  await expect(
    page.getByRole("heading", { name: /Make something unexpected/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Ideas & episodes", exact: true }).click();
  await page.getByRole("button", { name: `Open ${episode.title}`, exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Queue production", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByText("Prepare a Dreamina prompt for every planned scene.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Dreamina prompts", exact: true }).click();
  const scene = "16:9 approved cast, supported-length scene clips and separately reviewed external assembly.";
  await page.getByLabel("Scene 1 prompt", { exact: true }).fill(scene);
  await expect(
    page.getByRole("button", { name: "Queue production", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Queue production", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: /Let.s make it real/ }),
  ).toBeVisible();
  const queued = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    DEMO_KEY,
  ) as DemoSnapshot;
  expect(queued.runs).toHaveLength(1);
  const brief = queued.runs[0].brief;
  expect(brief).toContain("Format: YouTube video");
  expect(brief).toContain("Aspect ratio: 16:9");
  expect(brief).toContain("Target runtime: 600 seconds");
  expect(brief).toContain("## Dreamina scene / clip prompts");
  expect(brief).toContain("## Long-form assembly boundary");
  expect(brief).toContain(scene);
  expect(brief).not.toContain("## Dreamina Part 1");
  await expect(page.getByText("Demo queue · no external execution", { exact: true })).toBeVisible();
  const run = page.getByRole("article").filter({
    has: page.getByRole("heading", { name: episode.title, exact: true }),
  });
  await expect(run.getByText("Queued", { exact: true })).toBeVisible();
  await run.getByRole("button", { name: "Open episode", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Already in production", exact: true }),
  ).toBeDisabled();
  await page.getByRole("tab", { name: "Dreamina prompts", exact: true }).click();
  await page.getByLabel("Scene 1 prompt", { exact: true }).fill("A newer unsent scene revision.");
  await page.getByRole("button", { name: "Save episode", exact: true }).click();
  await expect(page.getByText("All changes saved", { exact: true })).toBeVisible();
  const revised = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    DEMO_KEY,
  ) as DemoSnapshot;
  expect(revised.runs).toHaveLength(1);
  expect(revised.runs[0].brief).toBe(brief);
  expect(revised.state.episodes[0].dreamina.segments[0].prompt).toBe(
    "A newer unsent scene revision.",
  );
});

test("creator-reported HTTPS fixture results produce a review notification in the isolated demo", async ({
  page,
}) => {
  const run = await queueApprovedDemo(page);
  await run
    .getByRole("button", { name: "Attach real results", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Bring the results home." });
  await dialog
    .getByLabel("What was produced?", { exact: true })
    .fill("E2E fixture for the isolated demo, not an actual generated Short.");
  await dialog
    .getByLabel("Output label 1", { exact: true })
    .fill("Fixture video link");
  await dialog
    .getByLabel("Output URL 1", { exact: true })
    .fill("https://user:password@example.org/fixture.mp4");
  await dialog
    .getByRole("button", { name: "Attach results & complete", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText(
    "HTTPS URL without embedded credentials",
  );
  await dialog
    .getByLabel("Output URL 1", { exact: true })
    .fill("https://example.org/e2e-fixture.mp4");
  await dialog
    .getByRole("button", { name: "Attach results & complete", exact: true })
    .click();
  await expect(run.getByText("Completed", { exact: true })).toBeVisible();
  await expect(run.getByText("100%", { exact: true })).toBeVisible();
  await expect(
    run.getByRole("link", { name: /Fixture video link/ }),
  ).toHaveAttribute("href", "https://example.org/e2e-fixture.mp4");
  await expect(
    run.getByText("Video · external HTTPS link", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Notifications, 1 unread", exact: true })
    .click();
  const notifications = page.getByRole("dialog", {
    name: "Your notifications",
  });
  await expect(
    notifications.getByRole("button", {
      name: "Mark all as read",
      exact: true,
    }),
  ).toBeVisible();
  await notifications
    .getByRole("button", { name: "Mark all as read", exact: true })
    .click();
  await expect(
    notifications.getByRole("button", {
      name: "Mark all as read",
      exact: true,
    }),
  ).toHaveCount(0);
  await notifications
    .getByRole("button", { name: "Close dialog", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Notifications", exact: true }),
  ).toBeVisible();
});
