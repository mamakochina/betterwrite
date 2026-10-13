// Browser tests for the "AI cost" section of the Settings page, at phone (360px) and
// desktop (1280px) width. The profile and the costs are faked in the browser.
const { test, expect } = require("@playwright/test");

async function setUp(page, costs) {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/costs", (route) => route.fulfill(costs));
}

test("shows today's cost, this month's cost of the budget, and today's checks", async ({ page }) => {
  await setUp(page, { json: { todayUsd: 0.004, monthUsd: 0.6123, checksToday: 3, dailyLimit: 20, budgetUsd: 6, budgetSpentUsd: 0.6123 } });
  await page.goto("/settings.html");
  await expect(page.locator("#cost-today")).toHaveText("under $0.01");
  await expect(page.locator("#cost-month")).toHaveText("$0.61 of $6.00");
  await expect(page.locator("#checks-today")).toHaveText("3 of 20");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("says what to do when the costs cannot be loaded", async ({ page }) => {
  await setUp(page, { status: 500, json: { error: "x" } });
  await page.goto("/settings.html");
  await expect(page.locator("#cost-note")).toHaveText("Could not load the costs. Check that the server is running, then reload the page.");
});

// Screenshot tests (DESIGN.md quality bar). The first run saves the pictures; later runs compare.
for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " screenshots", () => {
    test.use({ colorScheme: scheme });

    test("settings with the AI cost", async ({ page }) => {
      await setUp(page, { json: { todayUsd: 0.0312, monthUsd: 0.6123, checksToday: 3, dailyLimit: 20, budgetUsd: 6, budgetSpentUsd: 0.6123 } });
      await page.goto("/settings.html");
      await expect(page.locator("#checks-today")).toHaveText("3 of 20");
      await page.evaluate(() => document.fonts.ready);
      await expect(page).toHaveScreenshot("settings-" + scheme + ".png", { fullPage: true });
    });
  });
}
