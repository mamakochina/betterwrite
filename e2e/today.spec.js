// Browser tests for the Today page, at phone (360px) and desktop (1280px) width.
// Loading the page and changing topics use the real test server (empty in-memory database,
// no API key). The check itself is faked in the browser, so the AI is never called.
const { test, expect } = require("@playwright/test");

const TEXT = "Online shopping destroys small shops in every town.";

// A check answer shaped like the server's, with evidence quoted from TEXT.
function checkAnswer({ passed }) {
  return {
    taskId: "task-1",
    tries: 1,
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
  });
}
