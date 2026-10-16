// Browser tests for Learn words (learn.html) and the blue underline on Free write and Today,
// at phone (360px) and desktop (1280px) width. The server's answers are faked in the browser
// (GET /api/learn, POST /api/learn/answer, GET /api/learn/learned), so the tests do not depend
// on each other or change the shared test server.
const { test, expect } = require("@playwright/test");
const path = require("node:path");
const { gapOf, checkAnswer } = require("../learn-words");
const { findWeakWords } = require("../public/upgrade-hints");

const ITEMS = require(path.join(__dirname, "..", "vocab", "upgrades-C1.json")).items;
const ROUND = ITEMS.slice(0, 5).map((item) => {
  const weak = findWeakWords(item.weakSentence, [{ weak: item.weak, c1: item.c1 }])[0];
  return {
    id: item.id,
    weak: item.weak,
    c1: item.c1,
    meaning: item.meaning,
    example: item.example,
    weakSentence: item.weakSentence,
    weakMark: { start: weak.start, end: weak.end },
    underline: true,
    gap: gapOf(item),
    distractors: item.distractors,
    status: "new",
    correctDays: 0,
  };
});

// Fakes the three learn routes. learned = the words the underline should know about.
async function fakeLearn(page, { learned = [], words = [] } = {}) {
  const sent = [];
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/learn", (route) =>
    route.fulfill({
      json: { learnedDays: 2, round: ROUND, counts: { total: 285, learned: learned.length, learning: words.length, new: 285 - words.length }, words },
    })
  );
  await page.route("**/api/learn/learned", (route) => route.fulfill({ json: { upgrades: learned } }));
  await page.route("**/api/learn/answer", async (route) => {
    const body = route.request().postDataJSON();
    sent.push(body);
    const item = ITEMS.find((i) => i.id === body.wordId);
    const correct = checkAnswer(item, body.game, body.answer);
    await route.fulfill({ json: { correct, answer: item.c1, meaning: item.meaning, status: "learning", correctDays: correct ? 1 : 0, justLearned: false } });
  });
  return sent;
}

test.describe("Learn words page", () => {
  test("shows today's round, the counts and the four games", async ({ page }) => {
    await fakeLearn(page);
    await page.goto("/learn.html");
    await expect(page.getByRole("heading", { name: "Learn words", level: 1 })).toBeVisible();
    await expect(page.locator("#counts")).toHaveText("0 of 285 words learned · 0 in progress · 285 new");
    await expect(page.locator("#round-words li")).toHaveCount(5);
    await expect(page.locator("#round-words li").first()).toContainText(ROUND[0].c1);
    await expect(page.locator("#game-buttons .learn-game")).toHaveCount(4);
    await expect(page.locator(".nav a.n-learn")).toHaveAttribute("aria-current", "page");
    await expect(page).toHaveScreenshot("learn-home.png", { fullPage: true });
  });

  test("the whole round: meet, pick, gap and match, then a summary", async ({ page }) => {
    const sent = await fakeLearn(page);
    await page.goto("/learn.html");
    await page.locator("#play-all").click();

    // Meet the words: 5 cards, nothing is sent to the server.
    for (let i = 1; i <= 5; i++) {
      await expect(page.locator(".learn-step")).toHaveText("Meet the words · " + i + " of 5");
      await page.locator("#stage .btn").click();
    }
    expect(sent).toHaveLength(0);

    // Pick the stronger word: the right option every time.
    for (let i = 1; i <= 5; i++) {
      await expect(page.locator(".learn-step")).toHaveText("Pick the stronger word · " + i + " of 5");
      const weakWord = (await page.locator(".learn-prompt").textContent()).match(/“(.+)”/)[1].toLowerCase();
      const word = ROUND.find((w) => w.weak.includes(weakWord));
      await page.locator(".learn-option", { hasText: new RegExp("^" + word.c1 + "$") }).click();
      await expect(page.locator(".learn-feedback.right")).toContainText("Correct.");
      await page.locator("#stage > .btn").click();
    }
    expect(sent.filter((s) => s.game === "pick")).toHaveLength(5);

    // Fill the gap: one wrong, the rest right.
    for (let i = 1; i <= 5; i++) {
      await expect(page.locator(".learn-step")).toHaveText("Fill the gap · " + i + " of 5");
      const sentence = await page.locator(".learn-sentence").first().textContent();
      const word = ROUND.find((w) => w.gap.text === sentence);
      await page.locator(".learn-gap input").fill(i === 2 ? "nonsense" : word.c1);
      await page.locator(".learn-gap button").click();
      await expect(page.locator(i === 2 ? ".learn-feedback.wrong" : ".learn-feedback.right")).toBeVisible();
      await page.locator("#stage > .btn").click();
    }

    // Match pairs: tap a word, then its meaning.
    await expect(page.locator(".learn-step")).toHaveText("Match pairs");
    for (const word of ROUND) {
      await page.locator(".learn-col .learn-option", { hasText: new RegExp("^" + word.c1 + "$") }).click();
      await page.locator(".learn-col .learn-option", { hasText: word.meaning }).click();
    }
    await expect(page.locator(".learn-col .learn-option.right")).toHaveCount(10);
    await page.locator("#stage > .btn").click();

    await expect(page.getByRole("heading", { name: "Round finished" })).toBeVisible();
    await expect(page.locator("#stage")).toContainText("You answered 14 of 15 right.");
    expect(sent.filter((s) => s.game === "match")).toHaveLength(5);
  });

  test("a wrong pick says so and shows the right word", async ({ page }) => {
    await fakeLearn(page);
    await page.goto("/learn.html");
    await page.locator("#game-buttons .learn-game", { hasText: "Pick the stronger word" }).click();
    const weakWord = (await page.locator(".learn-prompt").textContent()).match(/“(.+)”/)[1].toLowerCase();
    const word = ROUND.find((w) => w.weak.includes(weakWord));
    await page.locator(".learn-option", { hasText: word.distractors[0] }).click();
    await expect(page.locator(".learn-feedback.wrong")).toContainText("Not this time.");
    await expect(page.locator(".learn-option.right")).toHaveText(word.c1);
    await expect(page.locator(".learn-option.wrong")).toHaveText(word.distractors[0]);
  });

  test("a word I am learning shows in Your words with its day dots", async ({ page }) => {
    await fakeLearn(page, {
      words: [
        { id: "up-substantial", weak: "big", c1: "substantial", meaning: "large in size, amount or importance", status: "learned", correctDays: 2 },
        { id: "up-crucial", weak: "important", c1: "crucial", meaning: "extremely important", status: "learning", correctDays: 1 },
      ],
    });
    await page.goto("/learn.html");
    await expect(page.locator("#words-section")).toBeVisible();
    await expect(page.locator(".learn-row.learned .learn-state")).toHaveText("Learned");
    await expect(page.locator(".learn-row.learning .learn-state")).toHaveText("Right on 1 of 2 days");
  });
});

const LEARNED = [{ id: "up-substantial", weak: ["big", "large"], c1: "substantial", meaning: "large in size, amount or importance" }];

test.describe("The blue underline", () => {
  test("Free write marks a weak word I have learned a stronger word for, and the tip shows it", async ({ page }) => {
    await fakeLearn(page, { learned: LEARNED });
    await page.goto("/write.html");
    await page.locator("#essay").fill("The city has a big problem. Bigger roads are not the answer.");
    await expect(page.locator("#backdrop mark.up")).toHaveCount(1); // "Bigger" is not "big"
    await expect(page.locator("#backdrop mark.up")).toHaveText("big");
    const box = await page.locator("#backdrop mark.up").boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator(".upgrade-tip")).toBeVisible();
    await expect(page.locator(".upgrade-tip")).toContainText("Stronger word you learned: substantial");
    await page.mouse.move(box.x + 5, box.y - 120); // away from the word
    await expect(page.locator(".upgrade-tip")).toBeHidden();
  });

  test("Free write: with nothing learned there is no underline", async ({ page }) => {
    await fakeLearn(page, { learned: [] });
    await page.goto("/write.html");
    await page.locator("#essay").fill("The city has a big problem.");
    await page.waitForTimeout(900);
    await expect(page.locator("#backdrop mark.up")).toHaveCount(0);
  });

  test("Free write: the underline never covers a mark of the check", async ({ page }) => {
    await fakeLearn(page, { learned: LEARNED });
    await page.goto("/write.html");
    // Quick tips (blue dotted) win where they overlap: "people is" has no weak word, "big" is apart.
    await page.locator("#essay").fill("People is happy. A big plan.");
    await page.locator("#warnings-toggle").check();
    await expect(page.locator("#backdrop mark.up")).toHaveCount(1);
  });

  test("Today marks it in the writing box, and the tip shows on a tap", async ({ page }) => {
    await fakeLearn(page, { learned: LEARNED });
    await page.goto("/index.html");
    await page.locator("#draft").fill("The city has a large budget.");
    await expect(page.locator("#upgrade-layer mark.up")).toHaveText("large");
    // Click the textarea at the place of the marked word (the layer behind it takes no clicks).
    await page.locator("#draft").scrollIntoViewIfNeeded();
    const box = await page.locator("#upgrade-layer mark.up").boundingBox();
    const area = await page.locator("#draft").boundingBox();
    await page.locator("#draft").click({ position: { x: box.x - area.x + box.width / 2, y: box.y - area.y + box.height / 2 } });
    await expect(page.locator(".upgrade-tip")).toContainText("substantial");
    // Typing hides the tip and the old underline until the pause is over.
    await page.locator("#draft").press("End");
    await page.keyboard.type(" and more");
    await expect(page.locator(".upgrade-tip")).toBeHidden();
    await expect(page.locator("#upgrade-layer mark.up")).toHaveText("large");
  });
});
