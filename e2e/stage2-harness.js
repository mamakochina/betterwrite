// Browser-test helper for Think first and Fix it together on a stage 2 skill of either ladder (COACH-SPREAD, slice 1).
// Not a test file (Playwright only runs *.spec.js). It fakes the Today page, the Think first check and the writing
// check in the browser, and answers every coach step with the REAL coach.js (runCoach, coachView) with a fake small
// model and a fake full check, so the AI is never called (the same way e2e/coach.spec.js does it).
process.env.BETTERWRITE_DB = ":memory:"; // coach.js logs through the database: never the real one here

const path = require("node:path");
const { loadCurriculum } = require("../curriculum");
const { todayPage } = require("../today");
const { todayWords } = require("../word-bank");
const { coachView, runCoach } = require("../coach");

const ROOT = path.join(__dirname, "..");
const CONTENT = { C1: loadCurriculum(ROOT, "C1"), B2: loadCurriculum(ROOT, "B2") };

// The Today page when `skillId` is today's skill: every skill before it is secure (two passes on two days).
function todayPageFor(level, skillId, topic) {
  const { curriculum, coreWords } = CONTENT[level];
  const skill = curriculum.skills.find((s) => s.id === skillId);
  const before = curriculum.skills.slice(0, curriculum.skills.indexOf(skill));
  const attempts = [];
  before.forEach((s, i) => {
    for (const day of [1, 2]) attempts.push({ taskId: "t" + i + "-" + day, skillId: s.id, topic: s.topics[0], text: "x", result: { summary: "x" }, passed: true, date: new Date(2026, 9, day, 9).toISOString() });
  });
  const page = todayPage(curriculum, attempts, new Date(2026, 9, 11, 15));
  return { ...page, topic, taskText: skill.task.replace("{topic}", topic), words: todayWords([], coreWords, skillId), grammarFix: null, thinkCheck: null, focus: null };
}

// options: level, skillId, topic, text, result (the not-yet check), model (the fake small model: (request) => answer),
// fullCheck (async (text, task) => { result, passed }), think (the answer of POST /api/today/think: (body) => answer).
// Returns the task: { result, checks, sent, thinkSent, coachSteps }.
async function setUpStage2(page, options) {
  const { level, skillId, topic, text, model, fullCheck, think } = options;
  const { curriculum } = CONTENT[level];
  const skill = curriculum.skills.find((s) => s.id === skillId);
  const task = { result: JSON.parse(JSON.stringify(options.result)), checks: 0, sent: [], thinkSent: [], coachSteps: [] };
  const view = () => coachView({ skill, curriculum, result: task.result, writing: text });
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: level, goal: "General" } } }));
  await page.route("**/api/today", (route) => route.fulfill({ json: todayPageFor(level, skillId, topic) }));
  await page.route("**/api/today/think", async (route) => {
    const body = JSON.parse(route.request().postData());
    task.thinkSent.push(body);
    await route.fulfill({ json: think ? think(body) : { rows: [], arrows: [], ready: false, toFix: 0, reused: false, checksLeft: 4 } });
  });
  await page.route("**/api/today/check", async (route) => {
    task.checks++;
    task.sent.push(JSON.parse(route.request().postData()));
    if (task.checks === 1) {
      await route.fulfill({ json: { taskId: "task-1", tries: 1, triesLeft: 4, passed: false, result: task.result, c1Available: true, hintItem: null, wordNote: null, passDays: 0, secure: false, coachMode: true, coach: view() } });
      return;
    }
    const passed = JSON.parse(JSON.stringify(options.result));
    passed.verdicts.forEach((v) => Object.assign(v, { verdict: "met", fault: "", questions: [] }));
    passed.c1_version = options.version || { text, changes: [] };
    await route.fulfill({ json: { taskId: "task-1", tries: 2, triesLeft: 0, passed: true, result: passed, c1Available: false, hintItem: null, wordNote: null, passDays: 1, secure: false, coachMode: true, coach: null } });
  });
  await page.route("**/api/today/coach", async (route) => {
    const body = JSON.parse(route.request().postData());
    task.coachSteps.push(body);
    const ctx = {
      skill, curriculum, result: task.result, writing: text, topic, level: { targetLevel: level }, userId: 1, taskId: "task-1", c1Text: "", notes: [],
      fullCheck: (fixed) => fullCheck(fixed, task), answersBefore: 0, freeAnswers: 2,
    };
    try {
      const { store, reply } = await runCoach(model, ctx, body);
      task.result.coach = store;
      delete reply.frame;
      await route.fulfill({ json: { ...reply, coach: view() } });
    } catch (error) {
      await route.fulfill({ status: error.status || 500, json: { error: error.message } });
    }
  });
  await page.route("**/api/today/reveal", (route) => route.fulfill({ json: { taskId: "task-1", c1Version: options.version || { text, changes: [] }, closed: true } }));
  return task;
}

module.exports = { setUpStage2, todayPageFor, CONTENT };
