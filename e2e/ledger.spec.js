// Screenshot tests for My ledger as short rows (Phase 2), at phone and desktop width, light and dark.
// The ledger answer is faked, so the tests do not depend on the database.
const { test, expect } = require("@playwright/test");

test.beforeEach(async ({ request }) => {
  await request.put("/api/profile", { data: JSON.stringify({ targetLevel: "C1", goal: "General" }) });
});

const day = (n) => "2026-10-" + String(n).padStart(2, "0") + "T10:00:00Z";
const ROWS = [
  { pattern: "wrong_preposition", status: "Learning", errors: 13, opportunities: 15, correct: 2, avoided: 0, lastSeen: day(15), examples: ["It depends of you.", "It depends on you."], exampleIsMistake: [true, false], exampleMarks: [{ start: 3, end: 13, fix: "depends on" }, null] },
  { pattern: "missing_article", status: "Learning", errors: 6, opportunities: 9, correct: 3, avoided: 0, lastSeen: day(14), examples: ["She is teacher.", "She is a teacher."], exampleIsMistake: [true, false], exampleMarks: [{ start: 7, end: 14, fix: "a teacher" }, null] },
  { pattern: "subject_verb_agreement", status: "Learning", errors: 4, opportunities: 8, correct: 4, avoided: 0, lastSeen: day(12), examples: ["The data are clear."], exampleIsMistake: [true], exampleMarks: [null] },
  { pattern: "discuss_about", status: "Improving", errors: 5, opportunities: 12, correct: 7, avoided: 0, lastSeen: day(10), examples: ["We discussed it."], exampleIsMistake: [false] },
  { pattern: "tense_error", status: "Improving", errors: 3, opportunities: 9, correct: 6, avoided: 0, lastSeen: day(9), examples: ["I have went home."], exampleIsMistake: [true], exampleMarks: [null] },
  { pattern: "other", status: "Learning", errors: 9, opportunities: 9, correct: 0, avoided: 0, lastSeen: day(11), examples: ["Odd one."], exampleIsMistake: [true], exampleMarks: [null] },
];

async function open(page) {
  await page.route("**/api/ledger", (route) => route.fulfill({ json: ROWS }));
  await page.goto("/ledger.html");
  await expect(page.locator(".ledger-card")).toHaveCount(6);
}

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

async function snap(page, testInfo, name) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: "e2e-output/" + name + "-" + testInfo.project.name + ".png", fullPage: true, animations: "disabled" });
  await expect(page).toHaveScreenshot(name + ".png", { fullPage: true });
}

test("rows are closed, the tabs show real counts, and picking a tab filters", async ({ page }) => {
  await open(page);
  await expect(page.locator("#ledger-counts button")).toHaveText(["6All", "4Still learning", "2Improving"]);
  await expect(page.locator("#ledger-counts button").first()).toHaveAttribute("aria-pressed", "true");
  // The first card is open; the others are closed rows.
  await expect(page.locator(".ledger-card.first .ledger-meta")).toHaveText(/^13 times · last on 15\sOct/);
  await expect(page.locator("details.row[open]")).toHaveCount(0);
  await expect(page.locator(".ledger-card .ledger-summary").first()).toBeHidden();
  await page.getByRole("button", { name: /Improving/ }).click();
  await expect(page.locator(".ledger-card:visible")).toHaveCount(2);
  await expectNoSideScroll(page);
});

for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " screenshots", () => {
    test.use({ colorScheme: scheme });

    test("my ledger", async ({ page }, testInfo) => {
      await open(page);
      await snap(page, testInfo, "ledger-" + scheme);
    });

    test("my ledger, a row opened", async ({ page }, testInfo) => {
      await open(page);
      await page.locator("details.row > summary").first().click();
      await snap(page, testInfo, "ledger-open-" + scheme);
    });
  });
}
