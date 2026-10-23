// Browser tests for the B2 level (B2-PLAN.md), at phone (360px) and desktop (1280px) width.
// A profile with target B2 gets the B2 ladder, words and checks, and every page names B2.
// Real test server (empty database, fake AI): the pages load the real B2 files. The check itself is
// faked in the browser, so the AI is never called.
// The tests run as the kept Guest profile, emptied before and after, so AYB's data on the shared
// server is never touched (the same way e2e/profiles.spec.js does it).
const { test, expect } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");

const TEXT = "Although cooking at home takes time, I enjoy it because it helps me relax.";

// The Guest with target B2: empty first, then set up like a new learner who chose B2.
async function guestOnLevel(page, level) {
  await page.request.post("/api/profiles/guest");
  await page.request.post("/api/reset");
  await page.request.put("/api/profile", { data: { targetLevel: level, goal: "General" } });
}

// The Guest back to empty (and the context back to AYB, like the profiles spec does).
test.afterEach(async ({ page }) => {
  await page.request.post("/api/profiles/guest");
  await page.request.post("/api/reset");
  await page.request.post("/api/profiles/switch", { data: { id: 1 } });
});

// A check answer shaped like the server's, for the first B2 skill (b2-joined-ideas).
function b2Check({ passed, tries = 1 }) {
  const triesLeft = passed ? 0 : 5 - tries;
  const met = (id, evidence, reason) => ({ id, verdict: "met", evidence, reason, how_to_fix: "", example: "" });
  return {
    taskId: "task-b2-1",
    tries,
    triesLeft,
    hintItem: !passed && triesLeft > 0 ? "joiner" : null,
    passed,
    passDays: passed ? 1 : 0,
    secure: false,
    wordNote: null,
    c1Available: true,
    result: {
      verdicts: [
        met("two-ideas", "takes time", "The second idea is a real surprise next to the first."),
        passed
          ? met("joiner", "Although", "Although fits the surprise between the two ideas.")
          : {
              id: "joiner", verdict: "not_yet", evidence: "and", reason: "You join the ideas with only and, which does not say how they connect.",
              how_to_fix: "Choose a joining word that shows a surprise or a reason, and put it at the start of one part.",
              example: "Although the trains are late, many people still use them.",
            },
        met("complete", TEXT, "One complete sentence with a comma in the right place."),
        met("accuracy", "helps me relax", "No mistakes a reader would notice."),
      ],
      on_topic: { verdict: "met", reason: "You write about cooking at home." },
      other_issues: [],
      mistakes: [],
      correct_uses: [],
      summary: passed ? "The two ideas are joined with a word that fits." : "The joining word does not show how the ideas connect.",
      small_things: [],
      c1_version: {
        text: "Although cooking at home takes time, I enjoy it because it helps me relax after work.",
        changes: [{ from: "helps me relax", to: "helps me relax after work", why: "A few more words make the reason more exact." }],
      },
    },
  };
}

async function fakeCheck(page, answer) {
  const sent = [];
  await page.route("**/api/today/check", async (route) => {
    sent.push(JSON.parse(route.request().postData()));
    await route.fulfill({ json: answer });
  });
  return sent;
}

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("Today: the B2 skill 1 card, the B2 journey and the B2 task", async ({ page }, testInfo) => {
  await guestOnLevel(page, "B2");
  await page.goto("/");
  await expect(page.locator("#skill-title")).toHaveText("Join two ideas in one sentence");
  await expect(page.locator("#skill")).toContainText("I can join two connected ideas in one sentence");
  await expect(page.locator("#ladder .progress-line")).toHaveText("B2 Stage 1 of 5: SentenceSkill 1 of 19");
  await expect(page.locator(".bar .tick")).toHaveCount(19);
  await expect(page.locator("#task-meta")).toHaveText("Your task: one sentence, 8 to 40 words");
  await expect(page.locator("#task em")).not.toBeEmpty();
  await expect(page.locator("#check")).toHaveText("Check my sentence");
  // No C1 skill, and no thinking card: B2 skills have no Think first.
  await expect(page.locator("body")).not.toContainText("Turn an action into one idea");
  await expect(page.locator("#think-panel")).toBeHidden();
  await expectNoSideScroll(page);

  // Pictures of the B2 Today page for the report (not screenshot baselines).
  await page.emulateMedia({ colorScheme: "light" });
  const folder = path.join(__dirname, "..", "e2e-output", "b2");
  fs.mkdirSync(folder, { recursive: true });
  await page.screenshot({ path: path.join(folder, "today-" + page.viewportSize().width + ".png"), fullPage: true });
});

test("Today: a passing check says Meets B2", async ({ page }) => {
  await guestOnLevel(page, "B2");
  const sent = await fakeCheck(page, b2Check({ passed: true }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Meets B2");
  expect(sent).toHaveLength(1);
  expect(sent[0].skillId).toBe("b2-joined-ideas");
  await expect(page.locator("body")).not.toContainText("Meets C1");
  await expectNoSideScroll(page);
});

test("Today: after a not yet the button says Show me a B2 version", async ({ page }) => {
  await guestOnLevel(page, "B2");
  await fakeCheck(page, b2Check({ passed: false }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  await expect(page.getByRole("button", { name: "Show me a B2 version" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show me a C1 version" })).toHaveCount(0);
});

test("Word bank: the core list is Core B2 phrases, with B2 phrases", async ({ page }) => {
  await guestOnLevel(page, "B2");
  await page.goto("/words.html");
  await expect(page.locator("#core-title")).toHaveText("Core B2 phrases");
  await expect(page.locator("main")).toContainText("Giving your opinion");
  await expect(page.locator("main")).not.toContainText("Core C1 phrases");
  await expectNoSideScroll(page);
});

test("Learn: today's practice shows B2 words from the B2 list", async ({ page }) => {
  await guestOnLevel(page, "B2");
  await page.goto("/learn.html");
  await expect(page.locator("main")).toContainText("Swap weak words for strong B2 ones");
  await expect(page.locator("main")).toContainText("From the B2 word list");
  // The first B2 word and the weak words it replaces.
  await expect(page.locator("main")).toContainText("essential");
  await expect(page.locator("main")).toContainText("instead of “very important”");
  await expect(page.locator("main")).not.toContainText("From the C1 word list");
  await expectNoSideScroll(page);
});

test("Free write: checks against B2, and its plan aims at 110-170 words", async ({ page }) => {
  await guestOnLevel(page, "B2");
  await page.goto("/write.html");
  await expect(page.locator(".lead")).toHaveText("Write about anything, up to 1000 words. Then check your writing against B2.");
  await expect(page.locator("#band-check")).toContainText("Take the B2 level check");
  // The plan of a developed paragraph: B2 words, six steps.
  await expect(page.locator("#fw-plan-words")).toHaveText("Together the steps make one paragraph of 110-170 words.");
  await expect(page.locator("#fw-plan > li")).toHaveCount(6);
  // Under 110 words the length note says what a developed B2 paragraph needs.
  await page.locator("#essay").fill("In my view, children should learn to swim at school.");
  await expect(page.locator("#length-note")).toHaveText("A developed B2 paragraph needs 110-170 words.");
  await expectNoSideScroll(page);
});

test("Level check: the page is the B2 level check, one essay of 140-220 words", async ({ page }) => {
  await guestOnLevel(page, "B2");
  await page.goto("/level.html");
  await expect(page.locator("h1")).toHaveText("B2 level check");
  await expect(page).toHaveTitle("BetterWrite: B2 level check");
  await expect(page.locator("main")).toContainText("B2");
  await expect(page.locator("main")).toContainText("140 to 220");
  await expect(page.locator("main")).not.toContainText("C1");
  await expectNoSideScroll(page);
});

test("Practice: a B2 profile gets the B2 practice from the real server, in B2 words and with no C1", async ({ page }, testInfo) => {
  // The real routes and the real B2 file: with no AI in this server the practice is the fixed B2 content ("a practice always works").
  const b2 = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "move-practice", "B2.json"), "utf8")).moves;
  await guestOnLevel(page, "B2");
  await page.goto("/practice.html");
  await expect(page.locator("h1")).toHaveText("Practice");
  await expect(page.locator("#page-message")).toBeHidden(); // not "There is no practice for B2 yet"
  await expect(page.locator("#others-title")).toHaveText("The moves");
  await expect(page.locator("#others details.row")).toHaveCount(8); // B2 has eight moves: no "limit" item on its ladder
  await expect(page.locator("#others details.row .pr-title").nth(3)).toHaveText("Make a clear point");
  await expect(page.locator("main")).not.toContainText("Say when it is not true");
  await expect(page.locator("main")).not.toContainText("C1");
  await expectNoSideScroll(page);

  // Start the first move: the fixed B2 examples, in B2 words, with the part that does the job in bold.
  await page.locator("#others details.row").first().locator("summary").click();
  await page.getByRole("button", { name: "Start the practice" }).first().click();
  await expect(page.locator(".pr-count")).toHaveText("Step 1 of 5");
  await expect(page.locator("#stage .learn-slip .pr-text")).toHaveCount(2);
  await expect(page.locator("#stage .learn-slip .pr-text").nth(0)).toContainText(b2.so_what.see[0].text.split(" **")[0]);
  await expect(page.locator("#stage .learn-slip .pr-text b").nth(0)).toHaveText(b2.so_what.see[0].text.match(/\*\*(.+)\*\*/)[1]);
  await expect(page.locator("main")).not.toContainText("C1");
  await expectNoSideScroll(page);

  // Spot it: a choice checked by the server's own rules; the right option is one of the B2 options.
  await page.getByRole("button", { name: "Next: Spot it" }).click();
  await expect(page.locator(".pr-count")).toHaveText("Step 2 of 5");
  const point = await page.locator("#stage .learn-slip .pr-text").first().textContent();
  const item = b2.so_what.spot.find((s) => s.point === point);
  expect(item, "the point on screen is a B2 Spot it item").toBeTruthy();
  const right = item.options.find((o) => o.kind === "move").text;
  await page.locator(".pr-option", { hasText: right }).click();
  await expect(page.locator(".learn-feedback")).toContainText("Correct.");
  await expect(page.locator(".pr-option.right")).toHaveText(right);
  await expect(page.getByRole("button", { name: "Next: Finish it" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText("C1");
  await expectNoSideScroll(page);
  await page.evaluate(() => document.fonts.ready);
  const folder = path.join(__dirname, "..", "e2e-output", "b2");
  fs.mkdirSync(folder, { recursive: true });
  await page.screenshot({ path: path.join(folder, "practice-spot-" + page.viewportSize().width + ".png"), fullPage: true, animations: "disabled" });
});

test("Settings: choosing C1 again brings back the C1 skill card, and B2 comes back too", async ({ page }) => {
  await guestOnLevel(page, "B2");
  await page.goto("/");
  await expect(page.locator("#skill-title")).toHaveText("Join two ideas in one sentence");

  // A phrase saved on B2 belongs to the profile: it is still in the Word bank on C1.
  await page.request.post("/api/words/save", { data: { source: "core", id: "b2-v-in-my-view" } });

  // Back to C1 in Settings.
  await page.goto("/settings.html");
  await page.getByLabel("C1").check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("#message")).not.toBeEmpty();
  await page.goto("/");
  await expect(page.locator("#skill-title")).toHaveText("Turn an action into one idea");
  await expect(page.locator("#ladder .progress-line")).toHaveText("C1 Stage 1 of 5: SentenceSkill 1 of 21");
  await expect(page.locator("#task-meta")).toHaveText("Your task: one sentence, 8 to 50 words");
  await expect(page.locator("body")).not.toContainText("Join two ideas in one sentence");
  await page.goto("/words.html");
  await expect(page.locator("#core-title")).toHaveText("Core C1 phrases");
  await expect(page.locator("main")).toContainText("in my view");

  // And to B2 once more: the B2 ladder is there again.
  await page.request.put("/api/profile", { data: { targetLevel: "B2", goal: "General" } });
  await page.goto("/");
  await expect(page.locator("#skill-title")).toHaveText("Join two ideas in one sentence");
  await expect(page.locator("#ladder .progress-line")).toHaveText("B2 Stage 1 of 5: SentenceSkill 1 of 19");
});

// ---- Think first and Fix it together on b2-example (COACH-SPREAD, slice 1) ----
// The Today page of b2-example is built from the real code and the real B2 files; the AI is faked in the browser
// and the coach steps run the real coach.js (see e2e/stage2-harness.js).
const { setUpStage2 } = require("./stage2-harness");

const SLEEP = "Sleep is very important for students because it affects how well they learn. For example, a student who goes to bed at midnight before an exam often forgets what he studied the day before. This shows that sleep is important for students.";
const SLEEP_SHOWS = "This shows that sleep is important for students.";
const SLEEP_FIXED = SLEEP.replace(SLEEP_SHOWS, "This shows that sleep is important for students, because tired students forget.");

function sleepResult() {
  return {
    verdicts: [
      { id: "point", verdict: "met", evidence: "Sleep is very important for students", reason: "A clear point.", fault: "", questions: [] },
      { id: "specific-example", verdict: "met", evidence: "a student who goes to bed at midnight", reason: "A reader can picture it.", fault: "", questions: [] },
      { id: "shows", verdict: "not_yet", evidence: SLEEP_SHOWS, reason: "It says the point again.", fault: "restates_point", questions: ["What happens to the student after he sleeps late?"] },
      { id: "accuracy", verdict: "met", evidence: "he studied the day before", reason: "No mistakes.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    word_upgrade: [],
    summary: "Not yet.",
  };
}

const SLEEP_MODEL = (request) => {
  const answers = {
    coach_parts: { parts: [{ ok: false, has: "" }], question: "What changed for the student?", frame: "result", replace: "", lead: "" },
    coach_answer: { answered: "yes", says: "", question: "", after: "" },
    coach_ask_yourself: { hint: "What does a tired student forget?" },
  };
  if (!answers[request.purpose]) throw new Error("No fake answer for " + request.purpose);
  return answers[request.purpose];
};
const sleepFullCheck = async (text) => {
  const result = sleepResult();
  if (text.includes("tired students forget")) result.verdicts.forEach((v) => Object.assign(v, { verdict: "met", fault: "", questions: [] }));
  return { result, passed: result.verdicts.every((v) => v.verdict === "met") };
};

test("a B2 learner: Think first, then Fix it together on b2-example, all in B2 words (never C1)", async ({ page }, testInfo) => {
  const task = await setUpStage2(page, {
    level: "B2", skillId: "b2-example", topic: "the importance of sleep", text: SLEEP, result: sleepResult(), model: SLEEP_MODEL, fullCheck: sleepFullCheck,
    version: { text: SLEEP_FIXED, changes: [{ from: SLEEP_SHOWS, to: "This shows that sleep is important for students, because tired students forget.", why: "It says why." }] },
    think: (body) => {
      const filled = body.notes.map((n) => n.trim()).filter((n) => n !== "");
      return {
        rows: filled.map((n, i) => ({ index: i, id: "r" + i, note: n, ok: true, reason: "" })),
        arrows: filled.slice(1).map((n, i) => ({ fromIndex: i, toIndex: i + 1, from: filled[i], to: n, status: "clear", questions: [] })),
        ready: filled.length >= 3, toFix: 0, reused: false, checksLeft: 4,
      };
    },
  });
  await page.goto("/");
  // Think first: its tab, its four steps in B2 words, and a skill card that names B2.
  await expect(page.locator("#skill-title")).toHaveText("Support a point with an example");
  await expect(page.getByRole("tablist")).toBeVisible();
  await expect(page.locator("#tab-think")).toContainText("Think first");
  if ((await page.locator("#tab-think").getAttribute("aria-selected")) !== "true") await page.locator("#tab-think").click();
  await expect(page.locator("#think-panel")).toBeVisible();
  await expect(page.locator(".t-q")).toHaveText(["What is your point about the topic?", "One moment a reader can picture: who, where, what happened?", "What does this moment show about your point?", "What is your point again, in a few words?"]);
  await expect(page.locator(".t-eg").first()).toContainText("Reading before bed helps people relax.");
  const notes = ["Sleep helps students learn.", "My brother stays up late and forgets his lesson.", "So he learns less when he sleeps late.", "So sleep helps students."];
  for (let i = 0; i < notes.length; i++) await page.locator("#think-note-" + i).fill(notes[i]);
  await page.getByRole("button", { name: "Check my thinking" }).click();
  await expect(page.locator("#tab-think")).toContainText("Ready");
  expect(task.thinkSent[0].skillId).toBe("b2-example");
  expect(task.thinkSent[0].notes).toEqual(notes);

  // Write and check: the Feedback tab becomes "Fix it together".
  await page.locator("#draft").fill(SLEEP);
  await page.locator("#check").click();
  await expect(page.locator(".coach")).toBeVisible();
  await expect(page.locator("#tab-feedback")).toContainText(testInfo.project.name === "phone" ? "Fix it" : "Fix it together");
  await expect(page.locator("#tab-feedback")).toContainText("Not yet · 1 point");
  await expect(page.locator(".coach .coach-head")).toHaveText("Point 1 of 1 · Say what it shows");
  await expect(page.locator(".verdict-lead")).toContainText("One idea to add.");
  await expect(page.locator(".coach .bubble.coach-says.newest .say")).toHaveText("‘This shows that sleep is important for students’ does not say what changed yet.");
  await expect(page.locator(".coach .ending-label")).toContainText("Finish your sentence like this");
  await expect(page.locator(".coach .ending .added")).toHaveText(", which means ");
  // The version is called by the level.
  await expect(page.locator(".coach").getByRole("button", { name: "Show me a B2 version (closes this task)" })).toBeVisible();
  expect(await page.locator("#today-side").innerText()).not.toMatch(/\bC1\b/);

  // "I don't know": the check's own question first, then a good answer: where the words go.
  await page.locator(".coach .bubble.coach-says.newest").getByRole("button", { name: "I don't know" }).click();
  await expect(page.locator(".coach .bubble.coach-says.newest .say")).toHaveText("What happens to the student after he sleeps late?");
  await page.locator(".coach input.answer").fill("He forgets the lesson.");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".coach .bubble.coach-says.newest .say")).toHaveText("Good idea. Now write it in your sentence, in the gap.");

  // Fix the text: the full check agrees, and the coach says B2.
  await page.locator("#annotated").fill(SLEEP_FIXED);
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(page.locator(".coach")).toContainText("The point is done, and the full check agrees: your sentences meet B2 now.");
  expect(await page.locator(".coach").innerText()).not.toMatch(/\bC1\b/);
  await expectNoSideScroll(page);
  const folder = path.join(__dirname, "..", "e2e-output", "b2");
  fs.mkdirSync(folder, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(folder, "coach-" + testInfo.project.name + ".png"), fullPage: true, animations: "disabled" });
});

test("a B2 learner on a stage 2 skill without Think first (b2-refer-back) gets Fix it together but no tabs", async ({ page }) => {
  const text = "The council built a cycle path. The council built a cycle path for the town. People are happy.";
  const result = {
    verdicts: [
      { id: "refer", verdict: "met", evidence: "The council built a cycle path", reason: "Fine.", fault: "", questions: [] },
      { id: "clear-reference", verdict: "met", evidence: "People", reason: "Fine.", fault: "", questions: [] },
      { id: "moves-on", verdict: "not_yet", evidence: "The council built a cycle path for the town.", reason: "It says the first sentence again.", fault: "", questions: ["What happens because of the cycle path?"] },
      { id: "accuracy", verdict: "met", evidence: "People are happy", reason: "No mistakes.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." }, other_issues: [], small_things: [], word_upgrade: [], summary: "Not yet.",
  };
  await setUpStage2(page, {
    level: "B2", skillId: "b2-refer-back", topic: "a new shopping centre", text, result,
    model: (request) => ({ coach_parts: { parts: [{ ok: false, has: "" }], question: "What happens next?", frame: "result", replace: "", lead: "" } })[request.purpose],
    fullCheck: async () => ({ result, passed: false }),
  });
  await page.goto("/");
  await expect(page.locator("#skill-title")).toHaveText("Refer back instead of repeating");
  await expect(page.locator("#tab-think")).toBeHidden();
  await page.locator("#draft").fill(text);
  await page.locator("#check").click();
  await expect(page.locator(".coach")).toBeVisible();
  await expect(page.locator(".coach .coach-head")).toHaveText("Point 1 of 1 · Add something new");
  await expect(page.locator(".coach .bubble.coach-says.newest .say")).toHaveText("Your sentence does not say a new point, reason or result yet.");
  expect(await page.locator(".coach").innerText()).not.toMatch(/\bC1\b/);
});

// ---- Think first and Fix it together on a stage 3 skill of B2 (COACH-SPREAD, slice 2): b2-pros-cons ----

const PROS = "Studying online has clear advantages and disadvantages. One advantage is that students can learn from home, so they save time and money on travel. On the other hand, it is harder to stay focused without a teacher in the room, because it is easy to open another tab or answer a message. Many students also miss talking to friends after class. So there are good and bad points about studying online.";
const PROS_LAST = "So there are good and bad points about studying online.";
const PROS_FIXED = PROS.replace(PROS_LAST, "Overall, focus matters more, because students who cannot concentrate learn very little.");

function prosResult() {
  return {
    verdicts: [
      { id: "advantage", verdict: "met", evidence: "One advantage is that students can learn from home, so they save time and money on travel.", reason: "Fine.", fault: "", questions: [] },
      { id: "disadvantage", verdict: "met", evidence: "it is harder to stay focused without a teacher in the room, because it is easy to open another tab or answer a message", reason: "Fine.", fault: "", questions: [] },
      { id: "signals", verdict: "met", evidence: "On the other hand,", reason: "Fine.", fault: "", questions: [] },
      { id: "judgement", verdict: "not_yet", evidence: PROS_LAST, reason: "It does not say which side matters more.", fault: "no_comparison", questions: ["Which side matters more to you, and why?"] },
      { id: "accuracy", verdict: "met", evidence: "Many students also miss", reason: "No mistakes.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    word_upgrade: [],
    summary: "Not yet.",
  };
}

test("a B2 paragraph (advantages and disadvantages): a plan in B2 words, and the last sentence is written again with the weighing frame (never C1)", async ({ page }, testInfo) => {
  const task = await setUpStage2(page, {
    level: "B2", skillId: "b2-pros-cons", topic: "studying online", text: PROS, result: prosResult(),
    model: (request) => ({
      coach_parts: { parts: [{ ok: false, has: "" }], question: "Which side matters more to you, and why?", frame: "weigh", replace: "", lead: "", attempt: true },
      coach_answer: { answered: "yes", says: "", question: "", after: "" },
    })[request.purpose],
    fullCheck: async (text) => {
      const result = prosResult();
      if (text.includes("focus matters more")) result.verdicts.forEach((v) => Object.assign(v, { verdict: "met", fault: "", questions: [] }));
      return { result, passed: result.verdicts.every((v) => v.verdict === "met") };
    },
    version: { text: PROS_FIXED, changes: [] },
    think: (body) => {
      const filled = body.notes.map((n) => n.trim()).filter((n) => n !== "");
      return {
        rows: filled.map((n, i) => ({ index: i, id: "r" + i, note: n, ok: true, reason: "" })),
        arrows: filled.slice(1).map((n, i) => ({ fromIndex: i, toIndex: i + 1, from: filled[i], to: n, status: "clear", questions: [] })),
        ready: filled.length >= 3, toFix: 0, reused: false, checksLeft: 4,
      };
    },
  });
  await page.goto("/");
  await expect(page.locator("#skill-title")).toHaveText("Give advantages and disadvantages");
  await expect(page.locator("#tab-think")).toContainText("Think first");
  if ((await page.locator("#tab-think").getAttribute("aria-selected")) !== "true") await page.locator("#tab-think").click();
  await expect(page.locator(".t-q")).toHaveText(["What is one advantage, and why is it an advantage?", "What is one disadvantage, and why is it a problem?", "Which side matters more, and why?"]);
  await expect(page.locator(".t-tests")).toContainText("Choice test");
  const notes = ["Cafes are lively, so it is easy to feel inspired.", "Cafes are noisy, so it is hard to read.", "Noise matters more, because I cannot think."];
  for (let i = 0; i < notes.length; i++) await page.locator("#think-note-" + i).fill(notes[i]);
  await page.getByRole("button", { name: "Check my thinking" }).click();
  await expect(page.locator("#tab-think")).toContainText("Ready");
  await expect(page.locator(".t-plan .lw").first()).toContainText("On the other hand, ...");

  await page.locator("#draft").fill(PROS);
  await page.locator("#check").click();
  await expect(page.locator(".coach")).toBeVisible();
  await expect(page.locator(".coach .coach-head")).toHaveText("Point 1 of 1 · Say which matters more");
  const bubble = page.locator(".coach .bubble.coach-says.newest");
  await expect(bubble.locator(".say")).toHaveText("Your sentence does not say which side matters more yet. Write it again like this:");
  await expect(bubble.locator(".ending s.replaced")).toHaveText(PROS_LAST);
  await expect(bubble.locator(".ending .added")).toContainText("On balance,");
  await expect(bubble.locator(".ending .gap")).toHaveCount(2);
  await expect(page.locator(".coach").getByRole("button", { name: "Show me a B2 version (closes this task)" })).toBeVisible();
  expect(await page.locator("#today-side").innerText()).not.toMatch(/\bC1\b/);
  await bubble.getByRole("button", { name: "I don't know" }).click();
  await expect(page.locator(".coach .bubble.coach-says.newest .say")).toHaveText("Which side matters more to you, and why?");
  await page.locator(".coach input.answer").fill("focus matters more");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".coach .bubble.coach-says.newest .say")).toHaveText("Good idea. Write it in place of the crossed-out sentence, in the gap.");
  await page.locator("#annotated").fill(PROS_FIXED);
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(page.locator(".coach")).toContainText("your paragraph meets B2 now");
  expect(await page.locator(".coach").innerText()).not.toMatch(/\bC1\b/);
  await expectNoSideScroll(page);
  const folder = path.join(__dirname, "..", "e2e-output", "b2");
  fs.mkdirSync(folder, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(folder, "coach-stage3-" + testInfo.project.name + ".png"), fullPage: true, animations: "disabled" });
  expect(task.coachSteps.map((s) => s.action)).toEqual(["start", "dont_know", "answer", "check_sentence"]);
});

// ---- Think first and Fix it together on a stage 5 skill of B2 (COACH-SPREAD, slice 4): b2-essay-intro ----

const TOURIST_MODEL = require("../curriculum").loadCurriculum(path.join(__dirname, ".."), "B2").curriculum.skills.find((s) => s.id === "b2-essay-intro").model.text;
const TOURIST_PROMISED = "The second reason is fairness to local residents.";
const TOURIST_ESSAY = TOURIST_MODEL.replace(TOURIST_PROMISED, "I like to travel by train in the summer.");
const TOURIST_FIXED = TOURIST_MODEL;

function touristResult() {
  const met = (id, evidence) => ({ id, verdict: "met", evidence, reason: "Fine.", fault: "", questions: [] });
  return {
    verdicts: [
      met("context", "In many popular cities, crowds of tourists now queue for hours outside famous churches, castles and museums."),
      met("view", "In my view, tourists should pay, because the money protects the sights"),
      { id: "delivers", verdict: "not_yet", evidence: "I like to travel by train in the summer.", reason: "This paragraph is not one of the reasons promised in the introduction.", fault: "", questions: ["Which reason from your introduction does this paragraph develop?"] },
      met("links", "The first reason is"),
      met("accuracy", "Crowds make the streets noisy"),
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    word_upgrade: [],
    summary: "Not yet.",
  };
}

test("a B2 essay: an essay plan in B2 words, and a paragraph that is not a promised reason is named by its paragraph (never C1)", async ({ page }, testInfo) => {
  const task = await setUpStage2(page, {
    level: "B2", skillId: "b2-essay-intro", topic: "Should tourists pay to visit famous sights?", text: TOURIST_ESSAY, result: touristResult(),
    model: (request) => ({
      coach_parts: { parts: [{ ok: false, has: "" }], question: "Which reason from your introduction does this paragraph develop?", frame: "cut", replace: "", lead: "", attempt: true },
      coach_answer: { answered: "yes", says: "", question: "", after: "" },
    })[request.purpose],
    fullCheck: async (text) => {
      const result = touristResult();
      if (text.includes("The second reason is fairness")) result.verdicts.forEach((v) => Object.assign(v, { verdict: "met", fault: "", questions: [] }));
      return { result, passed: result.verdicts.every((v) => v.verdict === "met") };
    },
    version: { text: TOURIST_FIXED, changes: [] },
    think: (body) => {
      const filled = body.notes.map((n) => n.trim()).filter((n) => n !== "");
      return {
        rows: filled.map((n, i) => ({ index: i, id: "r" + i, note: n, ok: true, reason: "" })),
        arrows: filled.slice(1).map((n, i) => ({ fromIndex: i, toIndex: i + 1, from: filled[i], to: n, status: "clear", questions: [] })),
        ready: filled.length >= 5, toFix: 0, reused: false, checksLeft: 4,
      };
    },
  });
  await page.goto("/");
  await expect(page.locator("#skill-title")).toHaveText("Start an essay and give your view");
  await expect(page.locator("#tab-think")).toContainText("Think first");
  if ((await page.locator("#tab-think").getAttribute("aria-selected")) !== "true") await page.locator("#tab-think").click();
  await expect(page.locator(".t-q")).toHaveText(["What is the topic, in your own words, and why does it matter?", "What is your view on the question, in one sentence?", "What two reasons will you give, in order?", "What is the main idea of your first body paragraph?", "What is the main idea of your second body paragraph?"]);
  await expect(page.locator(".t-tests")).toContainText("Promise test");
  const notes = ["Cities have crowds of tourists.", "Tourists should pay.", "Protecting old buildings, and fairness to residents.", "Old buildings cost a lot to look after.", "Crowds make life hard for residents."];
  for (let i = 0; i < notes.length; i++) await page.locator("#think-note-" + i).fill(notes[i]);
  await page.getByRole("button", { name: "Check my thinking" }).click();
  await expect(page.locator("#tab-think")).toContainText("Ready");
  await expect(page.locator(".t-plan .lw").first()).toContainText("In my view, ...");

  await page.locator("#draft").fill(TOURIST_ESSAY);
  await page.locator("#check").click();
  await expect(page.locator(".coach")).toBeVisible();
  const bubble = page.locator(".coach .bubble.coach-says.newest");
  await expect(bubble.locator(".say")).toContainText("This sentence in your third paragraph is not one of the reasons you promised in your introduction. Change this paragraph to match, or change the introduction.");
  await expect(bubble.locator("q")).toHaveText("I like to travel by train in the summer.");
  await expect(bubble.locator(".ending")).toHaveCount(0);
  await expect(page.locator(".coach").getByRole("button", { name: "Show me a B2 version (closes this task)" })).toBeVisible();
  expect(await page.locator("#today-side").innerText()).not.toMatch(/\bC1\b/);
  await bubble.getByRole("button", { name: "I don't know" }).click();
  await expect(page.locator(".coach .bubble.coach-says.newest .say")).toHaveText("Which reason from your introduction does this paragraph develop?");
  await page.locator("#annotated").fill(TOURIST_FIXED);
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(page.locator(".coach")).toContainText("the full check agrees");
  expect(await page.locator(".coach").innerText()).not.toMatch(/\bC1\b/);
  await expectNoSideScroll(page);
  const folder = path.join(__dirname, "..", "e2e-output", "b2");
  fs.mkdirSync(folder, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(folder, "coach-stage5-" + testInfo.project.name + ".png"), fullPage: true, animations: "disabled" });
  expect(task.coachSteps.map((s) => s.action)).toEqual(["start", "dont_know", "check_sentence"]);
});
