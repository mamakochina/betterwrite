// Browser tests for the admin's Accounts page (users.html, users.js). The list is faked: counts and dates only.
const { test, expect } = require("@playwright/test");

const ACCOUNTS = {
  summary: { accounts: 2, activeThisWeek: 1, joinedThisWeek: 1 },
  accounts: [
    { id: 3, name: "Lina", email: "lina.with.a.very.long.address@example.com", signedUp: true, joined: new Date().toISOString(), level: "B2", lastActive: new Date().toISOString(), tries: 12, skillsPassed: 4, freeWrites: 2, aiChecks: 30 },
    { id: 1, name: "AYB", email: null, signedUp: false, joined: "2026-10-01T00:00:00.000Z", level: null, lastActive: null, tries: 0, skillsPassed: 0, freeWrites: 0, aiChecks: 0 },
  ],
};

test.beforeEach(async ({ page }) => {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
});

test("the admin sees every account with its level and last activity, and no sideways scroll", async ({ page }) => {
  await page.route("**/api/admin/users", (route) => route.fulfill({ json: ACCOUNTS }));
  await page.goto("/users.html");
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
  await expect(page.locator("#us-summary")).toHaveText("2 accounts · 1 active this week · 1 new this week");
  const lina = page.locator(".us-item").first();
  await expect(lina).toContainText("Lina");
  await expect(lina).toContainText("B2");
  await expect(lina).toContainText("today");
  const old = page.locator(".us-item").nth(1);
  await expect(old).toContainText("Old profile, no sign-in yet");
  await expect(old).toContainText("Not set up yet");
  await expect(old).toContainText("never");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("the admin reads the messages from the Contact us form", async ({ page }) => {
  await page.route("**/api/admin/users", (route) => route.fulfill({ json: ACCOUNTS }));
  await page.route("**/api/admin/messages", (route) => route.fulfill({ json: { messages: [{ id: 2, createdAt: new Date().toISOString(), name: "Lina", email: "lina@example.com", message: "<b>Hello</b> I found a bug." }] } }));
  await page.goto("/users.html");
  const message = page.locator("#us-messages .us-item");
  await expect(message).toHaveCount(1);
  await expect(message).toContainText("Lina · lina@example.com");
  await expect(message).toContainText("<b>Hello</b> I found a bug.");
  await expect(page.locator("#us-msg-empty")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("with no messages the page says so", async ({ page }) => {
  await page.route("**/api/admin/users", (route) => route.fulfill({ json: ACCOUNTS }));
  await page.route("**/api/admin/messages", (route) => route.fulfill({ json: { messages: [] } }));
  await page.goto("/users.html");
  await expect(page.locator("#us-msg-empty")).toBeVisible();
});

test("another account is told the list is for the owner", async ({ page }) => {
  await page.route("**/api/admin/users", (route) => route.fulfill({ status: 403, json: { error: "The list of accounts is for the owner only." } }));
  await page.goto("/users.html");
  await expect(page.locator("#us-status")).toHaveText("The list of accounts is for the owner only.");
  await expect(page.locator("#us-list .us-item")).toHaveCount(0);
});

test("a failed load says so calmly", async ({ page }) => {
  await page.route("**/api/admin/users", (route) => route.fulfill({ status: 500, json: { error: "x" } }));
  await page.goto("/users.html");
  await expect(page.locator("#us-status")).toContainText("Could not load the accounts");
});

test("Settings (admin) links to the accounts page", async ({ page }) => {
  await page.route("**/api/profiles", (route) => route.fulfill({ json: { current: { id: 1, name: "AYB", isGuest: false }, people: [{ id: 1, name: "AYB", isGuest: false }], admin: true } }));
  await page.goto("/settings.html");
  await expect(page.getByRole("link", { name: "See the accounts" })).toBeVisible();
});
