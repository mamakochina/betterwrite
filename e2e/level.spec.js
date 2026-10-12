// Browser tests for the C1 level check (build step 9), at phone (360px) and desktop (1280px) width.
// Every level check answer is faked in the browser, so the tests never call the AI and never
// save a band on the shared test server.
const { test, expect } = require("@playwright/test");

const QUESTION = "Should schools teach children how to manage money?";
const TASK = "Write a short essay (220-300 words) that answers this question: " + QUESTION + " Use an introduction, body paragraphs and a conclusion.";
const PAGE = { question: QUESTION, task: TASK, words: [220, 300], ladderDone: false, last: null };
const LAST = { question: "Should voting be compulsory in national elections?", band: "high B2", date: "2026-10-05T10:00:00Z" };

// About 240 words, with the quotes used below.
const TEXT =
  "Few skills shape adult life as directly as the ability to manage money, yet many young people leave school without it. " +
  "In my view, schools should teach children how to budget, save and borrow wisely, although this should not come at the cost of core subjects.\n\n" +
  "The most convincing reason is that financial mistakes made early can follow a person for decades. " +
  "A teenager who does not understand interest may take out an expensive loan for a phone, which in turn leads to debt that limits their choices later. " +
  "Lessons on simple budgeting would arguably prevent many of these problems before they begin.\n\n" +
  "Admittedly, some argue that money is a private matter that parents should teach at home. " +
  "This is a fair point, since families know their own situation best. " +
  "Even so, not every parent has the knowledge or the confidence to explain credit cards or pensions, " +
  "so leaving it to families tends to widen the gap between rich and poor households.\n\n" +
  "There is also a practical benefit for schools themselves. " +
  "Money lessons can be built into mathematics, giving abstract topics such as percentages a clear purpose that students recognise from daily life.\n\n" +
  "In conclusion, teaching children to manage money is not a luxury but a basic preparation for adult life. " +
  "If schools combine it with existing subjects, they can give every student, whatever their background, a fairer start.";

const RESULT = {
  band: "low C1",
  band_reason: "You argue a clear position across linked paragraphs, with careful claims and a fair concession.",
  evidence: [
    { quote: "which in turn leads to debt", point: "You explain a chain of causes and effects.", kind: "strength" },
    { quote: "Admittedly, some argue that money is a private matter", point: "You present the other side fairly before answering it.", kind: "strength" },
    { quote: "There is also a practical benefit for schools themselves.", point: "This paragraph adds a new point but is not linked back to your thesis.", kind: "limit" },
  ],
  missing: [
    "Link every body paragraph back to your thesis.",
    "Use a wider range of precise words instead of general ones like \"problems\".",
  ],
  summary: "A solid low C1 essay. Tighter links between paragraphs would lift it.",
};

const WORD_NOTE = { count: 205, min: 220, max: 300, note: "Your essay has 205 words. Aim for 220 to 300 next time." };

// The setup is done (a profile exists). GET /api/level-check answers "start"; a check answers
// "answer" (an object, or a function for an error). "sent" keeps what the page posted.
async function setUp(page, start = PAGE, answer = { question: QUESTION, text: TEXT, result: RESULT, wordNote: null }) {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  const sent = [];
  await page.route("**/api/level-check", async (route) => {
    if (route.request().method() !== "POST") return route.fulfill({ json: start });
    sent.push(route.request().postDataJSON());
    await route.fulfill(typeof answer === "function" ? answer() : { json: answer });
  });
  return sent;
}

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("the form: the question in the task and the word limits; no ladder note, no last check", async ({ page }) => {
  await setUp(page);
  await page.goto("/level.html");
  await expect(page.locator("h1")).toHaveText("C1 level check");
  await expect(page.locator("#level-form")).toBeVisible();
  await expect(page.locator("#task-meta")).toHaveText("Your task: a short essay, 220 to 300 words");
  await expect(page.locator("#task em")).toHaveText(QUESTION);
  await expect(page.locator("#task")).toHaveText(TASK);
  await expect(page.locator("#count")).toHaveText("0 words (aim for 220 to 300)");
  await page.locator("#draft").fill("one two three");
  await expect(page.locator("#count")).toHaveText("3 words (aim for 220 to 300)");
  await expect(page.locator("#level-done")).toBeHidden();
  await expect(page.locator("#level-last")).toBeHidden();
  await expect(page.locator(".site-header .nav")).toHaveCount(1);
  await expectNoSideScroll(page);
});

test("the ladder is done and an earlier check exists: the note and the last band", async ({ page }) => {
  await setUp(page, { ...PAGE, ladderDone: true, last: LAST });
  await page.goto("/level.html");
  await expect(page.locator("#level-done")).toHaveText("You have finished the C1 ladder. This essay shows where you stand now.");
  await expect(page.locator("#level-last")).toBeVisible();
  await expect(page.locator("#level-last")).toHaveText(/^Your last level check: high B2 \(.*2026\)\.$/);
});

test("empty writing is not sent", async ({ page }) => {
  const sent = await setUp(page);
  await page.goto("/level.html");
  await page.getByRole("button", { name: "Check my essay" }).click();
  await expect(page.locator("#message")).toHaveText("Write your essay first.");
  expect(sent).toHaveLength(0);
});

test("checking shows the band, the evidence, what is still missing and the way on", async ({ page }) => {
  const sent = await setUp(page);
  await page.goto("/level.html");
  await page.locator("#draft").fill(TEXT);
  await page.getByRole("button", { name: "Check my essay" }).click();

  await expect(page.locator(".verdict-word")).toHaveText("low C1");
  expect(sent).toEqual([{ question: QUESTION, text: TEXT }]);
  const banner = page.locator(".band-box");
  await expect(banner.locator(".label")).toHaveText("Your band");
  await expect(banner).toContainText(RESULT.band_reason);
  await expect(banner.locator(".small")).toHaveText(RESULT.summary);
  await expect(page.locator("#level-result .quiet-note")).toHaveCount(0);

  // Evidence: strengths get a green tick, limits a blue info dot.
  const evidence = page.locator(".group-met");
  await expect(evidence.locator(".label")).toHaveText("Evidence from your text");
  await expect(evidence.locator(".item h3")).toHaveText(["Shows the level", "Shows the level", "Holds it back"]);
  await expect(evidence.locator(".item .yours")).toHaveText(RESULT.evidence.map((e) => "In your text: " + e.quote));
  await expect(evidence.locator(".item .dot.met")).toHaveCount(2);
  await expect(evidence.locator(".item").nth(2).locator(".dot.flag")).toHaveCount(1);
  await expect(evidence.locator(".item").nth(2)).toContainText(RESULT.evidence[2].point);

  // Still missing: numbered pink dots.
  const missing = page.locator(".group-bad");
  await expect(missing.locator(".label")).toHaveText("Still missing for C1");
  await expect(missing.locator(".item")).toHaveText(RESULT.missing);
  // Each dot shows its number from the list's counter (see the result pictures).
  const numbers = await missing.locator(".dot.bad").evaluateAll((dots) => dots.map((d) => getComputedStyle(d, "::before").content));
  expect(numbers).toEqual(["counter(item)", "counter(item)"]);

  const next = page.locator(".start-card");
  await expect(next.getByRole("link", { name: "See my band over time" })).toHaveAttribute("href", "progress.html");
  await expect(next.getByRole("link", { name: "Start a new level check" })).toHaveAttribute("href", "level.html");

  // The essay stays as it was checked; no second check of it.
  await expect(page.locator("#draft")).toHaveValue(TEXT);
  await expect(page.locator("#draft")).not.toBeEditable();
  await expect(page.locator("#check")).toBeHidden();
  await expectNoSideScroll(page);
});

test("no missing points: no Still missing card", async ({ page }) => {
  await setUp(page, PAGE, { question: QUESTION, text: TEXT, result: { ...RESULT, missing: [] }, wordNote: null });
  await page.goto("/level.html");
  await page.locator("#draft").fill(TEXT);
  await page.getByRole("button", { name: "Check my essay" }).click();
  await expect(page.locator(".verdict-word")).toHaveText("low C1");
  await expect(page.locator(".group-bad")).toHaveCount(0);
});

test("the same essay again and a length outside the limits: quiet notes", async ({ page }) => {
  await setUp(page, PAGE, { question: QUESTION, text: TEXT, result: RESULT, wordNote: WORD_NOTE, reused: true });
  await page.goto("/level.html");
  await page.locator("#draft").fill(TEXT);
  await page.getByRole("button", { name: "Check my essay" }).click();
  await expect(page.locator("#level-result .quiet-note")).toHaveText([
    "This is the same essay as your last check, so here is that result again. No new check was used.",
    WORD_NOTE.note,
  ]);
});

test("a failed check shows the server's message and gives the button back", async ({ page }) => {
  await setUp(page, PAGE, () => ({ status: 429, json: { error: "You have used today's 20 checks. Come back tomorrow." } }));
  await page.goto("/level.html");
  await page.locator("#draft").fill(TEXT);
  await page.getByRole("button", { name: "Check my essay" }).click();
  await expect(page.locator("#message")).toHaveText("You have used today's 20 checks. Come back tomorrow.");
  await expect(page.locator("#check")).toHaveText("Check my essay");
  await expect(page.locator("#check")).toBeEnabled();
  await expect(page.locator("#draft")).toBeEditable();
  await expect(page.locator("#level-result")).toBeEmpty();
});

test("a page that cannot load says so", async ({ page }) => {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/level-check", (route) => route.fulfill({ status: 500, json: { error: "Something went wrong." } }));
  await page.goto("/level.html");
  await expect(page.locator("#page-message")).toHaveText("Could not load the level check. Something went wrong.");
  await expect(page.locator("#level-form")).toBeHidden();
});

// Screenshot tests (DESIGN.md quality bar). The first run saves the pictures; later runs compare.
async function snap(page, testInfo, name) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: "e2e-output/" + name + "-" + testInfo.project.name + ".png", fullPage: true, animations: "disabled" });
  await expect(page).toHaveScreenshot(name + ".png", { fullPage: true });
}

for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " screenshots", () => {
    test.use({ colorScheme: scheme });

    test("level check form", async ({ page }, testInfo) => {
      // A fixed date in the middle of the day, so the "last check" line is the same everywhere.
      await setUp(page, { ...PAGE, ladderDone: true, last: { ...LAST, date: "2026-10-05T12:00:00Z" } });
      await page.goto("/level.html");
      await page.locator("#draft").fill(TEXT);
      await page.locator("#draft").blur();
      await expect(page.locator("#level-last")).toBeVisible();
      await expectNoSideScroll(page);
      await snap(page, testInfo, "level-form-" + scheme);
    });

    test("level check result", async ({ page }, testInfo) => {
      await setUp(page, PAGE, { question: QUESTION, text: TEXT, result: RESULT, wordNote: WORD_NOTE });
      await page.goto("/level.html");
      await page.locator("#draft").fill(TEXT);
      await page.getByRole("button", { name: "Check my essay" }).click();
      await expect(page.locator(".start-card")).toBeVisible();
      await expectNoSideScroll(page);
      await snap(page, testInfo, "level-result-" + scheme);
    });
  });
}
