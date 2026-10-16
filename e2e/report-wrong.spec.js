// Browser tests for the "Helpful" / "Not helpful" buttons (public/report-wrong.js), at phone
// (360px) and desktop (1280px) width: on every Today spot (a "What to fix" item, a met point,
// a numbered C1 change, a hint) and on Free write (a note on my writing, a guided-fix hint).
// The checks, hints and votes are faked in the browser, so the AI is never called and nothing
// is saved on the shared test server.
const { test, expect } = require("@playwright/test");

const TEXT = "Online shopping destroys small shops in every town.";

const C1_VERSION = {
  text: "The rapid rise of online shopping is forcing small shops to close in many towns.",
  changes: [
    { from: "Online shopping", to: "The rapid rise of online shopping", why: "The subject now holds a whole idea, not just a name." },
    { from: "destroys small shops in every town", to: "is forcing small shops to close in many towns", why: "This is more exact and does not overstate the claim." },
  ],
};

// A check answer shaped like the server's. A "not yet" has one other issue; a pass has the C1 version.
function checkAnswer({ passed }) {
  return {
    taskId: "task-1", tries: 1, triesLeft: passed ? 0 : 2, hintItem: passed ? null : "noun-phrase", passed, passDays: passed ? 1 : 0,
    secure: false, wordNote: null, c1Available: true,
    result: {
      verdicts: [
        passed
          ? { id: "noun-phrase", verdict: "met", evidence: "Online shopping", reason: "Your subject packs a whole idea into a few words.", how_to_fix: "", example: "" }
          : { id: "noun-phrase", verdict: "not_yet", evidence: "Online shopping", reason: "Your sentence starts with a simple name for the topic.", how_to_fix: "Put a describing word and a change in front of your topic.", example: "The steady decline of local cinemas has left many villages without a meeting place." },
        { id: "says-something", verdict: "met", evidence: "destroys small shops", reason: "You say what the idea has changed.", how_to_fix: "", example: "" },
        { id: "readable", verdict: "met", evidence: TEXT, reason: "One complete, easy sentence.", how_to_fix: "", example: "" },
        { id: "accuracy", verdict: "met", evidence: "in every town", reason: "No mistakes a reader would notice.", how_to_fix: "", example: "" },
      ],
      on_topic: { verdict: "met", reason: "You write about online shopping." },
      other_issues: passed ? [] : [{ pattern: "other", title: "Claim too strong", quote: "every town", explanation: "Your claim is stronger than most readers would accept.", how_to_fix: "Make the claim smaller.", example: "Late trains annoy many commuters.", correct: "in many towns" }],
      mistakes: [], correct_uses: [], small_things: [],
      summary: passed ? "The idea is packed into a noun phrase." : "The sentence still starts from a simple noun.",
      ...(passed ? { c1_version: C1_VERSION } : {}),
    },
  };
}

// Fakes the profile, the check, the hints and the votes. "votes" keeps what the page sent to
// /api/report; "failVotes.on" makes the next votes fail.
async function setUpToday(page, answer) {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/today/check", (route) => route.fulfill({ json: answer }));
  await page.route("**/api/today/hint", (route) => route.fulfill({ json: { rung: 1, hint: "Look at how your sentence begins.", lastRung: false, itemId: "noun-phrase" } }));
  return fakeVotes(page);
}

async function fakeVotes(page) {
  const votes = [];
  const fail = { on: false };
  await page.route("**/api/report", async (route) => {
    if (fail.on) return route.fulfill({ status: 500, json: { error: "Something went wrong on the server. Check the server window." } });
    votes.push(route.request().postDataJSON());
    await route.fulfill({ json: { saved: true } });
  });
  return { votes, fail };
}

async function checkMyWriting(page) {
  await page.goto("/");
  await expect(page.locator("#skill-title")).not.toBeEmpty();
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toBeVisible();
}

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

const THANKS = "Thanks, saved. It does not change your result.";

test("Today: a 'What to fix' item has the two buttons; Helpful saves at once", async ({ page }) => {
  const { votes } = await setUpToday(page, checkAnswer({ passed: false }));
  await checkMyWriting(page);
  const first = page.locator('.item[data-k="c-noun-phrase"] .fb');
  await expect(first.getByRole("button", { name: "Helpful", exact: true })).toBeVisible();
  await expect(first.getByRole("button", { name: "Not helpful", exact: true })).toBeVisible();
  await expect(first.getByRole("button", { name: "Helpful", exact: true })).toHaveAttribute("aria-pressed", "false");

  await first.getByRole("button", { name: "Helpful", exact: true }).click();
  await expect(first.getByRole("button", { name: "✓ Helpful" })).toHaveAttribute("aria-pressed", "true");
  await expect(first.locator(".fb-status")).toHaveText(THANKS);
  expect(votes).toEqual([{ where: "feedback", taskId: "task-1", itemId: "c-noun-phrase", vote: "helpful" }]);
  await expectNoSideScroll(page);
});

test("Today: Not helpful opens a box with the reasons and a note, and Send saves the vote", async ({ page }) => {
  const { votes } = await setUpToday(page, checkAnswer({ passed: false }));
  await checkMyWriting(page);
  const first = page.locator('.item[data-k="c-noun-phrase"] .fb');
  const box = first.locator(".fb-box");
  await expect(box).toBeHidden();
  await first.getByRole("button", { name: "Not helpful", exact: true }).click();
  await expect(box).toBeVisible();
  await expect(box.getByRole("radio")).toHaveCount(3); // hints get a fourth
  await expect(box.getByLabel("The coach got this wrong")).toBeVisible();
  await expect(box.getByLabel("I don't understand it")).toBeVisible();
  await expect(box.getByLabel("Something else")).toBeVisible();

  // A reason is needed before Send.
  await box.getByRole("button", { name: "Send" }).click();
  await expect(box.locator(".fb-problem")).toHaveText("Choose what was wrong with it, then press Send.");
  expect(votes).toEqual([]);

  await box.getByLabel("I don't understand it").check();
  await box.getByLabel("Anything to add? (optional)").fill("What is a noun phrase?");
  await box.getByRole("button", { name: "Send" }).click();
  await expect(box).toBeHidden();
  await expect(first.getByRole("button", { name: "✓ Not helpful" })).toHaveAttribute("aria-pressed", "true");
  await expect(first.locator(".fb-status")).toHaveText(THANKS);
  expect(votes).toEqual([{ where: "feedback", taskId: "task-1", itemId: "c-noun-phrase", vote: "not_helpful", reason: "dont_understand", note: "What is a noun phrase?" }]);
});

test("Today: Cancel closes the box; tapping the other button changes the vote", async ({ page }) => {
  const { votes } = await setUpToday(page, checkAnswer({ passed: false }));
  await checkMyWriting(page);
  const first = page.locator('.item[data-k="c-noun-phrase"] .fb');
  await first.getByRole("button", { name: "Not helpful", exact: true }).click();
  await first.getByRole("button", { name: "Cancel" }).click();
  await expect(first.locator(".fb-box")).toBeHidden();
  await expect(first.getByRole("button", { name: "Not helpful", exact: true })).toBeFocused();
  expect(votes).toEqual([]);

  await first.getByRole("button", { name: "Helpful", exact: true }).click();
  await expect(first.getByRole("button", { name: "✓ Helpful" })).toBeVisible();
  await first.getByRole("button", { name: "Not helpful", exact: true }).click();
  await first.getByLabel("The coach got this wrong").check();
  await first.getByRole("button", { name: "Send" }).click();
  await expect(first.getByRole("button", { name: "✓ Not helpful" })).toBeVisible();
  await expect(first.getByRole("button", { name: "Helpful", exact: true })).toHaveAttribute("aria-pressed", "false");
  expect(votes.map((v) => v.vote)).toEqual(["helpful", "not_helpful"]);
});

test("Today: a failed send shows a calm line and keeps my choice", async ({ page }) => {
  const { votes, fail } = await setUpToday(page, checkAnswer({ passed: false }));
  await checkMyWriting(page);
  const first = page.locator('.item[data-k="c-noun-phrase"] .fb');
  await first.getByRole("button", { name: "Not helpful", exact: true }).click();
  await first.getByLabel("Something else").check();
  await first.getByLabel("Anything to add? (optional)").fill("My note");
  fail.on = true;
  await first.getByRole("button", { name: "Send" }).click();
  await expect(first.locator(".fb-problem")).toContainText("Something went wrong");
  await expect(first.locator(".fb-box")).toBeVisible();
  await expect(first.getByLabel("Something else")).toBeChecked();
  await expect(first.getByLabel("Anything to add? (optional)")).toHaveValue("My note");
  await expect(first.getByRole("button", { name: "Not helpful", exact: true })).toHaveAttribute("aria-pressed", "false");

  fail.on = false;
  await first.getByRole("button", { name: "Send" }).click();
  await expect(first.getByRole("button", { name: "✓ Not helpful" })).toBeVisible();
  expect(votes).toHaveLength(1);

  // Helpful that cannot be saved: calm line, button not marked.
  const other = page.locator('.item[data-k="o-0"]');
  await other.locator(".item-toggle").click();
  fail.on = true;
  await other.locator(".fb").getByRole("button", { name: "Helpful", exact: true }).click();
  await expect(other.locator(".fb-status")).toContainText("Something went wrong");
  await expect(other.locator(".fb").getByRole("button", { name: "Helpful", exact: true })).toHaveAttribute("aria-pressed", "false");
});

test("Today: the other issue, the folded met points and a hint all have the buttons", async ({ page }) => {
  const { votes } = await setUpToday(page, checkAnswer({ passed: false }));
  await checkMyWriting(page);

  // Number 2 is folded until I tap its title.
  const other = page.locator('.item[data-k="o-0"]');
  await other.locator(".item-toggle").click();
  await other.locator(".fb").getByRole("button", { name: "Not helpful", exact: true }).click();
  await other.getByLabel("The coach got this wrong").check();
  await other.getByRole("button", { name: "Send" }).click();
  await expect(other.getByRole("button", { name: "✓ Not helpful" })).toBeVisible();

  // The met points are in the folded row.
  const metRow = page.locator("details.met-row");
  await metRow.locator("summary").click();
  await expect(metRow.locator(".fb")).toHaveCount(4); // two checklist points, the accuracy line and on topic
  await metRow.locator(".fb").first().getByRole("button", { name: "Helpful", exact: true }).click();

  // A hint: a fourth reason, only for hints.
  await page.getByRole("button", { name: "Get a hint" }).click();
  const hint = page.locator(".hints li .fb");
  await expect(hint).toHaveCount(1);
  await hint.getByRole("button", { name: "Not helpful", exact: true }).click();
  await expect(hint.getByRole("radio")).toHaveCount(4);
  await hint.getByLabel("It gives away the answer").check();
  await hint.getByRole("button", { name: "Send" }).click();
  await expect(hint.getByRole("button", { name: "✓ Not helpful" })).toBeVisible();

  expect(votes).toEqual([
    { where: "feedback", taskId: "task-1", itemId: "o-0", vote: "not_helpful", reason: "got_it_wrong", note: "" },
    { where: "feedback", taskId: "task-1", itemId: "c-says-something", vote: "helpful" },
    { where: "hint", taskId: "task-1", itemId: "noun-phrase", rung: 1, hintText: "Look at how your sentence begins.", vote: "not_helpful", reason: "gives_away_answer", note: "" },
  ]);
  await expectNoSideScroll(page);
});

test("Today: after a pass, each good point and each numbered C1 change has the buttons", async ({ page }) => {
  const { votes } = await setUpToday(page, checkAnswer({ passed: true }));
  await checkMyWriting(page);
  const didWell = page.locator(".did-well");
  await expect(didWell.locator(".fb")).toHaveCount(3);
  await didWell.locator(".fb").nth(1).getByRole("button", { name: "Helpful", exact: true }).click();

  const c1 = page.locator(".c1-version .c1-change");
  await expect(c1).toHaveCount(2);
  await expect(c1.locator(".fb")).toHaveCount(2);
  await c1.nth(1).locator(".fb").getByRole("button", { name: "Not helpful", exact: true }).click();
  await c1.nth(1).getByLabel("Something else").check();
  await c1.nth(1).getByRole("button", { name: "Send" }).click();
  await expect(c1.nth(1).getByRole("button", { name: "✓ Not helpful" })).toBeVisible();
  expect(votes).toEqual([
    { where: "feedback", taskId: "task-1", itemId: "c-says-something", vote: "helpful" },
    { where: "c1_change", taskId: "task-1", changeIndex: 1, vote: "not_helpful", reason: "something_else", note: "" },
  ]);
  await expectNoSideScroll(page);
});

// ---- Free write ----

const ANALYSIS = {
  band: "solid B2",
  band_evidence: "Clear points with a few slips.",
  strengths: ["Clear linking words"],
  issues: [
    { pattern: "missing_article", quote: "Government should act", sentence: "Government should act now.", explanation: "Add the before Government." },
    { pattern: "word_order", quote: "never I", sentence: "Never I go there.", explanation: "Put the helper verb first." },
  ],
};

async function setUpFreeWrite(page) {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/analyze", (route) => route.fulfill({ json: ANALYSIS }));
  await page.route("**/api/hint", (route) => route.fulfill({ json: { rung: 1, hint: "Look at the start of the sentence.", lastRung: false } }));
  await page.addInitScript(() => { try { localStorage.clear(); } catch {} });
  return fakeVotes(page);
}

const ESSAY = "Government should act now. Never I go there. " + "More words to reach the minimum. ".repeat(5);

async function checkEssay(page) {
  await page.goto("/write.html");
  await page.locator("#essay").fill(ESSAY);
  await page.getByRole("button", { name: "Check my writing" }).click();
  await expect(page.locator("#band")).toHaveText("solid B2");
}

test("Free write: each note on my writing and each guided-fix hint has the buttons", async ({ page }) => {
  const { votes } = await setUpFreeWrite(page);
  await checkEssay(page);
  const notes = page.locator("#issues .note");
  await expect(notes).toHaveCount(2);
  await expect(notes.locator(".fb")).toHaveCount(2);
  // On a note the two buttons are folded behind one quiet link.
  await expect(notes.first().getByRole("button", { name: "Helpful", exact: true })).toBeHidden();
  await notes.first().getByRole("button", { name: "Rate this note" }).click();
  await expect(notes.first().getByRole("button", { name: "Helpful", exact: true })).toBeFocused();
  await notes.first().locator(".fb").getByRole("button", { name: "Helpful", exact: true }).click();
  await expect(notes.first().getByRole("button", { name: "✓ Helpful" })).toBeVisible();

  // One note at a time: open note 2 to rate it.
  await notes.nth(1).locator(".note-toggle").click();
  await notes.nth(1).getByRole("button", { name: "Rate this note" }).click();
  await notes.nth(1).locator(".fb").getByRole("button", { name: "Not helpful", exact: true }).click();
  await expect(notes.nth(1).getByRole("radio")).toHaveCount(3);
  await notes.nth(1).getByLabel("The coach got this wrong").check();
  await notes.nth(1).getByRole("button", { name: "Send" }).click();
  await expect(notes.nth(1).getByRole("button", { name: "✓ Not helpful" })).toBeVisible();

  // A guided-fix hint on the first note.
  const first = notes.first();
  await first.locator(".note-toggle").click();
  await first.getByRole("button", { name: "Fix it step by step" }).click();
  await first.getByRole("button", { name: "Show hint 1 of 4" }).click();
  const hint = first.locator(".hint .fb");
  await expect(hint).toHaveCount(1);
  await hint.getByRole("button", { name: "Not helpful", exact: true }).click();
  await expect(hint.getByRole("radio")).toHaveCount(4);
  await hint.getByLabel("It gives away the answer").check();
  await hint.getByRole("button", { name: "Send" }).click();
  await expect(hint.getByRole("button", { name: "✓ Not helpful" })).toBeVisible();

  expect(votes.map((v) => [v.where, v.vote, v.reason])).toEqual([
    ["free_write_issue", "helpful", undefined],
    ["free_write_issue", "not_helpful", "got_it_wrong"],
    ["free_write_hint", "not_helpful", "gives_away_answer"],
  ]);
  expect(votes[0].issue).toMatchObject({ pattern: "missing_article", quote: "Government should act" });
  expect(votes[0].text).toBe(ESSAY);
  expect(votes[2]).toMatchObject({ rung: 1, hintText: "Look at the start of the sentence." });
  expect(votes[2].issue.sentence).toBe("Government should act now.");
  await expectNoSideScroll(page);
});

// ---- Screenshots of the open box ----

for (const scheme of ["light", "dark"]) {
  test.describe(scheme, () => {
    test.use({ colorScheme: scheme });

    test("screenshot: the open box under a Today item (" + scheme + ")", async ({ page }, info) => {
      await setUpToday(page, checkAnswer({ passed: false }));
      await checkMyWriting(page);
      const item = page.locator('.item[data-k="c-noun-phrase"]');
      await item.locator(".fb").getByRole("button", { name: "Not helpful", exact: true }).click();
      await item.getByLabel("The coach got this wrong").check();
      await item.getByLabel("Anything to add? (optional)").fill("The sentence already has a describing word.");
      await expect(item).toHaveScreenshot("report-box-today-" + scheme + ".png");
      void info;
    });

    test("screenshot: the buttons after a vote, on a Free write note (" + scheme + ")", async ({ page }) => {
      await setUpFreeWrite(page);
      await checkEssay(page);
      const note = page.locator("#issues .note").first();
      await note.getByRole("button", { name: "Rate this note" }).click();
      await note.locator(".fb").getByRole("button", { name: "Not helpful", exact: true }).click();
      await note.getByLabel("I don't understand it").check();
      await expect(note).toHaveScreenshot("report-box-free-write-" + scheme + ".png");
    });
  });
}
