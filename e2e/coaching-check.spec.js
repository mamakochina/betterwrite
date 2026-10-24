// Browser tests for the coaching check changes of 2026-10-22 (COACHING-CHECK.md) on the Today page, at
// phone (360px) and desktop (1280px) width: what the check looks at (M1), one entry for one weakness (S2),
// "I don't understand" (M3), the example open from try 2 and after a Not helpful (S6), the help log (S16),
// words for a vocabulary point (S4), a new idea in the C1 version (S12), and the spacing of my text (F5).
// The checks and the new routes are faked in the browser, so the AI is never called.
const { test, expect } = require("@playwright/test");

const TEXT = "Online shopping destroys small shops in every town.";

function verdicts(overrides = {}) {
  const base = [
    { id: "noun-phrase", verdict: "not_yet", evidence: "Online shopping", reason: "Your sentence starts with a simple name for the topic, not a full idea.", how_to_fix: "Put a describing word and a change in front of your topic.", example: "The steady decline of local cinemas has left many villages without a meeting place." },
    { id: "says-something", verdict: "met", evidence: "destroys small shops", reason: "You say what the idea has changed.", how_to_fix: "", example: "" },
    { id: "readable", verdict: "met", evidence: TEXT, reason: "One complete, easy sentence.", how_to_fix: "", example: "" },
    { id: "accuracy", verdict: "met", evidence: "in every town", reason: "No mistakes a reader would notice.", how_to_fix: "", example: "" },
  ];
  return base.map((v) => ({ ...v, ...(overrides[v.id] || {}) }));
}

function answer({ tries = 1, result = {}, extra = {} } = {}) {
  return {
    taskId: "task-1",
    tries,
    triesLeft: 5 - tries,
    hintItem: "noun-phrase",
    passed: false,
    passDays: 0,
    secure: false,
    wordNote: null,
    c1Available: true,
    result: {
      verdicts: verdicts(),
      on_topic: { verdict: "met", reason: "You write about online shopping." },
      other_issues: [],
      mistakes: [],
      correct_uses: [],
      summary: "The sentence still starts from a simple noun.",
      small_things: [],
      ...result,
    },
    ...extra,
  };
}

async function setUp(page, checks) {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  const sent = { checks: [], log: [], explain: [], reports: [] };
  let at = 0;
  await page.route("**/api/today/check", async (route) => {
    sent.checks.push(JSON.parse(route.request().postData()));
    const next = checks[Math.min(at++, checks.length - 1)];
    await route.fulfill({ json: typeof next === "function" ? next() : next });
  });
  await page.route("**/api/log/help", async (route) => {
    sent.log.push(JSON.parse(route.request().postData()));
    await route.fulfill({ json: { ok: true, saved: true } });
  });
  await page.route("**/api/report", async (route) => {
    sent.reports.push(JSON.parse(route.request().postData()));
    await route.fulfill({ json: { saved: true } });
  });
  return sent;
}

async function check(page, text = TEXT) {
  await page.goto("/");
  await page.locator("#draft").fill(text);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-box")).toBeVisible();
}

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

// ---- M1: what the check looks at ----

test("M1: the skill card says what the check looks at, before I write: the point names and two fixed lines", async ({ page }, testInfo) => {
  await setUp(page, [answer()]);
  await page.goto("/");
  const phone = testInfo.project.name === "phone";
  const toggle = page.locator("#check-looks-toggle");
  await expect(toggle).toHaveText("What the check looks at");
  await expect(page.locator("#skill-more")).toHaveAttribute("open", ""); // open on arrival
  if (phone) {
    // Folded on a phone: one tap opens it.
    await expect(page.locator("#check-looks-list")).toBeHidden();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const items = page.locator("#check-looks-list li");
  await expect(items).toHaveText([
    "Start with the idea as a noun",
    "Say what it causes or changes",
    "Keep it one clear sentence",
    "Few slips, none that blocks meaning",
    "On the topic",
  ]);
  // It sits after the Tip and before the Useful language, in the same card.
  const order = await page.evaluate(() => [...document.querySelectorAll("#skill .more-body > *")].filter((n) => n.matches("#tip, #check-looks, #phrases")).map((n) => n.id));
  expect(order).toEqual(["tip", "check-looks", "phrases"]);
  await toggle.click();
  await expect(page.locator("#check-looks-list")).toBeHidden();
  await expectNoSideScroll(page);
});

// ---- S2: one weakness, one entry ----

test("S2: two points that failed on the same words are ONE entry that names both; both still count", async ({ page }) => {
  const two = answer({
    result: {
      verdicts: verdicts({
        "noun-phrase": { verdict: "not_yet", evidence: "Online shopping destroys", reason: "The subject is a plain name and no idea." },
        "says-something": { verdict: "not_yet", evidence: "Online shopping destroys", reason: "Same problem as Start with the idea as a noun.", same_as: "noun-phrase" },
      }),
    },
  });
  await setUp(page, [two]);
  await check(page);
  await expect(page.locator(".items .item")).toHaveCount(1);
  await expect(page.locator(".items .item h3")).toHaveText("Start with the idea as a noun + Say what it causes or changes");
  // The count still holds both (3 of 5 points are right: two are not), and there is one thing to fix.
  await expect(page.locator(".verdict-lead")).toHaveText("Nearly there! 3 of 5 points already meet C1. One to fix: Start with the idea as a noun + Say what it causes or changes.");
});

// ---- M3: I don't understand ----

test("M3: 'I don't understand' explains a point another way, up to 3 times, with a folded vote on each reply", async ({ page }) => {
  const sent = await setUp(page, [answer()]);
  let n = 0;
  await page.route("**/api/today/explain", async (route) => {
    sent.explain.push(JSON.parse(route.request().postData()));
    const index = n++;
    await route.fulfill({ json: { key: "c-noun-phrase", answer: "Look at 'Online shopping': it names a topic. Reply number " + (index + 1) + ".", fallback: false, index, left: 2 - index } });
  });
  await check(page);
  const ask = page.getByRole("button", { name: "I don't understand" });
  await expect(ask).toBeVisible();
  await ask.click();
  const replies = page.locator(".explain-reply");
  await expect(replies).toHaveCount(1);
  await expect(replies.first()).toContainText("Another way");
  await expect(replies.first()).toContainText("Reply number 1.");
  expect(sent.explain).toEqual([{ taskId: "task-1", key: "c-noun-phrase" }]);
  // A folded vote on the reply: one link, then Helpful / Not helpful, sent as where: explain.
  await replies.first().getByRole("button", { name: "Rate this" }).click();
  await replies.first().getByRole("button", { name: "Helpful", exact: true }).click();
  await expect.poll(() => sent.reports.length).toBe(1);
  expect(sent.reports[0]).toMatchObject({ where: "explain", vote: "helpful", taskId: "task-1", itemId: "c-noun-phrase", explainIndex: 0 });
  await ask.click();
  await ask.click();
  await expect(replies).toHaveCount(3);
  await expect(ask).toBeHidden();
  await expectNoSideScroll(page);
});

test("M3: an error from the server is shown under the button and the button stays", async ({ page }) => {
  await setUp(page, [answer()]);
  await page.route("**/api/today/explain", (route) => route.fulfill({ status: 429, json: { error: "That is 3 explanations of this point." } }));
  await check(page);
  const ask = page.getByRole("button", { name: "I don't understand" });
  await ask.click();
  await expect(page.locator(".explain-status")).toHaveText("That is 3 explanations of this point.");
  await expect(ask).toBeVisible();
  await expect(ask).toBeEnabled();
});

test("M3: the replies already given come back with the saved result", async ({ page }) => {
  const saved = answer({ result: { explained: { "c-noun-phrase": [{ answer: "Saved reply: look at 'Online shopping'." }] } } });
  await setUp(page, [saved]);
  await check(page);
  await expect(page.locator(".explain-reply")).toHaveCount(1);
  await expect(page.locator(".explain-reply")).toContainText("Saved reply");
});

// ---- S6 and S16: the example opens earlier, and the help I open is logged ----

test("S6: the example is closed on try 1 and opens by itself from try 2", async ({ page }) => {
  await setUp(page, [answer({ tries: 2 })]);
  await check(page);
  const first = page.locator('.item[data-k="c-noun-phrase"]');
  await expect(first.locator(".example")).toBeVisible();
  await expect(first.getByRole("button", { name: "See an example" })).toBeHidden();
});

test("S6: the example is closed on try 1, opens after a Not helpful vote on the point, and my own clicks are logged (S16)", async ({ page }) => {
  const sent = await setUp(page, [answer()]);
  await check(page);
  const first = page.locator('.item[data-k="c-noun-phrase"]');
  await expect(first.locator(".example")).toBeHidden();
  await first.getByRole("button", { name: "Not helpful" }).click();
  await first.getByLabel("I don't understand it").check();
  await first.getByRole("button", { name: "Send" }).click();
  await expect(first.locator(".example")).toBeVisible();
  expect(sent.reports[0]).toMatchObject({ where: "feedback", vote: "not_helpful", reason: "dont_understand" });
  // Opened by itself after a vote: not logged as something I opened.
  expect(sent.log.filter((l) => l.what === "example")).toEqual([]);
});

test("S16: opening an example or the right words by my own click logs which help it was, once", async ({ page }) => {
  const sent = await setUp(page, [answer({ result: { other_issues: [{ pattern: "other", title: "Claim too strong", quote: "every town", explanation: "Your claim is stronger than most readers accept.", how_to_fix: "Make the claim smaller.", example: "Late trains annoy many commuters.", correct: "in many towns" }] } })]);
  await check(page);
  const first = page.locator('.item[data-k="c-noun-phrase"]');
  await first.getByRole("button", { name: "See an example" }).click();
  await expect.poll(() => sent.log.length).toBeGreaterThan(0);
  expect(sent.log).toContainEqual({ taskId: "task-1", itemId: "c-noun-phrase", what: "example" });
  // The "Ask yourself" questions of an open point count as opened too (once).
  const askLogged = sent.log.filter((l) => l.what === "ask_yourself").length;
  expect(askLogged).toBeLessThanOrEqual(1);
  await page.locator('.item[data-k="o-0"] .item-toggle').click();
  await page.locator('.item[data-k="o-0"]').getByRole("button", { name: "Show the right words" }).click();
  await expect.poll(() => sent.log.some((l) => l.what === "right_words" && l.itemId === "o-0")).toBe(true);
  expect(sent.log.filter((l) => l.what === "example" && l.itemId === "c-noun-phrase")).toHaveLength(1);
});

// ---- S4: words for a vocabulary point ----

test("S4: a vocabulary point that is not yet offers up to 3 words for the topic to save; nothing for another point", async ({ page }) => {
  await page.route("**/api/today", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.skill.checklist[0].vocab = true; // as if "Turn the action into one idea" were a word point
    await route.fulfill({ json: data });
  });
  const words = ["place a burden on", "a sense of belonging", "level the playing field", "foster a sense of", "widen the gap"].map((phrase, i) => ({ phrase, meaning: "Meaning " + (i + 1), saved: i === 0 }));
  let asked = null;
  await page.route("**/api/words/topic", async (route) => {
    asked = JSON.parse(route.request().postData());
    await route.fulfill({ json: { topic: asked.topic, words } });
  });
  await page.route("**/api/words/save", (route) => route.fulfill({ json: { phrase: "a sense of belonging", alreadySaved: false } }));
  await setUp(page, [answer()]);
  await check(page);
  const box = page.locator('.item[data-k="c-noun-phrase"] .item-words');
  await expect(box).toBeVisible();
  await expect(box).toContainText("Words that could do this job");
  // Up to 3, the ones I have not saved first.
  await expect(box.locator("li")).toHaveCount(3);
  await expect(box.locator("li").first()).toContainText("a sense of belonging");
  expect(asked.free).toBe(true); // no AI call for this
  await box.locator("li").first().locator("button.chip").click();
  await expect(box.locator(".chip-status")).toContainText("Saved");
});

// ---- S12: a new idea in the C1 version ----

test("S12: a change that adds an idea I never wrote says so", async ({ page }) => {
  const c1 = {
    text: "The rapid rise of online shopping is forcing small shops to close in many towns, because buyers now compare prices on their phones.",
    changes: [
      { from: "Online shopping", to: "The rapid rise of online shopping", why: "The subject holds a whole idea." },
      { from: "in every town", to: "in many towns, because buyers now compare prices on their phones", why: "This idea is new: write your own reason.", adds_idea: true },
    ],
  };
  await setUp(page, [answer({ tries: 5, extra: { triesLeft: 0 }, result: { c1_version: c1 } })]);
  await check(page);
  const tags = page.locator(".c1-version .new-idea");
  await expect(tags).toHaveCount(1);
  await expect(tags).toHaveText("New idea: write your own");
  await expect(page.locator(".c1-version .changes li").nth(1)).toContainText("New idea: write your own");
  await expect(page.locator(".c1-version .changes li").first().locator(".new-idea")).toHaveCount(0);
});

// ---- F5: the spacing of my text ----

test("F5: the text I see after a check is the text that was checked, with its spacing tidied", async ({ page }) => {
  const sent = await setUp(page, [answer({ extra: { text: TEXT } })]);
  await page.goto("/");
  await page.locator("#draft").fill("Online shopping  destroys small shops in every town .");
  await page.locator("#check").click();
  await expect(page.locator(".verdict-box")).toBeVisible();
  expect(sent.checks[0].text).toBe("Online shopping  destroys small shops in every town .");
  await expect(page.locator("#draft")).toHaveValue(TEXT);
  await expect(page.locator("#annotated")).toContainText(TEXT);
});
