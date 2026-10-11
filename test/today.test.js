// Tests for today.js: which task the Today page shows, and what it sends to the browser.
// Pure code, no database, no AI. Dates are built in local time (October 2026).
const test = require("node:test");
const assert = require("node:assert");
const { planToday, skillCard, todayPage } = require("../today");
const { loadCurriculum } = require("../curriculum");

const { curriculum } = loadCurriculum();
const SKILLS = curriculum.skills;
const [S1, S2, S3] = SKILLS.map((s) => s.id);

// October <day>, at <hour> o'clock local time.
const at = (day, hour = 12) => new Date(2026, 9, day, hour).toISOString();
const NOW = new Date(2026, 9, 11, 15); // October 11, 3 pm

let n = 0;
// One try. Each call is its own task unless a taskId is given.
function attempt(skillId, passed, date, extra = {}) {
  n++;
  const topic = SKILLS.find((s) => s.id === skillId).topics[0];
  return { taskId: "task" + n, skillId, topic, text: "Some text.", result: { summary: "x" }, passed, date, ...extra };
}

test("first day: the first skill, as a new skill, with no open task", () => {
  const plan = planToday(SKILLS, [], NOW);
  assert.strictEqual(plan.kind, "learn");
  assert.strictEqual(plan.skillId, S1);
  assert.strictEqual(plan.open, null);
});

test("after a pass, the next skill opens the same day", () => {
  const plan = planToday(SKILLS, [attempt(S1, true, at(11, 9))], NOW);
  assert.deepStrictEqual([plan.kind, plan.skillId], ["learn", S2]);
});

test("a due review comes first, before the current skill", () => {
  const attempts = [attempt(S1, true, at(9)), attempt(S2, true, at(9))];
  const plan = planToday(SKILLS, attempts, NOW);
  assert.deepStrictEqual([plan.kind, plan.skillId], ["review", S1]);
});

test("a task I started today and have not passed stays on screen, with its topic, tries and last result", () => {
  const first = attempt(S1, false, at(11, 9), { taskId: "open", topic: "fast fashion" });
  const second = attempt(S1, false, at(11, 10), { taskId: "open", topic: "fast fashion", text: "Second try." });
  const plan = planToday(SKILLS, [first, second], NOW);
  assert.strictEqual(plan.kind, "learn");
  assert.strictEqual(plan.skillId, S1);
  assert.deepStrictEqual(plan.open, { taskId: "open", topic: "fast fashion", tries: 2, text: "Second try.", result: { summary: "x" } });
});

test("a failed review stays open the same day, and is called a review", () => {
  const attempts = [attempt(S1, true, at(9)), attempt(S1, false, at(11, 9), { taskId: "rev" })];
  const plan = planToday(SKILLS, attempts, NOW);
  assert.deepStrictEqual([plan.kind, plan.skillId, plan.open.taskId], ["review", S1, "rev"]);
});

test("a not-yet try from an earlier day is not open today", () => {
  const plan = planToday(SKILLS, [attempt(S1, false, at(10))], NOW);
  assert.strictEqual(plan.open, null);
  assert.strictEqual(plan.skillId, S1);
});

test("a task passed on a later try is not open", () => {
  const attempts = [attempt(S1, false, at(11, 9), { taskId: "t" }), attempt(S1, true, at(11, 10), { taskId: "t" })];
  const plan = planToday(SKILLS, attempts, NOW);
  assert.strictEqual(plan.open, null);
  assert.strictEqual(plan.skillId, S2);
});

test("every skill passed and no review due: nothing to do today", () => {
  const attempts = SKILLS.map((s) => attempt(s.id, true, at(11, 9)));
  const plan = planToday(SKILLS, attempts, NOW);
  assert.strictEqual(plan.kind, "done");
  assert.strictEqual(plan.skillId, null);
});

test("the skill card sends short checklist names, not the texts written for the AI", () => {
  const card = skillCard(SKILLS[0]);
  assert.strictEqual(card.title, SKILLS[0].title);
  assert.deepStrictEqual(card.model.highlight, SKILLS[0].model.highlight);
  for (const item of card.checklist) {
    assert.deepStrictEqual(Object.keys(item), ["id", "name"]);
  }
});

test("the page: first day shows skill 1 of 19 with an unused topic and the topic in the task", () => {
  const page = todayPage(curriculum, [], NOW);
  assert.strictEqual(page.kind, "learn");
  assert.strictEqual(page.position, 1);
  assert.strictEqual(page.totalSkills, 19);
  assert.strictEqual(page.stage.stage, 1);
  assert.strictEqual(page.topic, SKILLS[0].topics[0]);
  assert.ok(page.taskText.includes(page.topic));
  assert.ok(!page.taskText.includes("{topic}"));
  assert.strictEqual(page.passDays, 0);
});

test("the page: the ladder lists every stage and skill, with passed and secure marked", () => {
  const attempts = [attempt(S1, true, at(9)), attempt(S1, true, at(10)), attempt(S2, true, at(10))];
  const page = todayPage(curriculum, attempts, NOW);
  assert.strictEqual(page.ladder.length, 5);
  assert.deepStrictEqual(page.ladder.map((s) => s.skills.length), [6, 4, 3, 3, 3]);
  assert.deepStrictEqual(page.ladder[0].skills.slice(0, 3), [
    { id: S1, passed: true, secure: true },
    { id: S2, passed: true, secure: false },
    { id: S3, passed: false, secure: false },
  ]);
  assert.strictEqual(page.ladder[0].done, false);
});

test("the page: an open task keeps its locked topic", () => {
  const page = todayPage(curriculum, [attempt(S1, false, at(11, 9), { topic: "my own idea" })], NOW);
  assert.strictEqual(page.topic, "my own idea");
  assert.ok(page.taskText.includes("my own idea"));
});

test("the page: nothing to do sends no skill", () => {
  const attempts = SKILLS.map((s) => attempt(s.id, true, at(11, 9)));
  const page = todayPage(curriculum, attempts, NOW);
  assert.strictEqual(page.kind, "done");
  assert.strictEqual(page.skill, undefined);
  assert.strictEqual(page.ladderDone, false); // passed once is not secure
});
