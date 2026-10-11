// Browser tests. Run once at phone width and once at desktop width.
// The AI is never called: either the browser request is faked, or the server
// is running without a key (see playwright.config.js).
const { test, expect } = require("@playwright/test");

// The setup screen is skipped once a profile exists, so save one first (these tests are not about setup).
test.beforeEach(async ({ request }) => {
  await request.put("/api/profile", { data: JSON.stringify({ targetLevel: "B2", goal: "General" }) });
});

const words = (n) => Array.from({ length: n }, (_, i) => "word" + i).join(" ");

const FAKE_ANALYSIS = {
  band: "solid B2",
  band_evidence: "Clear structure with a few slips.",
  strengths: ["Clear opening", "Good vocabulary"],
  issues: [{ pattern: "discuss_about", quote: "We discuss about it", explanation: "Discuss needs no 'about'." }],
  mistakes: [],
};

// The page must never be wider than the screen.
async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe("writing page", () => {
  test("loads, counts words, no side scroll", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#word-count")).toHaveText("0 words");
    await page.locator("#essay").fill(words(5));
    await expect(page.locator("#word-count")).toHaveText("5 words");
    await expectNoSideScroll(page);
  });

  test("empty and too-short text shows a warning", async ({ page }) => {
    await page.goto("/");
    await page.locator("#submit").click();
    await expect(page.locator("#message")).toContainText("Too short");
    await page.locator("#essay").fill(words(130));
    await expect(page.locator("#word-count")).toHaveClass(/in-range/);
    await page.locator("#essay").fill(words(300));
    await page.locator("#submit").click();
    await expect(page.locator("#message")).toContainText("Too long");
  });

  test("shows the result when the AI works", async ({ page }) => {
    await page.route("**/api/analyze", (route) => route.fulfill({ json: FAKE_ANALYSIS }));
    await page.goto("/");
    await page.locator("#essay").fill(words(130));
    await page.locator("#submit").click();
    await expect(page.locator("#band")).toHaveText("solid B2");
    await expect(page.locator("#issues")).toContainText("We discuss about it");
    await expectNoSideScroll(page);
  });

  test("shows the server's error message when the AI fails", async ({ page }) => {
    await page.route("**/api/analyze", (route) =>
      route.fulfill({ status: 502, json: { error: "The AI service had a problem. Wait a moment and try again." } })
    );
    await page.goto("/");
    await page.locator("#essay").fill(words(130));
    await page.locator("#submit").click();
    await expect(page.locator("#message")).toContainText("The AI service had a problem");
    await expect(page.locator("#result")).toBeHidden();
    await expect(page.locator("#submit")).toBeEnabled();
  });

  test("shows a friendly message if the reply is not JSON", async ({ page }) => {
    await page.route("**/api/analyze", (route) => route.fulfill({ status: 500, body: "<html>oops</html>" }));
    await page.goto("/");
    await page.locator("#essay").fill(words(130));
    await page.locator("#submit").click();
    await expect(page.locator("#message")).toContainText("Something went wrong");
  });

  test("shows a message when the server cannot be reached", async ({ page }) => {
    await page.route("**/api/analyze", (route) => route.abort());
    await page.goto("/");
    await page.locator("#essay").fill(words(130));
    await page.locator("#submit").click();
    await expect(page.locator("#message")).toContainText("Could not reach the server");
  });

  test("real server without an API key shows a friendly message", async ({ page }) => {
    await page.goto("/");
    await page.locator("#essay").fill(words(130));
    await page.locator("#submit").click();
    await expect(page.locator("#message")).toContainText("API key is missing");
    await expect(page.locator("#message")).toContainText("ANTHROPIC_API_KEY");
  });
});

test.describe("ledger page", () => {
  test("empty ledger shows the empty-state note", async ({ page }) => {
    // Faked, because the phone and desktop runs share one server and database.
    await page.route("**/api/ledger", (route) => route.fulfill({ json: [] }));
    await page.goto("/ledger.html");
    await expect(page.locator("#empty")).toBeVisible();
    await expectNoSideScroll(page);
  });

  test("shows a pattern with a very long word without side scroll", async ({ page }) => {
    // Faked, so the shared test database stays empty for the other tests.
    const row = { pattern: "missing_article", status: "Learning", errors: 1, opportunities: 1, avoided: 0, lastSeen: "2026-10-01T10:00:00Z", examples: ["A".repeat(200)] };
    await page.route("**/api/ledger", (route) => route.fulfill({ json: [row] }));
    await page.goto("/ledger.html");
    await expect(page.locator(".pattern")).toHaveCount(1);
    await expectNoSideScroll(page);
  });

  test("bad import file shows an error", async ({ page }) => {
    await page.goto("/ledger.html");
    await page.locator("#import-file").setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from("not json") });
    await expect(page.locator("#message")).toContainText("Import failed");
  });

  test("ledger load failure shows a message", async ({ page }) => {
    await page.route("**/api/ledger", (route) => route.fulfill({ status: 500, json: { error: "x" } }));
    await page.goto("/ledger.html");
    await expect(page.locator("#message")).toContainText("Could not load the ledger");
  });
});
