// Browser tests for the "AI limits for other people" section of the Settings page (admin only), at phone (360px) and
// desktop (1280px) width. The server's answers are faked in the browser.
const { test, expect } = require("@playwright/test");

function limits(overrides = {}) {
  return {
    paused: false,
    dailyUsd: 0.4,
    monthlyUsd: 40,
    serverPaused: false,
    spentTodayUsd: 0.12,
    spentMonthUsd: 3.5,
    peopleToday: 1,
    resumes: "1 Nov",
    people: [
      { id: 3, name: "Lina", email: "lina@example.com", spentTodayUsd: 0.12, spentMonthUsd: 2.1, capUsd: 0.4, customCap: false },
      { id: 4, name: "Omar", email: null, spentTodayUsd: 0, spentMonthUsd: 0, capUsd: 2, customCap: true },
    ],
    ...overrides,
  };
}

// Fakes the limits route like the server: GET returns the state, POST changes it and returns it. Remembers the posts.
async function fakeLimits(page, state) {
  const posts = [];
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/costs", (route) => route.fulfill({ json: { todayUsd: 0, monthUsd: 0, checksToday: 0, dailyLimit: null, budgetOn: false, budgetUsd: 60, budgetSpentUsd: 0 } }));
  await page.route("**/api/profiles", (route) => route.fulfill({ json: { current: { id: 1, name: "AYB", isGuest: false }, people: [{ id: 1, name: "AYB", isGuest: false }], admin: true } }));
  await page.route("**/api/admin/limits", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      posts.push(body);
      if (body.dailyUsd === 99) return route.fulfill({ status: 400, json: { error: "The daily cap must be a number from 0 to 50 dollars." } });
      if (body.userId !== undefined) {
        const person = state.people.find((p) => p.id === body.userId);
        person.customCap = body.dailyUsd !== null;
        person.capUsd = body.dailyUsd === null ? state.dailyUsd : body.dailyUsd;
      } else {
        for (const key of ["paused", "dailyUsd", "monthlyUsd"]) if (body[key] !== undefined) state[key] = body[key];
      }
    }
    return route.fulfill({ json: state });
  });
  return posts;
}

test("the admin sees the limits, what others spent and each person's cap", async ({ page }) => {
  await fakeLimits(page, limits());
  await page.goto("/settings.html");
  await expect(page.getByRole("heading", { name: "AI limits for other people" })).toBeVisible();
  await expect(page.locator("#limit-today")).toHaveText("$0.12");
  await expect(page.locator("#limit-month")).toHaveText("$3.50 of $40.00");
  await expect(page.locator("#limit-daily")).toHaveValue("0.4");
  await expect(page.locator("#limit-monthly")).toHaveValue("40");
  await expect(page.locator("#limit-resumes")).toHaveText("1 Nov");
  await expect(page.locator(".limit-person")).toHaveCount(2);
  await expect(page.locator(".limit-person").first()).toContainText("Lina");
  await expect(page.locator(".limit-person").first()).toContainText("Today $0.12 of $0.40");
  await expect(page.locator(".limit-person").nth(1)).toContainText("(your cap for them)");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("the pause switch saves at once, and turning it off saves again", async ({ page }) => {
  const posts = await fakeLimits(page, limits());
  await page.goto("/settings.html");
  await page.locator("#limit-paused").check();
  await expect(page.locator("#limit-message")).toHaveText("The AI is paused for everyone except you.");
  expect(posts.at(-1)).toEqual({ paused: true });
  await page.locator("#limit-paused").uncheck();
  await expect(page.locator("#limit-message")).toHaveText("The AI is on again for everyone.");
  expect(posts.at(-1)).toEqual({ paused: false });
});

test("the two general caps are saved with one button, and a typo is refused with the server's message", async ({ page }) => {
  const posts = await fakeLimits(page, limits());
  await page.goto("/settings.html");
  await page.locator("#limit-daily").fill("$0,75");
  await page.locator("#limit-monthly").fill("25");
  await page.locator("#limit-save").click();
  await expect(page.locator("#limit-message")).toContainText("Saved");
  expect(posts.at(-1)).toEqual({ dailyUsd: 0.75, monthlyUsd: 25 });
  await page.locator("#limit-daily").fill("lots");
  await page.locator("#limit-save").click();
  await expect(page.locator("#limit-message")).toContainText("Type both amounts in dollars");
  await page.locator("#limit-daily").fill("99");
  await page.locator("#limit-save").click();
  await expect(page.locator("#limit-message")).toHaveText("The daily cap must be a number from 0 to 50 dollars.");
});

test("I can raise the cap for one person, and send them back to the general cap", async ({ page }) => {
  const posts = await fakeLimits(page, limits());
  await page.goto("/settings.html");
  const lina = page.locator(".limit-person").first();
  await lina.locator(".limit-input").fill("1.50");
  await lina.getByRole("button", { name: "Set cap" }).click();
  await expect(page.locator("#limit-message")).toContainText("Lina can now use up to $1.50");
  expect(posts.at(-1)).toEqual({ userId: 3, dailyUsd: 1.5 });
  await expect(page.locator(".limit-person").first()).toContainText("(your cap for them)");
  await page.locator(".limit-person").first().getByRole("button", { name: "Use the general cap" }).click();
  expect(posts.at(-1)).toEqual({ userId: 3, dailyUsd: null });
  await expect(page.locator(".limit-person").first()).not.toContainText("(your cap for them)");
  await lina.locator(".limit-input").fill("abc");
  await lina.getByRole("button", { name: "Set cap" }).click();
  await expect(page.locator("#limit-message")).toHaveText("Type an amount in dollars, like 1.50.");
});

test("the server setting AI_PAUSED is explained", async ({ page }) => {
  await fakeLimits(page, limits({ paused: true, serverPaused: true }));
  await page.goto("/settings.html");
  await expect(page.locator("#limit-server-paused")).toBeVisible();
  await expect(page.locator("#limit-paused")).not.toBeChecked();
});

test("another account never sees the section: the server says 403", async ({ page }) => {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "B2", goal: "General" } } }));
  await page.route("**/api/profiles", (route) => route.fulfill({ json: { current: { id: 3, name: "Lina", isGuest: false }, people: [{ id: 3, name: "Lina", isGuest: false }], admin: false } }));
  await page.route("**/api/admin/limits", (route) => route.fulfill({ status: 403, json: { error: "The AI limits are for the owner only." } }));
  await page.goto("/settings.html");
  await expect(page.getByRole("heading", { name: "Start fresh" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "AI limits for other people" })).toBeHidden();
});

test("pictures of the section, light and dark", async ({ page }, info) => {
  await fakeLimits(page, limits());
  for (const scheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/settings.html");
    await page.locator("#limits-section").waitFor();
    await page.locator("#limits-section").screenshot({ path: "e2e-output/limits/limits-" + scheme + "-" + info.project.name + ".png" });
  }
});
