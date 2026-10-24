// Browser tests for grammar fixes (build step 8), at phone (360px) and desktop (1280px) width:
// the offer on the Today page, and the grammar fix page (fix.html).
// Lessons come from the real test server; quiz answers and checks are faked in the browser, so
// the tests never call the AI and never save anything on the shared test server.
const { test, expect } = require("@playwright/test");

const FIX = { pattern: "comma_splice", title: "joining two sentences (no comma splice)", errors: 4 };
const TEXT = "Online shopping destroys small shops in every town.";

// A passing check, shaped like the server's (see e2e/today.spec.js).
const PASS = {
  taskId: "task-1", tries: 1, triesLeft: 0, hintItem: null, passed: true, passDays: 1, secure: false, wordNote: null, c1Available: true,
  result: {
    verdicts: ["noun-phrase", "says-something", "readable", "accuracy"].map((id) => ({ id, verdict: "met", evidence: "Online shopping", reason: "This works.", how_to_fix: "", example: "" })),
    on_topic: { verdict: "met", reason: "You write about online shopping." },
    other_issues: [], mistakes: [], correct_uses: [], small_things: [],
    summary: "The idea is packed into a noun phrase.",
  },
};

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

// The Today page from the real server, with "grammarFix" set (null = none to offer) and an
// optional change to the page (for example a practice task).
async function setUpToday(page, grammarFix, change = () => {}) {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/today/check", (route) => route.fulfill({ json: PASS }));
  await page.route(/\/api\/today(\?.*)?$/, async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: url.origin + "/api/today" });
    const json = { ...(await response.json()), grammarFix };
    change(json, url);
    await route.fulfill({ response, json });
  });
}

async function passTodaysTask(page) {
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Meets C1!");
}

test("Today: no offer while I write; after a pass, one optional grammar fix under the buttons", async ({ page }) => {
  await setUpToday(page, FIX);
  await page.goto("/");
  await expect(page.locator("#skill-title")).not.toBeEmpty();
  await expect(page.locator(".fix-offer")).toHaveCount(0);

  await passTodaysTask(page);
  const offer = page.locator("#verdict .fix-offer");
  await expect(offer).toBeVisible();
  await expect(offer.locator(".label")).toHaveText("Optional: a grammar fix");
  await expect(offer.locator("h2")).toHaveText("Joining two sentences (no comma splice)");
  await expect(offer).toContainText("This mistake has come up 4 times in your writing.");
  const start = offer.getByRole("link", { name: "Start the grammar fix" });
  await expect(start).toHaveAttribute("href", "fix.html?pattern=comma_splice");
  await expect(start).toHaveClass(/quiet/); // optional: the main button stays "Next skill"
  await expectNoSideScroll(page);
});

test("Today: Done for today shows the offer under the rest card", async ({ page }) => {
  await setUpToday(page, FIX);
  await page.goto("/");
  await passTodaysTask(page);
  await page.getByRole("button", { name: "Done for today" }).click();
  await expect(page.locator("#rest-title")).toHaveText("Done for today");
  await expect(page.locator("#rest-fix .fix-offer h2")).toHaveText("Joining two sentences (no comma splice)");
});

test("Today: nothing to offer means no card", async ({ page }) => {
  await setUpToday(page, null);
  await page.goto("/");
  await passTodaysTask(page);
  await expect(page.locator(".fix-offer")).toHaveCount(0);
});

test("Today: a practice task never shows the offer", async ({ page }) => {
  await setUpToday(page, FIX, (json, url) => {
    json.ladder[0].skills[0].passed = true;
    if (url.searchParams.get("skill")) json.kind = "practice";
  });
  await page.goto("/index.html?skill=c1-noun-phrase");
  await expect(page.locator("#kicker")).toHaveText("Practice: a skill you have passed");
  await passTodaysTask(page);
  await expect(page.locator(".fix-offer")).toHaveCount(0);
});

// The fix page. Math.random is pinned, so each step shows its first question. Answers are
// faked: pick, fill and rewrite are graded by plain code on the server (tested in
// test/practice.test.js), "own" by the small model.
async function setUpFix(page) {
  await page.addInitScript(() => {
    Math.random = () => 0;
  });
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  const sent = [];
  await page.route("**/api/practice", async (route) => {
    const body = JSON.parse(route.request().postData());
    sent.push(body);
    const answers = {
      pick: { outcome: "error", feedback: "Not quite.", expected: "The film was long, so I fell asleep." },
      fill: { outcome: "correct", feedback: "Correct." },
      rewrite: { outcome: "correct", feedback: "Correct." },
      own: { outcome: "correct", feedback: "Correct. Your joining word links the two ideas." },
    };
    await route.fulfill({ json: answers[body.step] });
  });
  return sent;
}

test("fix page: the lesson, then the 4 questions one at a time, then back to Today", async ({ page }) => {
  const sent = await setUpFix(page);
  await page.goto("/fix.html?pattern=comma_splice");
  await expect(page.locator("h1")).toHaveText("Grammar fix");
  await expect(page.locator("#lesson-title")).toHaveText("Joining two sentences (no comma splice)");
  await expect(page.locator("#lesson-examples li")).toHaveCount(3);
  await expect(page.locator("#lesson-traps li")).toHaveCount(2);
  await expect(page.locator("#quiz")).toBeHidden();
  await expectNoSideScroll(page);

  await page.getByRole("button", { name: "Start the questions" }).click();
  await expect(page.getByRole("button", { name: "Start the questions" })).toBeHidden();

  // 1. Pick: a wrong choice shows the correct version.
  await expect(page.locator(".quiz-step")).toHaveText("Step 1 of 4: pick the correct sentence");
  await expect(page.locator(".quiz-options label")).toHaveCount(3);
  await page.getByLabel("The film was long, I fell asleep.").check();
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.locator(".quiz p.warning")).toHaveText("Not quite. A correct version: The film was long, so I fell asleep.");
  await page.getByRole("button", { name: "Next step" }).click();

  // 2. Fill, 3. Rewrite, 4. My own sentence.
  await expect(page.locator(".quiz-step")).toHaveText("Step 2 of 4: fill the gap");
  await expect(page.locator(".quiz-prompt")).toHaveText("The roads were icy, ___ many schools closed.");
  await page.getByLabel("Your answer").fill("so");
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.locator(".quiz p.ok")).toHaveText("Correct.");
  await page.getByRole("button", { name: "Next step" }).click();

  await expect(page.locator(".quiz-step")).toHaveText("Step 3 of 4: rewrite the sentence correctly");
  await page.getByLabel("Your answer").fill("My phone died. I could not call you.");
  await page.getByRole("button", { name: "Check" }).click();
  await page.getByRole("button", { name: "Next step" }).click();

  await expect(page.locator(".quiz-step")).toHaveText("Step 4 of 4: write your own sentence");
  await page.getByLabel("Your answer").fill("The trains were late, so we took a taxi.");
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.locator(".quiz p.ok")).toHaveText("Correct. Your joining word links the two ideas.");
  await page.getByRole("button", { name: "Finish" }).click();

  await expect(page.locator(".quiz p.ok")).toContainText("Quiz done: 3 of 4 correct.");
  expect(sent.map((s) => s.step)).toEqual(["pick", "fill", "rewrite", "own"]);
  expect(new Set(sent.map((s) => s.quizId)).size).toBe(1); // one run = one session
  expect(sent.every((s) => s.pattern === "comma_splice")).toBe(true);
  await expectNoSideScroll(page);
  await page.getByRole("button", { name: "Back to Today" }).click();
  await expect(page).toHaveURL(/index\.html$/);
});

test("fix page: an unknown mistake says so and shows no lesson", async ({ page }) => {
  await setUpFix(page);
  await page.goto("/fix.html?pattern=other");
  await expect(page.locator("#fix-message")).toHaveText("There is no grammar fix for that mistake. Go back to Today and pick it from there.");
  await expect(page.locator("#lesson")).toBeHidden();
  await expect(page.getByRole("link", { name: "Back to Today" })).toBeVisible();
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

    test("fix page with the first question", async ({ page }, testInfo) => {
      await setUpFix(page);
      await page.goto("/fix.html?pattern=comma_splice");
      await page.getByRole("button", { name: "Start the questions" }).click();
      await page.getByLabel("The film was long, I fell asleep.").check();
      await page.getByRole("button", { name: "Check" }).click();
      await expect(page.locator(".quiz p.warning")).toBeVisible();
      await page.getByRole("button", { name: "Next step" }).blur();
      await snap(page, testInfo, "fix-" + scheme);
    });

    test("Today: the offer under Done for today", async ({ page }, testInfo) => {
      await setUpToday(page, FIX);
      await page.goto("/");
      await passTodaysTask(page);
      await page.getByRole("button", { name: "Done for today" }).click();
      await expect(page.locator("#rest-fix .fix-offer")).toBeVisible();
      await snap(page, testInfo, "today-fix-offer-" + scheme);
    });
  });
}
