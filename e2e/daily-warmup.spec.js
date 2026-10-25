// Browser tests for the daily warm-up on the Today page, at phone (360px) and desktop (1280px) width.
// The Today page comes from the real test server; the warm-up and its answers are faked in the browser,
// so the AI is never called and nothing is saved on the shared test server (the picking, the spacing and
// the checking are tested in test/daily-warmup*.test.js).
const fs = require("node:fs");
const path = require("node:path");
const { test, expect } = require("@playwright/test");
const pinnedTabBar = fs.readFileSync(path.join(__dirname, "screenshot.css"), "utf8");

const ARTICLES = { title: "Articles (a, an, the)", rule: "Use a or an for one thing the reader does not know yet. Use the when the reader knows which one. Use no word before plurals or things you can't count, when you talk in general.", find: "a mistake with a, an or the" };
const PREPOSITIONS = { title: "Fixed prepositions", rule: "Some words always take the same small word after them: depend on, interested in, good at, afraid of. Learn them as pairs.", find: "a mistake with a small word like in, on or at" };

// A warm-up shaped like the server's (daily-warmup-store.js view()): a rule-based sentence, a rote form
// shown for the first time (the wrong words marked, the right words given) and a "write a new sentence" item.
// Every item has its own pattern, title and rule; the warm-up itself has none. shown = the page already told the
// server it drew the card.
const WARMUP = {
  id: "w-1",
  day: "2026-10-23",
  state: "open",
  shown: false,
  total: 3,
  answered: 0,
  right: 0,
  items: [
    { n: 1, kind: "find", pattern: "missing_article", ...ARTICLES, answered: false, sentence: "She bought car yesterday." },
    {
      n: 2, kind: "find", pattern: "wrong_preposition", ...PREPOSITIONS, answered: false, showFix: true, sentence: "I depend of my family.", mark: { start: 2, end: 11 }, fix: "depend on",
    },
    {
      n: 3, kind: "own", pattern: "missing_article", ...ARTICLES, answered: false,
      prompt: "Write one sentence about something you own or bought, using a singular noun with a, an or the.",
    },
  ],
};

// The answered versions of the three items, as the server sends them.
const RIGHT_1 = {
  n: 1, kind: "find", pattern: "missing_article", ...ARTICLES, answered: true, sentence: "She bought car yesterday.",
  answer: "She bought a car yesterday.", correct: true, note: "", rightVersion: "She bought a car yesterday.", rightMarks: [{ start: 11, end: 16 }],
};
const WRONG_2 = {
  n: 2, kind: "find", pattern: "wrong_preposition", ...PREPOSITIONS, answered: true, showFix: true, sentence: "I depend of my family.",
  answer: "I depend from my family.", correct: false, note: "'depend from' is not the usual word partner.", rightVersion: "I depend on my family.", rightMarks: [{ start: 2, end: 11 }],
};
const RIGHT_3 = {
  n: 3, kind: "own", pattern: "missing_article", ...ARTICLES, answered: true, prompt: WARMUP.items[2].prompt,
  answer: "I bought a laptop last week.", correct: true, note: "'a laptop' uses the article well.",
};

// A sentence with two tagged mistakes (this item's, and another with saved right words): the right version has both
// fixes, and a third mistake with no saved fix gets the quiet line. As the server sends it.
const UNCOUNTABLE = { title: "Uncountable nouns (information, advice)", rule: "Words like information and advice never take a, an or -s. Use much, some or a lot of. To count them, say a piece of advice.", find: "a mistake with a word you can't count" };
const MULTI_SENTENCE = "He go to the shop and buy informations about prices.";
const MULTI = {
  id: "w-2",
  day: "2026-10-23",
  state: "open",
  shown: false,
  total: 1,
  answered: 0,
  right: 0,
  items: [
    {
      n: 1, kind: "find", pattern: "uncountable_noun", ...UNCOUNTABLE, answered: false, showFix: true, sentence: MULTI_SENTENCE,
      mark: { start: MULTI_SENTENCE.indexOf("informations"), end: MULTI_SENTENCE.indexOf("informations") + "informations".length }, fix: "information",
    },
  ],
};
const MULTI_DONE = {
  ...MULTI,
  state: "done",
  answered: 1,
  right: 1,
  items: [
    {
      n: 1, kind: "find", pattern: "uncountable_noun", ...UNCOUNTABLE, answered: true, showFix: true, sentence: MULTI_SENTENCE,
      answer: "He go to the shop and buy information about prices.", correct: true, note: "",
      rightVersion: "He goes to the shop and buy information about prices.", rightMarks: [{ start: 0, end: 7 }, { start: 28, end: 39 }], moreSlips: true,
    },
  ],
};

// The warm-up after some items are answered.
function after(...answered) {
  const items = WARMUP.items.map((item) => answered.find((a) => a.n === item.n) || item);
  const count = items.filter((item) => item.answered).length;
  return { ...WARMUP, items, answered: count, right: items.filter((item) => item.answered && item.correct).length, state: count === items.length ? "done" : "open" };
}

// The setup screen is skipped once a profile exists. The Today page is the real one, with `warmup` set
// (null = none), and the answers are faked: `answers` maps the item number to what the server sends back (the options of route.fulfill(), or a function of the request that returns them).
async function setUp(page, { warmup = WARMUP, answers = {}, skipped = null, change = () => {} } = {}) {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route(/\/api\/today(\?.*)?$/, async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: url.origin + "/api/today" });
    const json = { ...(await response.json()), warmup };
    change(json, url);
    await route.fulfill({ response, json });
  });
  const sent = { answers: [], skips: [], seen: [] };
  await page.route("**/api/today/warmup/seen", async (route) => {
    sent.seen.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/today/warmup/answer", async (route) => {
    const body = route.request().postDataJSON();
    sent.answers.push(body);
    const reply = answers[body.n];
    await route.fulfill(typeof reply === "function" ? reply(body) : reply);
  });
  await page.route("**/api/today/warmup/skip", async (route) => {
    sent.skips.push(route.request().postDataJSON());
    await route.fulfill({ json: { warmup: skipped || { ...WARMUP, state: "skipped" } } });
  });
  return sent;
}

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

const card = (page) => page.locator("#daily-warmup");

test("the card is the first thing after the journey card: a top row, then the first sentence with its own title, rule and grammar fix", async ({ page }) => {
  await setUp(page);
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  // After the journey card and before the skill and the task (and the writing box).
  const order = await page.evaluate(() => {
    const top = (selector) => document.querySelector(selector).getBoundingClientRect().top;
    return { ladder: document.querySelector("#ladder").getBoundingClientRect().bottom, warmup: top("#daily-warmup"), grid: top("#grid") };
  });
  expect(order.warmup).toBeGreaterThanOrEqual(order.ladder);
  expect(order.grid).toBeGreaterThan(order.warmup);
  // Right after the journey card, or after the day's to-do when there is one (todo.js puts it first).
  expect(await page.evaluate(() => document.querySelector("#todo").nextElementSibling.id)).toBe("daily-warmup");
  expect(await page.evaluate(() => document.querySelector("#ladder").nextElementSibling.id)).toBe("todo");

  // The top row only says what this is and has "Skip today": a warm-up can mix patterns, so no pattern is named there.
  await expect(card(page).locator(".dw-head .dw-label")).toHaveText("Warm-up · about 2 minutes");
  await expect(card(page).locator(".dw-head").getByRole("button", { name: "Skip today" })).toBeVisible();
  await expect(card(page).locator(".dw-head h2, .dw-head .dw-rule, .dw-head a")).toHaveCount(0);
  await expect(card(page).locator(":scope > h2, :scope > .dw-rule, :scope > a")).toHaveCount(0);
  // The sentence has its own title, rule and grammar fix.
  await expect(card(page).locator(".dw-item .dw-title")).toHaveText("Articles (a, an, the)");
  await expect(card(page).locator(".dw-item .dw-rule")).toHaveText(ARTICLES.rule);
  await expect(card(page).locator(".dw-item").getByRole("link", { name: /Learn this rule/ })).toHaveAttribute("href", "fix.html?pattern=missing_article");
  await expect(card(page).locator(".dw-step")).toHaveText("Sentence 1 of 3");
  // What to look for, in plain words: the kind of mistake, never where it is.
  await expect(card(page).locator(".dw-lead")).toHaveText("This sentence has a mistake with a, an or the. Find it.");
  await expect(card(page).locator(".dw-sentence")).toHaveText("She bought car yesterday.");
  // The slip is named (the title) but not located: nothing in the sentence is marked.
  await expect(card(page).locator(".dw-sentence mark")).toHaveCount(0);
  await expect(card(page).locator(".dw-fixline")).toHaveCount(0);
  await expect(card(page).getByLabel("Write the sentence again, fixed")).toHaveValue("");
  await expect(card(page).locator("#dw-answer")).toHaveAttribute("rows", "2");
  // The task below is still there.
  await expect(page.locator("#skill-title")).not.toBeEmpty();
  await expectNoSideScroll(page);
});

test("no warm-up, no card: the page is as before", async ({ page }) => {
  await setUp(page, { warmup: null });
  await page.goto("/");
  await expect(page.locator("#skill-title")).not.toBeEmpty();
  await expect(card(page)).toBeHidden();
  await expect(card(page)).toBeEmpty();
});

test("a problem with the warm-up script never stops the rest of Today from drawing", async ({ page }) => {
  await setUp(page);
  await page.route("**/daily-warmup.js", (route) => route.abort());
  await page.goto("/");
  await expect(page.locator("#skill-title")).not.toBeEmpty();
  await expect(page.locator("#draft")).toBeVisible();
  await expect(card(page)).toBeHidden();
});

test("a practice task never shows the card", async ({ page }) => {
  await setUp(page, {
    change: (json, url) => {
      json.ladder[0].skills[0].passed = true;
      if (url.searchParams.get("skill")) json.kind = "practice";
    },
  });
  await page.goto("/index.html?skill=c1-noun-phrase");
  await expect(page.locator("#kicker")).toHaveText("Practice: a skill you have passed");
  await expect(card(page)).toBeHidden();
});

test("the card also shows when there is nothing more to do today", async ({ page }) => {
  await setUp(page, { change: (json) => { json.kind = "done"; } });
  await page.goto("/");
  await expect(page.locator("#rest")).toBeVisible();
  await expect(card(page)).toBeVisible();
  await expect(card(page).locator(".dw-title")).toHaveText("Articles (a, an, the)");
  // Right after the journey card, or after the day's to-do when there is one (todo.js puts it first).
  expect(await page.evaluate(() => document.querySelector("#todo").nextElementSibling.id)).toBe("daily-warmup");
  expect(await page.evaluate(() => document.querySelector("#ladder").nextElementSibling.id)).toBe("todo");
});

test("an empty answer is not sent", async ({ page }) => {
  const sent = await setUp(page);
  await page.goto("/");
  await card(page).getByRole("button", { name: "Check" }).click();
  await expect(card(page).locator(".dw-status")).toHaveText("Type your sentence first.");
  expect(sent.answers).toHaveLength(0);
});

test("a right answer: Right, then the right version, then the next sentence", async ({ page }) => {
  const sent = await setUp(page, { answers: { 1: { json: { item: RIGHT_1, warmup: after(RIGHT_1) } } } });
  await page.goto("/");
  await card(page).getByLabel("Write the sentence again, fixed").fill("She bought a car yesterday.");
  await card(page).getByRole("button", { name: "Check" }).click();

  await expect(card(page).locator(".dw-verdict")).toHaveText("Right! You fixed an old mistake of yours.");
  await expect(card(page).locator(".dw-verdict")).toHaveClass(/ok/);
  await expect(card(page).locator(".dw-right-label")).toHaveText("Your sentence, fixed"); // the answer IS the right version
  await expect(card(page).locator(".dw-right")).toHaveText("She bought a car yesterday.");
  await expect(card(page).locator(".dw-right mark")).toHaveText("a car");
  expect(sent.answers).toEqual([{ id: "w-1", n: 1, answer: "She bought a car yesterday." }]);
  // A screen reader hears the result (a line of its own that is not drawn again), and the keyboard goes
  // to the button that continues; that button leads to the next sentence with the keyboard in its box.
  await expect(card(page).locator("p.sr-only")).toHaveText("Right! You fixed an old mistake of yours.");
  await expect(card(page).getByRole("button", { name: "Next sentence" })).toBeFocused();
  await card(page).getByRole("button", { name: "Next sentence" }).click();
  await expect(card(page).locator(".dw-step")).toHaveText("Sentence 2 of 3");
  await expect(card(page).locator(".dw-lead")).toHaveText("This sentence has a mistake with a small word like in, on or at. It is marked below.");
  // The next sentence is about another pattern: its own title, rule and grammar fix come with it.
  await expect(card(page).locator(".dw-title")).toHaveText("Fixed prepositions");
  await expect(card(page).locator(".dw-rule")).toHaveText(PREPOSITIONS.rule);
  await expect(card(page).getByRole("link", { name: /Learn this rule/ })).toHaveAttribute("href", "fix.html?pattern=wrong_preposition");
  await expect(card(page).locator("#dw-answer")).toBeFocused();
  await expect(card(page).locator("p.sr-only")).toHaveText("");
  await expectNoSideScroll(page);
});

test("a rote form shows the wrong and the right words the first time; a wrong answer says not yet and shows the right version", async ({ page }) => {
  await setUp(page, {
    warmup: after(RIGHT_1),
    answers: { 2: { json: { item: WRONG_2, warmup: after(RIGHT_1, WRONG_2) } } },
  });
  await page.goto("/");
  // Reloaded half way: the first sentence not answered yet comes up, and the card says which one it is.
  await expect(card(page).locator(".dw-step")).toHaveText("Sentence 2 of 3");
  // It names its own kind of slip, its rule and the grammar fix for that rule.
  await expect(card(page).locator(".dw-title")).toHaveText("Fixed prepositions");
  await expect(card(page).locator(".dw-rule")).toContainText("depend on, interested in");
  await expect(card(page).getByRole("link", { name: /Learn this rule/ })).toHaveAttribute("href", "fix.html?pattern=wrong_preposition");
  await expect(card(page).locator(".dw-sentence mark.dw-wrong")).toHaveText("depend of");
  await expect(card(page).locator(".dw-fixline")).toHaveText("The right words: depend on");

  await card(page).getByLabel("Write the sentence again, fixed").fill("I depend from my family.");
  await card(page).getByRole("button", { name: "Check" }).click();
  await expect(card(page).locator(".dw-verdict")).toHaveText("Not yet. 'depend from' is not the usual word partner. Trying first helps you remember the right words. This sentence comes back tomorrow.");
  await expect(card(page).locator(".dw-verdict")).toHaveClass(/warn/);
  await expect(card(page).locator(".dw-yours")).toHaveText("You wrote: I depend from my family.");
  await expect(card(page).locator(".dw-right mark")).toHaveText("depend on");
  await expect(card(page).locator(".dw-more")).toHaveCount(0); // nothing else is left in this sentence
  // The sentence keeps its own title and rule next to the result.
  await expect(card(page).locator(".dw-title")).toHaveText("Fixed prepositions");
  await expect(card(page).getByRole("button", { name: "Next sentence" })).toBeVisible();
});

test("a sentence with two tagged mistakes: the right version has both fixes, and a quiet line says another slip is not fixed here", async ({ page }) => {
  const sent = await setUp(page, { warmup: MULTI, answers: { 1: { json: { item: MULTI_DONE.items[0], warmup: MULTI_DONE } } } });
  await page.goto("/");
  await expect(card(page).locator(".dw-sentence mark.dw-wrong")).toHaveText("informations");
  await expect(card(page).locator(".dw-fixline")).toHaveText("The right words: information");
  // Only this item's mistake is fixed: that is accepted, and the right version shows the other fix too.
  await card(page).getByLabel("Write the sentence again, fixed").fill("He go to the shop and buy information about prices.");
  await card(page).getByRole("button", { name: "Check" }).click();
  await expect(card(page).locator(".dw-verdict")).toHaveText("Right! You fixed an old mistake of yours.");
  await expect(card(page).locator(".dw-right")).toHaveText("He goes to the shop and buy information about prices.");
  await expect(card(page).locator(".dw-right mark")).toHaveText(["He goes", "information"]);
  await expect(card(page).locator(".dw-more")).toHaveText("This sentence has other mistakes too. You can fix them as well.");
  expect(sent.answers).toEqual([{ id: "w-2", n: 1, answer: "He go to the shop and buy information about prices." }]);
  await expectNoSideScroll(page);
});

test("the page tells the server it drew the card, once per warm-up, and only then", async ({ page }) => {
  const sent = await setUp(page);
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  await expect.poll(() => sent.seen).toEqual([{ id: "w-1" }]);
  // Typing in the card sends nothing more.
  await card(page).getByLabel("Write the sentence again, fixed").fill("x");
  await page.waitForTimeout(200);
  expect(sent.seen).toHaveLength(1);
});

test("no call when the warm-up was already marked as shown, when there is no warm-up, or on a practice task", async ({ page }) => {
  let sent = await setUp(page, { warmup: { ...WARMUP, shown: true } });
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  await page.waitForTimeout(300);
  expect(sent.seen).toHaveLength(0);

  await page.unrouteAll({ behavior: "ignoreErrors" });
  sent = await setUp(page, { warmup: null });
  await page.goto("/");
  await expect(page.locator("#skill-title")).not.toBeEmpty();
  await page.waitForTimeout(300);
  expect(sent.seen).toHaveLength(0);

  await page.unrouteAll({ behavior: "ignoreErrors" });
  sent = await setUp(page, {
    change: (json, url) => {
      json.ladder[0].skills[0].passed = true;
      if (url.searchParams.get("skill")) json.kind = "practice";
    },
  });
  await page.goto("/index.html?skill=c1-noun-phrase");
  await expect(page.locator("#kicker")).toHaveText("Practice: a skill you have passed");
  await page.waitForTimeout(300);
  expect(sent.seen).toHaveLength(0);
});

test("the last sentence ends with Finish, and the card folds to one line with the right count", async ({ page }) => {
  const done = after(RIGHT_1, WRONG_2, RIGHT_3);
  await setUp(page, {
    warmup: after(RIGHT_1, WRONG_2),
    answers: { 3: { json: { item: RIGHT_3, warmup: done } } },
  });
  await page.goto("/");
  await expect(card(page).locator(".dw-step")).toHaveText("Sentence 3 of 3");
  await expect(card(page).locator(".dw-lead")).toHaveText("Write a new sentence of your own that follows this rule.");
  await expect(card(page).locator(".dw-prompt")).toHaveText(WARMUP.items[2].prompt);
  await expect(card(page).getByLabel("Your sentence")).toBeVisible();
  await card(page).getByLabel("Your sentence").fill("I bought a laptop last week.");
  await card(page).getByRole("button", { name: "Check" }).click();
  await expect(card(page).locator(".dw-verdict")).toHaveText("Right! 'a laptop' uses the article well.");
  await expect(card(page).locator(".dw-right")).toHaveCount(0); // an own sentence has no right version
  await expect(card(page).getByRole("button", { name: "Skip today" })).toBeHidden(); // all are done
  await card(page).getByRole("button", { name: "Finish" }).click();
  await expect(card(page).locator(".dw-folded")).toHaveText("Warm-up done: 2 of 3 right");
  await expect(card(page).locator(".dw-folded")).toBeFocused(); // the keyboard does not get lost with the button
  await expect(card(page).locator(".dw-title")).toHaveCount(0);
  const height = (await card(page).boundingBox()).height;
  expect(height).toBeLessThan(80); // one line
  await expectNoSideScroll(page);
});

test("a new sentence that does not use the rule can be tried again", async ({ page }) => {
  await setUp(page, {
    warmup: after(RIGHT_1, WRONG_2),
    answers: { 3: { json: { avoided: true, note: "That sentence does not use the pattern. Try again with it. The sentence needs a noun with a, an or the.", item: WARMUP.items[2] } } },
  });
  await page.goto("/");
  await card(page).getByLabel("Your sentence").fill("I like to walk every morning.");
  await card(page).getByRole("button", { name: "Check" }).click();
  await expect(card(page).locator(".dw-status")).toContainText("does not use the pattern");
  await expect(card(page).getByLabel("Your sentence")).toHaveValue("I like to walk every morning."); // kept
  await expect(card(page).getByRole("button", { name: "Check" })).toBeEnabled();
});

test("a check that could not be done keeps my answer and can be sent again", async ({ page }) => {
  let tries = 0;
  await setUp(page, {
    answers: {
      1: () => {
        tries++;
        return tries === 1
          ? { status: 502, json: { error: "That could not be checked just now. Your answer is still here, so press Check again in a moment." } }
          : { json: { item: RIGHT_1, warmup: after(RIGHT_1) } };
      },
    },
  });
  await page.goto("/");
  await card(page).getByLabel("Write the sentence again, fixed").fill("She bought a car yesterday.");
  await card(page).getByRole("button", { name: "Check" }).click();
  await expect(card(page).locator(".dw-status")).toContainText("could not be checked just now");
  await expect(card(page).getByLabel("Write the sentence again, fixed")).toHaveValue("She bought a car yesterday.");
  await expect(card(page).getByRole("button", { name: "Check" })).toBeEnabled();
  await card(page).getByRole("button", { name: "Check" }).click();
  await expect(card(page).locator(".dw-verdict")).toHaveText("Right! You fixed an old mistake of yours.");
});

test("Skip today folds the card to one line", async ({ page }) => {
  const sent = await setUp(page);
  await page.goto("/");
  await card(page).getByRole("button", { name: "Skip today" }).click();
  await expect(card(page).locator(".dw-folded")).toHaveText("Warm-up skipped for today. It comes back tomorrow.");
  expect(sent.skips).toEqual([{ id: "w-1" }]);
  await expect(card(page).locator(".dw-folded")).toBeFocused();
  await expect(card(page).getByRole("button", { name: "Check" })).toHaveCount(0);
  expect((await card(page).boundingBox()).height).toBeLessThan(80);
});

test("a warm-up that was done before Today loads is not drawn (the day's to-do keeps its result)", async ({ page }) => {
  await setUp(page, { warmup: after(RIGHT_1, WRONG_2, RIGHT_3) });
  await page.goto("/");
  await expect(page.locator("#draft")).toBeVisible();
  await expect(card(page)).toBeHidden();
  await expect(card(page).locator(".dw-folded")).toHaveCount(0);
});

test("a warm-up that was skipped before Today loads is not drawn", async ({ page }) => {
  await setUp(page, { warmup: { ...WARMUP, state: "skipped" } });
  await page.goto("/");
  await expect(page.locator("#draft")).toBeVisible();
  await expect(card(page)).toBeHidden();
});

test("the card is keyboard friendly: the textarea has a label, and Skip today is reachable", async ({ page }) => {
  await setUp(page);
  await page.goto("/");
  await card(page).getByLabel("Write the sentence again, fixed").focus();
  await expect(card(page).locator("#dw-answer")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(card(page).getByRole("link", { name: /Learn this rule/ })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(card(page).getByRole("button", { name: "Skip today" })).toBeFocused();
});

// Screenshot tests of the new card only (DESIGN.md quality bar). The first run saves the pictures; later runs compare.
async function snap(page, testInfo, name) {
  await page.evaluate(() => document.fonts.ready);
  // The picture in e2e-output gets the same style as the compared one (the phone tab bar pinned to the page).
  await card(page).screenshot({ path: "e2e-output/" + name + "-" + testInfo.project.name + ".png", animations: "disabled", style: pinnedTabBar });
  await expect(card(page)).toHaveScreenshot(name + ".png");
}

for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " screenshots of the warm-up card", () => {
    test.use({ colorScheme: scheme });

    test("a sentence to fix, with a rote form shown the first time", async ({ page }, testInfo) => {
      await setUp(page, { warmup: after(RIGHT_1) });
      await page.goto("/");
      await expect(card(page).locator(".dw-fixline")).toBeVisible();
      await card(page).getByLabel("Write the sentence again, fixed").fill("I depend on my family.");
      await page.evaluate(() => document.activeElement.blur()); // no focus ring or caret in the picture
      await snap(page, testInfo, "daily-warmup-open-" + scheme);
    });

    test("a wrong answer with the right version", async ({ page }, testInfo) => {
      await setUp(page, { warmup: after(RIGHT_1), answers: { 2: { json: { item: WRONG_2, warmup: after(RIGHT_1, WRONG_2) } } } });
      await page.goto("/");
      await card(page).getByLabel("Write the sentence again, fixed").fill("I depend from my family.");
      await card(page).getByRole("button", { name: "Check" }).click();
      await expect(card(page).locator(".dw-verdict")).toBeVisible();
      await page.evaluate(() => document.activeElement.blur());
      await snap(page, testInfo, "daily-warmup-result-" + scheme);
    });

    test("a right version with two fixes and another slip left", async ({ page }, testInfo) => {
      await setUp(page, { warmup: MULTI, answers: { 1: { json: { item: MULTI_DONE.items[0], warmup: MULTI_DONE } } } });
      await page.goto("/");
      await card(page).getByLabel("Write the sentence again, fixed").fill("He go to the shop and buy information about prices.");
      await card(page).getByRole("button", { name: "Check" }).click();
      await expect(card(page).locator(".dw-more")).toBeVisible();
      await page.evaluate(() => document.activeElement.blur());
      await snap(page, testInfo, "daily-warmup-multi-" + scheme);
    });

    test("write a new sentence of your own", async ({ page }, testInfo) => {
      await setUp(page, { warmup: after(RIGHT_1, WRONG_2) });
      await page.goto("/");
      await expect(card(page).locator(".dw-prompt")).toBeVisible();
      await page.evaluate(() => document.activeElement.blur());
      await snap(page, testInfo, "daily-warmup-own-" + scheme);
    });

    test("folded to one line", async ({ page }, testInfo) => {
      // The folded line only shows right after Finish (a warm-up done before the page loads is not drawn).
      await setUp(page, { warmup: after(RIGHT_1, WRONG_2), answers: { 3: { json: { item: RIGHT_3, warmup: after(RIGHT_1, WRONG_2, RIGHT_3) } } } });
      await page.goto("/");
      await card(page).getByLabel("Your sentence").fill("I bought a laptop last week.");
      await card(page).getByRole("button", { name: "Check" }).click();
      await card(page).getByRole("button", { name: "Finish" }).click();
      await expect(card(page).locator(".dw-folded")).toBeVisible();
      await page.evaluate(() => document.activeElement.blur());
      await snap(page, testInfo, "daily-warmup-folded-" + scheme);
    });
  });
}
