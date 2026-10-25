// Browser tests for the coached session on a coached skill (SESSION-PLAN.md, slice 3c), at phone (360px) and desktop
// (1280px) width: the skill screen with its tabs (The skill, Think first, Your focus), the writing screen without
// them, "Fix it together" in the feedback column, and the "Your focus" line on the start screen. The page and the
// check are faked in the browser like e2e/coach.spec.js does (the real todayPage() and coachView(), no AI), and the
// to-do is a fixed list like e2e/session.spec.js. Pictures go to e2e-output/session/ (no screenshot comparison).
process.env.BETTERWRITE_DB = ":memory:"; // coach.js logs through the database: never the real one here

const fs = require("node:fs");
const path = require("node:path");
const { test, expect } = require("@playwright/test");
const { loadCurriculum } = require("../curriculum");
const { todayPage } = require("../today");
const { todayWords } = require("../word-bank");
const { coachView, runCoach } = require("../coach");

const OUT = path.join(__dirname, "..", "e2e-output", "session");
const CONTENT = loadCurriculum();
const CURRICULUM = CONTENT.curriculum;
const SKILL_ID = "c1-example-comment";
const SKILL = CURRICULUM.skills.find((s) => s.id === SKILL_ID);
const TOPIC = "technology helping older people";
const TEXT =
  "Technology has improved the quality of life for older people. For instance, my grandfather now can call his son in USA using a mobile phone, whereas before he used to go years without ever contacting him, and the calls have also gave him reminiscence.";
const FOCUS = {
  habit: { kind: "idea", name: "Say the exact change, not a general result", short: "the exact change", plain: "Your idea stays general." },
  stopped: 16, of: 19, pairs: [], grammar: null, test: "If the sentence would fit any topic, it is not C1 yet.",
};

const line = (fields) => ({ extra: false, state: "todo", result: "", next: false, ...fields });
const TODO = {
  day: "2026-10-24",
  level: "C1",
  items: [line({ key: "task", kind: "task", skillId: SKILL_ID, skillTitle: SKILL.title, title: "Today's skill: " + SKILL.title, why: "Skill 9 of 21. One pass opens the next skill.", minutes: 8, link: { scroll: "write-step" }, next: true })],
  next: "task",
  done: 0,
  total: 1,
  minutesLeft: 8,
  allDone: false,
  coreDone: false,
  coach: "Start with today's skill.",
  moved: [],
  more: [],
};

// Every skill before the grandfather skill is secure, so it is today's skill (the same as e2e/coach.spec.js).
function coachTodayPage() {
  const skills = CURRICULUM.skills;
  const before = skills.slice(0, skills.findIndex((s) => s.id === SKILL_ID));
  const attempts = [];
  before.forEach((skill, i) => {
    for (const day of [1, 2]) attempts.push({ taskId: "t" + i + "-" + day, skillId: skill.id, topic: skill.topics[0], text: "x", result: { summary: "x" }, passed: true, date: new Date(2026, 9, day, 9) });
  });
  const page = todayPage(CURRICULUM, attempts, new Date(2026, 9, 11, 15));
  return { ...page, topic: TOPIC, taskText: SKILL.task.replace("{topic}", TOPIC), words: todayWords([], CONTENT.coreWords, SKILL_ID), grammarFix: null, thinkCheck: null, focus: FOCUS, todo: TODO, warmup: null };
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

// The real coach steps with a fake small model: only the opening of a point is needed here.
const fakeModel = async (request) => ({
  coach_parts: { parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What changed for him after the calls?", frame: "feeling", replace: "gave him reminiscence", lead: "gave him" },
})[request.purpose];

async function setUp(page) {
  await page.addInitScript(() => localStorage.setItem("bw-session", "on"));
  const result = notYetResult();
  await page.route("**/api/today/coach", async (route) => {
    const body = JSON.parse(route.request().postData());
    const ctx = { skill: SKILL, curriculum: CURRICULUM, result, writing: TEXT, topic: TOPIC, level: { targetLevel: "C1" }, userId: 1, taskId: "task-1", c1Text: "", notes: [], fullCheck: async () => ({ result, passed: false }) };
    try {
      const { store, reply } = await runCoach(fakeModel, ctx, body);
      result.coach = store;
      delete reply.frame;
      await route.fulfill({ json: { ...reply, coach: coachView({ skill: SKILL, curriculum: CURRICULUM, result, focus: FOCUS }) } });
    } catch (error) {
      await route.fulfill({ status: error.status || 500, json: { error: error.message } });
    }
  });
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/today", (route) => route.fulfill({ json: coachTodayPage() }));
  await page.route("**/api/todo", (route) => route.fulfill({ json: TODO }));
  await page.route("**/api/todo/opened", (route) => route.fulfill({ json: { ok: true } }));
  await page.route("**/api/today/check", (route) =>
    route.fulfill({
      json: {
        taskId: "task-1", tries: 1, triesLeft: 4, passed: false, result, c1Available: true, hintItem: "comment", wordNote: null, passDays: 0, secure: false,
        coachMode: true, coach: coachView({ skill: SKILL, curriculum: CURRICULUM, result, focus: FOCUS }),
      },
    }));
}

const body = (page) => page.locator("body");
async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("a coached skill: the skill screen keeps its tabs, and Think first is a page of it", async ({ page }, testInfo) => {
  await setUp(page);
  await page.goto("/");
  await page.locator("#session-start").click();
  await expect(body(page)).toHaveClass(/t-learn/);
  // The tabs of a coached skill: The skill, Think first (and Your focus, which opens from the journey card).
  const tabs = page.locator("#side-tabs");
  await expect(tabs).toBeVisible();
  await expect(tabs.getByRole("tab", { name: /The skill/ })).toBeVisible();
  await expect(tabs.getByRole("tab", { name: /Think first/ })).toBeVisible();
  await expect(page.locator("#skill")).toBeVisible();
  await expect(page.locator("#session-act-btn")).toHaveText("I'm ready to write"); // Think first is never a gate
  await tabs.getByRole("tab", { name: /Think first/ }).click();
  await expect(page.locator("#think-panel")).toBeVisible();
  await expect(page.locator("#skill")).toBeHidden();
  await expect(page.locator("#draft")).toBeHidden(); // still the skill screen
  await expect(page.locator("#session-act-btn")).toHaveText("I'm ready to write");
  await expectNoSideScroll(page);
  fs.mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, `coached-think-${testInfo.project.name}.png`) });
});

test("a coached skill: coming back to a started session (the logo, a reload) opens on The skill, not on folded tabs", async ({ page }) => {
  await setUp(page);
  await page.goto("/");
  await page.locator("#session-start").click(); // the browser now remembers that today's session was started
  await page.reload();
  await expect(body(page)).toHaveClass(/t-learn/);
  await expect(page.getByRole("tab", { name: /The skill/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#skill")).toBeVisible(); // not a blank screen under three folded tabs
  await expect(page.locator("#session-act-btn")).toHaveText("I'm ready to write");
});

test("a coached skill: my writing has no tabs; Fix it together is in the feedback column", async ({ page }, testInfo) => {
  await setUp(page);
  await page.goto("/");
  await page.locator("#session-start").click();
  await page.locator("#session-act-btn").click(); // I'm ready to write
  await expect(body(page)).toHaveClass(/t-write/);
  await expect(page.locator("#side-tabs")).toBeHidden();
  await expect(page.locator("#think-panel")).toBeHidden();
  await expect(page.locator("#skill")).toBeHidden();
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".coach")).toBeVisible();
  await expect(body(page)).toHaveClass(/fb-on/);
  await expect(page.locator("#side-tabs")).toBeHidden(); // the tab bar never comes back on this screen
  await expect(page.locator("#session-act")).toBeHidden();
  const writing = await page.locator("#write-step").boundingBox();
  const feedback = await page.locator("#verdict").boundingBox();
  const wide = page.viewportSize().width >= 1200;
  if (wide) expect(feedback.x).toBeGreaterThan(writing.x + writing.width - 4);
  else expect(feedback.y).toBeLessThan(writing.y);
  // The coach's words about where my text is are true in this layout: beside the coach it is "on the left".
  await expect(page.locator("#verdict .coach .bubble.newest")).toContainText(wide ? "on the left" : "in your text");
  await expectNoSideScroll(page);
  fs.mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, `coached-fix-${testInfo.project.name}.png`), fullPage: true });
});

test("the Your focus line on the start screen opens the skill screen with the focus", async ({ page }) => {
  await setUp(page);
  await page.goto("/");
  await expect(body(page)).toHaveClass(/s-start/);
  await page.getByRole("button", { name: /Your focus/ }).click();
  await expect(body(page)).toHaveClass(/t-learn/);
  await expect(page.locator("#focus-panel")).toBeVisible();
  await expect(page.locator("#focus-panel")).toContainText("the exact change");
  await expect(page.locator("#session-act-btn")).toHaveText("I'm ready to write");
});
