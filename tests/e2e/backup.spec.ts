import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { readyWorkspace } from "./fixtures";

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
    /^shortforge-backup-\d{4}-\d{2}-\d{2}\.json$/,
  );
  const downloadedPath = await download.path();
  expect(downloadedPath).toBeTruthy();
  const exported = JSON.parse(await readFile(downloadedPath!, "utf8"));
  expect(exported.schemaVersion).toBe(1);
  expect(exported.channel.name).toBe("Oops Protocol");
  expect(exported.episodes).toHaveLength(1);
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
