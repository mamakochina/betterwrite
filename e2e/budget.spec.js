// Browser tests for the monthly AI budget, at phone (360px) and desktop (1280px) width.
// They use the second test server (port 3101, see playwright.config.js): an empty in-memory
// database, no API key, fake AI only, and a budget of $0, so the budget is already used.
// Nothing is faked in the browser for the check: the real server refuses it, and no AI is called.
const { test, expect } = require("@playwright/test");

const BUDGET_SERVER = "http://localhost:3101";
const MESSAGE = "This month's AI budget of $0.00 is used. Your writing stays here.";

// The setup screen is skipped once a profile exists.
async function skipSetup(page) {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
}

test("Today: a check after the budget is used shows the plain budget message and keeps my writing", async ({ page }) => {
  await skipSetup(page);
  await page.goto(BUDGET_SERVER + "/");
  await expect(page.locator("#skill-title")).not.toBeEmpty();
  const text = "The rapid rise of online shopping is forcing small shops to close in many towns.";
  await page.locator("#draft").fill(text);
  // The button is off while the budget is used (tested below). Turn it on by hand, so this test
  // still proves that the server refuses a check that gets through.
  await page.locator("#check").evaluate((button) => { button.disabled = false; });
  await page.locator("#check").click();
  await expect(page.locator("#message")).toContainText(MESSAGE);
  await expect(page.locator("#draft")).toHaveValue(text);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("Free write: an analysis after the budget is used shows the same message", async ({ page }) => {
  await skipSetup(page);
  await page.goto(BUDGET_SERVER + "/write.html");
  const response = await page.evaluate(async () => {
    const r = await fetch("/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "A short essay." }) });
    return { status: r.status, body: await r.json() };
  });
  expect(response.status).toBe(429);
  expect(response.body.error).toBe(MESSAGE);
});

test("Settings: This month shows the cost against the budget", async ({ page }) => {
  await skipSetup(page);
  await page.goto(BUDGET_SERVER + "/settings.html");
  await expect(page.locator("#cost-month")).toHaveText("$0.00 of $0.00");
});

test("Settings on the normal server: no monthly limit, the cost alone", async ({ page }) => {
  await skipSetup(page);
  await page.goto("/settings.html");
  await expect(page.locator("#cost-month")).toHaveText("$0.00 (no monthly limit)");
});

// ---- The "checks are paused" note (budget-banner.js) ----

// "1 Nov": the first day of next month, like the note writes it.
function resumeText() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + 1, 1).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
const NOTE = () => "Checks are paused until " + resumeText() + " because this month's AI budget is used. You can still write; your writing stays here.";

// The pages with a check button: [path, textarea, button].
const PAGES = [
  ["/", "#draft", "#check"],
  ["/write.html", "#essay", "#submit"],
  ["/level.html", "#draft", "#check"],
  ["/placement.html", "#draft", "#check"],
];

// The placement page shows one screen at a time: the box and the check button are on its write screen.
async function toTheBox(page, path) {
  if (path !== "/placement.html") return;
  await page.getByRole("button", { name: /begin/ }).click();
  await page.getByRole("button", { name: "Write about this question" }).click();
}

for (const [path, box, button] of PAGES) {
  test("budget used, " + path + ": one calm note, the check button is off with its reason, writing still works", async ({ page }) => {
    await skipSetup(page);
    await page.goto(BUDGET_SERVER + path);
    await toTheBox(page, path);
    await expect(page.locator("#budget-note")).toHaveText(NOTE());
    await expect(page.locator("#budget-note")).toHaveAttribute("role", "status");
    await expect(page.locator("#budget-reason")).toHaveText("Checking is paused until " + resumeText() + ".");
    await expect(page.locator(button)).toBeDisabled();
    await expect(page.locator("body")).not.toContainText("config.js");
    await page.locator(box).fill("I can still write while checks are paused.");
    await expect(page.locator(box)).toHaveValue("I can still write while checks are paused.");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("budget not used, " + path + ": no note, the check button works", async ({ page }) => {
    await skipSetup(page);
    await page.goto(path);
    await toTheBox(page, path);
    await expect(page.locator(button)).toBeVisible();
    await expect(page.locator(button)).toBeEnabled();
    await expect(page.locator("#budget-note")).toBeHidden();
    await expect(page.locator("#budget-reason")).toBeHidden();
  });
}

test("Free write, budget used: the question slot is a neutral line, never the budget message", async ({ page }) => {
  await skipSetup(page);
  await page.goto(BUDGET_SERVER + "/write.html");
  await expect(page.locator("#fw-question")).toHaveText("The question comes back when checks are on again.");
  await expect(page.locator("#fw-ideas-status")).toBeEmpty();
  await expect(page.locator("#fw-question")).not.toContainText("budget");
});
