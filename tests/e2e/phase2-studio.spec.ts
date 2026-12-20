import { expect, test, type Page } from "@playwright/test";
import { createEpisode, type Resource, type Workspace } from "../../src/lib/domain";
import { createWorkspace } from "../../src/lib/seed";

type MockController = {
  getWorkspace: () => Workspace;
  setRemoteUpdate: (mutator: (current: Workspace) => Workspace) => void;
  setFailNextPutWith409: (fail: boolean) => void;
  getPutCount: () => number;
  getLastExpectedRevision: () => number | null;
  getRevision: () => number;
};

function buildMockWorkspace(): {
  workspace: Workspace;
  shortEpisodeId: string;
} {
  const workspace = createWorkspace();
  workspace.channel.tagline = "Initial channel tagline";

  const shortEpisode = createEpisode("Mars Gravity Oops");
  shortEpisode.id = "10000000-0000-4000-8000-000000000001";
  shortEpisode.beats[0].dialogue = "Wait, why is Mars pulling the moon?";
  shortEpisode.beats[1].dialogue = "Spoiler: it is not!";
  shortEpisode.roughCut = {
    clips: [
      {
        id: "20000000-0000-4000-8000-000000000001",
        label: "Opening Hook Clip",
        track: "video",
        inMs: 0,
        outMs: 2500,
        timelineStartMs: 0,
        volume: 1,
      },
    ],
    captions: [],
    updatedAt: "2026-11-26T10:00:00.000Z",
  };

  const longEpisode = createEpisode(
    "Orbital Mechanics Explained",
    undefined,
    "long_form",
  );
  longEpisode.id = "10000000-0000-4000-8000-000000000002";

  const now = "2026-11-26T10:00:00.000Z";
  const resources: Resource[] = [
    {
      id: "30000000-0000-4000-8000-000000000001",
      title: "Cosmic Whoosh",
      kind: "audio",
      category: "sfx",
      binCategory: "sfx",
      formatScope: "short",
      url: "",
      storagePath: "owner/cosmic-whoosh.wav",
      notes: "Short transition hit",
      tags: ["sfx", "whoosh"],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "30000000-0000-4000-8000-000000000002",
      title: "Orbit Ambient Bed",
      kind: "audio",
      category: "music",
      binCategory: "music",
      formatScope: "long_form",
      url: "https://media.example.org/orbit-bed.mp3",
      notes: "Long-form underscore",
      tags: ["music", "ambient"],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "30000000-0000-4000-8000-000000000003",
      title: "Mars Flyover Link",
      kind: "video",
      category: "other",
      binCategory: "broll",
      formatScope: "both",
      url: "https://media.example.org/mars-flyover.mp4",
      notes: "Shared 9:16 + 16:9 flyover reference",
      tags: ["broll", "mars"],
      createdAt: now,
      updatedAt: now,
    },
  ];

  workspace.episodes = [shortEpisode, longEpisode];
  workspace.resources = resources;

  return { workspace, shortEpisodeId: shortEpisode.id };
}

/**
 * Installs mocked-cloud (/api/*) and mocked-daemon (http://127.0.0.1:47821/*)
 * routes for browser integration tests without modifying production auth boundaries.
 */
async function installMockedCloudAndDaemon(
  page: Page,
  initialWorkspace: Workspace,
): Promise<MockController> {
  const user = {
    id: "50000000-0000-4000-8000-000000000001",
    email: "owner@videlity.test",
  };
  let serverState = structuredClone(initialWorkspace);
  let serverRevision = 1;
  let failNextPutWith409 = false;
  let putCount = 0;
  let lastExpectedRevision: number | null = null;
  const largeFileBytes = 500 * 1024 * 1024;

  await page.route("http://127.0.0.1:3100/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();

    if (path === "/api/auth" && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ configured: true, user }),
      });
      return;
    }

    if (path === "/api/workspace" && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          state: serverState,
          revision: serverRevision,
          runs: [],
          notifications: [],
          user,
        }),
      });
      return;
    }

    if (path === "/api/workspace" && method === "PUT") {
      putCount += 1;
      const body = request.postDataJSON() as {
        state: Workspace;
        expectedRevision: number;
      };
      lastExpectedRevision = body.expectedRevision;

      if (failNextPutWith409 || body.expectedRevision !== serverRevision) {
        failNextPutWith409 = false;
        await route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({
            error: "Workspace conflict",
            code: "WORKSPACE_CONFLICT",
          }),
        });
        return;
      }

      serverState = body.state;
      serverRevision += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ revision: serverRevision }),
      });
      return;
    }

    if (path === "/api/runs" && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ runs: [] }),
      });
      return;
    }

    if (path === "/api/notifications" && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ notifications: [] }),
      });
      return;
    }

    if (path === "/api/companion/status" && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          available: true,
          grants: [],
          message: "",
        }),
      });
      return;
    }

    if (path === "/api/ai/veo" && method === "POST") {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error:
            "Direct Veo API is disabled because GEMINI_API_KEY is not configured. Use the authorized Google Flow / Veo browser handoff instead.",
          code: "VEO_API_UNCONFIGURED",
        }),
      });
      return;
    }

    await route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ error: `Unhandled mocked route: ${path}` }),
    });
  });

  await page.route("http://127.0.0.1:47821/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();

    if (path === "/health" && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          rootDir: "/tmp/videlity-mock-workspace",
          ffmpegAvailable: true,
          ffprobeAvailable: true,
        }),
      });
      return;
    }

    if (path === "/workspace" && method === "PUT") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      });
      return;
    }

    if (path === "/media/list" && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          files: [
            {
              relativePath: "shared-bins/broll/mars-orbit-4k.mp4",
              size: largeFileBytes,
              modifiedAt: "2026-11-26T12:00:00.000Z",
            },
          ],
        }),
      });
      return;
    }

    if (path === "/media/index" && method === "POST") {
      const body = request.postDataJSON() as { relativePath: string };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          relativePath: body.relativePath,
          size: largeFileBytes,
          checksumSha256: "a".repeat(64),
          durationMs: 12500,
          resolution: "3840x2160",
          fps: 60,
          mimeType: "video/mp4",
        }),
      });
      return;
    }

    if (path === "/jobs/export-capcut" && method === "POST") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          exportRelativePath: "exports/capcut/mars-gravity-oops",
          copiedFiles: ["01_A-Roll_and_AI_Takes/001_mars-orbit-4k.mp4"],
          missingFiles: [],
        }),
      });
      return;
    }

    await route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ error: `Unhandled mocked daemon route: ${path}` }),
    });
  });

  return {
    getWorkspace: () => serverState,
    setRemoteUpdate: (mutator) => {
      serverState = mutator(structuredClone(serverState));
      serverRevision += 1;
    },
    setFailNextPutWith409: (fail) => {
      failNextPutWith409 = fail;
    },
    getPutCount: () => putCount,
    getLastExpectedRevision: () => lastExpectedRevision,
    getRevision: () => serverRevision,
  };
}

test.describe("Phase 2 studio workflows (mocked cloud + mocked daemon)", () => {
  test("desktop end-to-end: Edit Hub bins & daemon indexing, URL query sync, Rough Cut CapCut export, Veo 503 honesty, and 409 conflict merge", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const { workspace, shortEpisodeId } = buildMockWorkspace();
    const mock = await installMockedCloudAndDaemon(page, workspace);

    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: /Plan the next/ }),
    ).toBeVisible();

    // Pair the mocked Local Companion Daemon via Settings UI.
    await page.getByRole("button", { name: "Channel & settings" }).click();
    await page
      .getByLabel("One-time pairing token")
      .fill("synthetic-mock-pairing-token");
    await page.getByRole("button", { name: "Pair daemon" }).click();
    await expect(page.locator(".sf-topbar").getByText("Daemon ready")).toBeVisible();

    // Navigate to Edit Hub and verify simplified UI (no search/filters) & daemon media scan/index.
    await page.getByRole("button", { name: "Edit hub" }).click();
    await expect(
      page.getByRole("heading", { name: "Edit Hub", exact: true }),
    ).toBeVisible();

    await expect(
      page.getByRole("group", { name: "Filter by edit bin" }),
    ).toHaveCount(0);
    await expect(page.getByLabel("Search edit hub assets")).toHaveCount(0);
    await expect(
      page.getByLabel("Format scope", { exact: true }),
    ).toHaveCount(0);
    await expect(page.getByLabel("Storage tier")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Cosmic Whoosh" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Orbit Ambient Bed" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Mars Flyover Link" }),
    ).toBeVisible();

    // Verify hover tooltip opens on the page heading help trigger.
    await page.getByRole("button", { name: "About Edit Hub" }).hover();
    await expect(page.getByRole("tooltip")).toContainText("Cross-format");

    await expect(
      page.getByText("shared-bins/broll/mars-orbit-4k.mp4"),
    ).toBeVisible();
    await expect(page.getByText(/500\.0 MB/)).toBeVisible();

    await page.getByRole("button", { name: "Index to Edit Hub" }).click();
    await expect(page.getByText("Indexed", { exact: true })).toBeVisible();
    const indexedCard = page.locator(".edit-hub-card", {
      has: page.getByRole("heading", { name: "mars-orbit-4k" }),
    });
    await expect(indexedCard).toBeVisible();
    expect(mock.getWorkspace().resources[0].size).toBe(500 * 1024 * 1024);

    await indexedCard.getByRole("button", { name: "Add to rough cut" }).click();
    await expect(
      indexedCard.getByRole("button", { name: "Attached" }),
    ).toBeVisible();

    // Open episode and verify URL query sync (?view=ideas&episode=...).
    await indexedCard.getByRole("button", { name: "Open episode" }).click();
    await expect(page).toHaveURL(
      new RegExp(`\\?view=ideas&episode=${shortEpisodeId}$`),
    );

    // Switch to Rough cut & CapCut tab, seed captions, and export CapCut bundle via mocked daemon.
    await page.getByRole("tab", { name: "Rough cut & CapCut" }).click();
    await expect(page.getByLabel("Clip 2 label")).toHaveValue("mars-orbit-4k");
    await page
      .getByRole("button", { name: "Seed captions from storyboard dialogue" })
      .click();
    await expect(page.getByLabel("Cue 1 text")).toHaveValue(
      "Wait, why is Mars pulling the moon?",
    );

    await page
      .getByRole("button", { name: "Export CapCut package", exact: true })
      .click();
    await expect(
      page.locator(".daemon-export-summary"),
    ).toContainText("exports/capcut/mars-gravity-oops");

    // Switch to Flow & Music tab, add a Google Flow/Veo scene, and verify honest 503 error.
    await page.getByRole("tab", { name: "Flow & Music" }).click();
    await page.getByRole("button", { name: "Add AI scene" }).click();
    await expect(page.getByLabel("AI scene 1 provider")).toHaveValue(
      "google_flow_veo",
    );
    await page
      .getByLabel("AI scene 1 prompt")
      .fill("9:16 astronaut reacting to floating space rocks.");
    await page
      .getByRole("button", { name: "Generate via Gemini Veo API" })
      .click();
    const veoAlert = page.locator(".ai-scene-card [role='alert']");
    await expect(veoAlert).toContainText("GEMINI_API_KEY is not configured");
    await expect(page.locator(".take-card")).toHaveCount(0);

    // Trigger a 409 conflict on Save episode, verify ConflictMergeDialog side-by-side and resolution.
    mock.setRemoteUpdate((remote) => {
      remote.channel.tagline = "Remote MCP Concurrent Tagline";
      remote.episodes[0].hook = "Remote MCP updated hook";
      return remote;
    });
    mock.setFailNextPutWith409(true);

    await page.getByRole("button", { name: "Save episode" }).click();

    const conflictDialog = page.locator("dialog.sf-dialog[open]", {
      has: page.getByRole("heading", { name: "Resolve workspace sync conflict" }),
    });
    await expect(conflictDialog).toBeVisible();
    await expect(conflictDialog.locator(".conflict-grid").first()).toContainText(
      "LOCAL VERSION",
    );
    await expect(conflictDialog.locator(".conflict-grid").first()).toContainText(
      "CLOUD / MCP VERSION",
    );
    await expect(conflictDialog).toContainText("Remote MCP Concurrent Tagline");

    await conflictDialog
      .getByRole("group", { name: "Channel profile choice" })
      .getByRole("button", { name: "Use Cloud/MCP" })
      .click();

    await conflictDialog
      .getByRole("button", { name: "Apply merged workspace" })
      .click();

    await expect(conflictDialog).toHaveCount(0);
    await expect(page.locator(".sf-topbar .sync-pill").first()).toContainText(
      "Synced",
    );
    expect(mock.getWorkspace().channel.tagline).toBe(
      "Remote MCP Concurrent Tagline",
    );
    expect(mock.getWorkspace().episodes[0].aiScenes).toHaveLength(1);
    expect(mock.getLastExpectedRevision()).toBe(mock.getRevision() - 1);
  });

  test("mobile (390x844) + reduced motion: drawer focus trap, Escape focus restore, and zero horizontal overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const { workspace } = buildMockWorkspace();
    await installMockedCloudAndDaemon(page, workspace);

    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: /Plan the next/ }),
    ).toBeVisible();

    const prefersReducedMotion = await page.evaluate(
      () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    expect(prefersReducedMotion).toBe(true);

    const assertNoHorizontalOverflow = async (label: string) => {
      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        metrics.scrollWidth,
        `${label} overflowed horizontally (${metrics.scrollWidth} > ${metrics.innerWidth})`,
      ).toBeLessThanOrEqual(metrics.innerWidth);
    };

    await assertNoHorizontalOverflow("Overview");

    const openDrawerButton = page.getByRole("button", {
      name: "Open navigation",
    });
    await openDrawerButton.click();
    const sidebar = page.locator("#studio-navigation");
    await expect(sidebar).toHaveClass(/is-open/);

    // Focus should enter the drawer and trap Tab / Shift+Tab inside #studio-navigation.
    await expect
      .poll(() =>
        page.evaluate(() =>
          Boolean(document.activeElement?.closest("#studio-navigation")),
        ),
      )
      .toBe(true);

    const firstLabel = await page.evaluate(() =>
      document.activeElement?.getAttribute("aria-label"),
    );
    expect(firstLabel).toBe("Videlity home");

    await page.keyboard.press("Shift+Tab");
    const wrappedLastLabel = await page.evaluate(() =>
      document.activeElement?.getAttribute("aria-label"),
    );
    expect(wrappedLastLabel).toBe("Sign out");

    await page.keyboard.press("Tab");
    const wrappedFirstLabel = await page.evaluate(() =>
      document.activeElement?.getAttribute("aria-label"),
    );
    expect(wrappedFirstLabel).toBe("Videlity home");

    // Escape closes the drawer and restores focus to Open navigation button.
    await page.keyboard.press("Escape");
    await expect(sidebar).not.toHaveClass(/is-open/);
    const restoredLabel = await page.evaluate(() =>
      document.activeElement?.getAttribute("aria-label"),
    );
    expect(restoredLabel).toBe("Open navigation");

    // Check Edit Hub at 390px.
    await openDrawerButton.click();
    await sidebar.getByRole("button", { name: "Edit hub" }).click();
    await expect(
      page.getByRole("heading", { name: "Edit Hub", exact: true }),
    ).toBeVisible();
    await assertNoHorizontalOverflow("Edit hub");

    // Check Episode Editor (Rough cut & CapCut tab) at 390px.
    await openDrawerButton.click();
    await sidebar.getByRole("button", { name: "Ideas & episodes" }).click();
    await page.getByRole("button", { name: "Open Mars Gravity Oops" }).click();
    await page.getByRole("tab", { name: "Rough cut & CapCut" }).click();
    await expect(
      page.getByRole("heading", { name: "Rough-cut timeline & CapCut handoff" }),
    ).toBeVisible();
    await assertNoHorizontalOverflow("Episode Editor (Rough Cut tab)");

    // Check Settings at 390px.
    await openDrawerButton.click();
    await sidebar.getByRole("button", { name: "Channel & settings" }).click();
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
    await assertNoHorizontalOverflow("Channel & settings");
  });

  test("keyboard traversal: Tab, ArrowRight/ArrowLeft/Home/End across 5 EpisodeEditor tabs and dialog Escape handling", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const { workspace, shortEpisodeId } = buildMockWorkspace();
    await installMockedCloudAndDaemon(page, workspace);

    await page.goto(`/?view=ideas&episode=${shortEpisodeId}`);
    await expect(
      page.getByRole("heading", { name: "Mars Gravity Oops" }),
    ).toBeVisible();

    // Tab from the Episode actions (•••) button in the sticky bar directly into the active tab in the tablist.
    const actionsButton = page.getByRole("button", {
      name: "Episode actions",
    });
    await actionsButton.focus();
    await page.keyboard.press("Tab");
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.id))
      .toBe("tab-brief");

    const expectedOrder = [
      "tab-brief",
      "tab-storyboard",
      "tab-flow",
      "tab-roughcut",
      "tab-publishing",
    ];

    for (let i = 1; i < expectedOrder.length; i += 1) {
      await page.keyboard.press("ArrowRight");
      await expect(page.locator(`#${expectedOrder[i]}`)).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect
        .poll(() => page.evaluate(() => document.activeElement?.id))
        .toBe(expectedOrder[i]);
    }

    // Wrap forward from last tab to first tab.
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.id))
      .toBe("tab-brief");

    // Wrap backward from first tab to last tab.
    await page.keyboard.press("ArrowLeft");
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.id))
      .toBe("tab-publishing");

    // Home jumps to first tab, End jumps to last tab.
    await page.keyboard.press("Home");
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.id))
      .toBe("tab-brief");

    await page.keyboard.press("End");
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.id))
      .toBe("tab-publishing");

    // Pressing Tab moves focus out of the tablist into the tabpanel (roving tabindex).
    await page.keyboard.press("Tab");
    const insidePanel = await page.evaluate(() =>
      Boolean(document.activeElement?.closest('[role="tabpanel"]')),
    );
    expect(insidePanel).toBe(true);

    // Dialog Escape handling: open Preview handoff via the ••• menu and dismiss with Escape.
    await actionsButton.click();
    await page.getByRole("menuitem", { name: "Preview handoff" }).click();
    const briefDialog = page.locator("dialog.sf-dialog[open]", {
      has: page.getByRole("heading", { name: "Google Flow & Gemini handoff" }),
    });
    await expect(briefDialog).toBeVisible();
    await briefDialog.getByRole("button", { name: "Close dialog" }).focus();
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog.sf-dialog[open]")).toHaveCount(0);
  });

  test("interactive forced-click onboarding tutorial guides building and exporting 1 Short", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const emptyWorkspace = createWorkspace();
    await installMockedCloudAndDaemon(page, emptyWorkspace);

    await page.goto("/");
    await expect(page.getByText("Step 1 / 10")).toBeVisible();
    await expect(page.getByText("Click New idea to start your Short.")).toBeVisible();

    // Clicking outside the highlighted control must not dismiss or advance step 1.
    await page.locator(".sf-tour-scrim").first().click({ force: true });
    await expect(page.getByText("Step 1 / 10")).toBeVisible();

    // Step 1 -> click New idea.
    await page.getByRole("button", { name: "New idea" }).click();
    await expect(page.getByText("Step 2 / 10")).toBeVisible();

    // Step 2 -> type working title, then Next step.
    await page.getByLabel("Working title").fill("My First Guided Short");
    await page.getByRole("button", { name: "Next step" }).click();
    await expect(page.getByText("Step 3 / 10")).toBeVisible();

    // Step 3 -> click Create idea.
    await page.getByRole("button", { name: "Create idea" }).click();
    await expect(page.getByText("Step 4 / 10")).toBeVisible();

    // Step 4 -> write opening hook, then Next step.
    await page
      .getByLabel("Opening hook")
      .fill("Why do astronauts float if gravity is still pulling them?");
    await page.getByRole("button", { name: "Next step" }).click();
    await expect(page.getByText("Step 5 / 10")).toBeVisible();

    // Step 5 -> Storyboard tab.
    await page.getByRole("tab", { name: "Storyboard" }).click();
    await expect(page.getByText("Step 6 / 10")).toBeVisible();

    // Step 6 -> Flow & Music tab (contains single-row Scenes & Music sections).
    await page.getByRole("tab", { name: "Flow & Music" }).click();
    await expect(
      page.getByRole("heading", { name: "Scenes", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Music", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Step 7 / 10")).toBeVisible();

    // Step 7 -> copy Google Flow / Veo prompt pack.
    await page
      .getByRole("button", { name: "Copy Google Flow / Veo prompt pack" })
      .click();
    await expect(page.getByText("Step 8 / 10")).toBeVisible();

    // Step 8 -> Rough cut & CapCut tab.
    await page.getByRole("tab", { name: "Rough cut & CapCut" }).click();
    await expect(page.getByText("Step 9 / 10")).toBeVisible();

    // Step 9 -> Add clip to timeline.
    await page.getByRole("button", { name: "Add clip" }).click();
    await expect(page.getByLabel("Clip 1 label")).toBeVisible();
    await expect(page.getByText("Step 10 / 10")).toBeVisible();

    // Step 10 -> Export Manifest JSON completes the tutorial with a real download.
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Manifest JSON" }).click(),
    ]);
    expect(download.suggestedFilename()).toContain("my-first-guided-short");
    await expect(page.locator(".sf-tour-root")).toHaveCount(0);
    await expect(page.getByText(/Tutorial complete/)).toBeVisible();
  });

  test("stores reusable Background & Action sources in Resources and tags them with @ in Flow prompts", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const { workspace, shortEpisodeId } = buildMockWorkspace();
    await installMockedCloudAndDaemon(page, workspace);

    await page.goto("/");
    await page
      .locator("#studio-navigation")
      .getByRole("button", { name: "Resource library" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Resources", exact: true }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Add resource" }).click();
    await page.getByLabel("Resource title").fill("Mars Crater Background");
    await page.getByLabel("Category").selectOption("background");
    await page
      .getByLabel("Notes & usage guidance")
      .fill("Red dust horizon with dramatic rim lighting.");
    await page
      .locator("dialog.sf-dialog[open]")
      .getByRole("button", { name: "Add resource" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Mars Crater Background" }),
    ).toBeVisible();

    await page.goto(`/?view=ideas&episode=${shortEpisodeId}`);
    await page.getByRole("tab", { name: "Flow & Music" }).click();

    const shot1 = page.getByLabel("Flow Shot 1 prompt");
    await shot1.click();
    await shot1.pressSequentially("Hero standing in @Mars");

    const listbox = page.getByRole("listbox", {
      name: "Tag reusable source in Flow Shot 1 prompt",
    });
    await expect(listbox).toBeVisible();
    await listbox.getByRole("option", { name: /@Mars Crater Background/ }).click();

    await expect(shot1).toHaveValue("Hero standing in @[Mars Crater Background] ");
    await expect(
      page.getByLabel("Tagged reusable sources").getByText("@Mars Crater Background"),
    ).toBeVisible();
  });
});
