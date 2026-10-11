// Browser tests for the Today page, at phone (360px) and desktop (1280px) width.
// Loading the page and changing topics use the real test server (empty in-memory database,
// no API key). The check itself is faked in the browser, so the AI is never called.
const { test, expect } = require("@playwright/test");

const TEXT = "Online shopping destroys small shops in every town.";

// A check answer shaped like the server's, with evidence quoted from TEXT.
function checkAnswer({ passed, tries = 1 }) {
  const triesLeft = passed ? 0 : 3 - tries;
  return {
    taskId: "task-1",
    tries,
    triesLeft,
    hintItem: !passed && triesLeft > 0 ? "noun-phrase" : null,
    passed,
    passDays: passed ? 1 : 0,
    secure: false,
    wordNote: null,
    result: {
      verdicts: [
        { id: "noun-phrase", verdict: passed ? "met" : "not_yet", evidence: "Online shopping", reason: "The subject is a simple noun, not an idea packed into a phrase." },
        { id: "says-something", verdict: "met", evidence: "destroys small shops", reason: "It says what the idea has changed." },
        { id: "readable", verdict: "met", evidence: TEXT, reason: "One complete, easy sentence." },
        { id: "accuracy", verdict: "met", evidence: "in every town", reason: "No errors a fluent reader would notice." },
      ],
      other_issues: passed ? [] : [{ pattern: "other", quote: "every town", explanation: "This claim is stronger than the evidence." }],
      mistakes: [],
      correct_uses: [],
      summary: passed ? "The idea is packed into a noun phrase and the effect is clear." : "The sentence still starts from a simple noun.",
    },
  };
}

// The setup screen is skipped once a profile exists. Checks are faked; "sent" keeps what the page sent.
async function setUp(page, answer) {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  const sent = [];
  await page.route("**/api/today/check", async (route) => {
    sent.push(JSON.parse(route.request().postData()));
    await route.fulfill(typeof answer === "function" ? answer() : { json: answer });
  });
  return sent;
}

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("shows today's skill card, the task with its topic, and the ladder", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  await page.goto("/");
  await expect(page.locator("#skill-title")).toHaveText("Pack an idea into a noun phrase");
  await expect(page.locator("#kicker")).toHaveText("Today's skill");
  await expect(page.locator("#model mark").first()).toHaveText("The sudden arrival of rental e-scooters");
  await expect(page.locator("#model-topic")).toHaveText("Model on another topic: Electric scooters in cities");
  await expect(page.locator("#task em")).toHaveText("online shopping");
  await expect(page.locator("#task-meta")).toHaveText("One sentence, 8 to 50 words");
  await expect(page.locator("#ladder")).toContainText("Skill 1 of 19");
  await expect(page.locator(".tick")).toHaveCount(19);
  await expect(page.locator(".tick.now")).toHaveCount(1);
  await expect(page.locator("#check")).toHaveText("Check my sentence");
  await page.locator("#draft").fill("one two three");
  await expect(page.locator("#count")).toHaveText("3 words, aim for 8 to 50");
  await expectNoSideScroll(page);
});

test("Different topic and My own topic change the topic in the task", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  await page.goto("/");
  await page.getByRole("button", { name: "Different topic" }).click();
  await expect(page.locator("#task em")).toHaveText("working from home");

  await page.getByRole("button", { name: "My own topic" }).click();
  await page.getByLabel("Your own topic").fill("  night trains in Europe ");
  await page.getByRole("button", { name: "Use this topic" }).click();
  await expect(page.locator("#task em")).toHaveText("night trains in Europe");
  await expect(page.locator("#own")).toBeHidden();
});

test("empty writing is not sent", async ({ page }) => {
  const sent = await setUp(page, checkAnswer({ passed: true }));
  await page.goto("/");
  await page.locator("#check").click();
  await expect(page.locator("#message")).toHaveText("Write something first.");
  expect(sent).toHaveLength(0);
});

test("not yet: highlighted evidence, notes linked to it, locked topic, then revise my own text", async ({ page }) => {
  const sent = await setUp(page, checkAnswer({ passed: false }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();

  await expect(page.locator(".stamp-word")).toHaveText("Not yet");
  expect(sent[0]).toEqual({ skillId: "c1-noun-phrase", topic: "online shopping", text: TEXT, taskId: null });
  await expect(page.locator(".stamp-sub")).toHaveText("3 of 4 met. Fix the open point yourself, then check again.");
  await expect(page.locator("#annotated")).toHaveText(TEXT);
  await expect(page.locator("#annotated mark.notyet").first()).toHaveText("Online shopping");
  await expect(page.locator(".note")).toHaveCount(5); // 3 checklist items, accuracy, 1 other issue
  await expect(page.locator(".note").first()).toContainText("An idea packed into a noun phrase");
  await expect(page.locator(".notes-label")).toHaveText("Also worth fixing");

  // Focusing a note lights up its highlight.
  await page.locator(".note").first().focus();
  await expect(page.locator('#annotated mark[data-k~="c-noun-phrase"]')).toHaveClass(/focus/);

  // The topic is locked and the skill card is folded.
  await expect(page.locator("#topic-row")).toBeHidden();
  await expect(page.locator("#model")).toBeHidden();
  await expect(page.locator("#skill-more")).toBeVisible();
  await expectNoSideScroll(page);

  // Revise: my text comes back to edit, and the next check keeps the same task and topic.
  await page.getByRole("button", { name: "Revise my sentence" }).click();
  await expect(page.locator("#draft")).toHaveValue(TEXT);
  await expect(page.locator(".margin-verdict")).toBeEmpty();
  await page.locator("#check").click();
  await expect(page.locator(".stamp-word")).toHaveText("Not yet");
  expect(sent[1].taskId).toBe("task-1");
  expect(sent[1].topic).toBe("online shopping");
});

test("meets C1: next skill or done for today", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".stamp-word")).toHaveText("Meets C1");
  await expect(page.locator(".stamp-sub")).toHaveText("One more pass on another day makes this skill secure.");
  await expect(page.locator("#revise")).toBeHidden();
  await expect(page.getByRole("button", { name: "Next skill" })).toBeVisible();
  await page.getByRole("button", { name: "Done for today" }).click();
  await expect(page.locator("#rest-title")).toHaveText("Done for today");
  await expect(page.locator("#grid")).toBeHidden();
});

test("a failed check shows the server's message and keeps my text", async ({ page }) => {
  await setUp(page, () => ({ status: 502, json: { error: "Could not reach the AI service. Check your internet connection and try again." } }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator("#message")).toContainText("Could not reach the AI service");
  await expect(page.locator("#draft")).toHaveValue(TEXT);
  await expect(page.locator("#check")).toHaveText("Check my sentence");
});

test("the same text again: a quiet note says the result is the saved one and no try was used", async ({ page }) => {
  await setUp(page, { ...checkAnswer({ passed: false }), reused: true });
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator("#message")).toHaveText("Your text has not changed since the last check, so this is the same result. No try was used.");
});

const HINTS = [
  "Look at the words before the verb.",
  "The subject is a simple noun, not an idea.",
  "The arrival of e-scooters has changed how people cross cities.",
  "The ___ of online shopping destroys small shops in every town.",
];

// Fakes the hint route: one hint per rung. Returns the bodies the page sent.
async function fakeHints(page) {
  const sent = [];
  await page.route("**/api/today/hint", async (route) => {
    const body = JSON.parse(route.request().postData());
    sent.push(body);
    await route.fulfill({ json: { rung: body.rung, hint: HINTS[body.rung - 1], lastRung: body.rung === 4, itemId: "noun-phrase" } });
  });
  return sent;
}

test("hint ladder: one rung at a time under the first not-yet note, and the try counter", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: false }));
  const sent = await fakeHints(page);
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator("#count")).toContainText("Try 1 of 3");

  // Only the first not-yet item has the ladder.
  await expect(page.locator(".hint-btn")).toHaveCount(1);
  const note = page.locator('.note[data-k="c-noun-phrase"]');
  await note.getByRole("button", { name: "Get a hint" }).click();
  await expect(note.locator(".hints li")).toHaveCount(1);
  await expect(note.locator(".hints li").first()).toHaveText("Hint 1 of 4: Locate" + HINTS[0]);

  for (let rung = 2; rung <= 4; rung++) await note.getByRole("button", { name: "Next hint" }).click();
  await expect(note.locator(".hint-label")).toHaveText(["Hint 1 of 4: Locate", "Hint 2 of 4: Name it", "Hint 3 of 4: Another topic", "Hint 4 of 4: Partial frame"]);
  await expect(note.locator(".hint-btn")).toBeHidden();
  expect(sent).toEqual([1, 2, 3, 4].map((rung) => ({ taskId: "task-1", rung })));
  await expectNoSideScroll(page);

  // Revising shows which try I am writing.
  await page.getByRole("button", { name: "Revise my sentence" }).click();
  await expect(page.locator("#count")).toContainText("Try 2 of 3");
});

test("a failed hint shows the server's message and keeps the button", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: false }));
  await page.route("**/api/today/hint", (route) => route.fulfill({ status: 502, json: { error: "Could not make a safe hint. Try again." } }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await page.getByRole("button", { name: "Get a hint" }).click();
  await expect(page.locator(".hint-status")).toHaveText("Could not make a safe hint. Try again.");
  await expect(page.getByRole("button", { name: "Get a hint" })).toBeEnabled();
});

test("the last try: the model again, no revise, no hints, then move on", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: false, tries: 3 }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();

  await expect(page.locator(".stamp-sub").first()).toHaveText("3 of 4 met. That was your last try, so this task stays not passed.");
  await expect(page.locator(".model-again .model")).toContainText("The sudden arrival of rental e-scooters");
  await expect(page.locator(".model-again .model mark").first()).toHaveText("The sudden arrival of rental e-scooters");
  await expect(page.locator("#revise")).toBeHidden();
  await expect(page.locator(".hint-btn")).toHaveCount(0);
  await expect(page.locator("#count")).toContainText("Try 3 of 3");
  await expectNoSideScroll(page);

  // Move on loads today again: here the server says the skill rests until tomorrow.
  await page.route("**/api/today", async (route) => {
    const real = await (await route.fetch()).json();
    await route.fulfill({ json: { ...real, kind: "done", resting: { id: "c1-noun-phrase", title: "Pack an idea into a noun phrase" } } });
  });
  await page.getByRole("button", { name: "Move on" }).click();
  await expect(page.locator("#rest-title")).toHaveText("Nothing more for today");
  await expect(page.locator("#rest-text")).toHaveText("You used every try on “Pack an idea into a noun phrase” today. It comes back tomorrow on a new topic.");
});

// Screenshot tests (DESIGN.md quality bar). The first run saves the pictures; later runs compare.
for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " screenshots", () => {
    test.use({ colorScheme: scheme });

    test("before and after a check", async ({ page }) => {
      await setUp(page, checkAnswer({ passed: false }));
      await page.goto("/");
      await expect(page.locator("#skill-title")).not.toBeEmpty();
      await page.evaluate(() => document.fonts.ready);
      await expect(page).toHaveScreenshot("today-" + scheme + ".png", { fullPage: true });

      await page.locator("#draft").fill(TEXT);
      await page.locator("#check").click();
      await expect(page.locator(".stamp-word")).toHaveText("Not yet");
      await expect(page).toHaveScreenshot("today-not-yet-" + scheme + ".png", { fullPage: true });
    });

    test("two hints open, and the last try", async ({ page }) => {
      let tries = 0;
      await setUp(page, () => ({ json: checkAnswer({ passed: false, tries: ++tries === 1 ? 1 : 3 }) }));
      await fakeHints(page);
      await page.goto("/");
      await page.locator("#draft").fill(TEXT);
      await page.locator("#check").click();
      await page.getByRole("button", { name: "Get a hint" }).click();
      await page.getByRole("button", { name: "Next hint" }).click();
      await expect(page.locator(".hints li")).toHaveCount(2);
      await expect(page).toHaveScreenshot("today-hints-" + scheme + ".png", { fullPage: true });

      await page.getByRole("button", { name: "Revise my sentence" }).click();
      await page.locator("#check").click();
      await expect(page.locator(".model-again")).toBeVisible();
      await expect(page).toHaveScreenshot("today-last-try-" + scheme + ".png", { fullPage: true });
    });
  });
}
