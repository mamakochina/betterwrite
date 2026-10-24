// Browser tests for the day's to-do on the Today page, at phone (360px) and desktop (1280px) width.
// The Today page comes from the real test server; the to-do is faked in the browser with fixed lists shaped like
// the server's (todo-store.js todoFor()), so the pictures never depend on what other tests did on the shared
// server. The rules (which lines, ticks, the coach's line) are tested in test/todo*.test.js.
const fs = require("node:fs");
const path = require("node:path");
const { test, expect } = require("@playwright/test");

const OUT = path.join(__dirname, "..", "e2e-output", "todo");

const line = (fields) => ({ extra: false, state: "todo", result: "", next: false, ...fields });

// The morning of the approved sketch: the warm-up first, a practice before the skill it trains, the skill, the
// word to use, and Learn under "If you have time".
const MORNING = {
  day: "2026-10-24",
  level: "C1",
  items: [
    line({ key: "warmup", kind: "warmup", count: 3, title: "Fix 3 of your old mistakes", why: "They come back today: articles (a, an, the) and fixed prepositions.", minutes: 2, link: { scroll: "daily-warmup" }, next: true }),
    line({ key: "practice", kind: "practice", move: "so_what", skillId: "c1-example-comment", forWhat: "task", title: "Practise: Say what your example proves", why: "This point stopped 10 of your 14 tries on today's skill.", minutes: 5, link: { href: "practice.html" } }),
    line({ key: "task", kind: "task", skillId: "c1-example-comment", skillTitle: "Give an example, then comment on it", title: "Today's skill: Give an example, then comment on it", why: "Skill 9 of 21. One pass opens the next skill.", minutes: 8, link: { scroll: "write-step" } }),
    line({ key: "word", kind: "word", phrase: "mitigate the risk", title: "Use “mitigate the risk” in your writing", why: "You are learning it in Learn. Use it right on 2 days and it is yours.", minutes: 0, link: { scroll: "write-step" } }),
    line({ key: "learn", kind: "learn", title: "Learn 5 words", why: "2 words need their second day: substantial, detrimental.", minutes: 5, link: { href: "learn.html" }, extra: true }),
  ],
  next: "warmup",
  done: 0,
  total: 5,
  minutesLeft: 20,
  allDone: false,
  coach: "Start with 3 of your old mistakes. Then practise the point that stops you most, and use it straight away in today's skill.",
  moved: [],
  more: [],
};
const [WARM, PRACTICE, TASK, WORD, LEARN] = MORNING.items;

// The same list with Learn put aside ("Not today").
const LEARN_OFF = { ...MORNING, items: [WARM, PRACTICE, TASK, WORD, { ...LEARN, state: "off", result: "Not today. The words wait for you." }], minutesLeft: 15 };

// Later the same day: the warm-up and the practice are done, today's skill is next.
const HALF = {
  ...MORNING,
  items: [
    { ...WARM, state: "done", result: "Done: 2 of 3 right", next: false },
    { ...PRACTICE, state: "done", result: "Done: Ready" },
    { ...TASK, next: true },
    WORD,
    { ...LEARN, state: "off", result: "Not today. The words wait for you." },
  ],
  next: "task",
  done: 2,
  minutesLeft: 8,
  coach: "Now use what you just practised: write today's skill, and try “mitigate the risk” in it.",
};

// Everything done: what moved today, and "Want more?".
const ALL_DONE = {
  ...MORNING,
  items: [
    { ...WARM, state: "done", result: "Done: 2 of 3 right", next: false },
    { ...PRACTICE, state: "done", result: "Done: Ready" },
    { ...TASK, state: "done", result: "Done: passed" },
    { ...WORD, state: "done", result: "Done: used right" },
    { ...LEARN, state: "off", result: "Not today. The words wait for you." },
  ],
  next: null,
  done: 4,
  minutesLeft: 0,
  allDone: true,
  coach: "",
  moved: [
    "You passed “Give an example, then comment on it”. One more pass on another day makes it secure.",
    "Warm-up: 2 of 3 mistakes fixed. The rest come back tomorrow.",
    "You are Ready in “Say what your example proves”.",
    "“mitigate the risk”: used right today. One more day and it is yours.",
  ],
  more: [
    { key: "more-task", kind: "task", title: "Next skill: Contrast ideas across sentences", why: "It opened when you passed “Give an example, then comment on it”.", minutes: 8, link: { scroll: "write-step" } },
    { key: "more-write", kind: "write", title: "Free write a paragraph", why: "Last time: 8 days ago. Free writing shows what you really know.", minutes: 15, link: { href: "write.html" } },
  ],
};

// A small warm-up, so the warm-up line has its card to scroll to (daily-warmup-store.js view() shape).
const WARMUP = {
  id: "w-todo",
  day: "2026-10-24",
  state: "open",
  shown: true,
  total: 1,
  answered: 0,
  right: 0,
  items: [{ n: 1, kind: "find", pattern: "missing_article", title: "Articles (a, an, the)", rule: "Use a or an for one thing the reader does not know yet.", find: "a mistake with a, an or the", answered: false, sentence: "She bought car yesterday." }],
};

// The Today page is the real one with `todo` (and `warmup`) set. GET /api/todo answers with the next list of
// `refreshes` (or the same list), and the posts are recorded and faked.
async function setUp(page, { todo = MORNING, warmup = null, refreshes = [], notToday = () => todo } = {}) {
  // These tests are about the long page's to-do card: the coached session (the default) would replace it.
  await page.addInitScript(() => localStorage.setItem("bw-session", "off"));
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route(/\/api\/today(\?.*)?$/, async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: url.origin + "/api/today" + url.search });
    await route.fulfill({ response, json: { ...(await response.json()), todo, warmup } });
  });
  const sent = { opened: [], notToday: [], gets: 0 };
  await page.route("**/api/today/warmup/seen", (route) => route.fulfill({ json: { ok: true } }));
  await page.route("**/api/todo", async (route) => {
    sent.gets++;
    // sent.next = the answer from now on (a test sets it right before a refresh: the menu's to-do asks on load too).
    await route.fulfill({ json: "next" in sent ? sent.next : refreshes.length > 0 ? refreshes.shift() : todo });
  });
  await page.route("**/api/todo/opened", async (route) => {
    sent.opened.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/todo/not-today", async (route) => {
    const body = route.request().postDataJSON();
    sent.notToday.push(body);
    await route.fulfill({ json: notToday(body) });
  });
  return sent;
}

const card = (page) => page.locator("#todo");
const rows = (page) => page.locator("#todo .todo-item");

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("morning: the list right after the journey card, the coach's line, the next line marked, the extras apart", async ({ page }) => {
  await setUp(page, { warmup: WARMUP });
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  // Between the journey card and the warm-up card.
  expect(await page.evaluate(() => document.querySelector("#ladder").nextElementSibling.id)).toBe("todo");
  expect(await page.evaluate(() => document.querySelector("#todo").nextElementSibling.id)).toBe("daily-warmup");
  await expect(card(page).locator(".todo-title")).toHaveText("Your to-do today");
  await expect(card(page).locator(".todo-meta")).toHaveText("0 of 5 done · about 20 min");
  await expect(card(page).locator(".todo-pips i")).toHaveCount(5);
  await expect(card(page).locator(".todo-coach")).toHaveText(MORNING.coach);

  await expect(rows(page)).toHaveCount(5);
  const first = rows(page).nth(0);
  await expect(first).toHaveClass(/k-warmup/);
  await expect(first).toHaveClass(/is-next/);
  await expect(first.locator("a")).toHaveAttribute("aria-current", "step");
  await expect(first.locator(".todo-name")).toHaveText("Fix 3 of your old mistakes");
  await expect(first.locator(".todo-why")).toHaveText(WARM.why);
  await expect(first.locator(".todo-min")).toHaveText("2 min");
  await expect(first.locator(".todo-go")).toContainText("Start");
  // The others wait: a chevron, no "Start", no aria-current.
  await expect(rows(page).nth(2).locator(".todo-go")).toHaveCount(0);
  await expect(rows(page).nth(2).locator("a")).not.toHaveAttribute("aria-current", "step");
  // The word: its phrase in the writing font, "In your task" instead of a time.
  await expect(rows(page).nth(3).locator(".todo-q")).toHaveText("“mitigate the risk”");
  await expect(rows(page).nth(3).locator(".todo-min")).toHaveText("In your task");
  // The links: a line on another page is a real link.
  await expect(rows(page).nth(1).locator("a")).toHaveAttribute("href", "practice.html");
  await expect(rows(page).nth(4).locator("a")).toHaveAttribute("href", "learn.html");
  // Only the extra has "Not today", under "If you have time".
  await expect(card(page).locator(".todo-sub")).toHaveText("If you have time");
  await expect(card(page).locator(".todo-skip")).toHaveCount(1);
  await expect(card(page).getByRole("button", { name: "Not today: Learn 5 words" })).toBeVisible();
  await expectNoSideScroll(page);
});

test("a line on Today scrolls to its card and takes the keyboard; opening a line is told to the server", async ({ page }) => {
  const sent = await setUp(page, { warmup: WARMUP });
  await page.goto("/");
  await rows(page).nth(0).locator("a").click();
  await expect.poll(() => page.evaluate(() => document.activeElement && document.activeElement.id)).toBe("daily-warmup");
  await rows(page).nth(2).locator("a").click();
  await expect.poll(() => page.evaluate(() => document.activeElement && document.activeElement.id)).toBe("write-step");
  await expect.poll(() => sent.opened.map((body) => body.key)).toEqual(["warmup", "task"]);
  expect(page.url()).not.toContain("#"); // no jump in the address: a reload starts at the top
});

test("Not today puts an extra aside and Put it back brings it back; the keyboard stays on the button", async ({ page }) => {
  const sent = await setUp(page, { notToday: (body) => (body.back ? MORNING : LEARN_OFF) });
  await page.goto("/");
  await card(page).getByRole("button", { name: "Not today: Learn 5 words" }).click();
  const learn = rows(page).nth(4);
  await expect(learn).toHaveClass(/is-off/);
  await expect(learn.locator(".todo-why")).toHaveText("Not today. The words wait for you.");
  const back = card(page).getByRole("button", { name: "Put it back: Learn 5 words" });
  await expect(back).toBeFocused();
  await expect(card(page).locator(".todo-meta")).toHaveText("0 of 5 done · about 15 min");
  await back.click();
  await expect(rows(page).nth(4)).not.toHaveClass(/is-off/);
  await expect(card(page).getByRole("button", { name: "Not today: Learn 5 words" })).toBeFocused();
  expect(sent.notToday).toEqual([{ key: "learn" }, { key: "learn", back: true }]);
});

test("after something is done the card starts folded; it opens with a tap, folds with Hide, and remembers", async ({ page }) => {
  await setUp(page, { todo: HALF });
  await page.goto("/");
  const fold = card(page).locator("button.todo-fold");
  await expect(card(page)).toHaveClass(/is-folded/);
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect(fold).toHaveText("To-do2 of 5 done · Next: Today's skill: Give an example, then comment on it");
  await expect(rows(page)).toHaveCount(0);
  // Folded, the card gives the room back: on a wide screen the writing box is on the first screen again
  // (the same rule as the Today test of the skill card). Open in the morning, the list comes first on purpose.
  if (page.viewportSize().width >= 1200) {
    const box = await page.locator("#draft").boundingBox();
    expect(box.y).toBeLessThan(page.viewportSize().height - 200);
  }

  await fold.click();
  await expect(rows(page)).toHaveCount(5);
  await expect(card(page).locator(".todo-hide")).toBeFocused();
  await expect(rows(page).nth(0)).toHaveClass(/is-done/);
  await expect(rows(page).nth(0).locator(".todo-why")).toHaveText("Done: 2 of 3 right");
  await expect(rows(page).nth(2)).toHaveClass(/is-next/);
  await expect(card(page).locator(".todo-coach")).toHaveText(HALF.coach);
  await page.reload();
  await expect(rows(page)).toHaveCount(5); // I opened it today: it stays open

  await card(page).locator(".todo-hide").click();
  await expect(card(page).locator("button.todo-fold")).toBeFocused();
  await page.reload();
  await expect(card(page)).toHaveClass(/is-folded/);
});

test("a line that ticks while I am on the page updates the open list and never folds it", async ({ page }) => {
  const sent = await setUp(page);
  await page.goto("/");
  await expect(rows(page).nth(0)).toHaveClass(/is-next/);
  sent.next = HALF;
  await page.evaluate(() => document.dispatchEvent(new CustomEvent("todo:refresh")));
  await expect(rows(page).nth(0)).toHaveClass(/is-done/);
  await expect(card(page)).not.toHaveClass(/is-folded/);
  await expect(card(page).locator(".todo-meta")).toHaveText("2 of 5 done · about 8 min");
  expect(sent.gets).toBeGreaterThanOrEqual(2); // the page load, then the card asked again
});

test("all done: what moved today and Want more?, shown open once, then folded", async ({ page }) => {
  await setUp(page, { todo: ALL_DONE });
  await page.goto("/");
  await expect(card(page)).toHaveClass(/is-all-done/);
  await expect(card(page).locator("h2")).toHaveText("Day done!");
  await expect(card(page).locator(".todo-lead")).toContainText("Your next to-do comes tomorrow.");
  await expect(card(page).locator(".todo-moved li")).toHaveText(ALL_DONE.moved);
  await expect(card(page).locator(".todo-more > p")).toHaveText("Want more? (not on your list)");
  await expect(card(page).locator(".todo-more .todo-name")).toHaveText(ALL_DONE.more.map((row) => row.title));
  await expect(card(page).locator(".todo-skip")).toHaveCount(0);
  await page.reload();
  await expect(card(page)).toHaveClass(/is-folded/);
  await expect(card(page).locator("button.todo-fold")).toContainText("Day done!");
});

test("the last line done while the list is folded opens it, so I see what moved", async ({ page }) => {
  const sent = await setUp(page, { todo: HALF });
  await page.goto("/");
  await expect(card(page)).toHaveClass(/is-folded/);
  sent.next = ALL_DONE;
  await page.evaluate(() => document.dispatchEvent(new CustomEvent("todo:refresh")));
  await expect(card(page)).toHaveClass(/is-all-done/);
  await expect(card(page).locator(".todo-moved li")).toHaveCount(4);
});

test("no list today, or an empty one: no card", async ({ page }) => {
  await setUp(page, { todo: null });
  await page.goto("/");
  await expect(page.locator("#ladder")).toBeVisible();
  await expect(card(page)).toBeHidden();
  await page.unroute(/\/api\/today(\?.*)?$/);
  await setUp(page, { todo: { ...MORNING, items: [], total: 0, next: null } });
  await page.reload();
  await expect(page.locator("#ladder")).toBeVisible();
  await expect(card(page)).toBeHidden();
});

// ---- Pictures (light and dark): the baselines of the card, and full pictures of the top of Today to look at ----

for (const scheme of ["light", "dark"]) {
  test(`pictures of the to-do (${scheme})`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: scheme });
    fs.mkdirSync(OUT, { recursive: true });
    const states = [["morning", MORNING], ["folded", HALF], ["half-open", HALF], ["all-done", ALL_DONE]];
    for (const [name, todo] of states) {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await setUp(page, { todo, warmup: name === "morning" ? WARMUP : null });
      await page.goto("/");
      await expect(card(page)).toBeVisible(); // drawn (and what it keeps saved) before the memory is cleared
      await page.evaluate(() => localStorage.clear());
      await page.reload();
      if (name === "half-open") await card(page).locator("button.todo-fold").click();
      await expect(card(page)).toBeVisible();
      await page.mouse.move(0, 0); // no row under the pointer: a picture shows no hover
      await expect(card(page)).toHaveScreenshot(`todo-${name}-${scheme}.png`, { animations: "disabled" });
      await page.screenshot({ path: path.join(OUT, `${name}-${testInfo.project.name}-${scheme}.png`), clip: await clipTop(page) });
    }
  });
}

// The top of the page down to a little below the to-do card (for the pictures to look at).
async function clipTop(page) {
  const box = await card(page).boundingBox();
  const size = page.viewportSize();
  return { x: 0, y: 0, width: size.width, height: Math.min(Math.ceil(box.y + box.height + 120), 2400) };
}

// ---- "Next on your to-do" at the end of an activity (public/todo-next.js) ----

// Fills an empty box on the page with todoNext.show() and returns what it showed ("done", a line's key, or null).
async function showNext(page, from) {
  return page.evaluate(async (place) => {
    const box = document.createElement("div");
    box.id = "handoff";
    document.querySelector("main, .col, body").append(box);
    return todoNext.show(box, { from: place });
  }, from);
}

test("every page that ends an activity loads the handoff", async ({ page }) => {
  await setUp(page);
  for (const url of ["/learn.html", "/practice.html", "/write.html", "/fix.html?pattern=missing_article", "/level.html", "/"]) {
    await page.goto(url);
    await page.waitForFunction(() => typeof todoNext !== "undefined" && typeof todoParts !== "undefined");
  }
});

test("Next on your to-do: the next line in one tap, never the line just done or the word", async ({ page }) => {
  const sent = await setUp(page, { todo: HALF });
  await page.goto("/learn.html");
  expect(await showNext(page, "learn")).toBe("task");
  const box = page.locator("#handoff");
  await expect(box).toHaveClass(/todo-next/);
  await expect(box.locator(".todo-next-head span")).toHaveText("Next on your to-do · 2 of 5 done");
  await expect(box.getByRole("link", { name: "See the whole list" })).toHaveAttribute("href", "index.html#todo");
  await expect(box.locator(".todo-item")).toHaveCount(1);
  await expect(box.locator(".todo-item")).toHaveClass(/is-next/);
  await expect(box.locator(".todo-name")).toHaveText(TASK.title);
  await expect(box.locator(".todo-go")).toContainText("Start");
  // From another page, a line of Today goes to Today, to that part.
  await expect(box.locator("a.todo-row")).toHaveAttribute("href", "index.html#write-step");
  // After a task, the next line is not the task again: here only the word and an extra put aside are left.
  expect(await showNext(page, "task")).toBe(null);
  await expect(page.locator("#handoff").last()).toBeEmpty();

  // The click is told to the server with the page it came from, and Today opens at that part.
  await page.locator("#handoff").first().locator("a.todo-row").click();
  await expect.poll(() => sent.opened).toContainEqual({ key: "task", from: "learn" });
  await page.waitForURL(/index\.html/);
  await expect.poll(() => page.evaluate(() => document.activeElement && document.activeElement.id)).toBe("write-step");
  expect(new URL(page.url()).hash).toBe(""); // the mark left the address: a reload starts at the top
});

test("Next on your to-do: one quiet line when everything is done, and nothing without a list", async ({ page }) => {
  await setUp(page, { todo: ALL_DONE });
  await page.goto("/practice.html");
  expect(await showNext(page, "practice")).toBe("done");
  const box = page.locator("#handoff");
  await expect(box.locator(".todo-next-done")).toHaveText("Day done! Everything on your to-do is done. See what moved");
  await expect(box.getByRole("link", { name: "See what moved" })).toHaveAttribute("href", "index.html#todo");
  await page.unroute("**/api/todo");
  await page.route("**/api/todo", (route) => route.fulfill({ json: null }));
  await page.evaluate(() => document.getElementById("handoff").remove());
  expect(await showNext(page, "practice")).toBe(null);
  await expect(page.locator("#handoff")).toBeEmpty();
});

test("See the whole list opens the list on Today, even when it would start folded", async ({ page }) => {
  await setUp(page, { todo: HALF });
  await page.goto("/index.html#todo");
  await expect(rows(page)).toHaveCount(5);
  await expect(card(page)).not.toHaveClass(/is-folded/);
  await expect.poll(() => page.evaluate(() => document.activeElement && document.activeElement.id)).toBe("todo");
});

test("the warm-up: Finish folds the card and the next line of the to-do is right under it", async ({ page }) => {
  const done = { ...WARMUP, state: "done", answered: 1, right: 1, items: [{ ...WARMUP.items[0], answered: true, answer: "She bought a car yesterday.", correct: true, note: "", rightVersion: "She bought a car yesterday.", rightMarks: [{ start: 11, end: 16 }] }] };
  await setUp(page, { warmup: WARMUP });
  await page.route("**/api/today/warmup/answer", (route) => route.fulfill({ json: { warmup: done } }));
  await page.goto("/");
  const warmup = page.locator("#daily-warmup");
  await warmup.getByLabel("Write the sentence again, fixed").fill("She bought a car yesterday.");
  await warmup.getByRole("button", { name: "Check" }).click();
  await warmup.getByRole("button", { name: "Finish" }).click();
  await expect(warmup.locator(".dw-folded")).toBeVisible();
  const next = warmup.locator(".todo-next");
  await expect(next.locator(".todo-name")).toHaveText(PRACTICE.title); // the warm-up itself is not "next"
  await expect(next.locator("a.todo-row")).toHaveAttribute("href", "practice.html");
});

for (const scheme of ["light", "dark"]) {
  test(`a picture of Next on your to-do (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await setUp(page, { todo: HALF });
    await page.goto("/learn.html");
    await showNext(page, "learn");
    await page.mouse.move(0, 0);
    await expect(page.locator("#handoff")).toHaveScreenshot(`todo-next-${scheme}.png`, { animations: "disabled" });
  });
}

// ---- The to-do on every page: under the menu, or in the phone's top bar (public/todo-nav.js) ----

const nav = (page) => page.locator(".site-header .todo-nav");
const pop = (page) => page.locator("#todo-pop");
const wide = (page) => page.viewportSize().width > 900;

test("every page with the menu shows the to-do: a block under the menu, or a button in the phone's top bar", async ({ page }) => {
  await setUp(page, { todo: HALF });
  await page.goto("/words.html");
  await expect(nav(page)).toBeVisible();
  // Right under the menu (before Settings) in the header's own column.
  expect(await page.evaluate(() => document.querySelector(".site-header .settings-link").previousElementSibling.className)).toContain("todo-nav");
  await expect(nav(page).locator(".todo-nav-count")).toHaveText("2/5");
  await expect(nav(page)).toHaveAttribute("aria-label", "Your to-do: 2 of 5 done. Next: " + TASK.title + ". Open the list.");
  if (wide(page)) {
    await expect(nav(page).locator(".todo-nav-word")).toHaveText("To-do");
    await expect(nav(page).locator(".todo-nav-next")).toHaveText("Next: " + TASK.title);
    await expect(nav(page).locator(".todo-pips i")).toHaveCount(5);
  } else {
    await expect(nav(page).locator(".todo-nav-next")).toBeHidden();
  }
  await expectNoSideScroll(page);
});

test("the button opens the whole list in a pop-up; a line opened there is told as from the menu", async ({ page }) => {
  const sent = await setUp(page, { todo: HALF });
  await page.goto("/progress.html");
  await nav(page).click();
  await expect(pop(page)).toBeVisible();
  await expect(pop(page).locator(".todo-pop-title")).toHaveText("Your to-do today");
  await expect(pop(page).locator(".todo-pop-meta")).toHaveText("2 of 5 done · about 8 min");
  await expect(pop(page).locator(".todo-item")).toHaveCount(5);
  await expect(pop(page).locator(".todo-item.is-next a")).toBeFocused();
  await expect(pop(page).getByRole("link", { name: "Open Today" })).toHaveAttribute("href", "index.html#todo");
  await page.keyboard.press("Escape");
  await expect(pop(page)).toBeHidden();
  await nav(page).click();
  await pop(page).getByRole("button", { name: "Close" }).click();
  await expect(pop(page)).toBeHidden();
  // A line of another page is a link there, logged as opened from the menu.
  await nav(page).click();
  await pop(page).locator('.todo-item[data-key="learn"] a').click();
  await page.waitForURL(/learn\.html/);
  await expect.poll(() => sent.opened).toContainEqual({ key: "learn", from: "nav" });
});

test("on Today, Show it on Today opens the list on the page and goes to it", async ({ page }) => {
  await setUp(page, { todo: HALF });
  await page.goto("/");
  await expect(card(page)).toHaveClass(/is-folded/);
  await nav(page).click();
  await pop(page).getByRole("button", { name: "Show it on Today" }).click();
  await expect(pop(page)).toBeHidden();
  await expect(rows(page)).toHaveCount(5);
  await expect.poll(() => page.evaluate(() => document.activeElement && document.activeElement.id)).toBe("todo");
});

test("all done: the button says so, and the pop-up shows what moved; no list: no button", async ({ page }) => {
  await setUp(page, { todo: ALL_DONE });
  await page.goto("/settings.html");
  await expect(nav(page)).toHaveClass(/is-all-done/);
  await expect(nav(page)).toHaveAttribute("aria-label", "Your to-do: all done for today. Open the list.");
  await nav(page).click();
  await expect(pop(page).locator(".todo-pop-title")).toHaveText("Day done!");
  await expect(pop(page).locator(".todo-pop-moved li")).toHaveText(ALL_DONE.moved);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await setUp(page, { todo: null });
  await page.goto("/settings.html");
  await expect(page.locator(".site-header .settings-link")).toBeVisible();
  await expect(nav(page)).toHaveCount(0);
});

test("a line that ticks on Today updates the button too", async ({ page }) => {
  const sent = await setUp(page, { todo: MORNING });
  await page.goto("/");
  await expect(nav(page).locator(".todo-nav-count")).toHaveText("0/5");
  sent.next = HALF;
  await page.evaluate(() => document.dispatchEvent(new CustomEvent("todo:refresh")));
  await expect(nav(page).locator(".todo-nav-count")).toHaveText("2/5");
});

for (const scheme of ["light", "dark"]) {
  test(`pictures of the to-do in the menu and its pop-up (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await setUp(page, { todo: HALF });
    await page.goto("/words.html");
    await expect(nav(page)).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(nav(page)).toHaveScreenshot(`todo-nav-${scheme}.png`, { animations: "disabled" });
    await nav(page).click();
    await expect(pop(page)).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(pop(page)).toHaveScreenshot(`todo-pop-${scheme}.png`, { animations: "disabled" });
  });
}

// ---- Then and now on the "Day done!" card (public/then-now.js) ----
// The server (todo-store.js) sends `thenNow` with the finished to-do: my old sentence next to the one I passed
// with today, for the newest skill passed today that has a pair. It sits under "What moved today".
const PAIR = {
  skillId: "c1-example-comment",
  item: "comment",
  itemName: "Say what it proves, and why",
  sameTopic: true,
  then: { label: "21 Oct", sentence: "This shows that technology has improved his life." },
  now: { sentence: "This shows that the calls give him a sense of belonging, because he still feels part of the family." },
  changed: [{ start: 16, end: 98 }],
};
const ALL_DONE_PAIR = { ...ALL_DONE, thenNow: PAIR };

test("Day done: the old sentence next to today's, under What moved today and before Want more?", async ({ page }) => {
  await setUp(page, { todo: ALL_DONE_PAIR });
  await page.goto("/");
  const then = card(page).locator(".then-now");
  await expect(then).toBeVisible();
  await expect(then.locator(".then-now-title")).toHaveText("Then and now");
  await expect(then.locator(".then-now-title")).toHaveJSProperty("tagName", "H3"); // it sits under "What moved today" (an h3)
  await expect(then.locator(".tn-then .tn-when")).toHaveText("21 Oct");
  await expect(then.locator(".tn-then p")).toHaveText(PAIR.then.sentence);
  await expect(then.locator(".tn-now .tn-when")).toHaveText("Today");
  await expect(then.locator(".tn-now p")).toHaveText(PAIR.now.sentence);
  await expect(then.locator(".tn-new")).toHaveText("the calls give him a sense of belonging, because he still feels part of the family");
  await expect(then.locator(".tn-note")).toHaveText("Same idea, now said like a C1 writer. That is your progress, in your own words.");
  // Order inside the card: What moved today, then the pair, then Want more?.
  expect(await page.evaluate(() => [...document.querySelector("#todo").children].map((el) => el.className.split(" ")[0]).filter((c) => ["todo-moved", "then-now", "todo-more"].includes(c)))).toEqual(["todo-moved", "then-now", "todo-more"]);
  await expectNoSideScroll(page);
});

test("Day done: no pair, no card (the card is exactly as before)", async ({ page }) => {
  await setUp(page, { todo: ALL_DONE });
  await page.goto("/");
  await expect(card(page)).toHaveClass(/is-all-done/);
  await expect(card(page).locator(".then-now")).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await setUp(page, { todo: { ...ALL_DONE, thenNow: null } });
  await page.evaluate(() => localStorage.clear()); // so the card starts open again (it is folded after the first look)
  await page.reload();
  await expect(card(page)).toHaveClass(/is-all-done/);
  await expect(card(page).locator(".then-now")).toHaveCount(0);
});

test("Day done: a B2 learner reads B2, and a pair on another topic says 'same skill'", async ({ page }) => {
  await setUp(page, { todo: { ...ALL_DONE_PAIR, level: "B2" } });
  await page.goto("/");
  await expect(card(page).locator(".tn-note")).toHaveText("Same idea, now said like a B2 writer. That is your progress, in your own words.");
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await setUp(page, { todo: { ...ALL_DONE, thenNow: { ...PAIR, sameTopic: false } } });
  await page.reload();
  await expect(card(page).locator(".tn-note")).toHaveText("Same skill, now said like a C1 writer. That is your progress, in your own words.");
});

test("Day done: the pair stays after the card is folded and opened again", async ({ page }) => {
  await setUp(page, { todo: ALL_DONE_PAIR });
  await page.goto("/");
  await expect(card(page).locator(".then-now")).toBeVisible();
  await page.reload(); // shown open once, then folded
  await expect(card(page)).toHaveClass(/is-folded/);
  await card(page).locator("button.todo-fold").click();
  await expect(card(page).locator(".then-now .tn-now p")).toHaveText(PAIR.now.sentence);
});

test("Day done: label beside the sentence on a wide screen, above it on a phone", async ({ page }) => {
  await setUp(page, { todo: ALL_DONE_PAIR });
  await page.goto("/");
  await expect(card(page).locator(".then-now")).toBeVisible();
  const { label, sentence } = await page.evaluate(() => {
    const row = document.querySelector("#todo .then-now .tn-then");
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    return { label: box(row.querySelector(".tn-when")), sentence: box(row.querySelector("p")) };
  });
  if (page.viewportSize().width > 560) {
    expect(sentence.x).toBeGreaterThan(label.x + label.width - 1);
    expect(Math.abs(sentence.y - label.y)).toBeLessThan(12);
  } else {
    expect(sentence.y).toBeGreaterThanOrEqual(label.y + label.height - 1);
    expect(Math.abs(sentence.x - label.x)).toBeLessThan(2);
  }
  await expectNoSideScroll(page);
});

for (const scheme of ["light", "dark"]) {
  test(`picture of the Day done card with Then and now (${scheme})`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: scheme });
    fs.mkdirSync(OUT, { recursive: true });
    await setUp(page, { todo: ALL_DONE_PAIR });
    await page.goto("/");
    await expect(card(page).locator(".then-now")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(0, 0);
    await expect(card(page)).toHaveScreenshot(`todo-then-now-${scheme}.png`, { animations: "disabled" });
    await page.screenshot({ path: path.join(OUT, `then-now-${testInfo.project.name}-${scheme}.png`), clip: await clipTop(page) });
  });
}
