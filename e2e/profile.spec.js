// Browser tests for the setup screen (first launch) and the Settings page.
// The profile API is faked with a small in-memory stand-in, so each test starts from
// a clean first launch and the AI is never called.
const { test, expect } = require("@playwright/test");

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

// Fakes GET/PUT /api/profile. "saved" holds what the browser sent, so tests can check it.
async function fakeProfileApi(page, start = null) {
  const state = { profile: start, puts: [] };
  await page.route("**/api/profile", async (route) => {
    const request = route.request();
    if (request.method() === "PUT") {
      state.profile = JSON.parse(request.postData());
      state.puts.push(state.profile);
    }
    await route.fulfill({ json: { profile: state.profile } });
  });
  // The pages behind the setup screen call these; keep them quiet and offline.
  await page.route("**/api/blueprint", (route) => route.fulfill({ status: 500, json: { error: "x" } }));
  await page.route("**/api/placement", (route) =>
    route.fulfill({
      json: {
        level: "C1",
        status: "open",
        topics: ["Question one?", "Question two?", "Question three?"],
        task: "Answer this: {topic}",
        words: [150, 220],
        ladder: [{ stage: 1, name: "Sentence", skills: [{ id: "c1-a", title: "Skill A" }, { id: "c1-b", title: "Skill B" }] }],
      },
    })
  );
  return state;
}

test("first launch: any page sends me to the setup screen, and saving goes to the placement check", async ({ page }) => {
  const state = await fakeProfileApi(page);
  await page.goto("/");
  await expect(page).toHaveURL(/setup\.html$/);
  await expect(page.locator("h1")).toHaveText("Welcome");
  await expectNoSideScroll(page);

  // Both choices are required.
  await page.getByRole("button", { name: "Start writing" }).click();
  await expect(page.locator("#message")).toContainText("choose both");
  expect(state.puts).toHaveLength(0);

  await page.getByLabel("C1").check();
  await page.getByLabel("IELTS/TOEFL").check();
  await page.getByRole("button", { name: "Start writing" }).click();

  // The placement check comes next (once), before the first task. Its answer is faked here
  // (its own tests: e2e/placement.spec.js).
  await expect(page).toHaveURL(/placement\.html$/);
  await expect(page.locator("#welcome-title")).toHaveText(/Let.s find where you start/);
  await expect(page.locator("#screen-welcome")).toBeVisible();
  expect(state.puts).toEqual([{ targetLevel: "C1", goal: "IELTS/TOEFL" }]);
});

test("later launches skip the setup screen", async ({ page }) => {
  await fakeProfileApi(page, { targetLevel: "B2", goal: "General" });
  await page.goto("/");
  await expect(page.locator("#skill-title")).not.toBeEmpty();
  await expect(page).not.toHaveURL(/setup/);

  // Opening the setup page by hand also goes straight on.
  await page.goto("/setup.html");
  await expect(page).toHaveURL(/index\.html$/);
});

test("Settings is in the nav bar, shows the saved choices, and changing the target saves it", async ({ page }) => {
  const state = await fakeProfileApi(page, { targetLevel: "B2", goal: "Academic" });
  await page.goto("/");
  await page.locator(".site-header").getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/settings\.html$/);
  await expect(page.getByLabel("B2")).toBeChecked();
  await expect(page.getByLabel("Academic")).toBeChecked();

  await page.getByLabel("C1").check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("#message")).toContainText("Saved");
  expect(state.puts).toEqual([{ targetLevel: "C1", goal: "Academic" }]);

  // The change is still there after a reload.
  await page.reload();
  await expect(page.getByLabel("C1")).toBeChecked();
  // B1 and C2 are not offered any more.
  await expect(page.getByLabel("B1")).toHaveCount(0);
  await expect(page.getByLabel("C2")).toHaveCount(0);
});

test("the analysis result shows how the writing compares to the target", async ({ page }) => {
  await fakeProfileApi(page, { targetLevel: "C1", goal: "General" });
  await page.route("**/api/analyze", (route) =>
    route.fulfill({
      json: {
        band: "solid B2",
        band_evidence: "Clear structure.",
        target_feedback: "You are one step below C1: vary your sentence openings.",
        strengths: ["a", "b"],
        issues: [],
        mistakes: [],
      },
    })
  );
  await page.goto("/write.html");
  await page.locator("#essay").fill("word ".repeat(150));
  await page.locator("#submit").click();
  await expect(page.locator("#target-feedback")).toContainText("one step below C1");
});

for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " mode", () => {
    test.use({ colorScheme: scheme });

    for (const path of ["/setup.html", "/settings.html"]) {
      test(path + " fits the screen and is readable", async ({ page }) => {
        // setup.html skips ahead when a profile exists, so only settings gets one.
        await fakeProfileApi(page, path === "/settings.html" ? { targetLevel: "B2", goal: "General" } : null);
        await page.goto(path);
        await expect(page.locator("fieldset")).toHaveCount(2);
        await expect(page.locator("button[type=submit]")).toBeVisible();
        await expectNoSideScroll(page);

        const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        const brightness = background.match(/\d+/g).slice(0, 3).map(Number).reduce((a, b) => a + b, 0) / 3;
        if (scheme === "dark") expect(brightness).toBeLessThan(80);
        else expect(brightness).toBeGreaterThan(200);
      });
    }
  });
}
