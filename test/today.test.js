// Tests for today.js: which task the Today page shows, and what it sends to the browser.
// Pure code, no database, no AI. Dates are built in local time (October 2026).
const test = require("node:test");
const assert = require("node:assert");
const { planToday, skillCard, todayPage, taskState, firstUnmet, canSeeC1, publicResult, hasC1, canPractise, MAX_TRIES_PER_TASK } = require("../today");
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
  assert.deepStrictEqual(plan.open, {
    taskId: "open",
    topic: "fast fashion",
    tries: 2,
    triesLeft: 3,
    text: "Second try.",
    result: { summary: "x" },
    c1Available: true, // "Show me a C1 version" can write one
    hintItem: null, // this fake result has no verdicts
  });
});

// ---- Tries and hints (build step 5) ----

// Verdicts for SKILLS[0]: every item met except the ids given.
function verdicts(skill, notYet = []) {
  return [...skill.checklist.map((i) => i.id), "accuracy"].map((id) => ({ id, verdict: notYet.includes(id) ? "not_yet" : "met" }));
}

test("taskState counts tries, tries left and a used-up task", () => {
  const tries = [1, 2, 3, 4, 5].map((h) => attempt(S1, false, at(11, h), { taskId: "t" }));
  assert.strictEqual(MAX_TRIES_PER_TASK, 5);
  assert.deepStrictEqual(taskState(tries.slice(0, 1), "t"), { tries: 1, passed: false, revealed: false, triesLeft: 4, usedUp: false });
  assert.deepStrictEqual(taskState(tries, "t"), { tries: 5, passed: false, revealed: false, triesLeft: 0, usedUp: true });
  const passedOnLast = [...tries.slice(0, 4), attempt(S1, true, at(11, 5), { taskId: "t" })];
  assert.deepStrictEqual(taskState(passedOnLast, "t"), { tries: 5, passed: true, revealed: false, triesLeft: 0, usedUp: false });
});

// ---- The C1 version (golden rule 3) ----

const C1 = { text: "A C1 version.", changes: [] };

test("a revealed task is closed: no tries left, not passed, not used up", () => {
  const tries = [attempt(S1, false, at(11, 9), { taskId: "t", revealed: true })];
  assert.deepStrictEqual(taskState(tries, "t"), { tries: 1, passed: false, revealed: true, triesLeft: 0, usedUp: false });
});

test("the C1 version is held back until a pass, the last try or a reveal", () => {
  const result = { summary: "x", c1_version: C1 };
  const open = { passed: false, revealed: false, usedUp: false };
  assert.strictEqual(canSeeC1(open), false);
  assert.deepStrictEqual(publicResult(result, open), { summary: "x" });
  assert.deepStrictEqual(result.c1_version, C1, "the saved result is not changed");
  for (const shown of [{ ...open, passed: true }, { ...open, revealed: true }, { ...open, usedUp: true }]) {
    assert.deepStrictEqual(publicResult(result, shown), result);
  }
  assert.strictEqual(publicResult(null, open), null);
  assert.deepStrictEqual([hasC1(result), hasC1({ summary: "x" }), hasC1({ c1_version: null }), hasC1(null)], [true, false, false, false]);
});

test("the server's own notes with a try (hint rungs, practice offers logged) never go to the page", () => {
  const result = { summary: "x", hint_rungs: { shows: 2 }, practice_offered: { "c-shows": true }, c1_version: C1 };
  const open = { passed: false, revealed: false, usedUp: false };
  assert.deepStrictEqual(publicResult(result, open), { summary: "x" });
  assert.deepStrictEqual(publicResult(result, { ...open, passed: true }), { summary: "x", c1_version: C1 }, "also when the C1 version may be shown");
  assert.deepStrictEqual(result.hint_rungs, { shows: 2 }, "the saved result is not changed");
  const plain = { summary: "x" };
  assert.strictEqual(publicResult(plain, { ...open, passed: true }), plain, "a result with no notes is sent as it is");
});

test("an open task never sends its C1 version, only that one is available", () => {
  const plan = planToday(SKILLS, [attempt(S1, false, at(11, 9), { result: { summary: "x", c1_version: C1 } })], NOW);
  assert.deepStrictEqual(plan.open.result, { summary: "x" });
  assert.strictEqual(plan.open.c1Available, true);
});

test("after a reveal, the same skill comes back at once as a new task on a new topic", () => {
  const seen = attempt(S1, false, at(11, 9), { taskId: "seen", revealed: true });
  const plan = planToday(SKILLS, [seen], NOW);
  assert.deepStrictEqual([plan.kind, plan.skillId, plan.open, plan.resting], ["learn", S1, null, null]);
  assert.notStrictEqual(todayPage(curriculum, [seen], NOW).topic, seen.topic);

  // A review I revealed comes back as a review of the same skill, not the current skill.
  const review = [attempt(S1, true, at(9)), attempt(S1, false, at(11, 9), { taskId: "rev", revealed: true })];
  assert.deepStrictEqual([planToday(SKILLS, review, NOW).kind, planToday(SKILLS, review, NOW).skillId], ["review", S1]);
});

test("firstUnmet: the first not-yet checklist item in skill order, then accuracy, else null", () => {
  const skill = SKILLS[0];
  const [first, second] = skill.checklist.map((i) => i.id);
  assert.strictEqual(firstUnmet(skill, verdicts(skill, [second, first])), first);
  assert.strictEqual(firstUnmet(skill, verdicts(skill, ["accuracy"])), "accuracy");
  assert.strictEqual(firstUnmet(skill, verdicts(skill)), null);
  assert.strictEqual(firstUnmet(skill, verdicts(skill).slice(1)), first); // a missing item counts as not yet
  assert.strictEqual(firstUnmet(skill, undefined), null);
});

test("an open task names the item its hints are about", () => {
  const skill = SKILLS[0];
  const second = skill.checklist[1].id;
  const plan = planToday(SKILLS, [attempt(S1, false, at(11, 9), { result: { verdicts: verdicts(skill, [second]) } })], NOW);
  assert.strictEqual(plan.open.hintItem, second);
});

test("after 5 not-yet tries the task closes and the same skill comes back at once on a new topic", () => {
  const tries = [7, 8, 9, 10, 11].map((h) => attempt(S1, false, at(11, h), { taskId: "t" }));
  const plan = planToday(SKILLS, tries, NOW);
  assert.deepStrictEqual([plan.kind, plan.skillId, plan.open, plan.resting], ["learn", S1, null, null]);
  // ...on a topic it has not used yet.
  assert.notStrictEqual(todayPage(curriculum, tries, NOW).topic, tries[0].topic);
});

test("a review that uses up its tries comes back as a review of the same skill on a new topic", () => {
  const attempts = [attempt(S1, true, at(9)), ...[7, 8, 9, 10, 11].map((h) => attempt(S1, false, at(11, h), { taskId: "rev" }))];
  const plan = planToday(SKILLS, attempts, NOW);
  assert.deepStrictEqual([plan.kind, plan.skillId, plan.open, plan.resting], ["review", S1, null, null]);
});

test("the page: the try limit is sent, and a fresh page has no resting skill", () => {
  const page = todayPage(curriculum, [], NOW);
  assert.strictEqual(page.maxTries, 5);
  assert.strictEqual(page.resting, undefined);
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
  assert.strictEqual(card.whenToUse, SKILLS[0].whenToUse);
  assert.deepStrictEqual(card.model.highlight, SKILLS[0].model.highlight);
  for (const item of card.checklist) {
    assert.deepStrictEqual(Object.keys(item), ["id", "name"]);
  }
});

test("the page: first day shows skill 1 of 21 with an unused topic and the topic in the task", () => {
  const page = todayPage(curriculum, [], NOW);
  assert.strictEqual(page.kind, "learn");
  assert.strictEqual(page.position, 1);
  assert.strictEqual(page.totalSkills, 21);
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
  assert.deepStrictEqual(page.ladder.map((s) => s.skills.length), [6, 5, 4, 3, 3]);
  assert.deepStrictEqual(page.ladder[0].skills.slice(0, 3), [
    { id: S1, title: SKILLS[0].title, passed: true, secure: true, freeWriting: 0 },
    { id: S2, title: SKILLS[1].title, passed: true, secure: false, freeWriting: 0 },
    { id: S3, title: SKILLS[2].title, passed: false, secure: false, freeWriting: 0 },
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

// ---- Where I am (the "Where you are" strip on the Progress page) ----

test("the page: current is the first skill never passed, with its place and stage", () => {
  assert.deepStrictEqual(todayPage(curriculum, [], NOW).current, {
    id: S1,
    title: SKILLS[0].title,
    position: 1,
    stage: { stage: 1, name: curriculum.stages[0].name },
  });
  const page = todayPage(curriculum, [attempt(S1, true, at(11, 9)), attempt(S2, true, at(11, 10))], NOW);
  assert.strictEqual(page.current.id, S3);
  assert.strictEqual(page.current.position, 3);
});

test("the page: current stays on the current skill while today's task is a review", () => {
  const attempts = [attempt(S1, true, at(9)), attempt(S2, true, at(9))];
  const page = todayPage(curriculum, attempts, NOW);
  assert.strictEqual(page.kind, "review");
  assert.strictEqual(page.skill.id, S1);
  assert.strictEqual(page.current.id, S3);
});

test("the page: current is null once every skill is passed", () => {
  const attempts = SKILLS.map((s) => attempt(s.id, true, at(11, 9)));
  assert.strictEqual(todayPage(curriculum, attempts, NOW).current, null);
});

test("the page: current names the stage of a later skill", () => {
  const firstOfStage2 = SKILLS.findIndex((s) => s.stage === 2);
  const attempts = SKILLS.slice(0, firstOfStage2).map((s) => attempt(s.id, true, at(11, 9)));
  const page = todayPage(curriculum, attempts, NOW);
  assert.strictEqual(page.current.position, firstOfStage2 + 1);
  assert.deepStrictEqual(page.current.stage, { stage: 2, name: curriculum.stages[1].name });
});

// ---- Practise a passed skill again (picked from the ladder) ----

test("canPractise: only a skill I have passed, never an unknown or unpassed one", () => {
  const attempts = [attempt(S1, true, at(9))];
  assert.strictEqual(canPractise(SKILLS, attempts, S1), true);
  assert.strictEqual(canPractise(SKILLS, attempts, S2), false); // the current skill, not passed yet
  assert.strictEqual(canPractise(SKILLS, attempts, "no-such-skill"), false);
  assert.strictEqual(canPractise(SKILLS, attempts, undefined), false);
});

test("practice: the picked skill as a new task, even when a review or the current skill is due", () => {
  const attempts = [attempt(S1, true, at(9)), attempt(S2, true, at(9))];
  const plan = planToday(SKILLS, attempts, NOW, S2);
  assert.deepStrictEqual([plan.kind, plan.skillId, plan.open], ["practice", S2, null]);
});

test("practice: a secure skill can be practised too", () => {
  const attempts = [attempt(S1, true, at(9)), attempt(S1, true, at(10))];
  const plan = planToday(SKILLS, attempts, NOW, S1);
  assert.deepStrictEqual([plan.kind, plan.skillId], ["practice", S1]);
});

test("practice: an open task for that skill today comes back as I left it", () => {
  const attempts = [attempt(S1, true, at(9)), attempt(S1, false, at(11, 9), { taskId: "p1", practice: true })];
  const plan = planToday(SKILLS, attempts, NOW, S1);
  assert.strictEqual(plan.kind, "practice");
  assert.strictEqual(plan.open.taskId, "p1");
  assert.strictEqual(plan.open.triesLeft, MAX_TRIES_PER_TASK - 1);
});

test("practice: after a pass, a reveal or every try, the skill can be practised again as a new task", () => {
  const passed = [attempt(S1, true, at(9)), attempt(S1, true, at(11, 9), { practice: true })];
  assert.strictEqual(planToday(SKILLS, passed, NOW, S1).open, null);
  const revealed = [attempt(S1, true, at(9)), attempt(S1, false, at(11, 9), { practice: true, revealed: true })];
  assert.strictEqual(planToday(SKILLS, revealed, NOW, S1).open, null);
  const usedUp = [attempt(S1, true, at(9)), ...[7, 8, 9, 10, 11].map((h) => attempt(S1, false, at(11, h), { taskId: "u", practice: true }))];
  assert.strictEqual(planToday(SKILLS, usedUp, NOW, S1).open, null);
});

test("practice tasks do not take over today's task: an open practice task is not today's open task", () => {
  const attempts = [
    attempt(S1, true, at(9)),
    attempt(S2, false, at(11, 9), { taskId: "today" }),
    attempt(S1, false, at(11, 10), { taskId: "p1", practice: true }),
  ];
  const plan = planToday(SKILLS, attempts, NOW);
  assert.deepStrictEqual([plan.kind, plan.skillId, plan.open.taskId], ["learn", S2, "today"]);
});

test("practice tasks do not take over today's task: a revealed practice task does not bring its skill back", () => {
  const attempts = [attempt(S1, true, at(9)), attempt(S1, false, at(11, 10), { practice: true, revealed: true })];
  const plan = planToday(SKILLS, attempts, NOW);
  assert.deepStrictEqual([plan.kind, plan.skillId], ["learn", S2]);
});

test("a practice pass counts like any pass: on a second day it makes the skill secure", () => {
  const attempts = [attempt(S1, true, at(9)), attempt(S1, true, at(11, 9), { practice: true })];
  const page = todayPage(curriculum, attempts, NOW);
  assert.deepStrictEqual(page.ladder[0].skills[0], { id: S1, title: SKILLS[0].title, passed: true, secure: true, freeWriting: 0 });
});

test("the page: a practice task sends kind practice and the picked skill's card and topic", () => {
  const attempts = [attempt(S1, true, at(9)), attempt(S2, true, at(10))];
  const page = todayPage(curriculum, attempts, NOW, S2);
  assert.strictEqual(page.kind, "practice");
  assert.strictEqual(page.skill.id, S2);
  assert.strictEqual(page.position, 2);
  assert.ok(SKILLS[1].topics.includes(page.topic));
});

test("historyView lists my passed writing per skill, newest first, and skips not-yet tries", () => {
  const { historyView } = require("../today");
  const base = { skillId: "s1", topic: "Cities", result: null };
  const attempts = [
    { ...base, taskId: "a", text: "First pass.", passed: true, date: "2026-10-10T09:00:00.000Z" },
    { ...base, taskId: "b", text: "A weak try.", passed: false, date: "2026-10-11T09:00:00.000Z" },
    { ...base, taskId: "c", text: "Second pass.", passed: true, date: "2026-10-12T09:00:00.000Z" },
    { skillId: "s2", topic: "Work", taskId: "placement-x", text: "A whole long paragraph.", passed: true, date: "2026-10-09T09:00:00.000Z", result: { placement: true, evidence: "The quoted sentence." } },
  ];
  const history = historyView(attempts);
  assert.deepStrictEqual(history.s1.map((h) => h.text), ["Second pass.", "First pass."]);
  assert.strictEqual(history.s2[0].text, "The quoted sentence.");
  assert.strictEqual(history.s2[0].placement, true);
});

test("historyView sends the C1 version of a passed try, and null when there is none", () => {
  const { historyView } = require("../today");
  const c1 = { text: "A C1 sentence.", changes: [{ from: "Pass", to: "C1", why: "Stronger." }] };
  const attempts = [
    { skillId: "s1", topic: "Cities", taskId: "a", text: "Old pass.", passed: true, date: "2026-10-10T09:00:00.000Z", result: null },
    { skillId: "s1", topic: "Cities", taskId: "b", text: "Pass.", passed: true, date: "2026-10-12T09:00:00.000Z", result: { c1_version: c1 } },
    { skillId: "s2", topic: "Work", taskId: "placement-x", text: "Paragraph.", passed: true, date: "2026-10-09T09:00:00.000Z", result: { placement: true, evidence: "Quote." } },
  ];
  const history = historyView(attempts);
  assert.deepStrictEqual(history.s1[0].c1, c1);
  assert.strictEqual(history.s1[1].c1, null);
  assert.strictEqual(history.s2[0].c1, null);
});

test("the skill card sends Think first for the pilot skills only", () => {
  const pilot = skillCard(SKILLS.find((s) => s.id === "c1-cause-chain"));
  assert.strictEqual(pilot.think.rows.length, 4);
  assert.strictEqual(pilot.think.linking.length, 3);
  assert.deepStrictEqual(pilot.think.tests.map((t) => t.move), ["chain"]);
  assert.strictEqual(skillCard(SKILLS[0]).think, null);
});
