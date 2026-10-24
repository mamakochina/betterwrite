// Browser tests for the landing page (welcome.html) and the sign-in pieces in the browser (clerk-load.js, and the
// account menu in profile-menu.js), at phone (360px) and desktop (1280px) width. The test server has no Clerk
// keys, so sign-in is off unless a test fakes /api/auth/config; Clerk's own scripts are never loaded from the internet.
const { test, expect } = require("@playwright/test");

test("the landing page tells what the app is, with the ladder, a day, then and now, and the three rules", async ({ page }) => {
  await page.goto("/welcome.html");
  await expect(page).toHaveTitle("BetterWrite: an English writing coach");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Write English like a C1 writer, one skill at a time.");
  for (const name of ["The C1 ladder", "A day with BetterWrite", "Progress you can see in your own words", "Three rules the coach keeps", "Your first step is one sentence."]) {
    await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
  }
  await expect(page.locator(".lp-stage")).toHaveCount(5);
  await expect(page.locator(".lp-day li")).toHaveCount(5);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("without sign-in (no Clerk keys) the buttons simply open the app", async ({ page }) => {
  await page.goto("/welcome.html");
  const create = page.locator(".lp-hero [data-auth='sign-up']");
  await expect(create).toHaveAttribute("href", "/");
  await expect(page.locator("[data-auth-open]").first()).toBeHidden();
  await create.click();
  await page.waitForURL((url) => !url.pathname.endsWith("welcome.html"));
});

test("when Clerk's sign-in box cannot load, the page says so instead of doing nothing", async ({ page }) => {
  await page.route("**/api/auth/config", (route) => route.fulfill({ json: { on: true, publishableKey: "pk_test_eA", frontendApi: "clerk.invalid" } }));
  await page.route("https://clerk.invalid/**", (route) => route.abort());
  await page.goto("/welcome.html");
  const note = page.locator(".lp-hero [data-auth-note]");
  await expect(note).toHaveText("The sign-in box could not load. Check your internet connection, then reload the page.");
  await page.locator(".lp-hero [data-auth='sign-in']").click();
  await expect(page).toHaveURL(/welcome\.html$/);
});

test("an /api/ call that says 'signed out' sends the page back to the start", async ({ page }) => {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/costs", (route) => route.fulfill({ status: 401, headers: { "X-Auth": "signed-out" }, json: { error: "Please sign in again.", signedOut: true } }));
  await page.goto("/settings.html");
  await page.waitForURL((url) => !url.pathname.endsWith("settings.html"));
});

test("with sign-in on, the profile block is the account menu: who is signed in, Manage your account, Sign out", async ({ page }) => {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/profiles", (route) =>
    route.fulfill({ json: { current: { id: 3, name: "Lina", isGuest: false }, people: [{ id: 3, name: "Lina", isGuest: false }], signedIn: true, email: "lina@example.com" } })
  );
  await page.goto("/settings.html");
  const block = page.locator(".profile-btn");
  await expect(block).toContainText("Lina");
  await expect(block).toHaveAttribute("aria-label", "Your account: Lina. Open the account menu.");
  await block.click();
  const menu = page.locator("#profile-menu");
  await expect(menu.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(menu.locator(".profile-email")).toHaveText("Lina · lina@example.com");
  await expect(menu.getByRole("button", { name: "Manage your account" })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(menu.getByText("Add a profile for a friend")).toBeHidden();
  await expect(menu.getByRole("button", { name: /Guest profile/ })).toBeHidden();
});

// Screenshot tests (DESIGN.md quality bar). The first run saves the pictures; later runs compare.
for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " screenshots", () => {
    test.use({ colorScheme: scheme });

    test("the landing page", async ({ page }) => {
      await page.goto("/welcome.html");
      await page.evaluate(() => document.fonts.ready);
      await expect(page).toHaveScreenshot("welcome-" + scheme + ".png", { fullPage: true });
    });
  });
}
