// Browser tests for Learn words (learn.html) and the blue underline on Free write and Today,
// at phone (360px) and desktop (1280px) width. The server's answers are faked in the browser
// (GET /api/learn, POST /api/learn/answer, GET /api/learn/learned), so the tests do not depend
// on each other or change the shared test server. The fake uses the real rules (learn-words.js).
const { test, expect } = require("@playwright/test");
const path = require("node:path");
const { gapOf, partnersOf, recallGapOf, answerOf, checkAnswer, sameText, GAME_LIST, STAGES, LEVELS } = require("../learn-words");
const { findWeakWords } = require("../public/upgrade-hints");

// The real list, but without partners (whole phrases that go with a word): the tests until the "Partners"
// ones play the games for a word with no partners, the same whatever the list holds. The partner games
// have their own tests below, with words of their own.
const ITEMS = require(path.join(__dirname, "..", "vocab", "upgrades-C1.json")).items.map(({ partners, ...item }) => item);

// A sentence of mine with the weak word in it, and where the weak word is.
const OWN = {
  "up-substantial": "My town has a big problem with traffic in the morning.",
  "up-beneficial": "Walking to work is good for my health and my budget.",
  "up-crucial": "It is important to protect old buildings in the centre.",
};
function ownOf(item) {
  const sentence = OWN[item.id];
  if (!sentence) return { ownSentence: "", ownMark: null };
  const found = findWeakWords(sentence, [{ weak: item.weak, c1: item.c1 }])[0];
  return { ownSentence: sentence, ownMark: { start: found.start, end: found.end } };
}

// Where a word is on the journey, from its status (the server also knows Owned; here it comes from extra).
const journeyOf = (status) => (status === "learned" ? "learned" : status === "learning" ? "practising" : "new");

// One word as GET /api/learn sends it (same shape as learn-routes.js). extra changes any field.
function view(item, extra = {}) {
  const weak = findWeakWords(item.weakSentence, [{ weak: item.weak, c1: item.c1 }])[0];
  return {
    id: item.id,
    weak: item.weak,
    c1: item.c1,
    meaning: item.meaning,
    example: item.example,
    weakSentence: item.weakSentence,
    weakMark: { start: weak.start, end: weak.end },
    ownSentence: "",
    ownMark: null,
    underline: true,
    gap: gapOf(item),
    partners: partnersOf(item),
    recallGap: recallGapOf(item),
    distractors: item.distractors,
    status: "new",
    journey: journeyOf(extra.status),
    correctDays: 0,
    kind: "new",
    exercise: "see",
    source: "list",
    sourceLine: "From the C1 word list",
    ...extra,
  };
}

// Five words with every game's data; two of them have a sentence of mine ("Upgrade your own writing").
const ROUND = ITEMS.slice(0, 5).map((item, i) => view(item, i < 2 ? ownOf(item) : {}));

// A word of my Word bank with no weak word and no example (a topic word).
const BANK = {
  id: "bank-7",
  weak: [],
  c1: "place a financial burden on",
  meaning: "make it hard for someone to pay for something",
  example: "",
  weakSentence: "",
  weakMark: null,
  ownSentence: "",
  ownMark: null,
  underline: false,
  gap: null,
  distractors: ["make a gift to", "take a loan from"],
  status: "learning",
  journey: "practising",
  correctDays: 1,
  kind: "again",
  exercise: "recall",
  source: "bank",
  sourceLine: "From your Word bank",
};

// Today's practice as the coach would plan it: one exercise for each word, in all three steps.
const [substantial, , detrimental, crucial, demonstrate] = ITEMS.slice(0, 5);
const MIXED = [
  view(substantial, { source: "writing", sourceLine: "From your writing: “big” → substantial", exercise: "see", ...ownOf(substantial) }),
  BANK,
  view(crucial, { kind: "review", status: "learned", correctDays: 2, exercise: "mine", source: "writing", sourceLine: "From your writing: “important” → crucial", ...ownOf(crucial) }),
  view(detrimental, { kind: "again", status: "learning", correctDays: 1, exercise: "gap" }),
  view(demonstrate, { kind: "review", status: "learned", correctDays: 2, exercise: "own" }),
];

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

// Fakes the three learn routes. learned = the words the underline should know about; items = the word
// list the fake answer route checks against (the real list, unless a test brings words of its own).
async function fakeLearn(page, { learned = [], words = [], round = ROUND, path: pathCounts, items = ITEMS } = {}) {
  const sent = [];
  const counting = Object.fromEntries(GAME_LIST.map((g) => [g.id, g.counts]));
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/learn", (route) =>
    route.fulfill({
      json: {
        learnedDays: 2,
        reviewAfterDays: 3,
        reviewSteps: [3, 7, 21],
        ownMinWords: 6,
        ownMaxWords: 60,
        levels: LEVELS,
        stages: STAGES,
        games: GAMES,
        round,
        counts: { total: 285, learned: learned.length, learning: words.length, new: 285 - words.length },
        path: pathCounts || { practising: words.filter((w) => w.status === "learning").length, learned: words.filter((w) => w.status === "learned").length, owned: 0 },
        words: words.map((w) => ({ journey: journeyOf(w.status), learnedAt: null, ...w })),
      },
    })
  );
  await page.route("**/api/learn/learned", (route) => route.fulfill({ json: { upgrades: learned } }));
  await page.route("**/api/learn/answer", async (route) => {
    const body = route.request().postDataJSON();
    sent.push(body);
    const served = round.find((w) => w.id === body.wordId);
    const listed = items.find((i) => i.id === body.wordId);
    const item = listed ? { ...listed, ownSentence: served.ownSentence } : { id: served.id, c1: served.c1, meaning: served.meaning, weak: [], example: "" };
    const correct = listed ? checkAnswer(item, body.game, body.answer) : sameText(body.answer, served.c1);
    // A right typed answer is one more day (the fake has no calendar): 2 days = learned, like the server.
    const days = (served.correctDays || 0) + (correct && counting[body.game] && body.practice !== true ? 1 : 0);
    const status = days >= 2 ? "learned" : "learning";
    await route.fulfill({
      json: {
        correct,
        answer: answerOf(item, body.game),
        meaning: item.meaning,
        example: item.example,
        status,
        journey: served.journey === "owned" ? "owned" : journeyOf(status),
        correctDays: days,
        justLearned: status === "learned" && served.status !== "learned" && body.practice !== true,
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

// Free play is a closed fold: open it, then pick a game from its list.
async function openFreePlay(page) {
  const fold = page.locator("#game-fold");
  if (!(await fold.evaluate((node) => node.open))) await fold.locator("summary").click();
}
async function playOne(page, name) {
  await openFreePlay(page);
  await page.locator("#game-buttons .learn-game", { hasText: name }).click();
}

const next = (page) => page.locator("#stage > .btn");
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const weakTextOf = (word) => word.weakSentence.slice(word.weakMark.start, word.weakMark.end);
const c1InPrompt = async (page) => (await page.locator(".learn-prompt").textContent()).match(/“(.+)”/)[1];
// The sentence of mine with the C1 word instead of the weak word.
const upgraded = (word) => word.ownSentence.slice(0, word.ownMark.start) + word.c1 + word.ownSentence.slice(word.ownMark.end);

// An element is not under something else (for example the phone tab bar) at its middle.
async function notCovered(locator) {
  await locator.scrollIntoViewIfNeeded();
  return locator.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return top === node || node.contains(top);
  });
}
const noSidewaysScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test.describe("Learn words page", () => {
  test("the home is one daily practice: five words, where each is from, its step, one button", async ({ page }) => {
    await fakeLearn(page, {
      round: MIXED,
      words: [
        { id: "up-crucial", weak: "important", c1: "crucial", meaning: "extremely important", status: "learned", correctDays: 2, source: "writing" },
        { id: "up-demonstrate", weak: "show", c1: "demonstrate", meaning: "show clearly that something is true", status: "learned", correctDays: 2, source: "list" },
        { id: "bank-7", weak: "", c1: "place a financial burden on", meaning: "make it hard for someone to pay for something", status: "learning", correctDays: 1, source: "bank" },
        { id: "up-detrimental", weak: "bad", c1: "detrimental", meaning: "causing harm", status: "learning", correctDays: 1, source: "list" },
      ],
      path: { practising: 2, learned: 2, owned: 1 },
    });
    await page.goto("/learn.html");
    await expect(page.getByRole("heading", { name: "Learn words", level: 1 })).toBeVisible();
    await expect(page.locator(".nav a.n-learn")).toHaveAttribute("aria-current", "page");
    // The path in one line.
    await expect(page.locator(".learn-steps li")).toHaveText([/See it/, /Remember it/, /Use it in your writing/]);

    // Today's practice: 5 words, one button.
    await expect(page.getByRole("heading", { name: "Today's practice" })).toBeVisible();
    await expect(page.locator("#practice-sub")).toHaveText("5 words · about 5 minutes");
    await expect(page.getByRole("button", { name: "Start today's practice" })).toBeVisible();
    const rows = page.locator("#round-words .round-row");
    await expect(rows).toHaveCount(5);
    await expect(rows.locator(".round-c1")).toHaveText(["substantial", "place a financial burden on", "crucial", "detrimental", "demonstrate"]);
    await expect(rows.locator(".step-tag")).toHaveText([/See it/, /Remember it/, /Use it/, /Remember it/, /Use it/]);
    // One quiet meta row under the word: where it is from, why it is here, which step.
    await expect(rows.nth(2).locator(".round-meta")).toHaveText(/From your writing: “important” → crucial\s*Review\s*3\s*Use it/);
    // My own words are marked: "From your writing".
    await expect(page.locator(".round-source.writing")).toHaveText(["From your writing: “big” → substantial", "From your writing: “important” → crucial"]);
    await expect(rows.nth(1).locator(".round-source")).toHaveText("From your Word bank");
    await expect(rows.nth(1).locator(".round-quiet")).toHaveText("make it hard for someone to pay for something"); // no weak word: the meaning
    await expect(rows.nth(0).locator(".round-quiet")).toHaveText("instead of “big”");
    // Why a word is there: only again and review are said.
    await expect(rows.locator(".learn-kind")).toHaveText(["Again", "Review", "Again", "Review"]);

    // Your words: three plain counts, the words with their day dots, and what Owned means.
    await expect(page.locator(".learn-stat strong")).toHaveText(["2", "2", "1"]);
    await expect(page.locator(".learn-stat span")).toHaveText(["Practising", "Learned", "Owned"]);
    await expect(page.locator(".learn-owned")).toContainText("2 different days");
    await expect(page.locator(".learn-row.learned .learn-state").first()).toHaveText("Learned");
    await expect(page.locator(".learn-row.learning .learn-state").first()).toHaveText("Practising · right on 1 of 2 days");

    // Free play is closed, so the practice stays the one thing to do.
    await expect(page.locator("#game-fold")).toHaveJSProperty("open", false);
    await expect(page.getByRole("button", { name: "Rate this page" })).toBeVisible();
    await expect(page).toHaveScreenshot("learn-home.png", { fullPage: true });
  });

  test("the start button is on the first screen, also on a phone", async ({ page }) => {
    await fakeLearn(page, { round: MIXED });
    await page.goto("/learn.html");
    await expect(page.locator("#start-practice")).toBeInViewport();
    if (page.viewportSize().width <= 560) {
      await expect(page.locator("#start-practice")).toHaveCSS("width", /^(3[0-9]{2}|[2-9][0-9]{2})(\.\d+)?px$/);
    }
    // In a practice the intro is gone, so the screen starts near the top; back home it returns.
    await page.locator("#start-practice").click();
    await expect(page.locator("#intro")).toBeHidden();
    await expect(page.locator("#home")).toBeHidden();
    await page.locator(".learn-leave").click();
    await expect(page.locator("#intro")).toBeVisible();
    await expect(page.locator("#home")).toBeVisible();
  });

  test("free play: ten games in order, each with a level; the games that count say so", async ({ page }) => {
    await fakeLearn(page);
    await page.goto("/learn.html");
    await openFreePlay(page);
    await expect(page.locator("#game-fold summary")).toContainText("Free play: all 10 games");
    await expect(page.locator(".learn-group h3")).toHaveText(["Get to know the words", "Remember them", "Use them"]);
    const games = page.locator("#game-buttons .learn-game");
    await expect(games).toHaveCount(10);
    await expect(games.locator(".learn-num")).toHaveText(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
    await expect(games.locator("strong")).toHaveText([
      "Meet the words",
      "Pick the stronger word",
      "Match pairs",
      "Spot the weak word",
      "Build the sentence",
      "Fill the gap",
      "Say it from memory",
      "Rewrite the sentence",
      "Upgrade your own writing",
      "Write your own sentence",
    ]);
    await expect(games.locator(".learn-level")).toHaveText(["Easy", "Easy", "Easy", "Medium", "Medium", "Hard", "Hard", "Very hard", "Very hard", "Very hard"]);
    // The games that count towards "learned" say so.
    await expect(games.locator(".learn-tag")).toHaveCount(5);
    await expect(games.filter({ hasText: "Fill the gap" }).locator(".learn-tag")).toHaveText("Counts");
    await expect(games.filter({ hasText: "Upgrade your own writing" }).locator(".learn-tag")).toHaveText("Counts");
    await expect(games.filter({ hasText: "Pick the stronger word" }).locator(".learn-tag")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Play all 10 games in order" })).toBeVisible();
  });

  test("today's practice runs stage by stage: See it, Remember it, Use it", async ({ page }) => {
    const sent = await fakeLearn(page, { round: MIXED });
    await page.goto("/learn.html");
    await page.locator("#start-practice").click();
    const kicker = page.locator(".learn-path");
    const name = page.locator(".learn-name");
    const count = page.locator(".learn-count");
    const bar = page.locator(".learn-bar");
    const typeWord = async (text) => {
      await page.locator(".learn-gap input").fill(text);
      await page.locator(".learn-gap button").click();
    };

    // 1 See it: the card (nothing is sent), then the gap. The bar is for the whole practice: 6 screens.
    await expect(kicker).toHaveText("See it");
    await expect(name).toHaveText("Meet the word");
    await expect(count).toHaveText("1 of 6");
    await expect(bar).toHaveAttribute("aria-valuenow", "0");
    await expect(page.locator(".learn-card")).toContainText(substantial.meaning);
    expect(sent).toHaveLength(0);
    await expect(next(page)).toHaveText("Now fill the gaps");
    await next(page).click();
    await expect(kicker).toHaveText("See it");
    await expect(name).toHaveText("Fill the gap");
    await expect(count).toHaveText("2 of 6");
    await expect(bar).toHaveAttribute("aria-valuenow", "17");
    await expect(page.locator(".learn-wordstate .jtag.new")).toHaveText("New"); // where the word is before I answer
    await typeWord(substantial.c1);
    await expect(page.locator(".learn-feedback.right")).toContainText("Correct.");
    // After the answer: the status tag and one line, in the same words as everywhere.
    await expect(page.locator(".learn-status .jtag.practising")).toHaveText("Practising · right on 1 of 2 days");
    await expect(page.locator(".learn-status-line")).toContainText("Come back on another day and type it right again to learn it.");
    await expect(page.locator(".learn-wordstate")).toBeHidden();
    await expect(page.locator(".learn-win")).toHaveCount(0);
    await expect(bar).toHaveAttribute("aria-valuenow", "33"); // the bar moves when I answer
    await expect(next(page)).toHaveText("Next: Remember it");
    await next(page).click();

    // 2 Remember it: a Word bank word from its meaning (no weak word, no example), then a gap.
    await expect(kicker).toHaveText("Remember it");
    await expect(name).toHaveText("Say it from memory");
    await expect(count).toHaveText("3 of 6");
    await expect(bar).toHaveAttribute("aria-valuenow", "33");
    await expect(page.locator(".learn-prompt")).toContainText("make it hard for someone to pay for something");
    await expect(page.locator(".learn-prompt")).not.toContainText("instead of");
    await typeWord("nonsense");
    await expect(page.locator(".learn-feedback.wrong")).toContainText("Not this time.");
    await next(page).click();
    await expect(name).toHaveText("Fill the gap");
    await expect(count).toHaveText("4 of 6");
    await expect(bar).toHaveAttribute("aria-valuenow", "50");
    await expect(page.locator(".learn-wordstate .jtag.practising")).toHaveText("Practising · right on 1 of 2 days");
    await typeWord(detrimental.c1);
    await expect(page.locator(".learn-feedback.right")).toBeVisible();
    // The second right day: calm "Learned!" line, then the green tag.
    await expect(page.locator(".learn-win")).toHaveText("Learned! You remember “" + detrimental.c1 + "” now.");
    await expect(page.locator(".learn-status .jtag.learned")).toHaveText("Learned · you remember it");
    await expect(next(page)).toHaveText("Next"); // a second chance is still to come
    await next(page).click();
    await expect(name).toHaveText("Say it from memory");
    await expect(count).toHaveText("Second chance 1 of 1");
    await expect(bar).toHaveAttribute("aria-valuenow", "67");
    await typeWord(BANK.c1);
    await expect(page.locator(".learn-feedback.right")).toContainText("Second chance: this answer is not saved");
    await expect(next(page)).toHaveText("Next: Use it");
    await next(page).click();

    // 3 Use it: upgrade a sentence I wrote, then write my own.
    await expect(kicker).toHaveText("Use it");
    await expect(name).toHaveText("Upgrade your own writing");
    await expect(count).toHaveText("5 of 6");
    await expect(page.locator(".learn-slip-label")).toHaveText("You wrote this");
    await expect(page.locator(".learn-slip mark")).toHaveText("important");
    await expect(page.locator(".learn-slip .learn-sentence")).toHaveText(OWN["up-crucial"]);
    await expect(bar).toHaveAttribute("aria-valuenow", "67");
    await expect(page.locator("#stage")).toHaveScreenshot("learn-mine.png");
    await page.locator(".learn-write textarea").fill(upgraded(MIXED[2]));
    await page.locator(".learn-write button").click();
    await expect(page.locator(".learn-feedback.right")).toContainText("Good.");
    await next(page).click();
    await expect(name).toHaveText("Write your own sentence");
    await expect(count).toHaveText("6 of 6");
    await expect(bar).toHaveAttribute("aria-valuenow", "83");
    await page.locator(".learn-write textarea").fill("My teacher will demonstrate the new method to every student tomorrow.");
    await page.locator(".learn-write button").click();
    await expect(page.locator(".learn-feedback.right")).toContainText("You use the word well here.");
    await expect(next(page)).toHaveText("Finish");
    await next(page).click();

    // The end: what moved, then use the words in Free write.
    await expect(page.getByRole("heading", { name: "Practice finished" })).toBeVisible();
    await expect(page.locator(".learn-moved")).toHaveText("1 word learned today, 2 still practising."); // the wrong one and the second chance do not count
    await expect(page.locator("#stage")).toContainText("You answered 4 of 5 right.");
    // Each word of the round with where it stands after today.
    const rows = page.locator(".learn-sum-row");
    await expect(rows).toHaveCount(5);
    await expect(rows.nth(0)).toContainText("Practising · right on 1 of 2 days"); // substantial: one day closer
    await expect(rows.nth(0)).toContainText("One day closer");
    await expect(rows.nth(1)).toContainText("Not yet today: you answered wrong"); // the Word bank word
    await expect(rows.nth(2).locator(".jtag.learned")).toHaveText("Learned"); // crucial was learned already
    await expect(rows.nth(3)).toContainText("Learned today"); // detrimental: the second right day
    await expect(rows.nth(3).locator(".jtag.learned")).toHaveText("Learned");
    await expect(page.locator(".learn-use")).toContainText("Now use them in your writing");
    await expect(page.locator(".learn-use")).toContainText("Today, Free write or any writing the coach checks becomes Owned");
    await expect(page.locator(".learn-chips li")).toHaveText(MIXED.map((w) => w.c1));
    await expect(page.getByRole("link", { name: "Write in Today" })).toHaveAttribute("href", "index.html");
    await expect(page.getByRole("link", { name: "Open Free write" })).toHaveAttribute("href", "write.html");
    await expect(page.getByRole("button", { name: "Rate this practice" })).toBeVisible();
    expect(sent.map((s) => s.game + (s.practice ? "*" : ""))).toEqual(["gap", "recall", "gap", "recall*", "mine", "own"]);
    await expect(page.locator("#stage")).toHaveScreenshot("learn-end.png");
    await page.getByRole("button", { name: "Back to Learn" }).click();
    await expect(page.locator("#home")).toBeVisible();
    await expect(page.locator("#stage")).toBeHidden();
  });

  test("a stage with no words is skipped", async ({ page }) => {
    // Only words that are learned and due: the practice is only "Use it".
    const round = [MIXED[2], MIXED[4]];
    const sent = await fakeLearn(page, { round });
    await page.goto("/learn.html");
    await expect(page.locator("#practice-sub")).toHaveText("2 words · about 2 minutes");
    await page.locator("#start-practice").click();
    await expect(page.locator(".learn-path")).toHaveText("Use it");
    await expect(page.locator(".learn-name")).toHaveText("Upgrade your own writing");
    await expect(page.locator(".learn-bar")).toHaveAttribute("aria-valuenow", "0");
    await page.locator(".learn-write textarea").fill(upgraded(round[0]));
    await page.locator(".learn-write button").click();
    await next(page).click();
    await expect(page.locator(".learn-name")).toHaveText("Write your own sentence");
    expect(sent.map((s) => s.game)).toEqual(["mine"]);
  });

  test("on a phone nothing scrolls sideways and no button is under the tab bar", async ({ page }) => {
    await fakeLearn(page, { round: MIXED });
    await page.goto("/learn.html");
    expect(await noSidewaysScroll(page)).toBe(true);
    expect(await notCovered(page.locator("#start-practice"))).toBe(true);
    await openFreePlay(page);
    expect(await noSidewaysScroll(page)).toBe(true);
    expect(await notCovered(page.locator("#game-buttons .learn-game").last())).toBe(true);
    await page.locator("#start-practice").evaluate((node) => node.scrollIntoView());
    await page.locator("#game-fold summary").click();
    await page.locator("#start-practice").click();

    expect(await notCovered(next(page))).toBe(true); // the meet card
    await next(page).click();
    await page.locator(".learn-gap input").fill(substantial.c1);
    await page.locator(".learn-gap button").click();
    await expect(page.locator(".learn-feedback")).toBeVisible();
    expect(await noSidewaysScroll(page)).toBe(true);
    expect(await notCovered(next(page))).toBe(true);
    await next(page).click();
    await page.locator(".learn-gap input").fill("nonsense");
    await page.locator(".learn-gap button").click();
    await expect(page.locator(".learn-feedback.wrong")).toBeVisible();
    expect(await notCovered(next(page))).toBe(true);
    await next(page).click(); // the second gap
    await page.locator(".learn-gap input").fill(detrimental.c1);
    await page.locator(".learn-gap button").click();
    await next(page).click(); // the second chance
    await page.locator(".learn-gap input").fill(BANK.c1);
    await page.locator(".learn-gap button").click();
    await next(page).click(); // Use it, mine
    await expect(page.locator(".learn-slip")).toBeVisible();
    expect(await noSidewaysScroll(page)).toBe(true);
    await page.locator(".learn-write textarea").fill(upgraded(MIXED[2]));
    await page.locator(".learn-write button").click();
    await expect(page.locator(".learn-feedback.right")).toBeVisible();
    expect(await notCovered(next(page))).toBe(true);
  });

  test("the whole round of games: ten games in order, a second chance for a wrong answer, then a summary", async ({ page }) => {
    const sent = await fakeLearn(page);
    await page.goto("/learn.html");
    await openFreePlay(page);
    await page.locator("#play-all").click();
    const kicker = page.locator(".learn-path");
    const name = page.locator(".learn-name");
    const count = page.locator(".learn-count");

    // 1. Meet the words: 5 cards, nothing is sent to the server.
    await expect(kicker).toHaveText("Game 1 of 10 · Easy");
    for (let i = 1; i <= 5; i++) {
      await expect(name).toHaveText("Meet the words");
      await expect(count).toHaveText(i + " of 5");
      await next(page).click();
    }
    expect(sent).toHaveLength(0);

    // 2. Pick the stronger word: the right option every time.
    await expect(kicker).toHaveText("Game 2 of 10 · Easy");
    for (let i = 1; i <= 5; i++) {
      await expect(name).toHaveText("Pick the stronger word");
      await expect(count).toHaveText(i + " of 5");
      const weakWord = (await c1InPrompt(page)).toLowerCase();
      const word = ROUND.find((w) => w.weak.includes(weakWord));
      await page.locator(".learn-option", { hasText: new RegExp("^" + word.c1 + "$") }).click();
      await expect(page.locator(".learn-feedback.right")).toContainText("Correct.");
      await expect(page.locator(".learn-feedback .learn-sentence")).toContainText(word.example.slice(0, 12));
      await next(page).click();
    }
    expect(sent.filter((s) => s.game === "pick")).toHaveLength(5);

    // 3. Match pairs: tap a word, then its meaning.
    await expect(name).toHaveText("Match pairs");
    for (const word of ROUND) {
      await page.locator(".learn-col .learn-option", { hasText: new RegExp("^" + word.c1 + "$") }).click();
      await page.locator(".learn-col .learn-option", { hasText: word.meaning }).click();
    }
    await expect(page.locator(".learn-col .learn-option.right")).toHaveCount(10);
    await next(page).click();

    // 4. Spot the weak word: tap the word the C1 word can replace.
    await expect(kicker).toHaveText("Game 4 of 10 · Medium");
    for (let i = 1; i <= 5; i++) {
      await expect(name).toHaveText("Spot the weak word");
      await expect(count).toHaveText(i + " of 5");
      const c1 = await c1InPrompt(page);
      const target = ROUND.find((w) => w.c1 === c1);
      await page.locator('.learn-token[data-start="' + target.weakMark.start + '"]').click();
      await expect(page.locator(".learn-feedback.right")).toContainText("can replace");
      await next(page).click();
    }
    expect(sent.filter((s) => s.game === "spot")).toHaveLength(5);

    // 5. Build the sentence: tap the words in the order of the example.
    await expect(kicker).toHaveText("Game 5 of 10 · Medium");
    for (let i = 1; i <= 5; i++) {
      await expect(name).toHaveText("Build the sentence");
      await expect(count).toHaveText(i + " of 5");
      await expect(page.locator(".learn-built-empty")).toBeVisible();
      await expect(page.getByRole("button", { name: "Check" })).toBeDisabled();
      const c1 = await c1InPrompt(page);
      const target = ROUND.find((w) => w.c1 === c1);
      const tokens = target.example.split(/\s+/);
      for (let t = 0; t < tokens.length; t++) {
        const shown = tileText(tokens[t], t, tokens.length);
        await page.locator(".learn-tiles .learn-tile").filter({ hasText: new RegExp("^" + escapeRegex(shown) + "$") }).first().click();
      }
      await page.getByRole("button", { name: "Check" }).click();
      await expect(page.locator(".learn-built.right")).toBeVisible();
      await next(page).click();
    }

    // 6. Fill the gap: one wrong, the rest right. The wrong one comes back as a second chance.
    await expect(kicker).toHaveText("Game 6 of 10 · Hard · Counts towards learned");
    let wrongWord = null;
    for (let i = 1; i <= 5; i++) {
      await expect(name).toHaveText("Fill the gap");
      await expect(count).toHaveText(i + " of 5");
      const sentence = await page.locator(".learn-slip .learn-sentence").textContent();
      const word = ROUND.find((w) => w.gap.text === sentence);
      if (i === 2) wrongWord = word;
      await page.locator(".learn-gap input").fill(i === 2 ? "nonsense" : word.c1);
      await page.locator(".learn-gap button").click();
      await expect(page.locator(i === 2 ? ".learn-feedback.wrong" : ".learn-feedback.right")).toBeVisible();
      await next(page).click();
    }
    await expect(count).toHaveText("Second chance 1 of 1");
    await expect(page.locator(".learn-slip .learn-sentence")).toHaveText(wrongWord.gap.text);
    await page.locator(".learn-gap input").fill(wrongWord.c1);
    await page.locator(".learn-gap button").click();
    await expect(page.locator(".learn-feedback.right")).toContainText("Second chance: this answer is not saved");
    await next(page).click();
    // 5 answers were saved; the second chance was checked by the server but marked as practice.
    expect(sent.filter((s) => s.game === "gap" && !s.practice)).toHaveLength(5);
    expect(sent.filter((s) => s.game === "gap" && s.practice)).toHaveLength(1);

    // 7. Say it from memory: only the meaning and the number of letters.
    await expect(kicker).toHaveText("Game 7 of 10 · Hard · Counts towards learned");
    for (let i = 1; i <= 5; i++) {
      await expect(name).toHaveText("Say it from memory");
      await expect(count).toHaveText(i + " of 5");
      const prompt = await page.locator(".learn-prompt").textContent();
      const word = ROUND.find((w) => prompt.includes("“" + w.meaning + "”"));
      await expect(page.locator(".learn-gap input")).toHaveAttribute("placeholder", /letters/);
      await page.locator(".learn-gap input").fill(word.c1);
      await page.locator(".learn-gap button").click();
      await expect(page.locator(".learn-feedback.right")).toBeVisible();
      await next(page).click();
    }

    // 8. Rewrite the sentence: write the whole sentence with the C1 word.
    await expect(kicker).toHaveText("Game 8 of 10 · Very hard · Counts towards learned");
    for (let i = 1; i <= 5; i++) {
      await expect(name).toHaveText("Rewrite the sentence");
      await expect(count).toHaveText(i + " of 5");
      const sentence = await page.locator(".learn-slip .learn-sentence").textContent();
      const word = ROUND.find((w) => w.weakSentence === sentence);
      await page.locator(".learn-write textarea").fill(word.example);
      await page.locator(".learn-write button").click();
      await expect(page.locator(".learn-feedback.right")).toContainText("Good.");
      await next(page).click();
    }

    // 9. Upgrade your own writing: only the 2 words that have a sentence of mine.
    await expect(kicker).toHaveText("Game 9 of 10 · Very hard · Counts towards learned");
    for (let i = 1; i <= 2; i++) {
      await expect(name).toHaveText("Upgrade your own writing");
      await expect(count).toHaveText(i + " of 2");
      await expect(page.locator(".learn-slip-label")).toHaveText("You wrote this");
      const sentence = await page.locator(".learn-slip .learn-sentence").textContent();
      const word = ROUND.find((w) => w.ownSentence === sentence);
      await page.locator(".learn-write textarea").fill(upgraded(word));
      await page.locator(".learn-write button").click();
      await expect(page.locator(".learn-feedback.right")).toContainText("Good.");
      await next(page).click();
    }
    expect(sent.filter((s) => s.game === "mine")).toHaveLength(2);

    // 10. Write your own sentence: the coach judges it, and it counts.
    await expect(kicker).toHaveText("Game 10 of 10 · Very hard · Counts towards learned");
    for (let i = 1; i <= 5; i++) {
      await expect(name).toHaveText("Write your own sentence");
      await expect(count).toHaveText(i + " of 5");
      const c1 = await c1InPrompt(page);
      await page.locator(".learn-write textarea").fill("Yesterday I met a person who was " + c1 + ".");
      await page.locator(".learn-write button").click();
      await expect(page.locator(".learn-feedback.right")).toContainText("You use the word well here.");
      await next(page).click();
    }

    await expect(page.getByRole("heading", { name: "Round finished" })).toBeVisible();
    await expect(page.locator("#stage")).toContainText("You answered 41 of 42 right.");
    await expect(page.locator(".learn-use")).toContainText(ROUND[0].c1);
    await expect(page.getByRole("link", { name: "Open Free write" })).toHaveAttribute("href", "write.html");
    expect(sent.filter((s) => s.game === "match")).toHaveLength(5);
    expect(sent.filter((s) => s.game === "own")).toHaveLength(5);
  });

  test("upgrade your own writing: my sentence with the weak word marked; a rewrite that keeps the weak word is not yet", async ({ page }) => {
    const sent = await fakeLearn(page);
    await page.goto("/learn.html");
    await playOne(page, "Upgrade your own writing");
    await expect(page.locator(".learn-path")).toHaveText("Very hard · Counts towards learned");
    await expect(page.locator(".learn-name")).toHaveText("Upgrade your own writing");
    await expect(page.locator(".learn-count")).toHaveText("1 of 2");
    await expect(page.locator(".learn-slip-label")).toHaveText("You wrote this");
    const sentence = await page.locator(".learn-slip .learn-sentence").textContent();
    const word = ROUND.find((w) => w.ownSentence === sentence);
    expect(word).toBeTruthy();
    // The weak word is marked on the slip, like the weak words in the other games.
    await expect(page.locator(".learn-slip mark")).toHaveText(word.ownSentence.slice(word.ownMark.start, word.ownMark.end));
    await expect(page.locator(".learn-prompt")).toContainText("“" + word.c1 + "”");
    // The same sentence again is not an upgrade.
    await page.locator(".learn-write textarea").fill(word.ownSentence);
    await page.locator(".learn-write button").click();
    await expect(page.locator(".learn-feedback.wrong")).toContainText("Not yet.");
    await expect(page.locator(".learn-feedback.wrong")).toContainText("take out");
    expect(sent).toEqual([{ wordId: word.id, game: "mine", answer: word.ownSentence, practice: false }]);
    await next(page).click();
    // The other one, upgraded, is right.
    const second = ROUND.find((w) => w.ownSentence && w.id !== word.id);
    await expect(page.locator(".learn-slip .learn-sentence")).toHaveText(second.ownSentence);
    await page.locator(".learn-write textarea").fill(upgraded(second));
    await page.locator(".learn-write button").click();
    await expect(page.locator(".learn-feedback.right")).toContainText("Good.");
    await expect(page.locator(".learn-write button")).toBeHidden();
    await next(page).click();
    await expect(page.getByRole("heading", { name: "Round finished" })).toBeVisible();
    await expect(page.locator("#stage")).toContainText("You answered 1 of 2 right.");
  });

  test("upgrade your own writing: with none of my sentences it says so and goes back", async ({ page }) => {
    const sent = await fakeLearn(page, { round: ROUND.map((w) => ({ ...w, ownSentence: "", ownMark: null })) });
    await page.goto("/learn.html");
    await playOne(page, "Upgrade your own writing");
    await expect(page.locator(".learn-note")).toHaveText("None of your sentences uses these weak words yet. Write more in Today or Free write.");
    await expect(page.locator(".learn-write")).toHaveCount(0);
    await page.getByRole("button", { name: "Back to Learn" }).click();
    await expect(page.locator("#home")).toBeVisible();
    expect(sent).toHaveLength(0);
  });

  test("a Word bank word with no example is left out of the games that need one", async ({ page }) => {
    await fakeLearn(page, { round: [BANK, ...ROUND.slice(0, 2)] });
    await page.goto("/learn.html");
    await playOne(page, "Fill the gap");
    await expect(page.locator(".learn-count")).toHaveText("1 of 2"); // 3 words in the round, 2 have a gap
    await page.locator(".learn-leave").click();
    await playOne(page, "Meet the words"); // the card shows what the word has: no weak word, no example
    await expect(page.locator(".learn-count")).toHaveText("1 of 3");
    await expect(page.locator(".learn-word .weak")).toHaveCount(0);
    await expect(page.locator(".learn-meaning")).toHaveText(BANK.meaning);
  });

  test("a wrong pick says so, shows the right word, and comes back once as a second chance", async ({ page }) => {
    const sent = await fakeLearn(page);
    await page.goto("/learn.html");
    await playOne(page, "Pick the stronger word");
    await expect(page.locator(".learn-path")).toHaveText("Easy");
    let missed = null;
    for (let i = 1; i <= 5; i++) {
      const weakWord = (await c1InPrompt(page)).toLowerCase();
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
      await next(page).click();
    }
    // The missed word comes back, but its answer is not saved.
    await expect(page.locator(".learn-name")).toHaveText("Pick the stronger word");
    await expect(page.locator(".learn-count")).toHaveText("Second chance 1 of 1");
    await page.locator(".learn-option", { hasText: new RegExp("^" + missed.c1 + "$") }).click();
    await expect(page.locator(".learn-feedback.right")).toContainText("not saved");
    expect(sent.filter((s) => s.practice)).toHaveLength(1);
    expect(sent.filter((s) => !s.practice)).toHaveLength(5);
    await next(page).click();
    await expect(page.getByRole("heading", { name: "Round finished" })).toBeVisible();
    await expect(page.locator("#stage")).toContainText("You answered 4 of 5 right.");
  });

  test("spot the weak word: a wrong tap shows the weak word", async ({ page }) => {
    await fakeLearn(page);
    await page.goto("/learn.html");
    await playOne(page, "Spot the weak word");
    const c1 = await c1InPrompt(page);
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
    const c1 = await c1InPrompt(page);
    const target = ROUND.find((w) => w.c1 === c1);
    // The words backwards: wrong, whatever the sentence.
    const tokens = target.example.split(/\s+/);
    for (let t = tokens.length - 1; t >= 0; t--) {
      const shown = tileText(tokens[t], t, tokens.length);
      await page.locator(".learn-tiles .learn-tile").filter({ hasText: new RegExp("^" + escapeRegex(shown) + "$") }).first().click();
    }
    await page.getByRole("button", { name: "Check" }).click();
    await expect(page.locator(".learn-built.wrong")).toBeVisible();
    await expect(page.locator(".learn-feedback.wrong .learn-sentence")).toContainText(target.example.slice(0, 15));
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
    const sentence = await page.locator(".learn-slip .learn-sentence").textContent();
    await page.locator(".learn-write textarea").fill(sentence);
    await page.locator(".learn-write button").click();
    await expect(page.locator(".learn-feedback.wrong")).toContainText("Not yet.");
    await expect(page.locator(".learn-feedback.wrong")).toContainText("take out");
    await expect(page.locator(".learn-feedback .learn-label")).toHaveText("One way to write it: ");
  });

  test("a typed answer is sent with Enter, and Enter goes on to the next screen", async ({ page }) => {
    const sent = await fakeLearn(page);
    await page.goto("/learn.html");
    await playOne(page, "Say it from memory");
    const prompt = await page.locator(".learn-prompt").textContent();
    const word = ROUND.find((w) => prompt.includes("“" + w.meaning + "”"));
    await page.locator(".learn-gap input").fill(word.c1);
    await page.keyboard.press("Enter");
    await expect(page.locator(".learn-feedback.right")).toBeVisible();
    await expect(page.locator(".learn-gap button")).toBeHidden(); // Check goes away once the answer is in
    await expect(next(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator(".learn-count")).toHaveText("2 of 5");
    expect(sent).toHaveLength(1);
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
    const c1 = await c1InPrompt(page);
    const sentence = "My uncle has a " + c1 + " collection of old books.";
    await page.locator(".learn-write textarea").fill(sentence);
    await page.locator(".learn-write button").click();
    await expect(page.locator(".learn-feedback")).toContainText("The check did not finish.");
    await expect(page.locator(".learn-feedback")).toContainText("Your sentence is still here.");
    await expect(page.locator(".learn-write textarea")).toHaveValue(sentence);
    await expect(page.locator(".learn-write textarea")).toBeEnabled();
    await page.locator(".learn-write button").click();
    await expect(page.locator(".learn-feedback.right")).toContainText("You use it well.");
    await expect(page.locator(".learn-count")).toHaveText("1 of 5");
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
      await next(page).click();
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

  test("a practice or a game can be left; the answers so far are saved", async ({ page }) => {
    const sent = await fakeLearn(page);
    await page.goto("/learn.html");
    await page.locator("#start-practice").click();
    await next(page).click(); // meet: next word
    await page.getByRole("button", { name: "Stop and go back" }).click();
    await expect(page.locator("#page-message")).toContainText("You stopped. Your answers so far are saved.");
    await expect(page.locator("#home")).toBeVisible();
    await expect(page.locator("#stage")).toBeHidden();
    expect(sent).toHaveLength(0);
  });

  test("the round says why a word is there: again or review (new needs no tag)", async ({ page }) => {
    const round = [
      { ...ROUND[0], kind: "again", status: "learning", correctDays: 1, exercise: "gap" },
      { ...ROUND[1], kind: "review", status: "learned", correctDays: 2, exercise: "rewrite" },
      ROUND[2],
    ];
    await fakeLearn(page, { round });
    await page.goto("/learn.html");
    await expect(page.locator("#round-words .learn-kind")).toHaveText(["Again", "Review"]);
    await expect(page.locator("#round-words .step-tag")).toHaveText([/Remember it/, /Use it/, /See it/]);
  });

  test("a word I am learning shows in Your words with its day dots, and the three counts", async ({ page }) => {
    await fakeLearn(page, {
      words: [
        { id: "up-substantial", weak: "big", c1: "substantial", meaning: "large in size, amount or importance", status: "learned", correctDays: 2, source: "list" },
        { id: "up-crucial", weak: "important", c1: "crucial", meaning: "extremely important", status: "learning", correctDays: 1, source: "list" },
      ],
      path: { practising: 1, learned: 1, owned: 0 },
    });
    await page.goto("/learn.html");
    await expect(page.locator("#words-section")).toBeVisible();
    await expect(page.locator(".learn-stat strong")).toHaveText(["1", "1", "0"]);
    await expect(page.locator(".learn-row.learned .learn-state .jtag.learned")).toHaveText("Learned");
    await expect(page.locator(".learn-row.learning .learn-state .jtag.practising")).toHaveText("Practising · right on 1 of 2 days");
    await expect(page.locator(".learn-row.learning .pip.on")).toHaveCount(1);
  });

  test("a round where nothing moved says so, and a choosing game says only typing counts", async ({ page }) => {
    // Two new words to type from memory, both answered wrong (and wrong again as a second chance).
    const round = ITEMS.slice(0, 2).map((item) => view(item, { exercise: "recall" }));
    await fakeLearn(page, { round });
    await page.goto("/learn.html");
    await page.locator("#start-practice").click();
    for (let i = 0; i < 4; i++) {
      await page.locator(".learn-gap input").fill("nonsense");
      await page.locator(".learn-gap button").click();
      await expect(page.locator(".learn-feedback.wrong")).toBeVisible();
      if (i === 0) {
        await expect(page.locator(".learn-status .jtag.practising")).toHaveText("Practising · right on 0 of 2 days");
        await expect(page.locator(".learn-status-line")).toContainText("Type it right on 2 different days to learn it.");
      }
      await next(page).click();
    }
    await expect(page.getByRole("heading", { name: "Practice finished" })).toBeVisible();
    await expect(page.locator(".learn-moved")).toHaveText("No word moved today. Right answers on another day finish them.");
    await expect(page.locator(".learn-sum-row .learn-sum-note.miss")).toHaveCount(2);
    await expect(page.locator(".learn-sum-row")).toHaveCount(2);

    // A game where you choose: the tag is there, with the reason it does not move the word.
    await page.getByRole("button", { name: "Back to Learn" }).click();
    await playOne(page, "Pick the stronger word");
    await page.locator(".learn-option").first().click(); // right or wrong, it is not a typing game
    await expect(page.locator(".learn-status-line")).toContainText("Only typing it counts towards learned.");
    await expect(page.locator(".learn-status .jtag.practising")).toBeVisible();
  });

  test("a word I own shows the green Owned tag with a check, in the game frame and in Your words", async ({ page }) => {
    const owned = view(crucial, { status: "learned", journey: "owned", correctDays: 2, kind: "review", exercise: "own" });
    await fakeLearn(page, {
      round: [owned],
      words: [{ id: "up-crucial", weak: "important", c1: "crucial", meaning: "extremely important", status: "learned", journey: "owned", correctDays: 2, source: "list" }],
      path: { practising: 0, learned: 0, owned: 1 },
    });
    await page.goto("/learn.html");
    await expect(page.locator(".learn-row .jtag.owned")).toHaveText("Owned");
    await page.locator("#start-practice").click();
    await expect(page.locator(".learn-wordstate .jtag.owned")).toHaveText("Owned · you use it in your writing");
    await page.locator(".learn-write textarea").fill("My teacher says it is " + crucial.c1 + " to read a little every day.");
    await page.locator(".learn-write button").click();
    await expect(page.locator(".learn-status .jtag.owned")).toBeVisible();
    await next(page).click();
    await expect(page.locator(".learn-moved")).toHaveText("No word moved today. Right answers on another day finish them.");
    await expect(page.locator(".learn-sum-row .jtag.owned")).toHaveText("Owned");
  });

  test("with no words left to learn there is a calm note and no free play", async ({ page }) => {
    await fakeLearn(page, { round: [] });
    await page.goto("/learn.html");
    await expect(page.locator("#round-empty")).toBeVisible();
    await expect(page.locator("#round-empty")).toContainText("Every word on your list is learned.");
    await expect(page.getByRole("link", { name: "Open Free write" })).toHaveAttribute("href", "write.html");
    await expect(page.locator("#start-practice")).toBeHidden();
    await expect(page.locator("#round-words")).toBeHidden();
    await expect(page.locator("#free-play")).toBeHidden();
  });
});

// Review pictures of the word journey (a game answer with its status, the "Learned!" moment, the
// end screen), saved in e2e-output/learn-status/ in both looks at phone (375) and desktop (1280)
// width. No baseline: they are for looking at.
for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " status pictures", () => {
    test.use({ colorScheme: scheme });
    for (const [label, size] of [["phone", { width: 375, height: 812 }], ["desktop", { width: 1280, height: 800 }]]) {
      test("the word journey on " + label, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== "desktop", "one project is enough: the size is set here");
        await page.setViewportSize(size);
        await fakeLearn(page, { round: MIXED, words: [
          { id: "up-crucial", weak: "important", c1: "crucial", meaning: "extremely important", status: "learned", journey: "owned", correctDays: 2, source: "writing" },
          { id: "up-demonstrate", weak: "show", c1: "demonstrate", meaning: "show clearly that something is true", status: "learned", correctDays: 2, source: "list" },
          { id: "bank-7", weak: "", c1: "place a financial burden on", meaning: "make it hard for someone to pay for something", status: "learning", correctDays: 1, source: "bank" },
          { id: "up-detrimental", weak: "bad", c1: "detrimental", meaning: "causing harm", status: "learning", correctDays: 1, source: "list" },
        ], path: { practising: 2, learned: 1, owned: 1 } });
        const shot = async (name) => {
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({ path: "e2e-output/learn-status/" + name + "-" + scheme + "-" + label + ".png", fullPage: true, animations: "disabled" });
        };
        const type = async (text) => {
          await page.locator(".learn-gap input").fill(text);
          await page.locator(".learn-gap button").click();
        };
        await page.goto("/learn.html");
        await shot("1-home");
        await page.locator("#start-practice").click();
        await next(page).click(); // the card
        await shot("2-before-answer");
        await type(substantial.c1);
        await expect(page.locator(".learn-status")).toBeVisible();
        await shot("3-answer-practising");
        await next(page).click();
        await type("nonsense");
        await expect(page.locator(".learn-feedback.wrong")).toBeVisible();
        await shot("4-answer-wrong");
        await next(page).click();
        await type(detrimental.c1);
        await expect(page.locator(".learn-win")).toBeVisible();
        await shot("5-learned-moment");
        await next(page).click();
        await type(BANK.c1);
        await next(page).click();
        await page.locator(".learn-write textarea").fill(upgraded(MIXED[2]));
        await page.locator(".learn-write button").click();
        await next(page).click();
        await page.locator(".learn-write textarea").fill("My teacher will demonstrate the new method to every student tomorrow.");
        await page.locator(".learn-write button").click();
        await next(page).click();
        await expect(page.locator(".learn-sum-row")).toHaveCount(5);
        await shot("6-end");
      });
    }
  });
}

// ---- Partners: whole phrases that go with the C1 word ----
// The word lists may not have partners yet, so these tests bring words of their own (each partner
// stands in its word's example sentence word for word, as the lists promise) and fake the routes;
// the fake uses the real rules in learn-words.js. A word with no partners must play exactly as before.
const PARTNER_ITEMS = [
  {
    id: "up-substantial",
    weak: ["big", "large", "huge"],
    c1: "substantial",
    meaning: "large in size, amount or importance",
    example: "The company reported a substantial increase in profits.",
    weakSentence: "The company reported a big increase in profits.",
    distractors: ["reluctant", "adjacent"],
    partners: ["a substantial increase", "a substantial amount"],
  },
  {
    id: "up-mitigate",
    weak: ["reduce", "lessen"],
    c1: "mitigate",
    meaning: "make something less serious or less harmful",
    example: "New trees in the city can mitigate the risk of flooding.",
    weakSentence: "New trees in the city can reduce the risk of flooding.",
    distractors: ["accelerate", "postpone"],
    partners: ["mitigate the risk", "mitigate the impact"],
  },
  {
    // the C1 word is two words here, like "account for" in the real list
    id: "up-contribute",
    weak: ["cause"],
    c1: "contribute to",
    meaning: "be one of the reasons for something",
    example: "Poor sleep can contribute to weight gain and stress.",
    weakSentence: "Poor sleep can cause weight gain and stress.",
    distractors: ["depend on", "object to"],
    partners: ["contribute to weight gain", "contribute to the problem"],
  },
];
const [P_SUBSTANTIAL, P_MITIGATE, P_CONTRIBUTE] = PARTNER_ITEMS;
const WITH_PARTNERS = [...PARTNER_ITEMS, ...ITEMS]; // the fake answer route finds a partner word first, then the real list

// A word I am learning, as the practice would give it for one exercise.
const partnerWord = (item, exercise) => view(item, { exercise, kind: "again", status: "learning", correctDays: 1 });

test.describe("Partners: whole phrases that go with the C1 word", () => {
  test("the meet card shows the partners in one violet line; a word with no partners shows none", async ({ page }) => {
    await fakeLearn(page, { round: [...PARTNER_ITEMS.map((item) => view(item)), ROUND[2]], items: WITH_PARTNERS });
    await page.goto("/learn.html");
    await playOne(page, "Meet the words");
    const goes = page.locator(".learn-card .learn-goes");
    await expect(goes).toHaveText("Goes with: a substantial increase · a substantial amount");
    await expect(goes.locator(".learn-partner")).toHaveText(["a substantial increase", "a substantial amount"]);
    await expect(goes.locator(".learn-partner").first()).toHaveCSS("color", "rgb(101, 65, 209)"); // violet, the colour of words
    await next(page).click();
    await expect(goes).toHaveText("Goes with: mitigate the risk · mitigate the impact");
    await next(page).click();
    await expect(goes).toHaveText("Goes with: contribute to weight gain · contribute to the problem");
    await next(page).click(); // "detrimental" has no partners
    await expect(page.locator(".learn-card")).toContainText(ROUND[2].meaning);
    await expect(page.locator(".learn-goes")).toHaveCount(0);
  });

  test("fill the gap hides the whole partner phrase; I type the phrase; a wrong answer shows it", async ({ page }) => {
    const sent = await fakeLearn(page, { round: [partnerWord(P_SUBSTANTIAL, "gap")], items: PARTNER_ITEMS });
    await page.goto("/learn.html");
    await page.locator("#start-practice").click();
    await expect(page.locator(".learn-name")).toHaveText("Fill the gap");
    await expect(page.locator(".learn-prompt")).toHaveText("Type the missing phrase. The C1 word in it means: large in size, amount or importance.");
    await expect(page.locator(".learn-slip .learn-sentence")).toHaveText("The company reported ___ in profits.");
    const input = page.locator(".learn-gap input");
    await expect(input).toHaveAttribute("placeholder", "3 words");
    await expect(input).toHaveAttribute("aria-label", "The missing phrase. It has 3 words.");

    // The C1 word alone is not the phrase.
    await input.fill("substantial");
    await page.locator(".learn-gap button").click();
    const wrong = page.locator(".learn-feedback.wrong");
    await expect(wrong).toContainText("Not this time.");
    await expect(wrong).toContainText("The phrase is “a substantial increase”. “substantial” means: large in size, amount or importance.");
    await expect(wrong.locator("mark")).toHaveText("a substantial increase"); // the whole phrase is marked in the example
    await expect(wrong.locator(".learn-goes")).toHaveText("Goes with: a substantial increase · a substantial amount");
    expect(sent).toEqual([{ wordId: "up-substantial", game: "gap", answer: "substantial", practice: false }]);
    await next(page).click();

    // It comes back once as a second chance. Capitals, spaces and the full stop do not matter.
    await expect(page.locator(".learn-count")).toHaveText("Second chance 1 of 1");
    await page.locator(".learn-gap input").fill("  A  Substantial Increase. ");
    await page.locator(".learn-gap button").click();
    const right = page.locator(".learn-feedback.right");
    await expect(right).toContainText("Correct.");
    await expect(right).toContainText("Second chance: this answer is not saved");
    await expect(right).not.toContainText("The phrase is");
    await expect(right.locator("mark")).toHaveText("a substantial increase");
    expect(sent.at(-1)).toMatchObject({ game: "gap", practice: true });
  });

  test("say it from memory shows a partner with a gap; the C1 word or a whole partner is right", async ({ page }) => {
    const sent = await fakeLearn(page, { round: [P_SUBSTANTIAL, P_MITIGATE, P_CONTRIBUTE].map((item) => partnerWord(item, "recall")), items: PARTNER_ITEMS });
    await page.goto("/learn.html");
    await page.locator("#start-practice").click();
    const input = page.locator(".learn-gap input");
    const typeWord = async (text) => {
      await input.fill(text);
      await page.locator(".learn-gap button").click();
    };

    // One partner the gap did not use, with the C1 word hidden. The word alone is right.
    await expect(page.locator(".learn-name")).toHaveText("Say it from memory");
    await expect(page.locator(".learn-prompt")).toContainText("Which C1 word means “large in size, amount or importance”? It can replace “big”.");
    await expect(page.locator(".learn-slip-label")).toHaveText("It goes with");
    await expect(page.locator(".learn-slip .learn-sentence")).toHaveText("a ___ amount");
    await expect(input).toHaveAttribute("placeholder", "11 letters, or the phrase");
    await expect(input).toHaveAttribute("aria-label", "The C1 word. It has 11 letters. You can also type the whole phrase.");
    await typeWord("Substantial");
    await expect(page.locator(".learn-feedback.right")).toContainText("Correct.");
    await expect(page.locator(".learn-feedback.right .learn-goes")).toHaveText("Goes with: a substantial increase · a substantial amount");
    await next(page).click();

    // A whole partner is right too (any of them, with an end mark).
    await expect(page.locator(".learn-slip .learn-sentence")).toHaveText("___ the impact");
    await typeWord("Mitigate the risk.");
    await expect(page.locator(".learn-feedback.right")).toContainText("Correct.");
    await next(page).click();

    // A C1 word of two words: the gap hides both. A wrong answer says so and comes back once.
    await expect(page.locator(".learn-slip .learn-sentence")).toHaveText("___ the problem");
    await expect(input).toHaveAttribute("placeholder", "2 words: 10 + 2 letters, or the phrase");
    await typeWord("increase");
    await expect(page.locator(".learn-feedback.wrong")).toContainText("Not this time.");
    await expect(page.locator(".learn-feedback.wrong .learn-goes")).toContainText("contribute to weight gain");
    await next(page).click();
    await expect(page.locator(".learn-count")).toHaveText("Second chance 1 of 1");
    await typeWord("contribute to");
    await expect(page.locator(".learn-feedback.right")).toContainText("Second chance: this answer is not saved");
    expect(sent.map((s) => [s.game, s.answer, s.practice])).toEqual([
      ["recall", "Substantial", false],
      ["recall", "Mitigate the risk.", false],
      ["recall", "increase", false],
      ["recall", "contribute to", true],
    ]);
  });

  test("pick and match are as before: no partner is an option, and their answer screens show the partners", async ({ page }) => {
    const round = PARTNER_ITEMS.map((item) => view(item));
    await fakeLearn(page, { round, items: PARTNER_ITEMS });
    await page.goto("/learn.html");
    await playOne(page, "Pick the stronger word");
    for (let i = 0; i < round.length; i++) {
      await expect(page.locator(".learn-option")).toHaveCount(3); // the C1 word and its 2 wrong words, as before
      expect((await page.locator(".learn-option").allTextContents()).join(" ")).not.toMatch(/increase|amount|risk|impact|weight gain|problem/);
      const weakWord = (await c1InPrompt(page)).toLowerCase();
      const word = round.find((w) => w.weak.includes(weakWord));
      await page.locator(".learn-option", { hasText: new RegExp("^" + escapeRegex(word.c1) + "$") }).click();
      await expect(page.locator(".learn-feedback.right .learn-goes")).toHaveText("Goes with: " + word.partners.join(" · "));
      await next(page).click();
    }
    await page.getByRole("button", { name: "Back to Learn" }).click();

    await playOne(page, "Match pairs");
    for (const word of round) {
      await page.locator(".learn-col .learn-option", { hasText: new RegExp("^" + escapeRegex(word.c1) + "$") }).click();
      await page.locator(".learn-col .learn-option", { hasText: word.meaning }).click();
      await expect(page.locator(".learn-match-note .learn-goes")).toHaveText("Goes with: " + word.partners.join(" · "));
    }
    await expect(page.locator(".learn-col .learn-option.right")).toHaveCount(round.length * 2);
  });

  test("a word with no partners plays exactly as before: first letter, word only, no Goes with line", async ({ page }) => {
    const [, , detrimental, crucial] = ROUND;
    const sent = await fakeLearn(page, { round: [{ ...detrimental, exercise: "gap" }, { ...crucial, exercise: "recall" }], items: WITH_PARTNERS });
    await page.goto("/learn.html");
    await page.locator("#start-practice").click();
    await expect(page.locator(".learn-prompt")).toHaveText("Type the C1 word that fits. Clue: " + detrimental.meaning + ".");
    await expect(page.locator(".learn-gap input")).toHaveAttribute("placeholder", "Starts with “d”");
    await page.locator(".learn-gap input").fill("a detrimental effect"); // a phrase is not the word
    await page.locator(".learn-gap button").click();
    await expect(page.locator(".learn-feedback.wrong")).toContainText("Not this time.");
    await expect(page.locator(".learn-feedback.wrong")).not.toContainText("The phrase is");
    await expect(page.locator(".learn-goes")).toHaveCount(0);
    await next(page).click();
    await expect(page.locator(".learn-name")).toHaveText("Say it from memory"); // the second word; the wrong gap comes back at the end
    await expect(page.locator(".learn-slip")).toHaveCount(0);
    await expect(page.locator(".learn-gap input")).toHaveAttribute("placeholder", /^\d+ letters$/);
    await page.locator(".learn-gap input").fill("crucial");
    await page.locator(".learn-gap button").click();
    await expect(page.locator(".learn-feedback.right")).toContainText("Correct.");
    await expect(page.locator(".learn-goes")).toHaveCount(0);
    await next(page).click();
    await expect(page.locator(".learn-count")).toHaveText("Second chance 1 of 1");
    await page.locator(".learn-gap input").fill("detrimental");
    await page.locator(".learn-gap button").click();
    await expect(page.locator(".learn-feedback.right")).toContainText("Correct.");
    expect(sent.map((s) => [s.game, s.answer, s.practice])).toEqual([["gap", "a detrimental effect", false], ["recall", "crucial", false], ["gap", "detrimental", true]]);
  });

  test("long partners wrap: nothing scrolls sideways and no button is under the tab bar", async ({ page }) => {
    const long = { ...P_SUBSTANTIAL, partners: ["a substantial increase in profits", "a substantial amount of money and time"] };
    await fakeLearn(page, { round: [view(long)], items: [long] });
    await page.goto("/learn.html");
    await page.locator("#start-practice").click();
    await expect(page.locator(".learn-card .learn-goes")).toHaveText("Goes with: a substantial increase in profits · a substantial amount of money and time");
    expect(await noSidewaysScroll(page)).toBe(true);
    expect(await notCovered(next(page))).toBe(true);
    await next(page).click();
    await expect(page.locator(".learn-slip .learn-sentence")).toHaveText("The company reported ___.");
    await expect(page.locator(".learn-gap input")).toHaveAttribute("placeholder", "5 words");
    await page.locator(".learn-gap input").fill("not the phrase");
    await page.locator(".learn-gap button").click();
    await expect(page.locator(".learn-feedback.wrong .learn-goes")).toBeVisible();
    expect(await noSidewaysScroll(page)).toBe(true);
    expect(await notCovered(next(page))).toBe(true);
  });
});

// Review pictures of the partners (the meet card, the gap, its answer and "say it from memory"), saved
// in e2e-output/learn-partners/ in both looks at phone (375) and desktop (1280) width. No baseline:
// they are for looking at.
for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " partner pictures", () => {
    test.use({ colorScheme: scheme });
    for (const [label, size] of [["phone", { width: 375, height: 812 }], ["desktop", { width: 1280, height: 800 }]]) {
      test("the partners on " + label, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== "desktop", "one project is enough: the size is set here");
        await page.setViewportSize(size);
        const round = [view(P_SUBSTANTIAL), partnerWord(P_MITIGATE, "recall")];
        await fakeLearn(page, { round, items: PARTNER_ITEMS });
        const shot = async (name) => {
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({ path: "e2e-output/learn-partners/" + name + "-" + scheme + "-" + label + ".png", fullPage: true, animations: "disabled" });
        };
        const type = async (text) => {
          await page.locator(".learn-gap input").fill(text);
          await page.locator(".learn-gap button").click();
        };
        await page.goto("/learn.html");
        await page.locator("#start-practice").click();
        await expect(page.locator(".learn-goes")).toBeVisible();
        await shot("1-meet");
        await next(page).click();
        await expect(page.locator(".learn-slip .learn-sentence")).toHaveText("The company reported ___ in profits.");
        await shot("2-gap");
        await type("substantial");
        await expect(page.locator(".learn-feedback.wrong .learn-goes")).toBeVisible();
        await shot("3-gap-answer");
        await next(page).click(); // the second chance
        await type("a substantial increase");
        await next(page).click();
        await expect(page.locator(".learn-slip .learn-sentence")).toHaveText("___ the impact");
        await shot("4-recall");
      });
    }
  });
}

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

  test("a word I am still practising is underlined too, and the tip says 'you are learning'; learned says 'you learned'", async ({ page }) => {
    await fakeLearn(page, {
      learned: [
        { id: "up-substantial", weak: ["big"], c1: "substantial", meaning: "large in size, amount or importance", status: "learned" },
        { id: "up-crucial", weak: ["important"], c1: "crucial", meaning: "extremely important", status: "practising" },
        { id: "up-both", weak: ["good"], c1: "beneficial", meaning: "helpful", status: "learned" },
        { id: "up-both2", weak: ["good"], c1: "advantageous", meaning: "giving an advantage", status: "practising" },
      ],
    });
    await page.goto("/write.html");
    await page.locator("#essay").fill("The big plan is important and good for us. ");
    await expect(page.locator("#backdrop mark.up")).toHaveText(["big", "important", "good"]);
    const hover = async (index) => {
      const box = await page.locator("#backdrop mark.up").nth(index).boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    };
    await hover(0);
    await expect(page.locator(".upgrade-tip")).toHaveText("Stronger word you learned: substantial");
    await hover(1);
    await expect(page.locator(".upgrade-tip")).toHaveText("Stronger word you are learning: crucial");
    await hover(2); // one weak word, two stronger words: one line each
    await expect(page.locator(".upgrade-tip")).toHaveText("Stronger word you learned: beneficialStronger word you are learning: advantageous");
  });

  test("a word I have never practised is not underlined", async ({ page }) => {
    await fakeLearn(page, { learned: [] }); // the server sends only started words
    await page.goto("/write.html");
    await page.locator("#essay").fill("The big plan is important. ");
    await page.waitForTimeout(900);
    await expect(page.locator("#backdrop mark.up")).toHaveCount(0);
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
