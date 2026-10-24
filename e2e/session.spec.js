// Browser tests for the coached session on Today (SESSION-PLAN.md, slice 3a), at phone (360px) and desktop
// (1280px) width. The Today page comes from the real test server; the to-do is faked in the browser with fixed
// lists shaped like the server's (todo-store.js todoFor()), the same way e2e/todo.spec.js does, so nothing depends
// on what other tests did to the shared server. The rules (coreDone, the order of the lines) are tested in
// test/todo*.test.js. The session is off by default: every test here that wants it turns the switch on first.
const fs = require("node:fs");
const path = require("node:path");
const { test, expect } = require("@playwright/test");

const OUT = path.join(__dirname, "..", "e2e-output", "session");

const line = (fields) => ({ extra: false, state: "todo", result: "", next: false, ...fields });

const WARM = line({ key: "warmup", kind: "warmup", count: 3, title: "Fix 3 of your old mistakes", why: "They come back today: articles (a, an, the).", minutes: 2, link: { scroll: "daily-warmup" }, next: true });
const TASK = line({ key: "task", kind: "task", skillId: "c1-noun-phrase", skillTitle: "Turn an action into one idea", title: "Today's skill: Turn an action into one idea", why: "Skill 1 of 21. One pass opens the next skill.", minutes: 5, link: { scroll: "write-step" } });
const WORD = line({ key: "word", kind: "word", phrase: "mitigate the risk", title: "Use “mitigate the risk” in your writing", why: "You are learning it in Learn. Use it right on 2 days and it is yours.", minutes: 0, link: { scroll: "write-step" } });
const LEARN = line({ key: "learn", kind: "learn", title: "Learn 5 words", why: "2 words need their second day: substantial, detrimental.", minutes: 5, link: { href: "learn.html" }, extra: true });
const PRACTICE = line({ key: "practice", kind: "practice", move: "so_what", skillId: "c1-noun-phrase", forWhat: "task", title: "Practise: Say what your example proves", why: "This point stopped 10 of your 14 tries on today's skill.", minutes: 5, link: { href: "practice.html" } });

const MORNING = {
  day: "2026-10-24",
  level: "C1",
  items: [WARM, TASK, WORD, LEARN],
  next: "warmup",
  done: 0,
  total: 4,
  minutesLeft: 12,
  allDone: false,
  coreDone: false,
  coach: "Start with 3 of your old mistakes, then today's skill.",
  moved: [],
  more: [],
};

const WARM_DONE = { ...WARM, state: "done", result: "Done: 3 of 3 right", next: false };
// The warm-up is done, today's skill is next.
const HALF = { ...MORNING, items: [WARM_DONE, { ...TASK, next: true }, WORD, LEARN], next: "task", done: 1, minutesLeft: 10, coach: "Now today's skill, and try “mitigate the risk” in it." };
// The skill is passed and the word used right: the core lines are done, Learn still waits.
const CORE_DONE = {
  ...MORNING,
  items: [WARM_DONE, { ...TASK, state: "done", result: "Done: passed", next: false }, { ...WORD, state: "done", result: "Done: used right" }, LEARN],
  next: "learn",
  done: 3,
  minutesLeft: 5,
  coreDone: true,
  coach: "Today's main work is done. If you have time, learn 5 words.",
  moved: [
    "You passed “Turn an action into one idea”. One more pass on another day makes it secure.",
    "Warm-up: 3 of 3 mistakes fixed.",
    "“mitigate the risk”: used right today. One more day and it is yours.",
  ],
  passedToday: ["c1-noun-phrase"],
  tomorrow: "Tomorrow: a quick review of “Turn an action into one idea” on a new topic, then “Link ideas with a noun”.",
  thenNow: {
    then: { label: "21 Oct", sentence: "This shows that technology has improved his life." },
    now: { sentence: "This shows that the calls give him a sense of belonging." },
    changed: [{ start: 16, end: 55 }],
    sameTopic: true,
  },
  more: [
    { key: "more-task", kind: "task", title: "Next skill: Link ideas with a noun", why: "It opened when you passed “Turn an action into one idea”.", minutes: 8, link: { scroll: "write-step" } },
    { key: "more-write", kind: "write", title: "Free write a paragraph", why: "Last time: 8 days ago. Free writing shows what you really know.", minutes: 15, link: { href: "write.html" } },
  ],
};
// Everything done, the extra too (the old card's "All done").
const ALL_DONE = { ...CORE_DONE, items: [...CORE_DONE.items.slice(0, 3), { ...LEARN, state: "done", result: "Done: 5 words" }], next: null, done: 4, allDone: true, coach: "" };

const WARMUP = {
  id: "w-session",
  day: "2026-10-24",
  state: "open",
  shown: true,
  total: 1,
  answered: 0,
  right: 0,
  items: [{ n: 1, kind: "find", pattern: "missing_article", title: "Articles (a, an, the)", rule: "Use a or an for one thing the reader does not know yet.", find: "a mistake with a, an or the", answered: false, sentence: "She bought car yesterday." }],
};

// The Today page is the real one with `todo` (and `warmup`) set. GET /api/todo answers with sent.next (a test sets
// it right before a refresh) or the list the test started with.
// on: true or false saves the Coached session switch that way; null saves nothing (the default, which is on).
async function setUp(page, { todo = MORNING, warmup = WARMUP, on = true } = {}) {
  const sent = { opened: [], gets: 0 };
  if (on !== null) await page.addInitScript((value) => localStorage.setItem("bw-session", value), on ? "on" : "off");
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route(/\/api\/today(\?.*)?$/, async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: url.origin + "/api/today" + url.search });
    const json = await response.json();
    sent.skill = json.skill; // the real skill of the page: a check answer is made from its checklist
    await route.fulfill({ response, json: { ...json, todo: "next" in sent ? sent.next : todo, warmup } });
  });
  await page.route("**/api/today/warmup/seen", (route) => route.fulfill({ json: { ok: true } }));
  await page.route("**/api/todo", async (route) => {
    sent.gets++;
    await route.fulfill({ json: "next" in sent ? sent.next : todo });
  });
  await page.route("**/api/todo/opened", async (route) => {
    sent.opened.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true } });
  });
  return sent;
}

// A line ticked on the page: the same event the warm-up and the check send.
async function tick(page, sent, list) {
  sent.next = list;
  await page.evaluate(() => document.dispatchEvent(new CustomEvent("todo:refresh")));
}

const body = (page) => page.locator("body");
async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}
const focusedId = (page) => page.evaluate(() => document.activeElement && document.activeElement.id);

test("the session is on when nothing is saved: it is the default", async ({ page }) => {
  await setUp(page, { on: null });
  await page.goto("/");
  await expect(body(page)).toHaveClass(/session-on/);
  await expect(page.locator("#session")).toBeVisible();
});

test("the session can be turned off: Today is the whole page", async ({ page }) => {
  await setUp(page, { on: false });
  await page.goto("/");
  await expect(page.locator("#todo")).toBeVisible();
  await expect(page.locator("#grid")).toBeVisible();
  await expect(page.locator("#session")).toBeHidden();
  await expect(page.locator("#session-bar")).toBeHidden();
  await expect(page.locator("#session-done")).toBeHidden();
  await expect(page.locator("#session-act")).toBeHidden();
  await expect(body(page)).not.toHaveClass(/session-on/);
  await expect(page.locator(".site-header")).toBeVisible();
});

test("?page=1 shows the whole page for one visit, even with the switch on", async ({ page }) => {
  await setUp(page);
  await page.goto("/?page=1");
  await expect(page.locator("#todo")).toBeVisible();
  await expect(body(page)).not.toHaveClass(/session-on/);
  await page.goto("/");
  await expect(body(page)).toHaveClass(/session-on/);
});

test("no list: no session", async ({ page }) => {
  await setUp(page, { todo: null });
  await page.goto("/");
  await expect(page.locator("#grid")).toBeVisible();
  await expect(body(page)).not.toHaveClass(/session-on/);
});

test("a list with only extras: no session, the long page's card shows", async ({ page }) => {
  await setUp(page, { todo: { ...MORNING, items: [LEARN], next: "learn", total: 1 } });
  await page.goto("/");
  await expect(page.locator("#todo")).toBeVisible();
  await expect(body(page)).not.toHaveClass(/session-on/);
});

test("a practice task from the ladder has no session, whatever the switch says", async ({ page }) => {
  await setUp(page);
  await page.goto("/?skill=c1-noun-phrase");
  await expect(body(page)).not.toHaveClass(/session-on/);
  await expect(page.locator("#session")).toBeHidden();
});

for (const scheme of ["light", "dark"]) {
  test(`start: the coach's line, the steps, one Start button, the journey (${scheme})`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: scheme });
    await setUp(page);
    await page.goto("/");
    await expect(body(page)).toHaveClass(/session-on s-start/);
    await expect(page.locator("#session-title")).toHaveText("Your session today");
    await expect(page.locator("#session-coach")).toHaveText(MORNING.coach);
    const stops = page.locator("#session-stops .session-stop");
    await expect(stops).toHaveCount(3); // the extra is not a step
    await expect(stops.nth(0)).toHaveClass(/k-warmup/);
    await expect(stops.nth(0)).toHaveClass(/is-next/);
    await expect(stops.nth(0).locator(".stop-name")).toHaveText("Fix 3 of your old mistakes");
    await expect(stops.nth(0).locator(".stop-min")).toHaveText("2 min");
    await expect(stops.nth(1).locator(".stop-name")).toHaveText("Today's skill: Turn an action into one idea");
    await expect(stops.nth(2).locator(".stop-name .todo-q")).toHaveText("“mitigate the risk”");
    await expect(stops.nth(2).locator(".stop-min")).toHaveText("In your task");
    await expect(page.locator("#session-start")).toHaveText("Start · about 7 min");
    // The journey card stays; the writing and the warm-up wait for their step; the long to-do card is not drawn.
    await expect(page.locator("#ladder")).toBeVisible();
    await expect(page.locator("#grid")).toBeHidden();
    await expect(page.locator("#daily-warmup")).toBeHidden();
    await expect(page.locator("#todo")).toBeHidden();
    await expect(page.locator("#session-bar")).toBeHidden();
    // The extras: a quiet line of links, and the ways to the whole list and the whole page.
    await expect(page.locator(".session-extras")).toContainText("If you have time after: Learn 5 words");
    await expect(page.locator(".session-extras a")).toHaveAttribute("href", "learn.html");
    await expect(page.getByRole("button", { name: "See the whole list" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Show the whole page" })).toHaveAttribute("href", "index.html?page=1");
    // The menu stays on this screen.
    await expect(page.locator(".site-header")).toBeVisible();
    await expectNoSideScroll(page);
    fs.mkdirSync(OUT, { recursive: true });
    await expect(page.locator("#session")).toHaveScreenshot(`session-start-${scheme}.png`, { animations: "disabled" });
    await page.screenshot({ path: path.join(OUT, `start-${testInfo.project.name}-${scheme}.png`) });
  });
}

for (const scheme of ["light", "dark"]) {
  test(`Start opens the warm-up alone, with the slim bar and no menu (${scheme})`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: scheme });
    await setUp(page);
    await page.goto("/");
    await page.locator("#session-start").click();
    await expect(body(page)).toHaveClass(/s-warmup/);
    await expect(page.locator("#daily-warmup")).toBeVisible();
    await expect(page.locator("#grid")).toBeHidden();
    await expect(page.locator("#ladder")).toBeHidden();
    await expect(page.locator("#session")).toBeHidden();
    await expect(page.locator(".site-header")).toBeHidden(); // no sidebar, no tab bar
    await expect(page.locator("#session-bar")).toBeVisible();
    await expect(page.locator("#session-route li")).toHaveCount(3); // warm-up, skill, word
    await expect(page.locator("#session-route li").nth(0)).toHaveClass(/now/);
    await expect(page.locator("#session-route li").nth(1)).toHaveClass(/later/);
    await expect(page.locator("#session-note")).toHaveText("Step 1 of 2 · Fix 3 of your old mistakes");
    await expect(page.locator("#session-act")).toBeHidden(); // the step is not done yet
    await expect.poll(() => focusedId(page)).toBe("daily-warmup");
    await expectNoSideScroll(page);
    fs.mkdirSync(OUT, { recursive: true });
    await expect(page.locator("#session-bar")).toHaveScreenshot(`session-bar-warmup-${scheme}.png`, { animations: "disabled" });
    await page.screenshot({ path: path.join(OUT, `warmup-${testInfo.project.name}-${scheme}.png`) });
  });
}

test("a tick never moves the screen: the button appears and I press it to go to the task", async ({ page }, testInfo) => {
  const sent = await setUp(page);
  await page.goto("/");
  await page.locator("#session-start").click();
  await tick(page, sent, HALF);
  // The warm-up line is done: still on the warm-up screen, with the one button that says what comes next.
  await expect(page.locator("#session-act")).toBeVisible();
  await expect(page.locator("#session-act-btn")).toHaveText("Next: today's skill");
  await expect(body(page)).toHaveClass(/s-warmup/);
  fs.mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, `act-${testInfo.project.name}.png`) });
  await expect(page.locator("#session-route li").nth(0)).toHaveClass(/done/);
  await page.locator("#session-act-btn").click();
  await expect(body(page)).toHaveClass(/s-task/);
  await expect(page.locator("#grid")).toBeVisible();
  await expect(page.locator("#daily-warmup")).toBeHidden();
  await expect(page.locator("#ladder")).toBeHidden();
  await expect(page.locator("#session-route li").nth(1)).toHaveClass(/now/);
  await expect(page.locator("#session-note")).toHaveText("Step 2 of 2 · Today's skill: Turn an action into one idea");
  await expect.poll(() => focusedId(page)).toBe("skill-title");
  // The task step opens on the skill screen: the skill card alone, and the button that leads to my writing.
  await expect(body(page)).toHaveClass(/t-learn/);
  await expect(page.locator("#skill")).toBeVisible();
  await expect(page.locator("#draft")).toBeHidden();
  await expect(page.locator("#session-act-btn")).toHaveText("I'm ready to write");
  await expectNoSideScroll(page);
});

for (const scheme of ["light", "dark"]) {
  test(`the day's core lines are done: Finish today leads to Day done, with what moved (${scheme})`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: scheme });
    const sent = await setUp(page, { todo: HALF });
    await page.goto("/");
    await expect(body(page)).toHaveClass(/s-start/);
    await expect(page.locator("#session-start")).toHaveText("Continue · about 5 min");
    await page.locator("#session-start").click();
    await expect(body(page)).toHaveClass(/s-task/);
    await page.locator("#session-act-btn").click(); // I'm ready to write
    await expect(body(page)).toHaveClass(/t-write/);
    await tick(page, sent, CORE_DONE);
    await expect(page.locator("#session-act-btn")).toHaveText("Finish today");
    await expect(body(page)).toHaveClass(/s-task/); // still here: the learner moves on, not the tick
    await page.locator("#session-act-btn").click();
    await expect(body(page)).toHaveClass(/s-done/);
    await expect(page.locator("#session-done-title")).toHaveText("Day done!");
    await expect(page.locator("#session-done-sub")).toHaveText("Two steps, all done by you. Here is what moved today.");
    await expect(page.locator("#session-moved li")).toHaveCount(3);
    await expect(page.locator("#session-moved li").nth(0)).toContainText("You passed");
    await expect(page.locator("#session-moved .todo-q").first()).toHaveText("“Turn an action into one idea”");
    await expect(page.locator("#ladder")).toBeVisible();
    await expect(page.locator("#grid")).toBeHidden();
    await expect(page.locator("#session-bar")).toBeHidden();
    await expect(page.locator(".site-header")).toBeVisible();
    // The extra still waits (the old card would not be "all done" yet), and "Want more?" has the next skill.
    await expect(page.locator("#session-after")).toContainText("If you have time");
    await expect(page.locator("#session-after")).toContainText("Learn 5 words");
    await expect(page.locator("#session-after")).toContainText("Want more? (not on your list)");
    // The day's big moment runs once, on this screen.
    expect(await page.evaluate(() => Moments.played.map((p) => p.size))).toEqual(["big"]);
    // Slice 2's card: my old sentence next to today's, with the new words marked; and what waits tomorrow.
    await expect(page.locator("#session-after .then-now")).toBeVisible();
    await expect(page.locator("#session-after .tn-then")).toContainText("technology has improved his life");
    await expect(page.locator("#session-after .tn-new")).toHaveText("the calls give him a sense of belonging");
    await expect(page.locator(".session-tomorrow")).toContainText("a quick review of “Turn an action into one idea” on a new topic, then “Link ideas with a noun”");
    // The skill I passed lights up on the journey card (Today drew the ladder again first).
    await expect(page.locator('#ladder .tick[data-skill="c1-noun-phrase"]')).toHaveClass(/lit/);
    await expectNoSideScroll(page);
    fs.mkdirSync(OUT, { recursive: true });
    await expect(page.locator("#session-done")).toHaveScreenshot(`session-done-${scheme}.png`, { animations: "disabled" });
    await page.screenshot({ path: path.join(OUT, `done-${testInfo.project.name}-${scheme}.png`), fullPage: true });
  });
}

test("Done for today is a calm full stop; a row under Want more? opens its step", async ({ page }) => {
  await setUp(page, { todo: CORE_DONE });
  await page.goto("/");
  await expect(body(page)).toHaveClass(/s-done/); // the day was already done when Today loaded
  await page.getByRole("button", { name: "Done for today" }).click();
  await expect(page.locator("#session-after")).toContainText("See you tomorrow.");
  await expect(page.getByRole("button", { name: "Done for today" })).toBeHidden(); // the buttons give way; Then and now and Tomorrow stay
  await expect(page.locator("#session-after .then-now")).toBeVisible();
  expect(await focusedId(page)).toBe("session-done-title");
  // Reloading puts the buttons back; the "Next skill" row opens the task step.
  await page.reload();
  await page.locator("#session-after .todo-item", { hasText: "Next skill: Link ideas with a noun" }).locator("a").click();
  await expect(body(page)).toHaveClass(/s-task/);
  await expect(page.locator("#grid")).toBeVisible();
});

test("Today opened with the day done shows Day done and plays the moment once", async ({ page }) => {
  await setUp(page, { todo: ALL_DONE });
  await page.goto("/");
  await expect(body(page)).toHaveClass(/s-done/);
  expect(await page.evaluate(() => Moments.played.map((p) => p.size))).toEqual(["big"]);
  await page.reload();
  expect(await page.evaluate(() => Moments.played.map((p) => p.size))).toEqual([]); // once a day
});

const WRITING = "The rapid rise in prices forced many shops to close.";

// A pass made from the real skill's checklist, so it fits whatever skill the shared server has on offer.
function passAnswer(skill) {
  const met = (id) => ({ id, verdict: "met", evidence: WRITING, reason: "That works.", how_to_fix: "", example: "" });
  return {
    taskId: "task-session",
    tries: 1,
    triesLeft: 0,
    hintItem: null,
    passed: true,
    passDays: 1,
    secure: false,
    wordNote: null,
    c1Available: true,
    result: {
      verdicts: [...skill.checklist.map((item) => met(item.id)), met("accuracy")],
      on_topic: { verdict: "met", reason: "You write about the topic." },
      other_issues: [],
      mistakes: [],
      correct_uses: [],
      summary: "Good.",
      small_things: [],
      c1_version: { text: WRITING, changes: [] },
    },
  };
}

test("a real check in the task step: the pass ticks the line, the screen stays, and the button leads to Day done", async ({ page }) => {
  const sent = await setUp(page, { todo: HALF });
  await page.route("**/api/today/check", (route) => route.fulfill({ json: passAnswer(sent.skill) }));
  await page.goto("/");
  await page.locator("#session-start").click();
  await expect(body(page)).toHaveClass(/t-learn/);
  await page.locator("#session-act-btn").click();
  await expect(body(page)).toHaveClass(/t-write/);
  await page.locator("#draft").fill(WRITING);
  sent.next = CORE_DONE; // what the server will say once the check has passed the task
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Meets C1!");
  // The page asked again by itself (the check sends todo:refresh); the line ticked and the one button appeared.
  await expect(page.locator("#session-act-btn")).toHaveText("Finish today");
  await expect(body(page)).toHaveClass(/s-task/);
  await expect(page.locator("#session-route li").nth(1)).toHaveClass(/done/);
  // No second "Next on your to-do" row under the buttons, and no "Day done!" moment played on a hidden one.
  await expect(page.locator(".todo-next")).toHaveCount(0);
  expect(await page.evaluate(() => Moments.played.map((p) => p.size))).toEqual(["medium"]);
  await page.locator("#session-act-btn").click();
  await expect(body(page)).toHaveClass(/s-done/);
  await expect.poll(() => page.evaluate(() => Moments.played.map((p) => p.size))).toEqual(["medium", "big"]);
});

test("pause goes back to the start with Continue, and the words I typed stay", async ({ page }) => {
  const sent = await setUp(page, { todo: HALF });
  await page.goto("/");
  await page.locator("#session-start").click();
  await expect(body(page)).toHaveClass(/s-task/);
  await page.locator("#session-act-btn").click();
  await page.locator("#draft").fill("The rapid rise in prices forced shops to close.");
  await page.getByRole("button", { name: "Pause and go back to the start" }).click();
  await expect(body(page)).toHaveClass(/s-start/);
  await expect(page.locator("#session-start")).toHaveText(/^Continue/);
  await expect.poll(() => focusedId(page)).toBe("session-title");
  await page.locator("#session-start").click();
  await expect(body(page)).toHaveClass(/s-task/);
  await expect(page.locator("#draft")).toHaveValue("The rapid rise in prices forced shops to close.");
  expect(sent.opened.map((body) => body.key)).toEqual(["task", "task"]); // each press of Start or Continue is told to the server
});

test("a reload goes back to the next step of a session I started, and to the start otherwise", async ({ page }) => {
  await setUp(page, { todo: HALF });
  await page.goto("/");
  await expect(body(page)).toHaveClass(/s-start/); // not started yet (Continue is only a word on the button)
  await page.locator("#session-start").click();
  await page.reload();
  await expect(body(page)).toHaveClass(/s-task/);
  await page.getByRole("button", { name: "Pause and go back to the start" }).click();
  await page.reload();
  await expect(body(page)).toHaveClass(/s-task/); // started today: the reload takes me to the step again
});

test("arriving from another page: the address names the part, and a reload starts clean", async ({ page }) => {
  await setUp(page);
  await page.goto("/#daily-warmup");
  await expect(body(page)).toHaveClass(/s-warmup/);
  expect(page.url()).not.toContain("#");
  await page.goto("/?a=1#write-step"); // a new query, so the page really loads again
  await expect(body(page)).toHaveClass(/s-task/);
  await page.goto("/?b=2#todo");
  await expect(body(page)).toHaveClass(/s-start/);
});

test("See the whole list brings the long page's to-do card, with Not today on the extras", async ({ page }) => {
  await setUp(page);
  await page.goto("/");
  await expect(page.locator("#todo")).toBeHidden();
  await page.getByRole("button", { name: "See the whole list" }).click();
  await expect(page.locator("#todo")).toBeVisible();
  await expect(page.locator("#todo .todo-item")).toHaveCount(4);
  await expect(page.getByRole("button", { name: "Not today: Learn 5 words" })).toBeVisible();
});

test("a line of the menu's to-do opens its step; a line on another page is a real link", async ({ page }) => {
  await setUp(page, { todo: { ...MORNING, items: [WARM, PRACTICE, TASK, WORD, LEARN], total: 5 } });
  await page.goto("/");
  const stops = page.locator("#session-stops .session-stop");
  await expect(stops).toHaveCount(4); // warm-up, practice, skill, word
  await page.locator(".todo-nav").click();
  await page.locator("#todo-pop").getByRole("link", { name: /^Today's skill:/ }).click();
  await expect(body(page)).toHaveClass(/s-task/);
  await expect(page.locator("#grid")).toBeVisible();
});

test("Start on a list whose next line is a practice goes to its page", async ({ page }) => {
  const list = { ...MORNING, items: [{ ...WARM_DONE }, { ...PRACTICE, next: true }, TASK, WORD], next: "practice", total: 4, done: 1 };
  await setUp(page, { todo: list });
  await page.route("**/practice.html*", (route) => route.fulfill({ contentType: "text/html", body: "<title>practice</title><p>practice page</p>" }));
  await page.goto("/");
  await page.locator("#session-start").click();
  await expect(page).toHaveURL(/practice\.html\?from=session$/); // the page wears the session bar and leads back
});

test("the sound button in the bar mutes and unmutes", async ({ page }) => {
  await setUp(page);
  await page.goto("/");
  await page.locator("#session-start").click();
  const button = page.getByRole("button", { name: "Mute sounds" });
  await expect(button).toHaveAttribute("aria-pressed", "true"); // the test browser starts with sounds off
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => localStorage.getItem("bw-sound"))).toBe("on");
});

test("the Coached session switch in Settings is kept in this browser", async ({ page }) => {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.goto("/settings.html");
  const toggle = page.locator("#session-toggle");
  await expect(toggle).toBeChecked(); // on until I turn it off
  await toggle.uncheck();
  expect(await page.evaluate(() => localStorage.getItem("bw-session"))).toBe("off");
  await page.reload();
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  expect(await page.evaluate(() => localStorage.getItem("bw-session"))).toBe("on");
});

test("a broken list never stops Today: the whole page shows", async ({ page }) => {
  await setUp(page, { todo: { items: [null] } }); // nothing sensible to draw
  await page.goto("/");
  await expect(body(page)).not.toHaveClass(/session-on/);
  await expect(page.locator("#grid")).toBeVisible();
  await expect(page.locator("#draft")).toBeVisible();
});

// ---- Slice 3b: the task step has two screens, the skill and my writing ----

// A check answer that is not yet: the first point of the real skill is not met (same shape as the server's).
function notYetAnswer(skill) {
  const [first, ...rest] = skill.checklist;
  const met = (id) => ({ id, verdict: "met", evidence: WRITING, reason: "That works.", how_to_fix: "", example: "" });
  return {
    taskId: "task-session",
    tries: 1,
    triesLeft: 4,
    hintItem: first.id,
    passed: false,
    passDays: 0,
    secure: false,
    wordNote: null,
    c1Available: true,
    result: {
      verdicts: [
        { id: first.id, verdict: "not_yet", evidence: "forced many shops", reason: "This sentence names the change but not what it leads to.", how_to_fix: "Say what the rise leads to, in your own words.", example: "The sudden arrival of e-scooters has changed how streets are shared." },
        ...rest.map((item) => met(item.id)),
        met("accuracy"),
      ],
      on_topic: { verdict: "met", reason: "You write about the topic." },
      other_issues: [],
      mistakes: [],
      correct_uses: [],
      summary: "Nearly there.",
      small_things: [],
    },
  };
}

// Start, then "I'm ready to write": the writing screen of today's skill.
async function toWriting(page) {
  await page.locator("#session-start").click();
  await expect(body(page)).toHaveClass(/t-learn/);
  await page.locator("#session-act-btn").click();
  await expect(body(page)).toHaveClass(/t-write/);
}

for (const scheme of ["light", "dark"]) {
  test(`the skill screen: the skill alone and one button; I'm ready to write opens my writing (${scheme})`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: scheme });
    await setUp(page, { todo: HALF });
    await page.goto("/");
    await page.locator("#session-start").click();
    await expect(body(page)).toHaveClass(/s-task.*t-learn/);
    // The skill card is the screen: its title, the can-do line, the example and the tips (open, no button to open them).
    await expect(page.locator("#skill")).toBeVisible();
    await expect(page.locator("#skill-title")).not.toBeEmpty();
    await expect(page.locator("#skill-more")).toHaveJSProperty("open", true);
    await expect(page.locator("#model")).toBeVisible();
    // Nothing of the writing, the feedback or the strip yet.
    await expect(page.locator("#write-step")).toBeHidden();
    await expect(page.locator("#draft")).toBeHidden();
    await expect(page.locator("#verdict")).toBeHidden();
    await expect(page.locator("#session-strip")).toBeHidden();
    await expect(page.locator("#session-act-btn")).toHaveText("I'm ready to write");
    await expect(page.locator(".site-header")).toBeHidden();
    await expectNoSideScroll(page);
    fs.mkdirSync(OUT, { recursive: true });
    await page.screenshot({ path: path.join(OUT, `learn-${testInfo.project.name}-${scheme}.png`) });
    // Ready: my writing, the task, the strip with the skill's title; the skill card is gone, and the key goes to the task.
    await page.locator("#session-act-btn").click();
    await expect(body(page)).toHaveClass(/s-task.*t-write/);
    await expect(page.locator("#skill")).toBeHidden();
    await expect(page.locator("#write-step")).toBeVisible();
    await expect(page.locator("#draft")).toBeVisible();
    await expect(page.locator("#session-strip")).toBeVisible();
    await expect(page.locator("#session-strip-title")).toHaveText(/\S/);
    await expect(page.locator("#session-act")).toBeHidden(); // Check is the button of my writing
    await expect.poll(() => focusedId(page)).toBe("write-step");
    await expect(page.locator("#session-note")).toHaveText("Step 2 of 2 · Today's skill: Turn an action into one idea");
    await expectNoSideScroll(page);
    await page.screenshot({ path: path.join(OUT, `write-${testInfo.project.name}-${scheme}.png`) });
  });
}

test("See the example in the strip shows the skill's example and tip, and Hide closes it", async ({ page }) => {
  await setUp(page, { todo: HALF });
  await page.goto("/");
  await toWriting(page);
  const toggle = page.locator("#session-strip-toggle");
  await expect(toggle).toHaveText("See the example");
  await expect(page.locator("#session-strip-model")).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveText("Hide the example");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#session-strip-model")).toBeVisible();
  await expect(page.locator("#session-strip-model .model")).not.toBeEmpty();
  await expect(page.locator("#session-strip-model .tip")).not.toBeEmpty();
  // The copy has no ids, so the page never has two elements with the same id.
  expect(await page.evaluate(() => document.querySelectorAll("#model").length)).toBe(1);
  await expect(page.locator("#skill")).toBeHidden(); // the skill card itself stays put
  await toggle.click();
  await expect(page.locator("#session-strip-model")).toBeHidden();
});

test("a not-yet check: the feedback is above my writing on a phone and beside it on a wide screen", async ({ page }) => {
  const sent = await setUp(page, { todo: HALF });
  await page.route("**/api/today/check", (route) => route.fulfill({ json: notYetAnswer(sent.skill) }));
  await page.goto("/");
  await toWriting(page);
  // Before a check my writing has the whole screen: no empty column beside it.
  await expect(body(page)).not.toHaveClass(/fb-on/);
  const before = await page.locator("#write-step").boundingBox();
  await page.locator("#draft").fill(WRITING);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  await expect(body(page)).toHaveClass(/fb-on/);
  await expect(body(page)).toHaveClass(/t-write/); // the screen stays: no button, no jump to another step
  await expect(page.locator("#session-act")).toBeHidden();
  const writing = await page.locator("#write-step").boundingBox();
  const feedback = await page.locator("#verdict").boundingBox();
  if (page.viewportSize().width >= 1200) {
    expect(feedback.x).toBeGreaterThan(writing.x + writing.width - 4); // beside it, on the right
    expect(writing.width).toBeLessThan(before.width);
  } else {
    expect(feedback.y).toBeLessThan(writing.y); // above it
  }
  await expectNoSideScroll(page);
});

test("a pass: Next skill and Done for today are not on the page; the one button leads on", async ({ page }) => {
  const sent = await setUp(page, { todo: HALF });
  await page.route("**/api/today/check", (route) => route.fulfill({ json: passAnswer(sent.skill) }));
  await page.goto("/");
  await toWriting(page);
  sent.next = CORE_DONE;
  await page.locator("#draft").fill(WRITING);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Meets C1!");
  await expect(page.getByRole("button", { name: "Next skill" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Done for today" })).toBeHidden();
  await expect(page.locator("#session-act-btn")).toHaveText("Finish today");
  // The verdict is in view (above my writing on a phone, beside it on a wide screen).
  await expect(page.locator(".verdict-word")).toBeInViewport();
});

test("a review, then today's skill: the button asks Today for the next task, which opens on its skill screen", async ({ page }) => {
  const REVIEW = line({ key: "review", kind: "review", skillTitle: "Give an example, then comment on it", title: "Review: Give an example, then comment on it", why: "A pass today makes it secure.", minutes: 8, link: { scroll: "write-step" } });
  // The review is the task on screen: its line carries the page's own skill id.
  const listFor = (skillId, reviewDone) => ({
    ...MORNING,
    items: reviewDone ? [{ ...REVIEW, skillId, state: "done", result: "Done: passed" }, { ...TASK, next: true }, WORD] : [{ ...REVIEW, skillId, next: true }, TASK, WORD],
    next: reviewDone ? "task" : "review",
    done: reviewDone ? 1 : 0,
    total: 3,
  });
  const sent = await setUp(page, { todo: listFor("x", false), warmup: null });
  let todayLoads = 0;
  let reviewDone = false;
  await page.route(/\/api\/today(\?.*)?$/, async (route) => {
    todayLoads++;
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: url.origin + "/api/today" + url.search });
    const json = await response.json();
    sent.skill = json.skill;
    await route.fulfill({ response, json: { ...json, todo: listFor(json.skill.id, reviewDone), warmup: null } });
  });
  await page.goto("/");
  await page.locator("#session-start").click();
  await page.locator("#session-act-btn").click(); // I'm ready to write
  await expect(page.locator("#session-act")).toBeHidden();
  const before = todayLoads;
  // The review passes: its line is done and today's skill is next.
  reviewDone = true;
  await tick(page, sent, listFor(sent.skill.id, true));
  await expect(page.locator("#session-act-btn")).toHaveText("Next: today's skill");
  await expect(body(page)).toHaveClass(/t-write/); // a tick never moves the screen
  await page.locator("#session-act-btn").click();
  // Today drew the next task again (the same skill in this test: the server is the shared one).
  await expect.poll(() => todayLoads).toBeGreaterThan(before);
  await expect(body(page)).toHaveClass(/s-task/);
  await page.waitForLoadState("networkidle");
});

test("Next skill under Want more? asks Today for the next task", async ({ page }) => {
  const sent = await setUp(page, { todo: CORE_DONE });
  let loads = 0;
  await page.route(/\/api\/today(\?.*)?$/, async (route) => {
    loads++;
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: url.origin + "/api/today" + url.search });
    await route.fulfill({ response, json: { ...(await response.json()), todo: CORE_DONE, warmup: WARMUP } });
  });
  await page.goto("/");
  await expect(body(page)).toHaveClass(/s-done/);
  const before = loads;
  await page.locator("#session-after .todo-item", { hasText: "Next skill: Link ideas with a noun" }).locator("a").click();
  await expect.poll(() => loads).toBeGreaterThan(before);
  await expect(body(page)).toHaveClass(/s-task/);
  expect(sent.opened.some((body) => body.key === "more-task")).toBe(true);
});

test("#write-step in the address opens my writing, not the skill screen", async ({ page }) => {
  await setUp(page, { todo: HALF });
  await page.goto("/#write-step");
  await expect(body(page)).toHaveClass(/s-task.*t-write/);
  await expect(page.locator("#draft")).toBeVisible();
});

test("a task I already checked opens on my writing and its feedback, not on the skill screen", async ({ page }) => {
  const sent = await setUp(page, { todo: HALF });
  await page.route(/\/api\/today(\?.*)?$/, async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: url.origin + "/api/today" + url.search });
    const json = await response.json();
    sent.skill = json.skill;
    const answer = notYetAnswer(json.skill);
    await route.fulfill({
      response,
      json: { ...json, todo: HALF, warmup: null, open: { taskId: answer.taskId, tries: 1, triesLeft: 4, text: WRITING, result: answer.result, hintItem: answer.hintItem, c1Available: true, topic: json.topic } },
    });
  });
  await page.goto("/");
  await page.locator("#session-start").click();
  await expect(body(page)).toHaveClass(/s-task.*t-write/);
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  await expect(body(page)).toHaveClass(/fb-on/);
});

// ---- Slice 3c: the pages a step opens wear the session bar ----

test("the Practice page opened from the session has the session bar, no menu, and a way back", async ({ page }, testInfo) => {
  await setUp(page, { todo: { ...MORNING, items: [WARM_DONE, { ...PRACTICE, next: true }, TASK, WORD], next: "practice", total: 4, done: 1 } });
  await page.goto("/practice.html?from=session");
  await expect(page.locator("body")).toHaveClass(/session-frame/);
  await expect(page.locator(".site-header")).toBeHidden();
  await expect(page.locator("#session-bar")).toBeVisible();
  await expect(page.locator("#session-route li")).toHaveCount(4);
  await expect(page.locator("#session-route li").nth(1)).toHaveClass(/now/);
  await expect(page.locator(".session-note")).toHaveText("Step 2 of 3 · Practise: Say what your example proves");
  await expect(page.getByRole("link", { name: "Back to your session" })).toHaveAttribute("href", "index.html");
  await expectNoSideScroll(page);
  fs.mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, `practice-frame-${testInfo.project.name}.png`) });
  // Without ?from=session the page is the page it was.
  await page.goto("/practice.html");
  await expect(page.locator("body")).not.toHaveClass(/session-frame/);
  await expect(page.locator("#session-bar")).toHaveCount(0);
  await expect(page.locator(".site-header")).toBeVisible();
});

test("the level check opened from the session has the session bar too", async ({ page }) => {
  const LEVEL = line({ key: "level", kind: "level", title: "C1 level check", why: "One essay on a new question. It shows your band.", minutes: 20, link: { href: "level.html" }, next: true });
  await setUp(page, { todo: { ...MORNING, items: [LEVEL], next: "level", total: 1 } });
  await page.goto("/level.html?from=session");
  await expect(page.locator("body")).toHaveClass(/session-frame/);
  await expect(page.locator("#session-bar")).toBeVisible();
  await expect(page.locator("#session-route li")).toHaveCount(1);
  await expect(page.locator("#session-route li").nth(0)).toHaveClass(/k-level/);
  await expect(page.locator("#session-route li").nth(0)).toHaveClass(/now/);
  await expect(page.locator(".site-header")).toBeHidden();
  await expectNoSideScroll(page);
});

test("a page with the session bar draws no second 'Next on your to-do' row", async ({ page }) => {
  await setUp(page, { todo: MORNING });
  await page.goto("/practice.html?from=session");
  await expect(page.locator("#session-bar")).toBeVisible();
  await expect(page.locator(".todo-next")).toHaveCount(0);
});
