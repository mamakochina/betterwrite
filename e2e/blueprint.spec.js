// Browser tests for the progress page (with the C1 level checks), and that Free write no longer shows the parked blueprint.
// The API answers are faked, so the AI is never called.
const { test, expect } = require("@playwright/test");

// The setup screen is skipped once a profile exists, so save one first (these tests are not about setup). It is C1 because target B2 now gets the B2 ladder, and these tests are about the C1 content (B2 has e2e/b2.spec.js).
test.beforeEach(async ({ request }) => {
  await request.put("/api/profile", { data: JSON.stringify({ targetLevel: "C1", goal: "General" }) });
});

const FAKE_BLUEPRINT = {
  focus: { pattern: "discuss_about", label: "discuss about", status: "Learning", errors: 3 },
  topic: "Describe a decision you made with other people.",
  topicSource: "ai",
  structure: ["Opening: say what you will write about.", "Middle: two points.", "Ending: close the topic."],
  frames: ["We need to discuss ___.", "Let us discuss ___.", "I would like to discuss ___.", "We discussed ___."],
  challenge: { text: 'Use "discuss about" correctly at least 2 times in this piece. Avoiding it does not count.', target: 2, lastSlip: "We discuss about it." },
};

const FAKE_PROGRESS = {
  bands: [
    { date: "2026-10-01T00:00:00Z", band: "low B1", level: 6 },
    { date: "2026-10-08T00:00:00Z", band: "solid B1", level: 7 },
  ],
  levels: [
    { date: "2026-10-02T12:00:00Z", band: "solid B2", level: 10, kind: "placement" },
    { date: "2026-10-09T12:00:00Z", band: "low C1", level: 12, kind: "level_check" },
  ],
  maxLevel: 17,
  patterns: { learning: 1, improving: 0, retired: 1, retiredPatterns: ["tense_error"] },
};

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

// The blueprint is parked (CLAUDE.md): its code and /api/blueprint stay, but Free write no longer
// shows it or asks for it (it was not written for C1). Its "Before you write" is new: e2e/free-write.spec.js.
test("Free write shows no blueprint and does not ask for one", async ({ page }) => {
  let asked = 0;
  await page.route("**/api/blueprint", (route) => {
    asked++;
    return route.fulfill({ json: FAKE_BLUEPRINT });
  });
  await page.goto("/write.html");
  await page.locator("#essay").fill("one two three");
  await expect(page.locator("#word-count")).toHaveText("3 words");
  await expect(page.locator("#blueprint")).toHaveCount(0);
  expect(asked).toBe(0);
  await expectNoSideScroll(page);
});

test("the progress page shows the band over time and retired patterns", async ({ page }) => {
  await page.route("**/api/progress", (route) => route.fulfill({ json: FAKE_PROGRESS }));
  await page.goto("/progress.html");
  await expect(page.locator("#bands li")).toHaveCount(2);
  await expect(page.locator("#bands")).toContainText("solid B1");
  await expect(page.locator("#retired")).toContainText("tense error");
  await expect(page.locator("#pattern-counts")).toContainText("1 retired");
  await expectNoSideScroll(page);
});

test("the progress page lists the placement and the C1 level checks first", async ({ page }) => {
  await page.route("**/api/progress", (route) => route.fulfill({ json: FAKE_PROGRESS }));
  await page.goto("/progress.html");
  await expect(page.locator("main h2")).toHaveText(["Where you are", "Your words", "C1 level checks", "Free write band over time", "Patterns"]);
  const levels = page.locator("#levels li");
  await expect(levels).toHaveCount(2);
  await expect(levels.locator(".band-name")).toHaveText(["solid B2", "low C1"]);
  await expect(levels.locator(".band-kind")).toHaveText(["Placement", "Level check"]);
  // The Free write list has no such label.
  await expect(page.locator("#bands .band-kind")).toHaveCount(0);
  await expect(page.locator("#levels-empty")).toBeHidden();
  await expect(page.getByRole("link", { name: "Take a C1 level check" })).toHaveAttribute("href", "level.html");
  await expectNoSideScroll(page);
});

test("the progress page explains an empty state", async ({ page }) => {
  await page.goto("/progress.html"); // the test server has an empty database
  await expect(page.locator("#bands-empty")).toBeVisible();
  await expect(page.locator("#retired-empty")).toBeVisible();
});

test("no level check yet: the level list says so", async ({ page }) => {
  await page.route("**/api/progress", (route) => route.fulfill({ json: { ...FAKE_PROGRESS, levels: [] } }));
  await page.goto("/progress.html");
  await expect(page.locator("#levels-empty")).toHaveText("No level check yet. Take one any time: one essay on a new question, judged on the whole C1 level.");
  await expect(page.locator("#levels li")).toHaveCount(0);
  await expect(page.locator("#bands li")).toHaveCount(2);
});
