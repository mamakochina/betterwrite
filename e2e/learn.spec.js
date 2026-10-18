// Browser tests for Learn words (learn.html) and the blue underline on Free write and Today,
// at phone (360px) and desktop (1280px) width. The server's answers are faked in the browser
// (GET /api/learn, POST /api/learn/answer, GET /api/learn/learned), so the tests do not depend
// on each other or change the shared test server. The fake uses the real rules (learn-words.js).
const { test, expect } = require("@playwright/test");
const path = require("node:path");
const { gapOf, checkAnswer, GAME_LIST, STAGES, LEVELS } = require("../learn-words");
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
    kind: "new",
  };
});

// The games as GET /api/learn sends them (same shape as learn-routes.js).
const GAMES = GAME_LIST.map((game, index) => ({
  id: game.id,
  order: index + 1,
  stage: game.stage,
  name: game.name,
  about: game.about,
  level: game.level,
  levelName: LEVELS[game.level - 1],
  counts: game.counts,
}));

// Fakes the three learn routes. learned = the words the underline should know about.
async function fakeLearn(page, { learned = [], words = [], round = ROUND } = {}) {
  const sent = [];
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/learn", (route) =>
    route.fulfill({
      json: {
        learnedDays: 2,
        reviewAfterDays: 7,
        ownMinWords: 6,
        ownMaxWords: 60,
        levels: LEVELS,
        stages: STAGES,
        games: GAMES,
        round,
        counts: { total: 285, learned: learned.length, learning: words.length, new: 285 - words.length },
        words,
      },
    })
  );
  await page.route("**/api/learn/learned", (route) => route.fulfill({ json: { upgrades: learned } }));
  await page.route("**/api/learn/answer", async (route) => {
    const body = route.request().postDataJSON();
    sent.push(body);
    const item = ITEMS.find((i) => i.id === body.wordId);
    const correct = checkAnswer(item, body.game, body.answer);
    await route.fulfill({
      json: {
        correct,
        answer: item.c1,
        meaning: item.meaning,
        example: item.example,
        status: "learning",
        correctDays: correct ? 1 : 0,
        justLearned: false,
        notes: [],
        practice: body.practice === true,
        // "Write your own sentence": a sentence that passes the free check is judged by the coach (faked here).
        judged: body.game === "own" && correct,
        reason: body.game === "own" && correct ? "You use the word well here." : "",
        howToFix: "",
      },
    });
  });
  return sent;
}

// The same as tileText() in public/learn.js: how a word of the example looks on its tile.
function tileText(token, index, total) {
  let text = token;
  if (index === total - 1) text = text.replace(/[.!?]+$/, "");
  if (index === 0) text = text.charAt(0).toLowerCase() + text.slice(1);
  return text;
}

// One game from the list. On a phone the list is folded, so open it first.
async function playOne(page, name) {
  const fold = page.locator("#game-fold");
  if (!(await fold.evaluate((node) => node.open))) await fold.locator("summary").click();
  await page.locator("#game-buttons .learn-game", { hasText: name }).click();
}

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const weakTextOf = (word) => word.weakSentence.slice(word.weakMark.start, word.weakMark.end);

test.describe("Learn words page", () => {
  test("shows today's round, the counts and the nine games in order, each with a level", async ({ page }) => {
    await fakeLearn(page);
    await page.goto("/learn.html");
    await expect(page.getByRole("heading", { name: "Learn words", level: 1 })).toBeVisible();
    await expect(page.locator("#counts")).toHaveText("0 of 285 words learned · 0 in progress · 285 new");
    await expect(page.locator("#round-words li")).toHaveCount(5);
    await expect(page.locator("#round-words li").first()).toContainText(ROUND[0].c1);
    await expect(page.locator("#round-words .learn-kind").first()).toHaveText("New");
    await expect(page.locator("#round-mix")).toContainText("5 new");
    await expect(page.locator(".nav a.n-learn")).toHaveAttribute("aria-current", "page");

    // The nine games, numbered 1 to 9, in three steps; each shows its level.
    await expect(page.locator(".learn-group h3")).toHaveText(["Get to know the words", "Remember them", "Use them"]);
    const games = page.locator("#game-buttons .learn-game");
    await expect(games).toHaveCount(9);
    await expect(games.locator(".learn-num")).toHaveText(["1", "2", "3", "4", "5", "6", "7", "8", "9"]);
    await expect(games.locator("strong")).toHaveText([
      "Meet the words",
      "Pick the stronger word",
      "Match pairs",
      "Spot the weak word",
      "Build the sentence",
      "Fill the gap",
      "Say it from memory",
      "Rewrite the sentence",
      "Write your own sentence",
    ]);
    await expect(games.locator(".learn-level")).toHaveText(["Easy", "Easy", "Easy", "Medium", "Medium", "Hard", "Hard", "Very hard", "Very hard"]);
    // The games that count towards "learned" say so.
    await expect(games.locator(".learn-tag")).toHaveCount(4);
    await expect(games.filter({ hasText: "Fill the gap" }).locator(".learn-tag")).toHaveText("Counts");
    await expect(games.filter({ hasText: "Write your own sentence" }).locator(".learn-tag")).toHaveText("Counts");
    await expect(games.filter({ hasText: "Pick the stronger word" }).locator(".learn-tag")).toHaveCount(0);
    await expect(page.locator("#play-hint")).toContainText("All 9 games, easiest first");
    await expect(page).toHaveScreenshot("learn-home.png", { fullPage: true });
  });

  test("the round and its button come first; the games are folded on a phone and open on a wide screen", async ({ page }) => {
    await fakeLearn(page);
    await page.goto("/learn.html");
    const narrow = page.viewportSize().width <= 560;
    await expect(page.locator("#game-fold")).toHaveJSProperty("open", !narrow);
    // The play button is visible without scrolling past the games.
    await expect(page.locator("#play-all")).toBeInViewport();
    if (narrow) {
      await expect(page.locator("#play-all")).toHaveCSS("width", /^(3[0-9]{2}|[2-9][0-9]{2})(\.\d+)?px$/);
      await page.locator("#game-fold summary").click();
      await expect(page.locator("#game-fold")).toHaveJSProperty("open", true);
    }
    // In a game the intro is gone, so the game starts near the top; back home it returns.
    await page.locator("#play-all").click();
    await expect(page.locator("#intro")).toBeHidden();
    await page.locator(".learn-leave").click();
    await expect(page.locator("#intro")).toBeVisible();
  });

  test("the whole round: nine games in order, a second chance for a wrong answer, then a summary", async ({ page }) => {
    const sent = await fakeLearn(page);
    await page.goto("/learn.html");
    await page.locator("#play-all").click();

    // 1. Meet the words: 5 cards, nothing is sent to the server.
    await expect(page.locator(".learn-path")).toHaveText("Game 1 of 9 · Easy");
    for (let i = 1; i <= 5; i++) {
      await expect(page.locator(".learn-step")).toHaveText("Meet the words · " + i + " of 5");
      await page.locator("#stage > .btn").click();
    }
    expect(sent).toHaveLength(0);

    // 2. Pick the stronger word: the right option every time.
    await expect(page.locator(".learn-path")).toHaveText("Game 2 of 9 · Easy");
    for (let i = 1; i <= 5; i++) {
      await expect(page.locator(".learn-step")).toHaveText("Pick the stronger word · " + i + " of 5");
      const weakWord = (await page.locator(".learn-prompt").textContent()).match(/“(.+)”/)[1].toLowerCase();
      const word = ROUND.find((w) => w.weak.includes(weakWord));
      await page.locator(".learn-option", { hasText: new RegExp("^" + word.c1 + "$") }).click();
      await expect(page.locator(".learn-feedback.right")).toContainText("Correct.");
      await expect(page.locator(".learn-feedback .learn-sentence")).toContainText(word.example.slice(0, 12));
      await page.locator("#stage > .btn").click();
    }
    expect(sent.filter((s) => s.game === "pick")).toHaveLength(5);

    // 3. Match pairs: tap a word, then its meaning.
    await expect(page.locator(".learn-step")).toHaveText("Match pairs");
    for (const word of ROUND) {
      await page.locator(".learn-col .learn-option", { hasText: new RegExp("^" + word.c1 + "$") }).click();
      await page.locator(".learn-col .learn-option", { hasText: word.meaning }).click();
    }
    await expect(page.locator(".learn-col .learn-option.right")).toHaveCount(10);
    await page.locator("#stage > .btn").click();

    // 4. Spot the weak word: tap the word the C1 word can replace.
    await expect(page.locator(".learn-path")).toHaveText("Game 4 of 9 · Medium");
    for (let i = 1; i <= 5; i++) {
      await expect(page.locator(".learn-step")).toHaveText("Spot the weak word · " + i + " of 5");
      const c1 = (await page.locator(".learn-prompt").textContent()).match(/“(.+)”/)[1];
      const word = ROUND.find((w) => w.c1 === c1);
      await page.locator('.learn-token[data-start="' + word.weakMark.start + '"]').click();
      await expect(page.locator(".learn-feedback.right")).toContainText("can replace");
      await page.locator("#stage > .btn").click();
    }
    expect(sent.filter((s) => s.game === "spot")).toHaveLength(5);

    // 5. Build the sentence: tap the words in the order of the example.
    await expect(page.locator(".learn-path")).toHaveText("Game 5 of 9 · Medium");
    for (let i = 1; i <= 5; i++) {
      await expect(page.locator(".learn-step")).toHaveText("Build the sentence · " + i + " of 5");
      await expect(page.locator(".learn-built-empty")).toBeVisible();
      await expect(page.getByRole("button", { name: "Check" })).toBeDisabled();
      const c1 = (await page.locator(".learn-prompt").textContent()).match(/“(.+)”/)[1];
      const word = ROUND.find((w) => w.c1 === c1);
      const tokens = word.example.split(/\s+/);
      for (let t = 0; t < tokens.length; t++) {
        const shown = tileText(tokens[t], t, tokens.length);
        await page.locator(".learn-tiles .learn-tile").filter({ hasText: new RegExp("^" + escapeRegex(shown) + "$") }).first().click();
      }
      await page.getByRole("button", { name: "Check" }).click();
      await expect(page.locator(".learn-built.right")).toBeVisible();
      await page.locator("#stage > .btn").click();
    }

    // 6. Fill the gap: one wrong, the rest right. The wrong one comes back as a second chance.
    await expect(page.locator(".learn-path")).toHaveText("Game 6 of 9 · Hard · Counts towards learned");
    let wrongWord = null;
    for (let i = 1; i <= 5; i++) {
      await expect(page.locator(".learn-step")).toHaveText("Fill the gap · " + i + " of 5");
      const sentence = await page.locator(".learn-sentence").first().textContent();
      const word = ROUND.find((w) => w.gap.text === sentence);
      if (i === 2) wrongWord = word;
      await page.locator(".learn-gap input").fill(i === 2 ? "nonsense" : word.c1);
      await page.locator(".learn-gap button").click();
      await expect(page.locator(i === 2 ? ".learn-feedback.wrong" : ".learn-feedback.right")).toBeVisible();
      await page.locator("#stage > .btn").click();
    }
    await expect(page.locator(".learn-step")).toHaveText("Fill the gap · second chance 1 of 1");
    await expect(page.locator(".learn-sentence").first()).toHaveText(wrongWord.gap.text);
    await page.locator(".learn-gap input").fill(wrongWord.c1);
    await page.locator(".learn-gap button").click();
    await expect(page.locator(".learn-feedback.right")).toContainText("Second chance: this answer is not saved");
    await page.locator("#stage > .btn").click();
    // 5 answers were saved; the second chance was checked by the server but marked as practice.
    expect(sent.filter((s) => s.game === "gap" && !s.practice)).toHaveLength(5);
    expect(sent.filter((s) => s.game === "gap" && s.practice)).toHaveLength(1);

    // 7. Say it from memory: only the meaning and the number of letters.
    await expect(page.locator(".learn-path")).toHaveText("Game 7 of 9 · Hard · Counts towards learned");
    for (let i = 1; i <= 5; i++) {
      await expect(page.locator(".learn-step")).toHaveText("Say it from memory · " + i + " of 5");
      const prompt = await page.locator(".learn-prompt").textContent();
      const word = ROUND.find((w) => prompt.includes("“" + w.meaning + "”"));
      await expect(page.locator(".learn-gap input")).toHaveAttribute("placeholder", /letters/);
      await page.locator(".learn-gap input").fill(word.c1);
      await page.locator(".learn-gap button").click();
      await expect(page.locator(".learn-feedback.right")).toBeVisible();
      await page.locator("#stage > .btn").click();
    }

    // 8. Rewrite the sentence: write the whole sentence with the C1 word.
    await expect(page.locator(".learn-path")).toHaveText("Game 8 of 9 · Very hard · Counts towards learned");
    for (let i = 1; i <= 5; i++) {
      await expect(page.locator(".learn-step")).toHaveText("Rewrite the sentence · " + i + " of 5");
      const sentence = await page.locator(".learn-sentence").first().textContent();
      const word = ROUND.find((w) => w.weakSentence === sentence);
      await page.locator(".learn-write textarea").fill(word.example);
      await page.locator(".learn-write button").click();
      await expect(page.locator(".learn-feedback.right")).toContainText("Good.");
      await page.locator("#stage > .btn").click();
    }

    // 9. Write your own sentence: the coach judges it, and it counts.
    await expect(page.locator(".learn-path")).toHaveText("Game 9 of 9 · Very hard · Counts towards learned");
    for (let i = 1; i <= 5; i++) {
      await expect(page.locator(".learn-step")).toHaveText("Write your own sentence · " + i + " of 5");
      const c1 = (await page.locator(".learn-prompt").textContent()).match(/“(.+)”/)[1];
      await page.locator(".learn-write textarea").fill("Yesterday I met a person who was " + c1 + ".");
      await page.locator(".learn-write button").click();
      await expect(page.locator(".learn-feedback.right")).toContainText("You use the word well here.");
      await page.locator("#stage > .btn").click();
    }

    await expect(page.getByRole("heading", { name: "Round finished" })).toBeVisible();
    await expect(page.locator("#stage")).toContainText("You answered 39 of 40 right.");
    await expect(page.locator(".learn-use")).toContainText(ROUND[0].c1);
    await expect(page.getByRole("link", { name: "Open Free write" })).toHaveAttribute("href", "write.html");
    expect(sent.filter((s) => s.game === "match")).toHaveLength(5);
    expect(sent.filter((s) => s.game === "own")).toHaveLength(5);
  });

  test("a wrong pick says so, shows the right word, and comes back once as a second chance", async ({ page }) => {
    const sent = await fakeLearn(page);
    await page.goto("/learn.html");
    await playOne(page, "Pick the stronger word");
    await expect(page.locator(".learn-path")).toHaveText("Easy");
    let missed = null;
    for (let i = 1; i <= 5; i++) {
      const weakWord = (await page.locator(".learn-prompt").textContent()).match(/“(.+)”/)[1].toLowerCase();
      const word = ROUND.find((w) => w.weak.includes(weakWord));
      if (i === 1) {
        missed = word;
        await page.locator(".learn-option", { hasText: word.distractors[0] }).click();
        await expect(page.locator(".learn-feedback.wrong")).toContainText("Not this time.");
        await expect(page.locator(".learn-option.right")).toHaveText(word.c1);
        await expect(page.locator(".learn-option.wrong")).toHaveText(word.distractors[0]);
      } else {
        await page.locator(".learn-option", { hasText: new RegExp("^" + word.c1 + "$") }).click();
      }
      await page.locator("#stage > .btn").click();
    }
    // The missed word comes back, but its answer is not saved.
    await expect(page.locator(".learn-step")).toHaveText("Pick the stronger word · second chance 1 of 1");
    await page.locator(".learn-option", { hasText: new RegExp("^" + missed.c1 + "$") }).click();
    await expect(page.locator(".learn-feedback.right")).toContainText("not saved");
    expect(sent.filter((s) => s.practice)).toHaveLength(1);
    expect(sent.filter((s) => !s.practice)).toHaveLength(5);
    await page.locator("#stage > .btn").click();
    await expect(page.getByRole("heading", { name: "Round finished" })).toBeVisible();
    await expect(page.locator("#stage")).toContainText("You answered 4 of 5 right.");
  });

  test("spot the weak word: a wrong tap shows the weak word", async ({ page }) => {
    await fakeLearn(page);
    await page.goto("/learn.html");
    await playOne(page, "Spot the weak word");
    const c1 = (await page.locator(".learn-prompt").textContent()).match(/“(.+)”/)[1];
    const word = ROUND.find((w) => w.c1 === c1);
    await page.locator(".learn-token").first().click(); // "The" is never the weak word
    await expect(page.locator(".learn-feedback.wrong")).toContainText("Not this time.");
    await expect(page.locator(".learn-token.wrong")).toHaveCount(1);
    await expect(page.locator(".learn-token.right").first()).toContainText(weakTextOf(word).split(" ")[0]);
  });

  test("build the sentence: a wrong order says so and shows the sentence", async ({ page }) => {
    await fakeLearn(page);
    await page.goto("/learn.html");
    await playOne(page, "Build the sentence");
    const c1 = (await page.locator(".learn-prompt").textContent()).match(/“(.+)”/)[1];
    const word = ROUND.find((w) => w.c1 === c1);
    // The words backwards: wrong, whatever the sentence.
    const tokens = word.example.split(/\s+/);
    for (let t = tokens.length - 1; t >= 0; t--) {
      const shown = tileText(tokens[t], t, tokens.length);
      await page.locator(".learn-tiles .learn-tile").filter({ hasText: new RegExp("^" + escapeRegex(shown) + "$") }).first().click();
    }
    await page.getByRole("button", { name: "Check" }).click();
    await expect(page.locator(".learn-built.wrong")).toBeVisible();
    await expect(page.locator(".learn-feedback.wrong .learn-sentence")).toContainText(word.example.slice(0, 15));
  });

  test("tapping a word in the sentence puts it back", async ({ page }) => {
    await fakeLearn(page);
    await page.goto("/learn.html");
    await playOne(page, "Build the sentence");
    const total = await page.locator(".learn-tiles .learn-tile").count();
    await page.locator(".learn-tiles .learn-tile").first().click();
    await expect(page.locator(".learn-built .learn-tile")).toHaveCount(1);
    await expect(page.locator(".learn-tiles .learn-tile")).toHaveCount(total - 1);
    await page.locator(".learn-built .learn-tile").click();
    await expect(page.locator(".learn-built .learn-tile")).toHaveCount(0);
    await expect(page.locator(".learn-tiles .learn-tile")).toHaveCount(total);
  });

  test("rewrite: the old weak word is not accepted", async ({ page }) => {
    await fakeLearn(page);
    await page.goto("/learn.html");
    await playOne(page, "Rewrite the sentence");
    const sentence = await page.locator(".learn-sentence").first().textContent();
    await page.locator(".learn-write textarea").fill(sentence);
    await page.locator(".learn-write button").click();
    await expect(page.locator(".learn-feedback.wrong")).toContainText("Not yet.");
    await expect(page.locator(".learn-feedback.wrong")).toContainText("take out");
    await expect(page.locator(".learn-feedback .learn-label")).toHaveText("One way to write it: ");
  });

  test("own sentence: the coach's reason and what to do are shown when it is not yet right", async ({ page }) => {
    await fakeLearn(page);
    await page.route("**/api/learn/answer", (route) =>
      route.fulfill({
        json: {
          correct: false,
          answer: ROUND[0].c1,
          meaning: ROUND[0].meaning,
          example: ROUND[0].example,
          status: "learning",
          correctDays: 0,
          justLearned: false,
          notes: [],
          practice: false,
          judged: true,
          reason: "You wrote 'substantial' for a person, but it describes an amount.",
          howToFix: "Use it with a size, an amount or an effect.",
        },
      })
    );
    await page.goto("/learn.html");
    await playOne(page, "Write your own sentence");
    await page.locator(".learn-write textarea").fill("My brother is a substantial man in my town.");
    await page.locator(".learn-write button").click();
    await expect(page.locator(".learn-feedback.wrong")).toContainText("Not yet.");
    await expect(page.locator(".learn-feedback.wrong")).toContainText("for a person, but it describes an amount.");
    await expect(page.locator(".learn-feedback.wrong")).toContainText("Use it with a size, an amount or an effect.");
  });

  test("own sentence: a sentence that is too short says how long it should be", async ({ page }) => {
    await fakeLearn(page);
    await page.goto("/learn.html");
    await playOne(page, "Write your own sentence");
    await page.locator(".learn-write textarea").fill("Too short.");
    await page.locator(".learn-write button").click();
    await expect(page.locator(".learn-feedback.wrong")).toContainText("Write one sentence of 6 to 60 words");
  });

  test("own sentence: if the check cannot finish, my sentence stays and I can press Check again", async ({ page }) => {
    await fakeLearn(page);
    let calls = 0;
    await page.route("**/api/learn/answer", async (route) => {
      calls += 1;
      if (calls === 1) {
        await route.fulfill({ status: 429, json: { error: "Too many requests right now. Wait a minute and try again." } });
        return;
      }
      const body = route.request().postDataJSON();
      const item = ITEMS.find((i) => i.id === body.wordId);
      await route.fulfill({
        json: { correct: true, answer: item.c1, meaning: item.meaning, example: item.example, status: "learning", correctDays: 1, justLearned: false, notes: [], practice: false, judged: true, reason: "You use it well.", howToFix: "" },
      });
    });
    await page.goto("/learn.html");
    await playOne(page, "Write your own sentence");
    const c1 = (await page.locator(".learn-prompt").textContent()).match(/“(.+)”/)[1];
    const sentence = "My uncle has a " + c1 + " collection of old books.";
    await page.locator(".learn-write textarea").fill(sentence);
    await page.locator(".learn-write button").click();
    await expect(page.locator(".learn-feedback")).toContainText("The check did not finish.");
    await expect(page.locator(".learn-feedback")).toContainText("Your sentence is still here.");
    await expect(page.locator(".learn-write textarea")).toHaveValue(sentence);
    await expect(page.locator(".learn-write textarea")).toBeEnabled();
    await page.locator(".learn-write button").click();
    await expect(page.locator(".learn-feedback.right")).toContainText("You use it well.");
    await expect(page.locator(".learn-step")).toHaveText(/Write your own sentence · 1 of 5/);
  });

  test("a quiet rating: Rate this page on the home, Rate this game on the last screen of a game", async ({ page }) => {
    await fakeLearn(page);
    const votes = [];
    await page.route("**/api/report", async (route) => {
      votes.push(route.request().postDataJSON());
      await route.fulfill({ json: { saved: true } });
    });
    await page.goto("/learn.html");

    // The page: one quiet link, the votes only after it is opened.
    const pageRate = page.locator("#page-rate");
    await expect(pageRate.getByRole("button", { name: "Helpful" })).toBeHidden();
    await pageRate.getByRole("button", { name: "Rate this page" }).click();
    await pageRate.getByRole("button", { name: "Helpful", exact: true }).click();
    await expect(pageRate.locator(".fb-status")).toContainText("Thanks, saved");
    expect(votes[0]).toMatchObject({ where: "learn_page", vote: "helpful" });
    expect(votes[0].words).toEqual(ROUND.map((w) => w.c1));

    // A game: no rating until its last screen.
    await playOne(page, "Meet the words");
    await expect(page.locator("#page-rate")).toBeHidden();
    for (let i = 0; i < ROUND.length - 1; i++) {
      await expect(page.locator("#stage .fb-open")).toHaveCount(0);
      await page.locator("#stage > .btn").click();
    }
    const gameRate = page.locator("#stage .learn-rate");
    await gameRate.getByRole("button", { name: "Rate this game" }).click();
    await gameRate.getByRole("button", { name: "Not helpful" }).click();
    await gameRate.getByLabel("Too hard").check();
    await expect(page.locator("#stage")).toHaveScreenshot("learn-rate-open.png");
    await gameRate.getByRole("button", { name: "Send" }).click();
    await expect(gameRate.locator(".fb-status")).toContainText("Thanks, saved");
    expect(votes[1]).toMatchObject({ where: "learn_game", gameId: "meet", vote: "not_helpful", reason: "too_hard" });
  });

  test("a game can be left; the answers so far are saved", async ({ page }) => {
    const sent = await fakeLearn(page);
    await page.goto("/learn.html");
    await page.locator("#play-all").click();
    await page.locator("#stage > .btn").click(); // meet: next word
    await page.getByRole("button", { name: "Stop and go back" }).click();
    await expect(page.locator("#page-message")).toContainText("You stopped. Your answers so far are saved.");
    await expect(page.locator("#home")).toBeVisible();
    await expect(page.locator("#stage")).toBeHidden();
    expect(sent).toHaveLength(0);
  });

  test("the round says why a word is there: new, again or review", async ({ page }) => {
    const round = [
      { ...ROUND[0], kind: "again", status: "learning", correctDays: 1 },
      { ...ROUND[1], kind: "review", status: "learned", correctDays: 2 },
      ROUND[2],
    ];
    await fakeLearn(page, { round });
    await page.goto("/learn.html");
    await expect(page.locator("#round-words .learn-kind")).toHaveText(["Again", "Review", "New"]);
    await expect(page.locator("#round-mix")).toContainText("1 new · 1 again · 1 review");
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

  test("with no words left to learn the games are hidden", async ({ page }) => {
    await fakeLearn(page, { round: [] });
    await page.goto("/learn.html");
    await expect(page.locator("#round-empty")).toBeVisible();
    await expect(page.locator("#play-all")).toBeHidden();
    await expect(page.locator("#game-buttons .learn-game")).toHaveCount(0);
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

  test("the underline shows at once while I type: when the word is finished, not before", async ({ page }) => {
    await fakeLearn(page, { learned: LEARNED });
    for (const [url, box, marks] of [["/write.html", "#essay", "#backdrop mark.up"], ["/index.html", "#draft", "#upgrade-layer mark.up"]]) {
      await page.goto(url);
      await page.locator(box).click();
      await page.keyboard.type("The city has a big", { delay: 10 });
      await expect(page.locator(marks)).toHaveCount(0); // "big" could still become "bigger"
      await page.keyboard.type(" ", { delay: 10 });
      await expect(page.locator(marks)).toHaveText("big"); // no waiting for a pause
      await page.keyboard.type("problem", { delay: 10 });
      await expect(page.locator(marks)).toHaveText("big"); // and it stays while I keep typing
    }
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
