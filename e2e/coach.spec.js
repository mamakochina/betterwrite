// Browser tests for "Fix it together" (coach mode) on Today, at phone and desktop width: the three
// moments of design/coach-mode-sketch.html (the question, the frame, the fixed sentence), the
// "I don't know" ladder, "I don't understand", and the full check once every point is done.
// The page and the checks are faked in the browser; the coach steps run the REAL coach.js (runCoach,
// coachView) with a fake small model, so the AI is never called. Pictures go to e2e-output/ (no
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
  coach_answer: (request) =>
    request.user.includes("he got a phone")
      ? { answered: "unclear", line: "\"he got a phone\" is what he has, not a change for him.", frame: "feeling" }
      : { answered: "yes", line: "That is your real point, and it is stronger than \"improved his life\".", frame: "feeling", replace: "gave him reminiscence", lead: "gave him" },
  coach_ask_yourself: () => ({ hint: "What were the years without calls like for him?" }),
  coach_direction: () => ({ question: "How does he feel now after a call?" }),
  coach_check: (request) =>
    request.user.includes("a sense of belonging")
      ? { outcome: "almost", leftover: "improved his life", feedback: "Almost. 'improved his life' still repeats your first sentence. Replace those words with what the calls actually did for him." }
      : { outcome: "yes", leftover: "", feedback: "\"a sense of closeness\" names the exact change." },
  coach_explain: () => ({ answer: "Think of a friend who moved away: the change is how you feel after a call, not the call itself." }),
};
const fakeModel = async (request) =>
  request.purpose === "coach_check" && request.schema.properties.outcome.enum.includes("fixed")
    ? { outcome: "fixed", feedback: "'the USA' is right now." }
    : FAKE[request.purpose](request);

// The Today page with a faked check (not yet, then a pass) and the real coach steps on the server side.
// stale: the check also found a verb-form point on "also gave" (the third real try, 21 Oct).
async function setUpCoach(page, { stale = false, offTopic = false } = {}) {
  const task = { result: notYetResult(), checks: 0, sent: [] };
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
    await route.fulfill({ json: { taskId: "task-1", tries: 2, triesLeft: 0, passed: true, result: passed, c1Available: false, hintItem: null, wordNote: null, passDays: 1, secure: false, coachMode: true, coach: null } });
  });
  await page.route("**/api/today/coach", async (route) => {
    const body = JSON.parse(route.request().postData());
    const ctx = { skill: SKILL, curriculum: CURRICULUM, result: task.result, writing: TEXT, topic: TOPIC, level: { targetLevel: "C1" }, userId: 1, taskId: "task-1", c1Text: "" };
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

test("moment A: after a not yet, the coach quotes my words and asks one question; the full check waits", async ({ page }, testInfo) => {
  await setUpCoach(page);
  await checkFirstTry(page);
  await expect(page.locator("#tab-feedback")).toContainText(testInfo.project.name === "phone" ? "Fix it" : "Fix it together");
  await expect(page.locator("#tab-feedback")).toContainText("Not yet · 2 points");
  await expect(page.locator(".verdict-lead")).toHaveText("Not yet. Your point and your example are good. Two things to fix, one at a time. You write every word; I only ask.");
  await expect(page.locator(".coach .steps-count")).toHaveText("Point 1 of 2");
  const turn = page.locator(".coach .turn").first();
  await expect(turn.locator("q")).toHaveText("gave him reminiscence");
  await expect(turn.locator(".q")).toHaveText("In plain words, what changed for your grandfather?");
  await expect(turn).toContainText("This is your main habit again: say the exact change, not a general result.");
  await expect(page.locator(".coach input.answer")).toHaveAttribute("placeholder", "A few words, any English. Only the idea counts here.");
  await expect(page.getByRole("button", { name: "I don't understand" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show me a C1 version (closes this task)" })).toBeVisible();
  // My text stays editable with its numbered marks; the full check waits until every point is done.
  await expect(page.locator("#annotated")).toHaveClass(/can-edit/);
  await expect(page.locator("#annotated mark")).toHaveCount(2);
  await expect(page.locator("#check")).toBeDisabled();
  await expect(page.locator("#coach-note")).toContainText("The full check comes back when the 2 points are done. Fix point 1 in the text");
  // No old fix list in coach mode.
  await expect(page.locator(".fix-list")).toHaveCount(0);
  await expectNoSideScroll(page);
  await picture(page, testInfo, "coach-a-question");
});

test("moment B: a good answer gets a yes and a frame with a gap, never the words", async ({ page }, testInfo) => {
  await setUpCoach(page);
  await checkFirstTry(page);
  await page.locator(".coach input.answer").fill("He doesn't feel alone anymore. He feels close to his son again.");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".coach .turn.good")).toContainText("That is your real point");
  await expect(page.locator(".coach .turn.me.plain")).toContainText("He feels close to his son again.");
  await expect(page.locator(".coach .anchor")).toHaveText("Keep ‘This suggests that technology has not only improved his life but also’, and replace gave him reminiscence with:");
  await expect(page.locator(".coach .frame").first()).toHaveAttribute("aria-label", "gave him a sense of blank");
  await expect(page.locator(".coach .frame .gap")).toHaveCount(2);
  await expect(page.locator(".coach .turn.good")).toContainText("The words in the gap are yours.");
  await expect(page.getByRole("button", { name: "Check this sentence" })).toBeVisible();
  await expectNoSideScroll(page);
  await picture(page, testInfo, "coach-b-frame");
});

test("moment C: the fixed sentence is checked alone, the next point opens, and once all are done the full check runs", async ({ page }, testInfo) => {
  await setUpCoach(page);
  await checkFirstTry(page);
  await page.locator(".coach input.answer").fill("He feels close to his son again.");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".coach .frame").first()).toBeVisible();

  // Checking before any change: code says so, no step is used.
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(page.locator(".coach-status")).toContainText("This sentence has not changed yet.");

  await editText(page, FIXED_1);
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(page.locator(".coach .delta s").first()).toHaveText("gave");
  await expect(page.locator(".coach .delta ins").first()).toHaveText("given");
  await expect(page.locator(".coach .turn.good")).toContainText("That works.");
  await expect(page.locator(".coach .turn.good")).toContainText("Saved to your word bank: a sense of …. Use it on another day and it becomes yours.");
  await expect(page.locator(".coach .steps-count")).toHaveText("Point 2 of 2");
  await expect(page.locator(".coach .turn").nth(2)).toContainText("in USA: This country name takes \"the\". Fix it in your text, then check.");
  await expect(page.locator("#tab-feedback")).toContainText("Not yet · 1 point");
  await expect(page.locator("#annotated mark")).toHaveCount(1);
  await expect(page.locator("#check")).toBeDisabled();
  await expectNoSideScroll(page);
  await picture(page, testInfo, "coach-c-fixed");

  await editText(page, FIXED_2);
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(page.locator(".coach")).toContainText("All 2 points are done.");
  await expect(page.locator("#check")).toBeEnabled();
  await expect(page.locator("#coach-note")).toBeHidden();
  await page.locator("#check").click();
  await expect(page.locator(".verdict-box.met")).toBeVisible();
  await expect(page.locator(".c1-version .got-here")).toHaveText("You got here yourself; the C1 version only changes 7 words.");
  await expect(page.locator(".coach")).toHaveCount(0);
  await picture(page, testInfo, "coach-d-pass");
});

test("I don't know: a smaller question, then directions, then the move on another topic, then the C1 version", async ({ page }, testInfo) => {
  await setUpCoach(page);
  await checkFirstTry(page);
  const dontKnow = () => page.getByRole("button", { name: "I don't know" }).click();
  await dontKnow();
  await expect(page.locator(".coach .rung")).toHaveText("Ask yourself");
  await expect(page.locator(".coach .q")).toHaveText("What were the years without calls like for him?");
  await dontKnow();
  await expect(page.locator(".coach .rung")).toHaveText("Name the missing step");
  await expect(page.locator(".coach .coach-chip")).toHaveText(["what it proves", "why it happens"]);
  await expect(page.locator(".coach input.answer")).toHaveCount(0);
  await picture(page, testInfo, "coach-directions");
  await page.getByRole("button", { name: "what it proves" }).click();
  await expect(page.locator(".coach .q")).toHaveText("How does he feel now after a call?");
  await dontKnow();
  await expect(page.locator(".coach .rung")).toHaveText("See the move");
  await expect(page.locator(".coach .turn").first()).toContainText("Public libraries");
  await dontKnow();
  await expect(page.locator(".coach .turn").first()).toContainText("This one is hard to find alone.");
  await page.getByRole("button", { name: "Show me a C1 version", exact: true }).click();
  await expect(page.locator(".c1-version")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try it on a new topic" })).toBeVisible();
  await expect(page.locator("#check")).toBeHidden();
});

test("an unclear answer gets one plain line and the next question; I don't understand explains it another way", async ({ page }) => {
  await setUpCoach(page);
  await checkFirstTry(page);
  await page.locator(".coach input.answer").fill("he got a phone");
  await page.locator(".coach input.answer").press("Enter");
  await expect(page.locator(".coach .turn").first()).toContainText("is what he has, not a change for him.");
  await expect(page.locator(".coach .q")).toHaveText("How does he feel after a call?");
  await page.getByRole("button", { name: "I don't understand" }).click();
  await expect(page.locator(".coach")).toContainText("Think of a friend who moved away");
});

test("almost: the idea is in the sentence, only a leftover stays; the reply names it and the mark moves to it", async ({ page }, testInfo) => {
  await setUpCoach(page);
  await checkFirstTry(page);
  await page.locator(".coach input.answer").fill("He feels close to his son again.");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".coach .frame").first()).toBeVisible();
  await editText(page, BELONGING);
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(page.locator(".coach .turn.almost")).toHaveText("CoachAlmost. 'improved his life' still repeats your first sentence. Replace those words with what the calls actually did for him.");
  await expect(page.locator('#annotated mark[data-k="k-c-comment"]')).toHaveText("improved his life");
  await expect(page.locator(".coach .steps-count")).toHaveText("Point 1 of 2");
  await expect(page.locator("#check")).toBeDisabled();
  await expectNoSideScroll(page);
  await picture(page, testInfo, "coach-almost");
});

test("a point my rewrite already fixed ticks on the way, so it never blocks; each point is one card", async ({ page }, testInfo) => {
  await setUpCoach(page, { stale: true });
  await checkFirstTry(page);
  await expect(page.locator(".coach .steps-count")).toHaveText("Point 1 of 3");
  await page.locator(".coach input.answer").fill("He is not lonely any more.");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".coach .frame").first()).toBeVisible(); // the answer has redrawn my text
  await editText(page, TEXT.replace("has not only improved his life but also gave him reminiscence", "helped him out of his loneliness but also gave him a sense of closeness to his son"));
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(page.locator(".coach")).toContainText("Verb form after 'has': Fixed on the way: 'the USA' is right now.");
  await expect(page.locator(".coach .steps-count")).toHaveText("Point 2 of 3");
  // The accuracy point: one coach card with its quote and rule, no second card.
  await expect(page.locator(".coach .turn:not(.good):not(.me)")).toHaveCount(1);
  await editText(page, TEXT.replace("has not only improved his life but also gave him reminiscence", "helped him out of his loneliness but also gave him a sense of closeness to his son").replace("in USA", "in the USA"));
  await page.getByRole("button", { name: "Check this sentence" }).click();
  await expect(page.locator(".coach")).toContainText("All 3 points are done.");
  await expect(page.locator("#check")).toBeEnabled();
  await picture(page, testInfo, "coach-fixed-on-the-way");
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
