import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/demo");
  await expect(
    page.getByRole("heading", { name: /Make something unexpected/ }),
  ).toBeVisible();
});

test("saves resources, links character references, and removes dangling links", async ({
  page,
}) => {
  const title = "Approved Nix continuity notes";
  await page
    .getByRole("button", { name: "Resource library", exact: true })
    .click();
  await page.getByRole("button", { name: "Add resource", exact: true }).click();
  let dialog = page.getByRole("dialog", {
    name: "Save something worth keeping.",
  });
  await dialog.getByLabel("Resource title").fill(title);
  await dialog
    .getByLabel("Notes & usage guidance")
    .fill("Keep Nix's approved silhouette and coral scarf consistent.");
  await dialog.getByLabel("Tags", { exact: true }).fill("approved, continuity");
  await dialog
    .getByLabel("Category", { exact: true })
    .selectOption("character");
  await dialog
    .getByRole("button", { name: "Add resource", exact: true })
    .click();
  const resource = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
  await expect(resource).toBeVisible();
  await expect(resource.getByText("NOTE", { exact: true })).toBeVisible();
  await page.getByLabel("Search resources").fill("continuity");
  await expect(resource).toBeVisible();
  await resource
    .getByRole("button", { name: "Edit details", exact: true })
    .click();
  dialog = page.getByRole("dialog", { name: "Refine the details." });
  await dialog
    .getByLabel("External URL", { exact: true })
    .fill("https://user:password@example.org/private");
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText(
    "HTTPS URL without embedded credentials",
  );
  await dialog
    .getByLabel("External URL", { exact: true })
    .fill("https://example.org/reference");
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(
    resource.getByText("EXTERNAL LINK", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Character bible", exact: true })
    .click();
  let nix = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "Nix", exact: true }) });
  await nix
    .getByRole("button", { name: "Character bible", exact: true })
    .click();
  dialog = page.getByRole("dialog", { name: "Nix, in detail." });
  await dialog.getByLabel(title, { exact: true }).check();
  await dialog
    .getByLabel("Voice & delivery", { exact: true })
    .fill(
      "Approved delivery: curious and measured, with a pause before the twist.",
    );
  await dialog
    .getByRole("button", { name: "Save character", exact: true })
    .click();
  await expect(nix.getByText("1 reference", { exact: true })).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: /Make something unexpected/ }),
  ).toBeVisible();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Character bible", exact: true })
    .click();
  nix = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "Nix", exact: true }) });
  await nix
    .getByRole("button", { name: "Character bible", exact: true })
    .click();
  dialog = page.getByRole("dialog", { name: "Nix, in detail." });
  await expect(dialog.getByLabel(title, { exact: true })).toBeChecked();
  await expect(
    dialog.getByLabel("Voice & delivery", { exact: true }),
  ).toHaveValue(
    "Approved delivery: curious and measured, with a pause before the twist.",
  );
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page
    .getByRole("button", { name: "Resource library", exact: true })
    .click();
  page.once("dialog", (confirmation) => confirmation.accept());
  await page
    .getByRole("button", { name: `Delete resource ${title}`, exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: title, exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Character bible", exact: true })
    .click();
  nix = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "Nix", exact: true }) });
  await expect(nix.getByText("0 references", { exact: true })).toBeVisible();
});

test("reuses and deletes a saved creative template without deleting its source", async ({
  page,
}) => {
  await page
    .getByRole("button", { name: "Ideas & episodes", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Open What if gravity took a coffee break?",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Save as template", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Bottle the good formula." });
  await dialog.getByLabel("Template name").fill("The continuity formula");
  await dialog
    .getByLabel("Description", { exact: true })
    .fill("A reusable six-beat structure with an approved cast.");
  await dialog
    .getByRole("button", { name: "Save template", exact: true })
    .click();
  await page.getByRole("button", { name: "Templates", exact: true }).click();
  const template = page
    .getByRole("article")
    .filter({
      has: page.getByRole("heading", {
        name: "The continuity formula",
        exact: true,
      }),
    });
  await template
    .getByRole("button", { name: "Use template", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "What if gravity took a coffee break? (new idea)",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByLabel("Core concept", { exact: true })).toHaveValue(
    /A fictional pause button/,
  );
  await page.getByRole("button", { name: "Templates", exact: true }).click();
  page.once("dialog", (confirmation) => confirmation.accept());
  await page
    .getByRole("button", {
      name: "Delete template The continuity formula",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("heading", { name: "The continuity formula", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Ideas & episodes", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Open What if gravity took a coffee break?",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Open What if gravity took a coffee break? (new idea)",
      exact: true,
    }),
  ).toBeVisible();
});

test("saving a template preserves unsaved episode work without silently saving it", async ({
  page,
}) => {
  await page
    .getByRole("button", { name: "Ideas & episodes", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Open What if gravity took a coffee break?",
      exact: true,
    })
    .click();
  const hook = page.getByLabel("Opening hook", { exact: true });
  const original = await hook.inputValue();
  await hook.fill(
    "A new opening that is intentionally not saved to the source episode.",
  );
  await page
    .getByRole("button", { name: "Save as template", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Bottle the good formula." });
  await dialog
    .getByLabel("Template name")
    .fill("Unsaved creative direction template");
  await dialog
    .getByRole("button", { name: "Save template", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  await expect(hook).toHaveValue(
    "A new opening that is intentionally not saved to the source episode.",
  );
  await expect(
    page.getByText("● Unsaved changes", { exact: true }),
  ).toBeVisible();
  page.once("dialog", (confirmation) => confirmation.accept());
  await page.getByRole("button", { name: "All ideas", exact: true }).click();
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
