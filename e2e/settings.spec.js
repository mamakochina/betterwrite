// Browser tests for the "AI cost" section of the Settings page, at phone (360px) and
// desktop (1280px) width. The profile and the costs are faked in the browser.
const { test, expect } = require("@playwright/test");

async function setUp(page, costs) {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/costs", (route) => route.fulfill(costs));
  // The AI limits card has its own spec (limits.spec.js); here it stays out of the pictures.
  await page.route("**/api/admin/limits", (route) => route.fulfill({ status: 403, json: { error: "x" } }));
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

test("the admin (AYB) sees the AI cost and the Improve the coach card", async ({ page }) => {
  await setUp(page, { json: { todayUsd: 0, monthUsd: 0, checksToday: 0, dailyLimit: null, budgetOn: false, budgetUsd: 60, budgetSpentUsd: 0 } });
  await page.route("**/api/profiles", (route) => route.fulfill({ json: { current: { id: 1, name: "AYB", isGuest: false }, people: [{ id: 1, name: "AYB", isGuest: false }], admin: true } }));
  await page.goto("/settings.html");
  await expect(page.getByRole("heading", { name: "AI cost" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Improve the coach" })).toBeVisible();
});

test("another account (not the admin) sees neither the AI cost nor the Improve the coach card, and the costs are never asked for", async ({ page }) => {
  let costCalls = 0;
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "B2", goal: "General" } } }));
  await page.route("**/api/costs", (route) => {
    costCalls += 1;
    return route.fulfill({ json: { checksToday: 1, dailyLimit: 20, budgetOn: false, budgetReached: false, budgetResumes: "2026-11-01" } });
  });
  await page.route("**/api/profiles", (route) => route.fulfill({ json: { current: { id: 3, name: "Lina", isGuest: false }, people: [{ id: 3, name: "Lina", isGuest: false }], signedIn: true, email: "lina@example.com", admin: false } }));
  await page.goto("/settings.html");
  await expect(page.getByRole("heading", { name: "Look" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Start fresh" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "AI cost" })).toBeHidden();
  await expect(page.getByRole("heading", { name: "Improve the coach" })).toBeHidden();
  await expect(page.getByRole("link", { name: "Open the problem log" })).toBeHidden();
  expect(costCalls).toBe(0);
});

test("says what to do when the costs cannot be loaded", async ({ page }) => {
  await setUp(page, { status: 500, json: { error: "x" } });
  await page.goto("/settings.html");
  await expect(page.locator("#cost-note")).toHaveText("Could not load the costs. Check that the server is running, then reload the page.");
});

// Screenshot tests (DESIGN.md quality bar). The first run saves the pictures; later runs compare.
test('the dark mode switch changes the look, and every page keeps it', async ({ page }) => {
  await setUp(page, { json: { todayUsd: 0, monthUsd: 0, checksToday: 0, dailyLimit: 20, budgetUsd: 6, budgetSpentUsd: 0 } });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/settings.html');
  const toggle = page.locator('#dark-toggle');
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.goto('/words.html');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.goto('/settings.html');
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('the dark mode switch starts on when the device is dark', async ({ page }) => {
  await setUp(page, { json: { todayUsd: 0, monthUsd: 0, checksToday: 0, dailyLimit: 20, budgetUsd: 6, budgetSpentUsd: 0 } });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/settings.html');
  await expect(page.locator('#dark-toggle')).toBeChecked();
});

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
