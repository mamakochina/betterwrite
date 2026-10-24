// Tests for the skill ladder rules in ladder.js. Run with: npm test
// Dates are built in local time (October 2026), because "different days" means
// different calendar days on this computer.
const test = require("node:test");
const assert = require("node:assert");
const {
  getLadder,
  isPass,
  isTaskPass,
  slipsBlock,
  markSlips,
  SLIPS_BLOCK_FROM_STAGE,
  isIdeaItem,
  nextTopic,
  checkOwnTopic,
  fillTask,
  wordCountNote,
  dayOf,
  MAX_OWN_TOPIC_CHARS,
} = require("../ladder");
const { loadCurriculum } = require("../curriculum");

// October <day>, at <hour> o'clock local time.
const at = (day, hour = 12) => new Date(2026, 9, day, hour).toISOString();
const NOW = new Date(2026, 9, 11, 12); // October 11, noon

// A small ladder: 2 skills in stage 1, 1 skill in stage 2.
const skill = (id, stage) => ({
  id,
  stage,
  task: "Write about {topic}.",
  topics: ["t1", "t2", "t3", "t4", "t5"],
  checklist: [{ id: "a" }, { id: "b" }],
});
const SKILLS = [skill("s1", 1), skill("s2", 1), skill("s3", 2)];

let n = 0;
// One try. Each call is its own task unless a taskId is given.
function attempt(skillId, passed, day, extra = {}) {
  n++;
  return { taskId: "task" + n, skillId, topic: "t1", passed, date: at(day), ...extra };
}
const pass = (skillId, day, extra) => attempt(skillId, true, day, extra);
const fail = (skillId, day, extra) => attempt(skillId, false, day, extra);

// ---- Current skill ----

test("with no attempts, the current skill is the first one and nothing is due", () => {
  const ladder = getLadder(SKILLS, [], NOW);
  assert.strictEqual(ladder.current, "s1");
  assert.strictEqual(ladder.review, null);
  assert.strictEqual(ladder.ladderDone, false);
});

test("a not-yet attempt does not move me up", () => {
  assert.strictEqual(getLadder(SKILLS, [fail("s1", 11), fail("s1", 11)], NOW).current, "s1");
});

test("a first pass opens the next skill", () => {
  assert.strictEqual(getLadder(SKILLS, [fail("s1", 11), pass("s1", 11)], NOW).current, "s2");
});

test("the current skill is the first never-passed skill in file order, even if a later one was passed", () => {
  // e.g. after placement showed s2 but not s1
  assert.strictEqual(getLadder(SKILLS, [pass("s2", 10)], NOW).current, "s1");
});

test("when every skill is passed, there is no current skill", () => {
  const attempts = [pass("s1", 9), pass("s2", 9), pass("s3", 9)];
  assert.strictEqual(getLadder(SKILLS, attempts, NOW).current, null);
});

// ---- Secure ----

test("two passes on the same day are not secure", () => {
  const ladder = getLadder(SKILLS, [pass("s1", 10, { date: at(10, 9) }), pass("s1", 10, { date: at(10, 20) })], NOW);
  assert.strictEqual(ladder.skills[0].passDays, 1);
  assert.strictEqual(ladder.skills[0].secure, false);
});

test("passes on two different days make a skill secure, even less than 24 hours apart", () => {
  const ladder = getLadder(SKILLS, [pass("s1", 9, { date: at(9, 23) }), pass("s1", 10, { date: at(10, 1) })], NOW);
  assert.strictEqual(ladder.skills[0].secure, true);
});

test("a failed try after passing does not take a pass away", () => {
  const ladder = getLadder(SKILLS, [pass("s1", 9), fail("s1", 10), pass("s1", 11)], NOW);
  assert.strictEqual(ladder.skills[0].passDays, 2);
  assert.strictEqual(ladder.skills[0].secure, true);
});

// ---- Reviews ----

test("a skill passed today is not due for review today", () => {
  assert.strictEqual(getLadder(SKILLS, [pass("s1", 11)], NOW).review, null);
});

test("a skill passed on an earlier day comes back as a review", () => {
  assert.strictEqual(getLadder(SKILLS, [pass("s1", 10)], NOW).review, "s1");
});

test("a secure skill never comes back as a review", () => {
  assert.strictEqual(getLadder(SKILLS, [pass("s1", 8), pass("s1", 9)], NOW).review, null);
});

test("passing the review on a later day makes the skill secure and ends its reviews", () => {
  const attempts = [pass("s1", 10), pass("s1", 11)];
  const ladder = getLadder(SKILLS, attempts, NOW);
  assert.strictEqual(ladder.skills[0].secure, true);
  assert.strictEqual(ladder.review, null);
});

test("a review I failed today waits until tomorrow", () => {
  const attempts = [pass("s1", 10), fail("s1", 11), fail("s1", 11), fail("s1", 11)];
  assert.strictEqual(getLadder(SKILLS, attempts, NOW).review, null);
  assert.strictEqual(getLadder(SKILLS, attempts, new Date(2026, 9, 12, 8)).review, "s1");
});

test("only one review at a time: the most overdue first", () => {
  const attempts = [pass("s2", 5), pass("s1", 8), pass("s3", 6)];
  const ladder = getLadder(SKILLS, attempts, NOW);
  assert.strictEqual(ladder.review, "s2");
  // Once s2 is reviewed today, the next session gets s3 (passed on the 6th, before s1 on the 8th).
  const later = getLadder(SKILLS, [...attempts, pass("s2", 11)], NOW);
  assert.strictEqual(later.review, "s3");
});

test("skills passed on the same day are reviewed in file order", () => {
  assert.strictEqual(getLadder(SKILLS, [pass("s2", 9), pass("s1", 9)], NOW).review, "s1");
});

test("the review and the current skill are never the same skill", () => {
  const ladder = getLadder(SKILLS, [pass("s1", 10)], NOW);
  assert.strictEqual(ladder.review, "s1");
  assert.strictEqual(ladder.current, "s2");
});

// ---- Stages and the end of the ladder ----

test("a stage is done only when all its skills are secure", () => {
  const passedOnly = getLadder(SKILLS, [pass("s1", 8), pass("s1", 9), pass("s2", 9)], NOW);
  assert.deepStrictEqual(passedOnly.stages, [
    { stage: 1, done: false },
    { stage: 2, done: false },
  ]);
  const secure = getLadder(SKILLS, [pass("s1", 8), pass("s1", 9), pass("s2", 9), pass("s2", 10)], NOW);
  assert.strictEqual(secure.stages[0].done, true);
});

test("the ladder is done when the last stage is done", () => {
  const attempts = ["s1", "s2", "s3"].flatMap((id) => [pass(id, 8), pass(id, 9)]);
  const ladder = getLadder(SKILLS, attempts, NOW);
  assert.ok(ladder.stages.every((s) => s.done));
  assert.strictEqual(ladder.ladderDone, true);
  assert.strictEqual(ladder.current, null);
  assert.strictEqual(ladder.review, null);
});

test("passing the last skill once does not finish the ladder", () => {
  const attempts = [pass("s1", 8), pass("s1", 9), pass("s2", 8), pass("s2", 9), pass("s3", 10)];
  assert.strictEqual(getLadder(SKILLS, attempts, NOW).ladderDone, false);
});

// ---- Edge cases ----

test("attempts given in any order give the same ladder", () => {
  const attempts = [pass("s1", 8), fail("s2", 9), pass("s2", 10), pass("s1", 10)];
  const reversed = [...attempts].reverse();
  assert.deepStrictEqual(getLadder(SKILLS, reversed, NOW), getLadder(SKILLS, attempts, NOW));
});

test("attempts for a skill that is no longer in the curriculum are ignored", () => {
  assert.strictEqual(getLadder(SKILLS, [pass("old-skill", 9)], NOW).current, "s1");
});

test("a broken attempt throws instead of quietly changing my progress", () => {
  assert.throws(() => getLadder(SKILLS, [{ skillId: "s1", taskId: "x", topic: "t1", passed: "yes", date: at(9) }], NOW));
  assert.throws(() => getLadder(SKILLS, [{ skillId: "s1", taskId: "x", topic: "t1", passed: true, date: "soon" }], NOW));
  assert.throws(() => getLadder(SKILLS, [{ taskId: "x", topic: "t1", passed: true, date: at(9) }], NOW));
});

test("dayOf gives the local calendar day", () => {
  assert.strictEqual(dayOf(new Date(2026, 9, 11, 0, 5)), "2026-10-11");
  assert.strictEqual(dayOf(new Date(2026, 9, 11, 23, 55)), "2026-10-11");
});

test("the real curriculum starts at its first skill", () => {
  const { curriculum } = loadCurriculum();
  assert.strictEqual(getLadder(curriculum.skills, [], NOW).current, curriculum.skills[0].id);
  assert.strictEqual(getLadder(curriculum.skills, [], NOW).stages.length, 5);
});

// ---- Pass rule ----

const met = (id) => ({ id, verdict: "met" });
const notYet = (id) => ({ id, verdict: "not_yet" });

const STAGE3 = skill("s4", 3); // a paragraph skill: here slips still stop the pass

test("a pass needs every checklist item and the accuracy line met", () => {
  assert.strictEqual(isPass(SKILLS[0], [met("a"), met("b"), met("accuracy")]), true);
  assert.strictEqual(isPass(STAGE3, [met("a"), met("b"), met("accuracy")]), true);
});

test("one not-yet item is not a pass; not-yet accuracy is not a pass from stage 3 on", () => {
  assert.strictEqual(isPass(SKILLS[0], [met("a"), notYet("b"), met("accuracy")]), false);
  assert.strictEqual(isPass(STAGE3, [met("a"), met("b"), notYet("accuracy")]), false);
});

test("stages 1 and 2: slips alone never block a pass (24 Oct: 34 of my 103 not-yet tries were one slip)", () => {
  assert.strictEqual(SLIPS_BLOCK_FROM_STAGE, 3);
  assert.strictEqual(slipsBlock(SKILLS[0]), false, "stage 1");
  assert.strictEqual(slipsBlock(SKILLS[2]), false, "stage 2");
  assert.strictEqual(slipsBlock(STAGE3), true, "stage 3");
  assert.strictEqual(slipsBlock({ id: "x", checklist: [] }), true, "a skill with no stage keeps the strict rule");
  assert.strictEqual(isPass(SKILLS[0], [met("a"), met("b"), notYet("accuracy")]), true, "stage 1");
  assert.strictEqual(isPass(SKILLS[2], [met("a"), met("b"), notYet("accuracy")]), true, "stage 2");
  assert.strictEqual(isPass(SKILLS[0], [met("a"), met("b")]), true, "no accuracy verdict at all is not needed either");
  assert.strictEqual(isPass(SKILLS[0], [met("a"), notYet("b"), notYet("accuracy")]), false, "a skill point still blocks");
});

test("markSlips: a not-yet accuracy line on stages 1-2 gets blocks: false; met, or stage 3, is left alone", () => {
  const result = { verdicts: [met("a"), { id: "accuracy", verdict: "not_yet", reason: "One slip." }] };
  assert.strictEqual(markSlips(SKILLS[0], result), result);
  assert.strictEqual(result.verdicts[1].blocks, false);
  assert.strictEqual("blocks" in result.verdicts[0], false);
  const strict = { verdicts: [{ id: "accuracy", verdict: "not_yet" }] };
  markSlips(STAGE3, strict);
  assert.strictEqual("blocks" in strict.verdicts[0], false);
  const fine = { verdicts: [{ id: "accuracy", verdict: "met" }] };
  markSlips(SKILLS[0], fine);
  assert.strictEqual("blocks" in fine.verdicts[0], false);
  assert.strictEqual(markSlips(SKILLS[0], null), null, "no result, no error");
});

test("a missing item is not a pass", () => {
  assert.strictEqual(isPass(SKILLS[0], [met("a"), met("accuracy")]), false);
  assert.strictEqual(isPass(STAGE3, [met("a"), met("b")]), false);
  assert.strictEqual(isPass(SKILLS[0], []), false);
});

test("a task pass also needs on topic met and no blocking small thing", () => {
  const allMet = [met("a"), met("b"), met("accuracy")];
  const good = "Remote work may, in some cases, reduce stress.";
  const result = (onTopic) => ({ verdicts: allMet, on_topic: onTopic });
  assert.strictEqual(isTaskPass(SKILLS[0], result({ verdict: "met" }), good), true);
  assert.strictEqual(isTaskPass(SKILLS[0], result({ verdict: "not_yet" }), good), false);
  assert.strictEqual(isTaskPass(SKILLS[0], result(undefined), good), false, "an old result without on topic is never a new pass");
  assert.strictEqual(isTaskPass(SKILLS[0], result({ verdict: "met" }), "remote work may reduce stress."), false);
  assert.strictEqual(isTaskPass(SKILLS[0], result({ verdict: "met" }), "Remote work may reduce stress"), false);
  assert.strictEqual(isTaskPass(SKILLS[0], result({ verdict: "met" }), "Remote work  may reduce stress."), true, "a double space is only a note");
  assert.strictEqual(isTaskPass(SKILLS[0], { verdicts: [met("a"), notYet("b"), met("accuracy")], on_topic: { verdict: "met" } }, good), false);
  assert.strictEqual(isTaskPass(SKILLS[0], null, good), false);
  // Stage 1: a slip alone does not stop the pass; a missing capital (code) still does.
  const slip = { verdicts: [met("a"), met("b"), notYet("accuracy")], on_topic: { verdict: "met" } };
  assert.strictEqual(isTaskPass(SKILLS[0], slip, good), true);
  assert.strictEqual(isTaskPass(SKILLS[0], slip, "remote work may reduce stress."), false);
  assert.strictEqual(isTaskPass(STAGE3, slip, good), false);
});

// ---- Topic choice ----

const used = (topic, day, hour = 12) => fail("s1", day, { topic, date: at(day, hour) });

test("the first topic is the first one in the file when nothing is used", () => {
  assert.strictEqual(nextTopic(SKILLS[0], []), "t1");
});

test("a topic I have used is skipped", () => {
  assert.strictEqual(nextTopic(SKILLS[0], [used("t1", 9), used("t2", 10)]), "t3");
});

test("topics used for another skill do not count", () => {
  assert.strictEqual(nextTopic(SKILLS[0], [fail("s2", 9, { topic: "t1" })]), "t1");
});

test("'Different topic' goes through the unused topics, then the used ones, and round again", () => {
  const attempts = [used("t1", 9), used("t3", 8)]; // t3 used longest ago
  const seen = [nextTopic(SKILLS[0], attempts)];
  for (let i = 0; i < 5; i++) seen.push(nextTopic(SKILLS[0], attempts, seen[seen.length - 1]));
  assert.deepStrictEqual(seen, ["t2", "t4", "t5", "t3", "t1", "t2"]);
});

test("when all 5 topics are used, it starts again from the least recently used", () => {
  const attempts = [used("t1", 5), used("t2", 3), used("t3", 7), used("t4", 6), used("t5", 4), used("t2", 9, 8)];
  // t2 was used again later, so t5 (day 4) is now the oldest.
  assert.strictEqual(nextTopic(SKILLS[0], attempts), "t5");
});

test("a topic not in the list (my own topic) on screen gives the first topic in the order", () => {
  assert.strictEqual(nextTopic(SKILLS[0], [used("t1", 9)], "bees in cities"), "t2");
});

// ---- My own topic and the task text ----

test("my own topic is trimmed and its extra spaces removed", () => {
  assert.deepStrictEqual(checkOwnTopic("  city   gardens "), { topic: "city gardens" });
});

test("an empty own topic or one over 80 characters is refused", () => {
  assert.ok(checkOwnTopic("   ").error);
  assert.ok(checkOwnTopic(null).error);
  assert.ok(checkOwnTopic("x".repeat(MAX_OWN_TOPIC_CHARS + 1)).error);
  assert.deepStrictEqual(checkOwnTopic("x".repeat(MAX_OWN_TOPIC_CHARS)), { topic: "x".repeat(MAX_OWN_TOPIC_CHARS) });
});

test("fillTask puts the topic into the task text", () => {
  assert.strictEqual(fillTask(SKILLS[0], "city gardens"), "Write about city gardens.");
});

// ---- Word count note ----

const STAGE = { words: [8, 50] };

test("no note when the word count is inside the stage limits (limits included)", () => {
  assert.strictEqual(wordCountNote(STAGE, "one two three four five six seven eight"), null);
  assert.strictEqual(wordCountNote(STAGE, "word ".repeat(50)), null);
});

test("a quiet note when the text is too short or too long", () => {
  assert.strictEqual(wordCountNote(STAGE, "Too short here.").count, 3);
  assert.match(wordCountNote(STAGE, "Too short here.").note, /8-50/);
  assert.strictEqual(wordCountNote(STAGE, "word ".repeat(51)).count, 51);
});

test("an idea item is a checklist item of kind idea; language, the accuracy line, a missing kind or an unknown item are not", () => {
  const s = { checklist: [{ id: "point", kind: "idea" }, { id: "linker", kind: "language" }, { id: "old" }] };
  assert.strictEqual(isIdeaItem(s, "point"), true);
  assert.strictEqual(isIdeaItem(s, "linker"), false);
  assert.strictEqual(isIdeaItem(s, "old"), false);
  assert.strictEqual(isIdeaItem(s, "accuracy"), false);
  assert.strictEqual(isIdeaItem(s, "nothing"), false);
});
