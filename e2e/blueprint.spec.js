// Browser tests for the blueprint (writing page) and the progress page.
// The API answers are faked, so the AI is never called.
const { test, expect } = require("@playwright/test");

// The setup screen is skipped once a profile exists, so save one first (these tests are not about setup).
test.beforeEach(async ({ request }) => {
  await request.put("/api/profile", { data: JSON.stringify({ targetLevel: "B2", goal: "General" }) });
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
  maxLevel: 17,
  patterns: { learning: 1, improving: 0, retired: 1, retiredPatterns: ["tense_error"] },
};

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("the blueprint shows topic, structure, frames and challenge before writing", async ({ page }) => {
  await page.route("**/api/blueprint", (route) => route.fulfill({ json: FAKE_BLUEPRINT }));
  await page.goto("/write.html");
  const box = page.locator("#blueprint");
  await expect(box).toContainText("Focus: discuss about (Learning)");
  await expect(box).toContainText("Describe a decision you made with other people.");
  await expect(box.locator("ol li")).toHaveCount(3);
  await expect(box.locator("ul li")).toHaveCount(4);
  await expect(box).toContainText("Avoiding it does not count");
  await expect(box).toContainText("We discuss about it.");
  await expectNoSideScroll(page);
});

test("writing still works if the blueprint cannot load", async ({ page }) => {
  await page.route("**/api/blueprint", (route) => route.fulfill({ status: 500, json: { error: "x" } }));
  await page.goto("/write.html");
  await expect(page.locator("#blueprint")).toContainText("could not be loaded");
  await page.locator("#essay").fill("one two three");
  await expect(page.locator("#word-count")).toHaveText("3 words");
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

test("the progress page explains an empty state", async ({ page }) => {
  await page.goto("/progress.html"); // the test server has an empty database
  await expect(page.locator("#bands-empty")).toBeVisible();
  await expect(page.locator("#retired-empty")).toBeVisible();
});

test("the blueprint lists vocabulary for the level", async ({ page }) => {
  await page.route("**/api/blueprint", (route) =>
    route.fulfill({ json: { ...FAKE_BLUEPRINT, vocab: ["nevertheless", "contribute to"] } })
  );
  await page.goto("/write.html");
  const box = page.locator("#blueprint");
  await expect(box.getByText("nevertheless")).toBeHidden(); // folded away at first
  await box.locator("summary").click();
  await expect(box).toContainText("Useful vocabulary for your level");
  await expect(box.getByText("nevertheless")).toBeVisible();
  await expect(box).toContainText("contribute to");
  await expectNoSideScroll(page);
});
