// Browser tests. Run once at phone width and once at desktop width.
// The AI is never called: either the browser request is faked, or the server
// is running without a key (see playwright.config.js).
const { test, expect } = require("@playwright/test");

// The setup screen is skipped once a profile exists, so save one first (these tests are not about setup). It is C1 because target B2 now gets the B2 ladder, and these tests are about the C1 content (B2 has e2e/b2.spec.js).
test.beforeEach(async ({ request }) => {
  await request.put("/api/profile", { data: JSON.stringify({ targetLevel: "C1", goal: "General" }) });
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
    await page.goto("/write.html");
    await expect(page.locator("#word-count")).toHaveText("0 words");
    await page.locator("#essay").fill(words(5));
    await expect(page.locator("#word-count")).toHaveText("5 words");
    await expectNoSideScroll(page);
  });

  test("empty text shows a warning", async ({ page }) => {
    await page.goto("/write.html");
    await page.locator("#submit").click();
    await expect(page.locator("#message")).toContainText("Write something first");
    await page.locator("#essay").fill(words(1200));
    await page.locator("#submit").click();
    await expect(page.locator("#message")).toContainText("The limit is 1000");
  });

  test("shows the result when the AI works", async ({ page }) => {
    await page.route("**/api/analyze", (route) => route.fulfill({ json: FAKE_ANALYSIS }));
    await page.goto("/write.html");
    await page.locator("#essay").fill(words(130));
    await page.locator("#submit").click();
    await expect(page.locator("#band")).toHaveText("solid B2");
    await expect(page.locator("#issues")).toContainText("We discuss about it");
    await expectNoSideScroll(page);
  });

  test("a failed check says what to do next, not the server's words, and keeps the writing", async ({ page }) => {
    await page.route("**/api/analyze", (route) =>
      route.fulfill({ status: 502, json: { error: "The AI service had a problem. Wait a moment and try again." } })
    );
    await page.goto("/write.html");
    await page.locator("#essay").fill(words(130));
    await page.locator("#submit").click();
    await expect(page.locator("#message")).toHaveText("The check did not finish. Wait a moment, then press Check my writing again. Your writing is still here.");
    await expect(page.locator("#message")).not.toContainText("AI service");
    await expect(page.locator("#result")).toBeHidden();
    await expect(page.locator("#submit")).toBeEnabled();
    await expect(page.locator("#essay")).toHaveValue(words(130));
  });

  test("shows a friendly message if the reply is not JSON", async ({ page }) => {
    await page.route("**/api/analyze", (route) => route.fulfill({ status: 500, body: "<html>oops</html>" }));
    await page.goto("/write.html");
    await page.locator("#essay").fill(words(130));
    await page.locator("#submit").click();
    await expect(page.locator("#message")).toHaveText("The check did not finish. Wait a moment, then press Check my writing again. Your writing is still here.");
  });

  test("shows a message when the server cannot be reached", async ({ page }) => {
    await page.route("**/api/analyze", (route) => route.abort());
    await page.goto("/write.html");
    await page.locator("#essay").fill(words(130));
    await page.locator("#submit").click();
    await expect(page.locator("#message")).toHaveText("The app could not be reached. Check your connection, then press Check my writing again. Your writing is still here.");
  });

  test("real server without an API key: a calm message, the set-up detail stays out of the page", async ({ page }) => {
    await page.goto("/write.html");
    await page.locator("#essay").fill(words(130));
    await page.locator("#submit").click();
    await expect(page.locator("#message")).toContainText("Your writing is still here.");
    await expect(page.locator("#message")).not.toContainText("ANTHROPIC_API_KEY");
    await expect(page.locator("#message")).not.toContainText(".env");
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

  test("the cards: plain titles and summary, the one to work on first on top, right sentences apart, Other last", async ({ page }) => {
    const rows = [
      { pattern: "other", status: "Learning", errors: 9, opportunities: 9, correct: 0, avoided: 0, lastSeen: "2026-10-03T10:00:00Z", examples: ["Odd one."], exampleIsMistake: [true] },
      { pattern: "missing_article", status: "Learning", errors: 1, opportunities: 1, correct: 1, avoided: 0, lastSeen: "2026-10-01T10:00:00Z", examples: ["She is teacher.", "She is a teacher."], exampleIsMistake: [true, false] },
      { pattern: "wrong_preposition", status: "Learning", errors: 3, opportunities: 4, correct: 1, avoided: 0, lastSeen: "2026-10-02T10:00:00Z", examples: ["It depends of you.", "It depends on you."], exampleIsMistake: [true, false] },
    ];
    await page.route("**/api/ledger", (route) => route.fulfill({ json: rows }));
    await page.goto("/ledger.html");
    const cards = page.locator(".ledger-card");
    await expect(cards.locator("h3")).toHaveText(["Fixed prepositions", "Articles (a, an, the)", "Other mistakes"]);
    await expect(cards.first().locator(".ledger-first")).toHaveText("Work on this first");
    await expect(cards.first().locator(".ledger-meta")).toHaveText(/^3 times · last on 2.Oct/);
    await expect(cards.first().locator(".ledger-examples li")).toHaveText(["It depends of you."]);
    // The other patterns are closed rows; open one to see the summary and the sentences.
    await expect(cards.nth(1).locator(".ledger-summary")).toBeHidden();
    await cards.nth(1).locator("details.row > summary").click();
    await expect(cards.nth(1).locator(".ledger-summary")).toHaveText(/^You made this mistake once, last on 1.Oct.* You also got it right once[.]$/);
    await expect(cards.nth(1).locator(".ledger-examples:not(.right) li")).toHaveText(["She is teacher."]);
    await expect(cards.nth(1).locator(".ledger-examples.right li")).toHaveText(["She is a teacher."]);
    await expect(cards.nth(2).locator(".practice")).toHaveCount(0);
    await expectNoSideScroll(page);
  });

  test("only the wrong words of a mistake are marked; a mistake with no saved words is shown as it is", async ({ page }) => {
    const rows = [
      { pattern: "missing_article", status: "Learning", errors: 9, opportunities: 9, correct: 0, avoided: 0, lastSeen: "2026-10-05T10:00:00Z", examples: ["x"], exampleIsMistake: [true] },
      {
        pattern: "wrong_preposition", status: "Learning", errors: 2, opportunities: 2, correct: 0, avoided: 0, lastSeen: "2026-10-02T10:00:00Z",
        examples: ["It depends of you.", "She is good in maths."], exampleIsMistake: [true, true],
        exampleMarks: [{ start: 3, end: 13 }, null],
      },
    ];
    await page.route("**/api/ledger", (route) => route.fulfill({ json: rows }));
    await page.goto("/ledger.html");
    await page.locator(".ledger-card").nth(1).locator("details.row > summary").click();
    const items = page.locator(".ledger-card").nth(1).locator(".ledger-examples li");
    await expect(items.nth(0).locator("mark")).toHaveText("depends of");
    await expect(items.nth(0)).toHaveText("It depends of you.");
    await expect(items.nth(1).locator("mark")).toHaveCount(0);
  });

  test("a sentence that counted in several checks says so", async ({ page }) => {
    const rows = [
      {
        pattern: "register_slip", status: "Learning", errors: 4, opportunities: 5, correct: 1, avoided: 0, lastSeen: "2026-10-15T10:00:00Z",
        examples: ["You don`t need to leave."], exampleIsMistake: [true], exampleMarks: [null], exampleCounts: [4],
      },
    ];
    await page.route("**/api/ledger", (route) => route.fulfill({ json: rows }));
    await page.goto("/ledger.html");
    await expect(page.locator(".ledger-examples li .ledger-repeat")).toHaveText("Found in 4 checks");
  });

  test("tapping the underlined words shows the sentence with the right words", async ({ page }) => {
    const rows = [
      { pattern: "missing_article", status: "Learning", errors: 9, opportunities: 9, correct: 0, avoided: 0, lastSeen: "2026-10-05T10:00:00Z", examples: ["x"], exampleIsMistake: [true] },
      {
        pattern: "wrong_preposition", status: "Learning", errors: 2, opportunities: 2, correct: 0, avoided: 0, lastSeen: "2026-10-02T10:00:00Z",
        examples: ["It depends of you.", "She is good in maths."], exampleIsMistake: [true, true],
        exampleMarks: [{ start: 3, end: 13, fix: "depends on" }, { start: 12, end: 14, fix: "" }],
      },
    ];
    await page.route("**/api/ledger", (route) => route.fulfill({ json: rows }));
    await page.goto("/ledger.html");
    await expect(page.locator(".ledger-tap-note")).toHaveText("Tap the underlined words to see the right ones.");
    await page.locator(".ledger-card").nth(1).locator("details.row > summary").click();
    const items = page.locator(".ledger-card").nth(1).locator(".ledger-examples li");
    const wrong = items.nth(0).getByRole("button", { name: "depends of: show the right words" });
    await expect(wrong).toHaveAttribute("aria-expanded", "false");
    await expect(items.nth(0).locator(".ledger-right")).toBeHidden();
    await wrong.click();
    await expect(wrong).toHaveAttribute("aria-expanded", "true");
    await expect(items.nth(0).locator(".ledger-right")).toHaveText("Right: It depends on you.");
    await expect(items.nth(0).locator(".ledger-right mark")).toHaveText("depends on");
    await wrong.click();
    await expect(items.nth(0).locator(".ledger-right")).toBeHidden();
    // Without the right words, the mark is plain, not a button.
    await expect(items.nth(1).getByRole("button")).toHaveCount(0);
    await expect(items.nth(1).locator("mark")).toHaveText("in");
  });

  test("the backup is on Settings now: a bad import file shows an error", async ({ page }) => {
    await page.goto("/settings.html");
    await page.locator("#import-file").setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from("not json") });
    await expect(page.locator("#backup-message")).toContainText("Import failed");
  });

  test("ledger load failure shows a calm message and a way to try again", async ({ page }) => {
    let fail = true;
    await page.route("**/api/ledger", (route) => (fail ? route.fulfill({ status: 500, json: { error: "x" } }) : route.fulfill({ json: [] })));
    await page.goto("/ledger.html");
    await expect(page.locator("#message")).toContainText("Could not load the ledger");
    await expect(page.locator("#message")).not.toContainText("server");
    fail = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.locator("#message")).toBeEmpty();
    await expect(page.locator("#empty")).toBeVisible();
  });

  test("an empty ledger has a way to Today; counts and status notes show with patterns", async ({ page }) => {
    await page.route("**/api/ledger", (route) => route.fulfill({ json: [] }));
    await page.goto("/ledger.html");
    await expect(page.locator("#empty").getByRole("link", { name: "Go to Today" })).toHaveAttribute("href", "index.html");
    await expect(page.locator("#ledger-counts")).toBeHidden();

    const rows = [
      { pattern: "wrong_preposition", status: "Learning", errors: 3, opportunities: 4, correct: 0, avoided: 0, lastSeen: "2026-10-02T10:00:00Z", examples: ["It depends of you."], exampleIsMistake: [true] },
      { pattern: "missing_article", status: "Improving", errors: 4, opportunities: 8, correct: 4, avoided: 0, lastSeen: "2026-10-01T10:00:00Z", examples: ["She is teacher."], exampleIsMistake: [true] },
      { pattern: "discuss_about", status: "Retired", errors: 3, opportunities: 8, correct: 5, avoided: 0, lastSeen: "2026-09-20T10:00:00Z", examples: ["We discussed it."], exampleIsMistake: [false] },
    ];
    await page.unroute("**/api/ledger");
    await page.route("**/api/ledger", (route) => route.fulfill({ json: rows }));
    await page.goto("/ledger.html");
    await expect(page.locator("#ledger-counts")).toHaveText("3All1Still learning1Improving1Retired");
    await page.locator(".ledger-card summary").first().click();
    await page.locator(".ledger-card summary").nth(1).click();
    await expect(page.locator(".ledger-status-note")).toHaveText(["Getting better. Keep using it right in your own writing.", "You now use it right in your own writing."]);
    await expect(page.locator(".ledger-card.first h3")).toHaveText("Fixed prepositions");
    // Picking a tab hides the other statuses; a count of 0 would hide the tab itself.
    await page.getByRole("button", { name: /Improving/ }).click();
    await expect(page.locator(".ledger-card:visible")).toHaveCount(1);
    await page.getByRole("button", { name: /All$/ }).click();
    await expect(page.locator(".ledger-card:visible")).toHaveCount(3);
    // Each card is a labelled region.
    await expect(page.getByRole("region", { name: "Fixed prepositions" })).toHaveCount(1);
  });
});
