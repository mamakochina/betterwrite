// Browser tests for "Fix it together" (coach mode) on Today, at phone and desktop width: the three
// moments of design/coach-mode-sketch.html (the question, the frame, the fixed sentence), the
// "I don't know" ladder, "I don't understand", and the full check once every point is done.
// The page and the checks are faked in the browser; the coach steps run the REAL coach.js (runCoach,
// coachView) with a fake small model and a fake full check, so the AI is never called. Pictures go to e2e-output/ (no
// screenshot comparison).
process.env.BETTERWRITE_DB = ":memory:"; // coach.js logs through the database: never the real one here

const { test, expect } = require("@playwright/test");
const { loadCurriculum } = require("../curriculum");
const { todayPage } = require("../today");
const { todayWords } = require("../word-bank");
const { coachView, runCoach } = require("../coach");

const CONTENT = loadCurriculum();
const CURRICULUM = CONTENT.curriculum;
const SKILL_ID = "c1-example-comment";
const SKILL = CURRICULUM.skills.find((s) => s.id === SKILL_ID);
const TOPIC = "technology helping older people";
const TEXT =
  "Technology has improved the quality of life for older people. For instance, my grandfather now can call his son in USA using a mobile phone, whereas before he used to go years without ever contacting his son. This suggests that technology has not only improved his life but also gave him reminiscence.";
const FIXED_1 = TEXT.replace("gave him reminiscence", "given him a sense of closeness to his son");
const BELONGING = TEXT.replace("gave him reminiscence", "given him a sense of belonging");
const FIXED_2 = FIXED_1.replace("in USA", "in the USA");
const FOCUS = {
  habit: { kind: "idea", name: "Say the exact change, not a general result", short: "the exact change", plain: "Your idea stays general." },
  stopped: 16, of: 19, pairs: [], grammar: null, test: "If the sentence would fit any topic, it is not C1 yet.",
};

// Every skill before the grandfather skill is secure, so it is today's skill.
function coachTodayPage() {
  const skills = CURRICULUM.skills;
  const before = skills.slice(0, skills.findIndex((s) => s.id === SKILL_ID));
  const attempts = [];
  before.forEach((skill, i) => {
    for (const day of [1, 2]) attempts.push({ taskId: "t" + i + "-" + day, skillId: skill.id, topic: skill.topics[0], text: "x", result: { summary: "x" }, passed: true, date: new Date(2026, 9, day, 9).toISOString() });
  });
  const page = todayPage(CURRICULUM, attempts, new Date(2026, 9, 11, 15));
  return { ...page, topic: TOPIC, taskText: SKILL.task.replace("{topic}", TOPIC), words: todayWords([], CONTENT.coreWords, SKILL_ID), grammarFix: null, thinkCheck: null, focus: FOCUS };
}

function notYetResult() {
  return {
    verdicts: [
      { id: "point", verdict: "met", evidence: "Technology has improved the quality of life for older people.", reason: "A clear point.", fault: "", questions: [] },
      { id: "specific-example", verdict: "met", evidence: "call his son in USA", reason: "A reader can picture it.", fault: "", questions: [] },
      {
        id: "comment", verdict: "not_yet", evidence: "gave him reminiscence", fault: "restates_point",
        reason: "\"reminiscence\" means thinking about old times. I don't think that is what the phone did for him.",
        questions: ["In plain words, what changed for your grandfather?", "How does he feel after a call?"],
      },
      { id: "accuracy", verdict: "not_yet", evidence: "in USA", reason: "This country name takes \"the\".", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    word_upgrade: [],
    summary: "Not yet.",
  };
}

const C1_VERSION = {
  text: "Technology has improved the quality of life for older people. For instance, my grandfather can now call his son in the USA on a mobile phone, whereas he once went years without contacting him. This suggests that technology has not only improved his life but also given him a renewed sense of closeness to his son.",
  changes: [{ from: "now can call", to: "can now call", why: "The usual word order." }, { from: "a sense of", to: "a renewed sense of", why: "Says it came back." }],
};

// The fake small model, by purpose (the coach steps themselves are the real coach.js).
const FAKE = {
  // Opening a point: neither part of the comment is there yet; the frame goes in place of my words.
  coach_parts: () => ({ parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What changed for him after the calls?", frame: "feeling", replace: "gave him reminiscence", lead: "gave him" }),
  coach_answer: (request) =>
    request.user.includes("he got a phone")
      ? { answered: "no", says: "he got a phone", question: "How does he feel after a call?" }
      : { answered: "yes", says: "", question: "" },
  coach_ask_yourself: () => ({ hint: "What were the years without calls like for him?" }),
  coach_direction: () => ({ question: "How does he feel now after a call?" }),
  coach_check: (request) =>
    request.user.includes("a sense of belonging")
      ? { outcome: "almost", leftover: "improved his life", present: "a sense of belonging", feedback: "Almost. 'improved his life' still repeats your first sentence." }
      : { outcome: "yes", leftover: "", present: "", feedback: "\"a sense of closeness\" names the exact change." },
  coach_explain: () => ({ answer: "Your 'gave him reminiscence' names a memory. Think of a friend who moved away: the change is how you feel after a call, not the call itself." }),
  coach_answer_shown: () => ({ sentence: "This suggests that technology has not only improved his life but also given him a sense of closeness to his son.", why: "It names what changed for him: he feels close to his son again." }),
};
const fakeModel = async (request) =>
  request.purpose === "coach_check" && request.schema.properties.outcome.enum.includes("fixed")
    ? { outcome: "fixed", feedback: "'the USA' is right now." }
    : FAKE[request.purpose](request);

// The fake full check (an idea point is judged by it): "a sense of closeness" meets the comment,
// "a sense of belonging" does not say why yet, and "in the USA" meets accuracy.
// staleIssue: an other issue it keeps reporting while its words are still in the text.
const fakeFullCheck = async (text, staleIssue = null) => {
  const result = notYetResult();
  if (staleIssue && text.includes(staleIssue.quote)) result.other_issues = [staleIssue];
  const [, , comment, accuracy] = result.verdicts;
  if (text.includes("a sense of closeness")) Object.assign(comment, { verdict: "met", evidence: "a sense of closeness", reason: "'a sense of closeness' names the change.", fault: "", questions: [] });
  if (text.includes("a sense of belonging")) Object.assign(comment, { evidence: "a sense of belonging", reason: "'a sense of belonging' says what changed, but not why the calls matter.", questions: ["Why do the calls matter to him?"] });
  if (text.includes("in the USA")) Object.assign(accuracy, { verdict: "met", evidence: "in the USA", reason: "Every article is right." });
  return { result, passed: result.verdicts.every((v) => v.verdict === "met") };
};

// The Today page with a faked check (not yet, then a pass) and the real coach steps on the server side.
// stale: the check also found a verb-form point on "also gave" (the third real try, 21 Oct).
async function setUpCoach(page, { stale = false, offTopic = false, optionalOnly = false } = {}) {
  const task = { result: notYetResult(), checks: 0, sent: [] };
  // optionalOnly: accuracy is met and the only extra is an other issue, which never stops a pass (M5).
  if (optionalOnly) {
    task.result.verdicts[3] = { id: "accuracy", verdict: "met", evidence: "Technology has", reason: "No slip gets in the way.", fault: "", questions: [] };
    task.result.other_issues = [{ pattern: "collocation_error", title: "Word partner", quote: "call his son", explanation: "'call' goes with a person, so 'call his son' is fine; 'phone his son' is a little more formal." }];
  }
  if (offTopic) task.result.on_topic = { verdict: "not_yet", reason: "Your text is about your grandfather's phone calls, not small shops." };
  if (stale) task.result.other_issues = [{ pattern: "tense_error", title: "Verb form after 'has'", quote: "also gave", explanation: "'has not only improved' is present perfect, but 'gave' is past simple." }];
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/today", (route) => route.fulfill({ json: coachTodayPage() }));
  await page.route("**/api/today/check", async (route) => {
    task.checks++;
    task.sent.push(JSON.parse(route.request().postData()));
    if (task.checks === 1) {
      await route.fulfill({ json: {
        taskId: "task-1", tries: 1, triesLeft: 4, passed: false, result: task.result, c1Available: true, hintItem: "comment", wordNote: null, passDays: 0, secure: false,
        coachMode: true, coach: coachView({ skill: SKILL, curriculum: CURRICULUM, result: task.result, focus: FOCUS }),
      } });
      return;
    }
    const passed = notYetResult();
    passed.verdicts.forEach((v) => (v.verdict = "met"));
    passed.c1_version = C1_VERSION;
    // After the coach's answer the server saves the pass as not passed and closes the task (helpedPass).
    const helped = Boolean(task.result.coach && task.result.coach.answers > 2);
    await route.fulfill({ json: { taskId: "task-1", tries: 2, triesLeft: 0, passed: !helped, helpedPass: helped || undefined, result: passed, c1Available: false, hintItem: null, wordNote: null, passDays: helped ? 0 : 1, secure: false, coachMode: true, coach: null } });
  });
  await page.route("**/api/today/coach", async (route) => {
    const body = JSON.parse(route.request().postData());
    // The full check still finds the try's other issue while its words are in my text (the coach's lists follow it).
    const ctx = { skill: SKILL, curriculum: CURRICULUM, result: task.result, writing: TEXT, topic: TOPIC, level: { targetLevel: "C1" }, userId: 1, taskId: "task-1", c1Text: "", notes: [], fullCheck: (text) => fakeFullCheck(text, stale || optionalOnly ? task.result.other_issues[0] : null) };
    try {
      const { store, reply } = await runCoach(fakeModel, ctx, body);
      task.result.coach = store;
      if (reply.frame) reply.savedFrame = reply.frame.phrase; // the server saves it to the word bank
      delete reply.frame;
      await route.fulfill({ json: { ...reply, coach: coachView({ skill: SKILL, curriculum: CURRICULUM, result: task.result, focus: FOCUS }) } });
    } catch (error) {
      await route.fulfill({ status: error.status || 500, json: { error: error.message } });
    }
  });
  await page.route("**/api/today/reveal", (route) => route.fulfill({ json: { taskId: "task-1", c1Version: C1_VERSION, closed: true } }));
  await page.route("**/api/today/topic", async (route) => {
    const body = JSON.parse(route.request().postData());
    await route.fulfill({ json: { topic: body.own, taskText: SKILL.task.replace("{topic}", body.own) } });
  });
  return task;
}

async function checkFirstTry(page) {
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".coach")).toBeVisible();
}

// My text on the page is editable in place: replace it, as if I had typed the change.
async function editText(page, text) {
  await page.locator("#annotated").fill(text);
}

async function picture(page, testInfo, name) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: "e2e-output/" + name + "-" + testInfo.project.name + ".png", fullPage: true, animations: "disabled" });
}

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

const newest = (page) => page.locator(".coach .bubble.coach-says.newest");

// Since 24 Oct the page asks the records route once in Fix it together too, for the right words of the slips
// (they go after the slip rows); the word upgrade itself is still not drawn in the chat.
test("Fix it together draws no word upgrade, though it asks the records for the slips' right words", async ({ page }) => {
  const task = await setUpCoach(page);
  delete task.result.word_upgrade; // a fresh answer has none: the records call writes it a few seconds later
  const asked = [];
  await page.route("**/api/today/upgrade", async (route) => {
    asked.push(route.request().postDataJSON());
    await route.fulfill({ json: { taskId: "task-1", word_upgrade: { from: "many", to: "numerous", meaning: "a large number of" }, slips: [] } });
  });
  await checkFirstTry(page);
  await expect.poll(() => asked.length).toBe(1);
  await page.waitForTimeout(400);
  await expect(page.locator(".upgrade")).toHaveCount(0);
});

test("the live loop: a start that comes back without a coach line is sent once, then the page says to reload", async ({ page }) => {
  const task = await setUpCoach(page);
  let starts = 0;
  // A server answer with no turn for the point (what the old saved shape caused on 21 Oct).
  await page.route("**/api/today/coach", async (route) => {
    starts++;
    await route.fulfill({ json: { started: false, coach: coachView({ skill: SKILL, curriculum: CURRICULUM, result: task.result, focus: FOCUS }) } });
  });
  await checkFirstTry(page);
  await expect(page.locator(".coach-status")).toHaveText("The coach could not read your sentence. Reload the page to try again.");
  await expect(page.locator(".coach .coach-note")).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(starts).toBe(1);
});

test("moment A: after a not yet, the coach says ONE sentence and shows the end of my sentence with the new words; no question; the full check waits", async ({ page }, testInfo) => {
  await setUpCoach(page);
  await checkFirstTry(page);
  await expect(page.locator("#tab-feedback")).toContainText(testInfo.project.name === "phone" ? "Fix it" : "Fix it together");
  await expect(page.locator("#tab-feedback")).toContainText("Not yet · 2 points");
  await expect(page.locator(".verdict-lead")).toHaveText("Not yet. Your point and your example are good. One idea to add, then one small slip. You write every word; I only ask.");
  await expect(page.locator(".coach .coach-head")).toHaveText("Point 1 of 2 · Say what it proves, and why");
  await expect(page.locator(".coach .steps-row")).toHaveCount(0);
  await expect(page.locator(".coach-habit")).toHaveText("This is your main habit again: say the exact change, not a general result.");
  await expect(page.locator(".coach .bubble.coach-says")).toHaveCount(1);
  await expect(newest(page).locator(".say")).toHaveText("‘gave him reminiscence’ does not say what changed yet.");
  await expect(newest(page).locator(".ending-label")).toHaveText(testInfo.project.name === "phone" ? "Finish your sentence like this, in your text:" : "Finish your sentence like this, on the left:");
  await expect(newest(page).locator(".ending .mine")).toHaveText("…his life but also gave him");
  // My word that the new words take the place of is shown crossed out, never dropped (2026-10-22).
  await expect(newest(page).locator(".ending s.replaced")).toHaveText("reminiscence");
  await expect(newest(page).locator(".ending .added")).toHaveText(" a sense of ");
  await expect(newest(page).locator(".ending .gap")).toHaveCount(1);
  await expect(newest(page)).toContainText("Take out the crossed-out words; keep all your other words.");
  await expect(newest(page).locator(".see-example")).not.toHaveAttribute("open", "");
  await expect(newest(page).getByRole("button", { name: "I don't know" })).toBeVisible();
  await expect(page.locator(".coach")).not.toContainText("Frame");
  await expect(page.locator(".coach .see-it")).toHaveCount(0);
  await expect(page.locator(".coach input.answer")).toHaveCount(0);
  await expect(page.locator(".coach .you-act")).toContainText("Edit the sentence");
  await expect(page.locator(".coach .you-act").getByRole("button", { name: "Check this sentence" })).toBeVisible();
  await expect(page.locator("#annotated mark")).toHaveCount(2);
  await expect(page.locator("#check")).toBeDisabled();
  await expect(page.locator(".fix-list")).toHaveCount(0);
  await expectNoSideScroll(page);
  await picture(page, testInfo, "coach-a-chat");
});

test("M4: every coach line has a folded 'Rate this'; a vote names the point and the line, and goes to /api/report", async ({ page }) => {
  await setUpCoach(page);
  const reports = [];
  await page.route("**/api/report", async (route) => {
    reports.push(JSON.parse(route.request().postData()));
    await route.fulfill({ json: { saved: true } });
  });
  await checkFirstTry(page);
  const bubble = newest(page);
  await expect(bubble.getByRole("button", { name: "Rate this" })).toBeVisible();
  await expect(bubble.getByRole("button", { name: "Helpful", exact: true })).toBeHidden();
  await bubble.getByRole("button", { name: "Rate this" }).click();
  await bubble.getByRole("button", { name: "Not helpful" }).click();
  await bubble.getByLabel("I don't understand it").check();
  await bubble.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => reports.length).toBe(1);
  expect(reports[0]).toMatchObject({ where: "coach", vote: "not_helpful", reason: "dont_understand", taskId: "task-1", itemId: "c-comment", turn: 0 });
  // The next line of the chat can be rated too, with its own turn number.
  await newest(page).getByRole("button", { name: "I don't know" }).click();
  await expect(newest(page).locator(".say")).toHaveText("In plain words, what changed for your grandfather?");
  await newest(page).getByRole("button", { name: "Rate this" }).click();
  await newest(page).getByRole("button", { name: "Helpful", exact: true }).click();
  await expect.poll(() => reports.length).toBe(2);
  expect(reports[1]).toMatchObject({ where: "coach", vote: "helpful", itemId: "c-comment", turn: 2 });
});

test("M5: other issues alone are a quiet 'Good to fix' list, not a point; once the idea is fixed, Check is open", async ({ page }, testInfo) => {
  await setUpCoach(page, { optionalOnly: true });
  await checkFirstTry(page);
  await expect(page.locator("#tab-feedback")).toContainText("Not yet · 1 point");
  await expect(page.locator(".verdict-lead")).toHaveText("Not yet. Your point and your example are good. One idea to add. You write every word; I only ask.");
  await expect(page.locator(".coach .coach-head")).toHaveText("Point 1 of 1 · Say what it proves, and why");
  await expect(page.locator(".coach .coach-optional-title")).toHaveText("Good to fix (not needed to pass)");
  await expect(page.locator(".coach .coach-optional li")).toHaveCount(1);
  await expect(page.locator(".coach .coach-optional li q")).toHaveText("call his son");
  // Only the idea is marked as a point in my text.
  await expect(page.locator("#annotated mark")).toHaveCount(1);
  await expect(page.locator("#check")).toBeDisabled();
  await editText(page, FIXED_2);
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(page.locator(".coach .coach-head")).toHaveText("All 1 point done");
  await expect(page.locator("#check")).toBeEnabled();
  // The optional note stays, quietly: it never kept the check waiting.
  await expect(page.locator(".coach .coach-optional li")).toHaveCount(1);
  await expectNoSideScroll(page);
  await picture(page, testInfo, "coach-optional-list");
});

test("S10: the folded row of the points that are right stays in coach mode", async ({ page }) => {
  await setUpCoach(page);
  await checkFirstTry(page);
  const row = page.locator("#verdict .met-row");
  await expect(row).toBeVisible();
  await expect(row.locator("summary")).toContainText("3 of 5 points met");
  await row.locator("summary").click();
  await expect(row.locator(".met-list li")).toHaveCount(3);
  await expect(row.locator(".met-list")).toContainText("A reader can picture it.");
});

test("the coach card at 1280 and 375 (light), with See an example opened", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one run makes both pictures");
  for (const [width, height, name] of [[1280, 800, "coach-card-1280"], [375, 812, "coach-card-375"]]) {
    await page.setViewportSize({ width, height });
    await setUpCoach(page);
    await checkFirstTry(page);
    await expect(newest(page)).toBeVisible();
    await newest(page).locator(".see-example summary").click();
    await expect(newest(page).locator(".see-example > p b").first()).toBeVisible();
    await expectNoSideScroll(page);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: "e2e-output/" + name + ".png", fullPage: true, animations: "disabled" });
  }
});

test("moment B: I don't know brings ONE question in a new bubble; a good answer gets one fixed line and the end of my sentence", async ({ page }, testInfo) => {
  await setUpCoach(page);
  await checkFirstTry(page);
  await newest(page).getByRole("button", { name: "I don't know" }).click();
  await expect(page.locator(".coach .bubble.you-say:not(.you-act) .say").last()).toHaveText("I don't know.");
  await expect(newest(page).locator(".say")).toHaveText("In plain words, what changed for your grandfather?"); // the check's own question first
  await expect(page.locator(".coach input.answer")).toHaveAttribute("placeholder", "A few words, any English. Only the idea counts here.");
  await page.locator(".coach input.answer").fill("He doesn't feel alone anymore. He feels close to his son again.");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(newest(page).locator(".say")).toHaveText("Good idea. Now write it in your sentence, in the gap.");
  await expect(newest(page).locator(".ending .added")).toHaveText(" a sense of ");
  await expect(page.locator(".coach input.answer")).toHaveCount(0);
  await expect(page.locator(".coach .bubble.coach-says:not(.newest)")).toHaveCount(2);
  await expectNoSideScroll(page);
  await picture(page, testInfo, "coach-b-yes");
});

test("moment C: the fixed text is judged by the full check, the next point's bubble follows, and once all are done the coach says the full check agrees", async ({ page }, testInfo) => {
  await setUpCoach(page);
  await checkFirstTry(page);
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(page.locator(".coach-status")).toContainText("Nothing in your text has changed yet.");
  await editText(page, FIXED_1);
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(page.locator(".coach .delta s").first()).toHaveText("gave");
  await expect(page.locator(".coach .delta ins").first()).toHaveText("given");
  await expect(page.locator(".coach")).toContainText("That's the move!");
  // A point fixed is a small moment (moments.js): the green highlighter sweeps over the new words.
  await expect.poll(() => page.evaluate(() => window.Moments.played.map((m) => m.size))).toEqual(["small"]);
  await expect(page.locator(".coach")).toContainText("Saved to your word bank: a sense of …. Use it on another day and it becomes yours.");
  await expect(page.locator(".coach .coach-head")).toHaveText("Point 2 of 2 · Small slips");
  await expect(newest(page).locator(".say")).toHaveText("One small slip. Fix it in your text, then check.");
  await expect(newest(page).locator(".slip-list li")).toHaveText("in USA This country name takes \"the\".");
  await expect(page.locator("#tab-feedback")).toContainText("Not yet · 1 point");
  await expect(page.locator("#annotated mark")).toHaveCount(1);
  await expect(page.locator("#check")).toBeDisabled();
  await expectNoSideScroll(page);
  await picture(page, testInfo, "coach-c-fixed");
  await editText(page, FIXED_2);
  await page.getByRole("button", { name: "Check my fixes" }).click();
  await expect(page.locator(".coach")).toContainText("All 2 points are done, and the full check agrees: your sentences meet C1 now.");
  await expect(page.locator("#check")).toBeEnabled();
  await expect(page.locator("#coach-note")).toBeHidden();
  await page.locator("#check").click();
  await expect(page.locator(".verdict-box.met")).toBeVisible();
  await expect(page.locator(".c1-version .got-here")).toHaveText("You got here yourself; the C1 version only changes 7 words.");
  await expect(page.locator(".coach")).toHaveCount(0);
  await picture(page, testInfo, "coach-d-pass");
});

test("I don't know: the question, a smaller question, directions, the move on another topic, then the C1 version", async ({ page }, testInfo) => {
  await setUpCoach(page);
  await checkFirstTry(page);
  const dontKnow = () => newest(page).getByRole("button", { name: "I don't know" }).click();
  const says = newest(page).locator(".say");
  await dontKnow();
  await expect(says).toHaveText("In plain words, what changed for your grandfather?"); // the check's questions, in order
  await dontKnow();
  // Two "I don't know"s make the point stuck, so the coach also offers practice (move-practice.js). This test
  // goes on with the questions, so it turns the offer down.
  await expect(page.locator(".pr-offer")).toBeVisible();
  await page.getByRole("button", { name: "Keep trying the task" }).click();
  await expect(says).toHaveText("How does he feel after a call?");
  await dontKnow();
  await expect(says).toHaveText("Which part is missing? Pick one:");
  await expect(newest(page).locator(".coach-chip")).toHaveText(["what it proves", "why it happens"]);
  await expect(page.locator(".coach input.answer")).toHaveCount(0);
  await picture(page, testInfo, "coach-directions");
  await page.getByRole("button", { name: "what it proves" }).click();
  await expect(says).toHaveText("How does he feel now after a call?");
  await dontKnow();
  await expect(says).toContainText("Public libraries");
  await dontKnow();
  await expect(says).toContainText("This one is hard to find alone.");
  await page.getByRole("button", { name: "Show me a C1 version", exact: true }).click();
  await expect(page.locator(".c1-version")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try it on a new topic" })).toBeVisible();
  await expect(page.locator("#check")).toBeHidden();
});

test("a wrong answer gets one fixed line with one slot and the next question; I don't understand explains it another way", async ({ page }) => {
  await setUpCoach(page);
  await checkFirstTry(page);
  await newest(page).getByRole("button", { name: "I don't know" }).click();
  await page.locator(".coach input.answer").fill("he got a phone");
  await page.locator(".coach input.answer").press("Enter");
  await expect(newest(page).locator(".say")).toHaveText("Not yet: ‘he got a phone’ is not what changed yet. How does he feel after a call?");
  await page.getByRole("button", { name: "I don't understand" }).click();
  await expect(newest(page)).toContainText("Think of a friend who moved away");
});

test("not yet from the full check: its own reason and question, and the mark moves to its words", async ({ page }, testInfo) => {
  await setUpCoach(page);
  await checkFirstTry(page);
  await expect(newest(page)).toBeVisible();
  await editText(page, BELONGING);
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(newest(page).locator(".say")).toHaveText("Not yet: 'a sense of belonging' says what changed, but not why the calls matter. Why do the calls matter to him?");
  await expect(page.locator(".coach input.answer")).toBeVisible();
  await expect(page.locator('#annotated mark[data-k="k-c-comment"]')).toHaveText("a sense of belonging");
  await expect(page.locator(".coach .coach-head")).toHaveText("Point 1 of 2 · Say what it proves, and why");
  await expect(page.locator("#check")).toBeDisabled();
  await expectNoSideScroll(page);
  await picture(page, testInfo, "coach-not-yet");
});

test("the small slips come as ONE point with a list: fixed together, checked once by the full check", async ({ page }, testInfo) => {
  await setUpCoach(page, { stale: true });
  await checkFirstTry(page);
  await expect(page.locator(".coach .coach-head")).toHaveText("Point 1 of 2 · Say what it proves, and why");
  await expect(newest(page)).toBeVisible();
  const fixed = TEXT.replace("has not only improved his life but also gave him reminiscence", "helped him out of his loneliness but also gave him a sense of closeness to his son");
  await editText(page, fixed);
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(page.locator(".coach .coach-head")).toHaveText("Point 2 of 2 · Small slips");
  await expect(newest(page).locator(".say")).toHaveText("Two small slips. Fix them all in your text, then check once.");
  await expect(newest(page).locator(".slip-list li")).toHaveCount(2);
  await expect(page.locator("#annotated mark")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Check my fixes" })).toBeVisible();
  await expectNoSideScroll(page);
  await picture(page, testInfo, "coach-slips");
  await editText(page, fixed.replace("in USA", "in the USA"));
  await page.getByRole("button", { name: "Check my fixes" }).click();
  // 'also gave' is still in my text and the check allows it: the coach says so, with its row (never "no small slips left").
  await expect(page.locator(".coach")).toContainText("That works: no slip stops a pass now. One small slip is still in your text, which is allowed. Fix it too if you can.");
  await expect(page.locator(".coach .bubble.coach-says").filter({ hasText: "That works: no slip stops" }).locator(".slip-list li q")).toHaveText("also gave");
  await expect(page.locator(".coach .coach-optional")).toHaveCount(0);
  await expect(page.locator(".coach")).toContainText("All 2 points are done, and the full check agrees");
  await expect(page.locator("#check")).toBeEnabled();
});

test("off topic: the coach still talks, in ONE card, and My own topic starts a new task with my text kept", async ({ page }, testInfo) => {
  const task = await setUpCoach(page, { offTopic: true });
  await checkFirstTry(page);
  await expect(page.locator("#tab-feedback")).toContainText(testInfo.project.name === "phone" ? "Fix it" : "Fix it together");
  await expect(page.locator("#tab-feedback")).toContainText("Not yet · topic");
  await expect(page.locator(".verdict-lead")).toHaveText("Not yet: the topic does not match.");
  await expect(page.locator(".coach .turn")).toHaveCount(1);
  await expect(page.locator(".coach .turn")).toContainText("Your text is about your grandfather's phone calls, not small shops.");
  await expect(page.locator(".coach .turn")).toContainText("The task is about “" + TOPIC + "”. Either change the topic with ‘My own topic’, or write about “" + TOPIC + "” and check again.");
  await expect(page.locator(".fix-list, .item, .upgrade, .coach .steps-row")).toHaveCount(0);
  await expect(page.locator("#check")).toBeEnabled();
  await expect(page.locator("#annotated")).toHaveText(TEXT);
  await expect(page.locator("#annotated")).toHaveClass(/can-edit/);
  await expectNoSideScroll(page);
  await picture(page, testInfo, "coach-off-topic");

  await page.locator(".coach").getByRole("button", { name: "My own topic" }).click();
  await expect(page.locator("#own-input")).toBeFocused();
  await page.locator("#own-input").fill("my grandfather and his phone");
  await page.locator("#own").getByRole("button", { name: "Use this topic" }).click();
  await expect(page.locator("#task em")).toHaveText("my grandfather and his phone");
  await expect(page.locator("#draft")).toHaveValue(TEXT);
  await expect(page.locator(".coach")).toHaveCount(0);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-box.met")).toBeVisible();
  // A new task on my own topic: no task id, the new topic.
  expect(task.sent[1].taskId).toBeNull();
  expect(task.sent[1].topic).toBe("my grandfather and his phone");
});

test("stuck: after two not-yet checks the coach offers the answer; with one answer used, the pass still counts", async ({ page }, testInfo) => {
  await setUpCoach(page);
  await checkFirstTry(page);
  await expect(newest(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Show me the answer" })).toHaveCount(0);
  await editText(page, BELONGING);
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(newest(page).locator(".say")).toContainText("Not yet:");
  await editText(page, BELONGING.replace("belonging", "belonging and joy"));
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(page.getByRole("button", { name: "Show me the answer" })).toBeVisible();
  await page.getByRole("button", { name: "Show me the answer" }).click();
  await expect(newest(page).locator(".answer-text")).toHaveText("“This suggests that technology has not only improved his life but also given him a sense of closeness to his son.”");
  // The words that are not in my own sentence are bold: my sentence plus a small piece (23 Oct). My sentence
  // is "...also given him a sense of belonging and joy." now, so only "closeness to his son." is new.
  await expect(newest(page).locator(".answer-text b")).toHaveText(["closeness to his son."]);
  await expect(newest(page).locator(".answer-text b").first()).toHaveCSS("font-weight", "700");
  await expect(newest(page)).toContainText("Answers used on this task: 1 of 2. A pass still counts.");
  // It says where it goes: in place of my comment sentence, so it never repeats a sentence I keep.
  await expect(newest(page)).toContainText("Put it in place of your sentence ‘This suggests that technology has not…’. Then check.");
  await expectNoSideScroll(page);
  await picture(page, testInfo, "coach-answer");
  await editText(page, FIXED_2);
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(page.locator("#check")).toBeEnabled();
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Meets C1!");
  await expect(page.getByRole("button", { name: "Next skill" })).toBeVisible();
});

test("more than 2 answers on a task: the pass says 'with help', does not count, and the skill comes back on a new topic", async ({ page }, testInfo) => {
  await setUpCoach(page);
  // The server's answer to a pass with three answers on the task (today-routes.js: helpedPass).
  await page.unroute("**/api/today/check");
  await page.route("**/api/today/check", async (route) => {
    const passed = notYetResult();
    passed.verdicts.forEach((v) => (v.verdict = "met"));
    passed.c1_version = C1_VERSION;
    passed.helped_pass = true;
    await route.fulfill({ json: { taskId: "task-1", tries: 2, triesLeft: 0, passed: false, helpedPass: true, result: passed, c1Available: false, hintItem: null, wordNote: null, passDays: 0, secure: false, coachMode: true, coach: null } });
  });
  await page.goto("/");
  await page.locator("#draft").fill(FIXED_2);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Meets C1, with help");
  await expect(page.locator(".verdict-box")).toContainText("this pass does not count toward moving up");
  await expect(page.getByRole("button", { name: "Try it on a new topic" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Next skill" })).toHaveCount(0);
  await picture(page, testInfo, "coach-helped-pass");
});

// ---- A new C1 skill with Think first and the coach: c1-contrast-linkers (COACH-SPREAD, slice 1) ----
const { setUpStage2 } = require("./stage2-harness");

const OFFICES = "Open-plan offices help colleagues talk. However, many offices have desks.";
const OFFICES_FIXED = "Open-plan offices help colleagues talk. That said, the constant noise makes deep work hard.";

function officesResult() {
  return {
    verdicts: [
      { id: "contrast", verdict: "not_yet", evidence: "However, many offices have desks.", reason: "'However, many offices have desks' does not go against the first sentence.", fault: "", questions: ["What do workers lose in an open room?"] },
      { id: "linker", verdict: "met", evidence: "However,", reason: "Fine.", fault: "", questions: [] },
      { id: "punctuation", verdict: "met", evidence: "However,", reason: "Fine.", fault: "", questions: [] },
      { id: "accuracy", verdict: "met", evidence: "Open-plan offices", reason: "No mistakes.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    word_upgrade: [],
    summary: "Not yet.",
  };
}

test("a new C1 skill (contrast linkers): Think first for two ideas, and the weak second sentence is written again in its place", async ({ page }, testInfo) => {
  const task = await setUpStage2(page, {
    level: "C1", skillId: "c1-contrast-linkers", topic: "open-plan offices", text: OFFICES, result: officesResult(),
    model: (request) => ({ coach_parts: { parts: [{ ok: false, has: "" }], question: "What goes against your first idea?", frame: "turn", replace: "", lead: "" } })[request.purpose],
    fullCheck: async (text) => {
      const result = officesResult();
      if (text.includes("the constant noise")) result.verdicts.forEach((v) => Object.assign(v, { verdict: "met", fault: "", questions: [] }));
      return { result, passed: result.verdicts.every((v) => v.verdict === "met") };
    },
    version: { text: OFFICES_FIXED, changes: [] },
  });
  await page.goto("/");
  await expect(page.locator("#skill-title")).toHaveText("Contrast ideas across sentences");
  await expect(page.locator("#tab-think")).toContainText("Think first");
  if ((await page.locator("#tab-think").getAttribute("aria-selected")) !== "true") await page.locator("#tab-think").click();
  await expect(page.locator(".t-q")).toHaveText(["What is one good or true thing about the topic?", "What goes the other way, or limits it?"]);
  await expect(page.locator(".t-how")).toHaveText("goes the other way?");
  await expect(page.locator(".t-tests")).toContainText("Pull test");
  await page.locator("#draft").fill(OFFICES);
  await page.locator("#check").click();
  await expect(page.locator(".coach")).toBeVisible();
  await expect(page.locator("#tab-feedback")).toContainText("Not yet · 1 point");
  await expect(page.locator(".coach .coach-head")).toHaveText("Point 1 of 1 · Show a real contrast");
  const bubble = page.locator(".coach .bubble.coach-says.newest");
  await expect(bubble.locator(".say")).toHaveText("‘However, many offices have desks’ does not go the other way yet. Write it again like this:");
  await expect(bubble.locator(".ending-label")).toHaveText(testInfo.project.name === "phone" ? "Write that sentence again like this, in your text:" : "Write that sentence again like this, on the left:");
  await expect(bubble.locator(".ending .mine")).toHaveText("…Open-plan offices help colleagues talk.");
  await expect(bubble.locator(".ending s.replaced")).toHaveText("However, many offices have desks.");
  await expect(bubble.locator(".ending .added")).toContainText("However,");
  await expect(bubble.locator(".ending .gap")).toHaveCount(1);
  await expect(bubble).toContainText("Take out the crossed-out words; keep all your other words.");
  await expect(bubble.locator(".room")).toHaveCount(0);
  // A C1 learner still reads C1 in the same panel.
  await expect(page.locator(".coach").getByRole("button", { name: "Show me a C1 version (closes this task)" })).toBeVisible();
  // "See an example" has the item's own two examples (the part that does the job in bold).
  await bubble.locator(".see-example summary").click();
  await expect(bubble.locator(".see-example p:not(.shape)")).toHaveCount(2);
  await expect(bubble.locator(".see-example b").first()).toHaveText("That said, they take far longer.");
  // I don't know, then an answer: the line says where the words go.
  await bubble.getByRole("button", { name: "I don't know" }).click();
  await expect(page.locator(".coach .bubble.coach-says.newest .say")).toHaveText("What do workers lose in an open room?");
  await expectNoSideScroll(page);
  expect(task.coachSteps.map((s) => s.action)).toEqual(["start", "dont_know"]);
});

// ---- Stage 3 (COACH-SPREAD, slice 2): a paragraph. c1-counterargument has a Think first plan of three steps, and a weak
// answer to the other side is written again in its place, so the paragraph does not grow ----

const COUNTER = "Some argue that everyone should go to university, because a degree leads to better jobs and a more secure future. There is some truth in this, since graduates often earn more on average than people who leave school at eighteen. However, this is not true for everybody. Many skilled trades pay well without a degree, and the training is usually paid by the employer. Universities are also very expensive for families with several children, and many students finish with large debts. In my opinion, young people should choose the path that suits them best, not the one that sounds most impressive.";
const COUNTER_WEAK = "However, this is not true for everybody.";
const COUNTER_FIXED = COUNTER.replace(COUNTER_WEAK, "However, this ignores young people who learn faster by working.");

function counterResult() {
  return {
    verdicts: [
      { id: "opposing", verdict: "met", evidence: "Some argue that everyone should go to university, because a degree leads to better jobs and a more secure future.", reason: "Fine.", fault: "", questions: [] },
      { id: "fair", verdict: "met", evidence: "There is some truth in this, since graduates often earn more on average than people who leave school at eighteen.", reason: "Fine.", fault: "", questions: [] },
      { id: "rebuttal", verdict: "not_yet", evidence: COUNTER_WEAK, reason: "The answer gives no reason of your own.", fault: "unanswered", questions: ["What is your reason for disagreeing?"] },
      { id: "accuracy", verdict: "met", evidence: "Universities are also very expensive", reason: "No mistakes.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    word_upgrade: [],
    summary: "Not yet.",
  };
}

test("a C1 paragraph (counterargument): a plan of three steps, and the weak answer is written again in its place", async ({ page }, testInfo) => {
  const task = await setUpStage2(page, {
    level: "C1", skillId: "c1-counterargument", topic: "whether everyone should go to university", text: COUNTER, result: counterResult(),
    model: (request) => ({
      coach_parts: { parts: [{ ok: false, has: "" }], question: "What is your reason for disagreeing?", frame: "answer", replace: "", lead: "", attempt: true },
      coach_answer: { answered: "yes", says: "", question: "", after: "" },
    })[request.purpose],
    fullCheck: async (text) => {
      const result = counterResult();
      if (text.includes("this ignores young people")) result.verdicts.forEach((v) => Object.assign(v, { verdict: "met", fault: "", questions: [] }));
      return { result, passed: result.verdicts.every((v) => v.verdict === "met") };
    },
    version: { text: COUNTER_FIXED, changes: [] },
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
  await expect(page.locator("#skill-title")).toHaveText("Present the other side fairly, then answer it");
  await expect(page.locator("#tab-think")).toContainText("Think first");
  if ((await page.locator("#tab-think").getAttribute("aria-selected")) !== "true") await page.locator("#tab-think").click();
  await expect(page.locator(".t-q")).toHaveText(["What do people who disagree with you think?", "Why might they think so? Give their best reason.", "What is your answer to their reason? Give a reason of your own."]);
  await expect(page.locator(".t-how")).toHaveText(["does it fit?", "does it fit?"]);
  await expect(page.locator(".t-tests")).toContainText("Fair test");
  const notes = ["Some people think museums should charge entry.", "Fees pay for repairs.", "Fees keep poorer families away, so fewer children see the collection."];
  for (let i = 0; i < notes.length; i++) await page.locator("#think-note-" + i).fill(notes[i]);
  await page.getByRole("button", { name: "Check my thinking" }).click();
  await expect(page.locator("#tab-think")).toContainText("Ready");
  // The plan, ready: the linking words on its arrows (the words of the skill, not those of a chain of causes).
  await expect(page.locator(".t-plan .lw").first()).toContainText("They argue this because ...");
  expect(task.thinkSent[0].skillId).toBe("c1-counterargument");

  await page.locator("#draft").fill(COUNTER);
  await page.locator("#check").click();
  await expect(page.locator(".coach")).toBeVisible();
  await expect(page.locator("#tab-feedback")).toContainText("Not yet · 1 point");
  await expect(page.locator(".coach .coach-head")).toHaveText("Point 1 of 1 · Answer it clearly");
  await expect(page.locator(".verdict-lead")).toContainText("Your other view works");
  const bubble = newest(page);
  await expect(bubble.locator(".say")).toHaveText("‘However, this is not true for everybody’ does not answer the other side yet. Write it again like this:");
  await expect(bubble.locator(".ending-label")).toHaveText(testInfo.project.name === "phone" ? "Write that sentence again like this, in your text:" : "Write that sentence again like this, on the left:");
  await expect(bubble.locator(".ending s.replaced")).toHaveText(COUNTER_WEAK);
  await expect(bubble.locator(".ending .added")).toContainText("This ignores the fact that");
  await expect(bubble.locator(".ending .mine")).toContainText("leave school at eighteen.");
  await expect(bubble.locator(".room")).toHaveCount(0);
  // "See an example": the item's own two examples, with the part that does the job in bold.
  await bubble.locator(".see-example summary").click();
  await expect(bubble.locator(".see-example p:not(.shape)")).toHaveCount(2);
  await expect(bubble.locator(".see-example b").first()).toHaveText("who often need a person to help them");
  // I don't know, then an answer: the line says it goes in place of the crossed-out sentence.
  await bubble.getByRole("button", { name: "I don't know" }).click();
  await expect(newest(page).locator(".say")).toHaveText("What is your reason for disagreeing?");
  await page.locator(".coach input.answer").fill("some people learn faster by working");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(newest(page).locator(".say")).toHaveText("Good idea. Write it in place of the crossed-out sentence, in the gap.");
  await editText(page, COUNTER_FIXED);
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(page.locator(".coach")).toContainText("the full check agrees");
  await expectNoSideScroll(page);
  await picture(page, testInfo, "coach-stage3-counterargument");
  expect(task.coachSteps.map((s) => s.action)).toEqual(["start", "dont_know", "answer", "check_sentence"]);
});

// ---- Stage 5 (COACH-SPREAD, slice 4): a short essay in several paragraphs. c1-essay-introduction has an essay plan of five
// steps (and an optional sixth), a general opening is written again in its place, and the lines name the paragraph ----

const ESSAY_OPENING = "In recent years, many local councils have cut library budgets, arguing that e-books and online databases can now do the same job for a fraction of the cost.";
const ESSAY_WEAK = "Nowadays technology is very important in our lives.";
const ESSAY_MODEL = CURRICULUM.skills.find((s) => s.id === "c1-essay-introduction").model.text;
const ESSAY = ESSAY_MODEL.replace(ESSAY_OPENING, ESSAY_WEAK);
const ESSAY_FIXED = ESSAY_MODEL;

function essayResult() {
  const met = (id, evidence) => ({ id, verdict: "met", evidence, reason: "Fine.", fault: "", questions: [] });
  return {
    verdicts: [
      { id: "context", verdict: "not_yet", evidence: ESSAY_WEAK, reason: "The opening is a general statement, not a situation a reader can point to.", fault: "vague_example", questions: ["What real development raises this question?"] },
      met("thesis", "This essay argues that it does"),
      met("signpost", "This essay argues that it does, because libraries guarantee equal access to information"),
      met("delivers", "The first reason is access."),
      met("accuracy", "Digital services assume every user owns a reliable device"),
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    word_upgrade: [],
    summary: "Not yet.",
  };
}

test("a C1 essay: an essay plan, a general opening is written again in its place, and the line names the first paragraph", async ({ page }, testInfo) => {
  const task = await setUpStage2(page, {
    level: "C1", skillId: "c1-essay-introduction", topic: "Should public libraries be replaced by digital services?", text: ESSAY, result: essayResult(),
    model: (request) => ({
      coach_parts: { parts: [{ ok: false, has: "" }], question: "What real development raises this question?", frame: "context", replace: "", lead: "", attempt: true },
      coach_answer: { answered: "yes", says: "", question: "", after: "" },
    })[request.purpose],
    fullCheck: async (text) => {
      const result = essayResult();
      if (text.includes("many local councils have cut library budgets")) result.verdicts.forEach((v) => Object.assign(v, { verdict: "met", fault: "", questions: [] }));
      return { result, passed: result.verdicts.every((v) => v.verdict === "met") };
    },
    version: { text: ESSAY_FIXED, changes: [] },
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
  await expect(page.locator("#skill-title")).toHaveText("Open an essay with a clear answer");
  await expect(page.locator("#tab-think")).toContainText("Think first");
  if ((await page.locator("#tab-think").getAttribute("aria-selected")) !== "true") await page.locator("#tab-think").click();
  // Five steps and an optional sixth behind "+ add a step".
  await expect(page.locator(".t-q")).toHaveCount(5);
  await expect(page.locator(".t-q").first()).toHaveText("What real development or situation makes this question worth asking?");
  await expect(page.getByRole("button", { name: "+ add a step" })).toBeVisible();
  await page.getByRole("button", { name: "+ add a step" }).click();
  await expect(page.locator(".t-q")).toHaveCount(6);
  await expect(page.locator(".t-tests")).toContainText("Promise test");
  const notes = ["Many cities now lend free bikes.", "Free bikes are worth the cost.", "Cost, health and safety.", "Bikes cost less than roads.", "Riding keeps people healthy."];
  for (let i = 0; i < notes.length; i++) await page.locator("#think-note-" + i).fill(notes[i]);
  await page.getByRole("button", { name: "Check my thinking" }).click();
  await expect(page.locator("#tab-think")).toContainText("Ready");
  expect(task.thinkSent[0].skillId).toBe("c1-essay-introduction");

  await page.locator("#draft").fill(ESSAY);
  await page.locator("#check").click();
  await expect(page.locator(".coach")).toBeVisible();
  await expect(page.locator("#tab-feedback")).toContainText("Not yet · 1 point");
  const bubble = newest(page);
  await expect(bubble.locator(".say")).toHaveText("‘Nowadays technology is very important in our lives’ does not open with real context yet. Write it again like this:");
  await expect(bubble.locator(".ending-label")).toHaveText(testInfo.project.name === "phone" ? "In your first paragraph, write that sentence again like this, in your text:" : "In your first paragraph, write that sentence again like this, on the left:");
  await expect(bubble.locator(".ending s.replaced")).toHaveText(ESSAY_WEAK);
  await expect(bubble.locator(".ending .added")).toContainText("In recent years,");
  await expect(bubble.locator(".room")).toHaveCount(0);
  await bubble.getByRole("button", { name: "I don't know" }).click();
  await expect(newest(page).locator(".say")).toHaveText("What real development raises this question?");
  await page.locator(".coach input.answer").fill("councils cut library budgets");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(newest(page).locator(".say")).toHaveText("Good idea. Write it in place of the crossed-out sentence, in the gap.");
  await editText(page, ESSAY_FIXED);
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(page.locator(".coach")).toContainText("the full check agrees");
  await expectNoSideScroll(page);
  await picture(page, testInfo, "coach-stage5-essay");
  expect(task.coachSteps.map((s) => s.action)).toEqual(["start", "dont_know", "answer", "check_sentence"]);
});
