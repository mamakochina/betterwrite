// Tests for the levels: loading C1 and B2, picking the content of a profile, the caps per level,
// the B2 prompts, and that the C1-only coach and Think first cannot reach a B2 skill.
// The B2 files are a small fixture built in a temp folder (test/helpers/b2-fixture.js).
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { loadCurriculum, loadLevels, contentFor, checkCurriculum, CurriculumError, CURRICULUM_LEVELS } = require("../curriculum");
const { attemptsOfSkills } = require("../ladder");
const { planToday, todayPage, coachModeFor } = require("../today");
const { handleThink } = require("../think-check");
const { placementPage } = require("../placement");
const { planFor, PLAN_STEPS, B2_PLAN_STEPS } = require("../free-write-plan");
const taskPrompt = require("../task-prompt");
const levelPrompt = require("../level-prompt");
const { buildSystemPrompt } = require("../prompt");
const { planCheckSystem } = require("../plan-check");
const { ideasSystem } = require("../free-write-ideas");
const { topicWordsSystem } = require("../topic-words");
const { getTaskHint } = require("../task-hint");
const { getPointFix } = require("../task-fix");
const { getRewriteFeedback } = require("../task-rewrite");
const { judgeOwnSentence } = require("../learn-sentence");
const { contentLevel, levelBelow, languageRules } = require("../reader-level");
const { makeRoot, b2Files, writeJson } = require("./helpers/b2-fixture");

const roots = [];
const rootWith = (options) => {
  const root = makeRoot(options);
  roots.push(root);
  return root;
};
test.after(() => {
  for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
});

// ---- Loading ----

test("loadLevels: C1 and B2 when the B2 files exist; the B2 content is the B2 files", () => {
  const levels = loadLevels(rootWith());
  assert.deepStrictEqual(Object.keys(levels).sort(), ["B2", "C1"]);
  assert.strictEqual(levels.B2.curriculum.level, "B2");
  assert.strictEqual(levels.C1.curriculum.level, "C1");
  assert.deepStrictEqual(levels.B2.curriculum.skills.map((s) => s.id), ["b2-t1", "b2-t2", "b2-t3", "b2-t4", "b2-t5"]);
  assert.strictEqual(levels.B2.upgradeWords.items.length, 30);
  assert.strictEqual(levels.B2.coreWords.groups.length, 2);
});

test("loadLevels: only C1 when there is no B2 curriculum file (the C1 learner sees what they always saw)", () => {
  const levels = loadLevels(rootWith({ withB2: false }));
  assert.deepStrictEqual(Object.keys(levels), ["C1"]);
  // The same content as loadCurriculum() gives for C1.
  assert.deepStrictEqual(levels.C1, loadCurriculum(path.join(__dirname, "..")));
});

test("loadCurriculum(root) with no level is C1, and the level is a list of known levels", () => {
  assert.strictEqual(loadCurriculum().curriculum.level, "C1");
  assert.deepStrictEqual(CURRICULUM_LEVELS, ["B2", "C1"]);
});

test("loadLevels: a broken B2 file stops with the full list of problems", () => {
  const root = rootWith();
  const files = b2Files();
  files.curriculum.skills[0].task = "No topic placeholder here."; // problem 1
  files.curriculum.skills[1].id = "c1-wrong-prefix"; // problem 2: not b2-...
  files.coreWords.items[0].group = "nope"; // problem 3
  writeJson(root, "curriculum/B2.json", files.curriculum);
  writeJson(root, "vocab/B2.json", files.coreWords);
  let error;
  try {
    loadLevels(root);
  } catch (e) {
    error = e;
  }
  assert.ok(error instanceof CurriculumError);
  assert.ok(error.problems.length >= 3, error.problems.join("\n"));
  assert.ok(error.problems.some((p) => p.includes("the task has no {topic}")));
  assert.ok(error.problems.some((p) => p.includes('the id should start with "b2-"')));
  assert.ok(error.problems.some((p) => p.includes('"nope" is not one of the groups')));
});

test("loadLevels: a B2 curriculum file without its other three files stops the server", () => {
  const root = rootWith();
  fs.rmSync(path.join(root, "vocab", "topics-B2.json"));
  assert.throws(() => loadLevels(root), (e) => e instanceof CurriculumError && e.problems.some((p) => p.includes("topics-B2.json")));
});

test("each file must say its own level", () => {
  const root = rootWith();
  const files = b2Files();
  files.upgradeWords.level = "C1";
  writeJson(root, "vocab/upgrades-B2.json", files.upgradeWords);
  assert.throws(() => loadLevels(root), (e) => e.problems.some((p) => p.includes('upgrade words: "level" should be "B2"')));
});

test("B2 ids all start with b2-: a Learn word or a phrase with another id is a problem", () => {
  const root = rootWith();
  const files = b2Files();
  files.upgradeWords.items[0].id = "up-numerous";
  files.coreWords.items[0].id = "v-in-my-view";
  writeJson(root, "vocab/upgrades-B2.json", files.upgradeWords);
  writeJson(root, "vocab/B2.json", files.coreWords);
  assert.throws(() => loadLevels(root), (e) => e.problems.filter((p) => p.includes('the id should start with "b2-"')).length === 2);
});

// ---- The word caps per level ----

test("model word caps: B2 stage 2 allows 40 words, C1 stage 2 allows 45", () => {
  const b2 = b2Files().curriculum;
  b2.skills[1].model.text = ("Many people think about this idea every day because it matters. ").repeat(5).trim(); // 45 words, inside 20-70
  const problems = checkCurriculum(b2, "B2");
  assert.ok(problems.some((p) => p.includes("stage 2: at most 40")), problems.join("\n"));
  // The same length is fine under the C1 caps (the rest of this B2 file is not a C1 file, so only look at this message).
  const asC1 = JSON.parse(JSON.stringify(b2));
  asC1.level = "C1";
  assert.ok(!checkCurriculum(asC1, "C1").some((p) => p.includes("at most 40")));
});

test("model word caps per level: B2 {25, 40, 80, 130, 200}, and the real C1 file passes its own", () => {
  const b2 = b2Files().curriculum;
  const caps = { 1: 25, 2: 40, 3: 80, 4: 130, 5: 200 };
  for (const [stage, cap] of Object.entries(caps)) {
    const skill = b2.skills[stage - 1];
    const stageInfo = b2.stages[stage - 1];
    skill.model.text = ("Many people think about this idea every day because it matters. ").repeat(30).split(" ").slice(0, cap + 1).join(" ") + ".";
    if (cap + 1 > stageInfo.words[1]) continue; // longer than the stage allows anyway
    assert.ok(checkCurriculum(b2, "B2").some((p) => p.includes("stage " + stage + ": at most " + cap)), "stage " + stage);
  }
  assert.deepStrictEqual(checkCurriculum(loadCurriculum().curriculum, "C1"), []);
});

// ---- The content of a profile ----

test("contentFor: the target level when it has files, else the nearest level, no profile gets C1", () => {
  const levels = loadLevels(rootWith());
  assert.strictEqual(contentFor(levels, "B2"), levels.B2);
  assert.strictEqual(contentFor(levels, "C1"), levels.C1);
  assert.strictEqual(contentFor(levels, "B1"), levels.B2, "B1 gets B2");
  assert.strictEqual(contentFor(levels, "C2"), levels.C1, "C2 gets C1");
  assert.strictEqual(contentFor(levels, undefined), levels.C1, "no profile gets C1");
  assert.strictEqual(contentFor(levels, null), levels.C1);
  assert.strictEqual(contentFor(levels, "nonsense"), levels.C1);
});

test("contentFor: with only C1 files every target gets C1", () => {
  const levels = loadLevels(rootWith({ withB2: false }));
  for (const target of ["B1", "B2", "C1", "C2", undefined]) assert.strictEqual(contentFor(levels, target), levels.C1, String(target));
});

// ---- Tries of another level are ignored ----

const NOW = new Date("2026-10-22T10:00:00");
const attempt = (skillId, extra = {}) => ({ taskId: "t-" + skillId, skillId, topic: "x", text: "Text.", passed: true, date: "2026-10-20T09:00:00", ...extra });

test("attemptsOfSkills keeps only the tries on this level's skills", () => {
  const { curriculum } = loadLevels(rootWith()).B2;
  const mixed = [attempt("c1-noun-phrase"), attempt("b2-t1"), attempt("c1-hedging", { passed: false })];
  assert.deepStrictEqual(attemptsOfSkills(mixed, curriculum.skills).map((a) => a.skillId), ["b2-t1"]);
});

test("the Today plan and page on the B2 ladder ignore C1 tries, also an open C1 task of today", () => {
  const levels = loadLevels(rootWith());
  const c1Tries = [
    attempt(levels.C1.curriculum.skills[0].id), // passed on an earlier day
    attempt(levels.C1.curriculum.skills[1].id, { passed: false, date: "2026-10-22T08:00:00" }), // a C1 task left open today
  ];
  const b2 = levels.B2.curriculum;
  const plan = planToday(b2.skills, c1Tries, NOW);
  assert.strictEqual(plan.kind, "learn");
  assert.strictEqual(plan.skillId, "b2-t1");
  assert.strictEqual(plan.open, null, "an open C1 task never shows on the B2 page");
  const page = todayPage(b2, c1Tries, NOW);
  assert.strictEqual(page.level, "B2");
  assert.strictEqual(page.skill.id, "b2-t1");
  assert.deepStrictEqual(page.history, {}, "no C1 history on the B2 page");
  assert.ok(page.ladder.flatMap((s) => s.skills).every((s) => !s.passed));

  // And the C1 page ignores B2 tries the same way.
  const b2Tries = [attempt("b2-t1"), attempt("b2-t2", { passed: false, date: "2026-10-22T08:00:00" })];
  const c1Page = todayPage(levels.C1.curriculum, b2Tries, NOW);
  assert.strictEqual(c1Page.level, "C1");
  assert.strictEqual(c1Page.skill.id, levels.C1.curriculum.skills[0].id);
  assert.strictEqual(c1Page.open, null);
});

test("C1 -> B2 -> C1 keeps both ladders", () => {
  const levels = loadLevels(rootWith());
  const c1Skills = levels.C1.curriculum.skills;
  const tries = [attempt(c1Skills[0].id)];
  // current = the first skill never passed on that ladder (a passed skill first comes back as a review).
  assert.strictEqual(todayPage(levels.C1.curriculum, tries, NOW).current.id, c1Skills[1].id);
  assert.strictEqual(todayPage(levels.B2.curriculum, tries, NOW).current.id, "b2-t1", "the C1 pass is not a B2 pass");
  tries.push(attempt("b2-t1"));
  assert.strictEqual(todayPage(levels.B2.curriculum, tries, NOW).current.id, "b2-t2");
  assert.strictEqual(todayPage(levels.C1.curriculum, tries, NOW).current.id, c1Skills[1].id, "back on C1: the C1 progress is still there");
  assert.strictEqual(todayPage(levels.C1.curriculum, tries, NOW).kind, "review", "and the C1 review is due");
});

test("a placement taken on C1's skills says nothing on the B2 ladder: it is closed there", () => {
  const levels = loadLevels(rootWith());
  const c1Placement = {
    status: "done",
    topic: "t",
    date: "2026-10-20T09:00:00.000Z",
    result: { band: "solid B2", band_reason: "x", summary: "y", skills: [{ id: levels.C1.curriculum.skills[0].id, shown: "yes", evidence: "e", reason: "r" }] },
  };
  assert.strictEqual(placementPage(levels.C1.curriculum, c1Placement, []).status, "done");
  const onB2 = placementPage(levels.B2.curriculum, c1Placement, []);
  assert.strictEqual(onB2.status, "closed");
  assert.strictEqual(onB2.level, "B2");
  assert.deepStrictEqual(onB2.topics, levels.B2.curriculum.placement.topics);
});

// ---- The Free write plan per level ----

test("the Free write plan: C1 steps unchanged, B2 steps from B2-PLAN.md, the length from the level's stage 4", () => {
  const levels = loadLevels(rootWith());
  assert.deepStrictEqual(planFor(levels.C1.curriculum).steps, PLAN_STEPS);
  assert.deepStrictEqual(planFor(levels.C1.curriculum).words, { min: 150, max: 220 });
  assert.deepStrictEqual(planFor(levels.B2.curriculum).steps, B2_PLAN_STEPS);
  assert.deepStrictEqual(planFor(levels.B2.curriculum).words, { min: 110, max: 170 });
  assert.deepStrictEqual(planFor().steps, PLAN_STEPS, "no curriculum = the C1 plan");
  assert.deepStrictEqual(B2_PLAN_STEPS.map((s) => s.id), PLAN_STEPS.map((s) => s.id), "the same step ids on both levels");
  assert.strictEqual(B2_PLAN_STEPS.find((s) => s.id === "close").title, "End clearly");
});

// ---- The prompts name the level ----

const reader = { targetLevel: "B2" };

test("the B2 task check, records and version prompts judge at B2 and never say C1", () => {
  const { curriculum } = loadLevels(rootWith()).B2;
  const skill = curriculum.skills[0];
  const stage = curriculum.stages[0];
  const fast = taskPrompt.buildTaskSystemPrompt(curriculum, skill, stage, reader);
  assert.ok(fast.includes("working toward B2 in writing"));
  assert.ok(fast.includes("a B2 examiner would accept it"));
  assert.ok(fast.includes("Level: B2"));
  assert.ok(!fast.includes("C1"), "no C1 in the B2 check prompt");
  const version = taskPrompt.buildC1SystemPrompt(curriculum, skill, stage, reader);
  assert.ok(version.includes("Write a B2 version of THEIR writing"));
  assert.ok(version.includes("rewritten at B2"));
  assert.ok(!version.includes("C1"));
  const records = taskPrompt.buildRecordsSystemPrompt(curriculum);
  assert.ok(records.includes("working toward B2 in writing"));
  assert.ok(!records.includes("C1"));
  // The C1 versions of the same prompts say C1 (and the C1 prompts are word for word as before: test/level-prompts.test.js).
  assert.ok(taskPrompt.buildRecordsSystemPrompt().includes("working toward C1 in writing"));
});

test("the placement and level check prompts: B1 -> B2 and the B2 essay length", () => {
  const { curriculum } = loadLevels(rootWith()).B2;
  const placement = levelPrompt.buildPlacementSystemPrompt(curriculum, reader);
  assert.ok(placement.includes("probably around B1, wants to reach B2 in writing"));
  assert.ok(placement.includes("Before they start a B2 skill ladder"));
  assert.ok(placement.includes("<bands_guide>"));
  // The band list keeps all the bands, and the band guide describes the bands around the level (up to C1).
  const withoutBands = (text) => text.replace(/(low|solid|high) C1/g, "").replace(/<bands_guide>[\s\S]*?<\/bands_guide>/, "");
  assert.ok(!withoutBands(placement).includes("C1"));
  const level = levelPrompt.buildLevelSystemPrompt(curriculum, reader);
  assert.ok(level.includes("working from B1 towards B2 in writing"));
  assert.ok(level.includes("(about 160-230 words)"));
  assert.ok(level.includes("What the B2 ladder teaches, skill by skill."));
  assert.ok(level.includes("cannot be B2, however good its English"));
  assert.ok(level.includes("high C1"), "the band list keeps all the bands");
  assert.ok(!withoutBands(level).includes("C1"));
});

test("hints, what to do, the rewrite feedback and the Learn sentence judge at B2", async () => {
  const seen = [];
  const ask = (reply) => async (request) => {
    seen.push(request);
    return reply;
  };
  const writing = "Online shopping destroys small shops in every town. People buy everything on their phones now.";
  const item = { skillTitle: "T", point: "p", evidence: "Online shopping", reason: "r", writing, topic: "t", level: reader, goal: "B2" };
  await getTaskHint(ask({ hint: "Look at the start of your first sentence." }), item, 2);
  await getPointFix(ask({ how_to_fix: "Add one word after 'shopping'.", example: "", correct: "", questions: [] }), { kind: "item", skillTitle: "T", point: "p", quote: "Online shopping", reason: "r", writing, topic: "t", idea: false, askQuestions: false, level: reader, goal: "B2" });
  await getRewriteFeedback(ask({ good: "Your 'forces' shows the cause.", fix: "" }), { skillTitle: "T", canDo: "c", original: writing, c1Text: "Better text.", changes: [], rewrite: "A new text of mine.", level: reader, goal: "B2" });
  await judgeOwnSentence(ask({ verdict: "correct", reason: "'numerous' fits.", how_to_fix: "" }), { item: { c1: "numerous", meaning: "many", example: "Numerous people came." }, text: "She read numerous books.", level: reader, goal: "B2" });
  assert.strictEqual(seen.length, 4);
  const [hint, fix, rewrite, sentence] = seen;
  assert.ok(hint.system.includes("one B2 writing skill") && hint.system.includes("English at that level"));
  assert.ok(hint.user.includes("what B2 writing does"));
  assert.ok(hint.user.includes("what this point needs at B2"));
  assert.ok(fix.system.includes("working toward B2"));
  assert.ok(fix.user.includes("what B2 writing does"));
  assert.ok(rewrite.system.includes("one B2 writing skill, saw a B2 version"));
  assert.ok(sentence.system.includes("moving from B1 to B2"));
  assert.ok(sentence.system.includes("learned one B2 word"));
  for (const request of seen) assert.ok(!request.system.includes("C1"), "no C1 in a B2 prompt");
});

test("topic words, the plan check, the ideas and the Free write analysis name B2", () => {
  const { curriculum } = loadLevels(rootWith()).B2;
  const topicWords = topicWordsSystem(reader, curriculum);
  assert.ok(topicWords.includes("moving from B1 to B2"));
  assert.ok(topicWords.includes("save time"));
  assert.ok(!topicWords.includes("C1"));
  const plan = planCheckSystem(reader, curriculum);
  assert.ok(plan.includes("moving from B1 to B2"));
  assert.ok(plan.includes("a B2 paragraph is about 110 to 170 words"));
  assert.ok(plan.includes("close: End clearly"));
  assert.ok(!plan.includes("C1"));
  const ideas = ideasSystem(curriculum.skills, reader, curriculum);
  assert.ok(ideas.includes("moving from B1 to B2"));
  assert.ok(ideas.includes("(about 110 to 170 words)"));
  assert.ok(!ideas.includes("C1"));
  const analysis = buildSystemPrompt(reader, curriculum);
  assert.ok(analysis.includes("learned on a B2 skill ladder"));
  assert.ok(analysis.includes("would a B2 examiner point at these exact words"));
  // The band scale (anchors and calibration, inside <level>, since 22 Oct) names every level on purpose, B1 to C1;
  // the rest of the prompt names only B2.
  assert.ok(analysis.includes("<bands_guide>") && analysis.includes("When you are between two bands"));
  const outsideScale = analysis.slice(0, analysis.indexOf("<level>")) + analysis.slice(analysis.indexOf("</level>"));
  assert.ok(!outsideScale.includes("C1"));
});

test("reader-level: contentLevel and levelBelow", () => {
  assert.strictEqual(contentLevel("B2"), "B2");
  assert.strictEqual(contentLevel({ level: "B2" }), "B2");
  assert.strictEqual(contentLevel({ level: "C1" }), "C1");
  assert.strictEqual(contentLevel(undefined), "C1");
  assert.strictEqual(contentLevel("A2"), "C1", "an unknown level is C1");
  assert.strictEqual(levelBelow("B2"), "B1");
  assert.strictEqual(levelBelow("C1"), "B2");
  assert.ok(languageRules(reader, "B2").includes("B2 versions, which stay natural B2 English"));
  assert.ok(languageRules(reader).includes("C1 versions, which stay natural C1 English"));
});

// ---- Think first and the coach stay on the two C1 pilot skills ----

test("no B2 skill has Think first fields, and the coach is not on for any B2 skill", async () => {
  const { curriculum } = loadLevels(rootWith()).B2;
  for (const skill of curriculum.skills) {
    assert.strictEqual(skill.think, undefined, skill.id);
    assert.strictEqual(skill.model.thinking, undefined, skill.id);
    assert.strictEqual(coachModeFor(skill.id), false, skill.id);
  }
  assert.strictEqual(coachModeFor("c1-cause-chain"), true, "the C1 pilot skills still have it");
  await assert.rejects(
    handleThink({ skillId: "b2-t1", topic: "x", notes: ["a"] }, curriculum, async () => ({}), 1),
    (e) => e.status === 400 && /no Think first/.test(e.message)
  );
});

// ---- Your focus names the level ----

test("Your focus says B2 on the B2 ladder, C1 on the C1 ladder, and ignores tries of the other level", () => {
  const { focusView } = require("../focus");
  const { LESSONS } = require("../practice");
  const levels = loadLevels(rootWith());
  const miss = (skillId, n) => attempt(skillId, {
    taskId: "focus-" + skillId + n,
    passed: false,
    result: { verdicts: [{ id: "idea", verdict: "not_yet", evidence: "words", reason: "r", fault: "" }, { id: "words", verdict: "met", evidence: "w", reason: "r" }] },
  });
  const b2Tries = [1, 2, 3, 4, 5].map((n) => miss("b2-t1", n));
  const b2 = focusView(levels.B2.curriculum, b2Tries, [], [], LESSONS, NOW);
  assert.ok(b2.habit.plain.includes("At B2"), b2.habit.plain);
  assert.ok(!b2.habit.plain.includes("C1"));
  assert.strictEqual(b2.test, "If the sentence would fit any topic, it is not B2 yet.");
  assert.strictEqual(b2.stopped, 5);
  // The same tries mean nothing on the C1 ladder.
  assert.strictEqual(focusView(levels.C1.curriculum, b2Tries, [], [], LESSONS, NOW), null);
  // A C1 focus is as it always was.
  const c1Skill = levels.C1.curriculum.skills.find((s) => s.checklist.some((i) => i.kind === "idea"));
  const idea = c1Skill.checklist.find((i) => i.kind === "idea").id;
  const c1Tries = [1, 2, 3, 4, 5].map((n) => ({ ...miss(c1Skill.id, n), result: { verdicts: [{ id: idea, verdict: "not_yet", evidence: "words", reason: "r", fault: "" }] } }));
  const c1 = focusView(levels.C1.curriculum, [...c1Tries, ...b2Tries], [], [], LESSONS, NOW);
  assert.ok(c1.habit.plain.includes("At C1"));
  assert.strictEqual(c1.test, "If the sentence would fit any topic, it is not C1 yet.");
  assert.strictEqual(c1.of, 5, "only the C1 tries count");
});
