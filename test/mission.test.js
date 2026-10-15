// Tests for the Free write mission (mission.js). Run with: npm test
const test = require("node:test");
const assert = require("node:assert");
const { pickMission, checkMission, missionReport } = require("../mission");

const NOW = new Date("2026-10-15T12:00:00Z");
const SKILLS = [
  { id: "s1", stage: 1, title: "Skill one" },
  { id: "s2", stage: 1, title: "Skill two" },
  { id: "s3", stage: 1, title: "Skill three" },
];
const CORE = { groups: [] };
const pass = (skillId, date = "2026-10-14T10:00:00Z") => ({ skillId, taskId: "t-" + skillId, topic: "x", passed: true, date });
const row = (pattern, status, errors, examples = ["A slip."]) => ({ pattern, status, errors, lastSeen: "2026-10-14T10:00:00Z", examples });
const phrase = (id, text, savedAt = "2026-10-01T10:00:00Z") => ({ id, phrase: text, meaning: "m" + id, groupId: null, skillId: null, savedAt, uses: [] });

test("the mission: newest passed skill, the ledger's focus, the oldest phrase not owned", () => {
  const mission = pickMission({
    skills: SKILLS,
    attempts: [pass("s1"), pass("s2")],
    rows: [row("discuss_about", "Learning", 2), row("comma_splice", "Learning", 5, ["We left, it rained."])],
    bank: [phrase(8, "a case in point", "2026-10-05T10:00:00Z"), phrase(3, "pose a risk")],
    coreWords: CORE,
  }, NOW);
  assert.deepStrictEqual(mission.skill, { id: "s2", title: "Skill two" });
  assert.deepStrictEqual(mission.habit, { pattern: "comma_splice", errors: 5, lastSlip: "We left, it rained." });
  assert.deepStrictEqual(mission.phrase, { id: 3, phrase: "pose a risk", meaning: "m3" });
});

test("the mission on day one: today's skill, no habit, no phrase", () => {
  const mission = pickMission({ skills: SKILLS, attempts: [], rows: [], bank: [], coreWords: CORE }, NOW);
  assert.deepStrictEqual(mission, { skill: { id: "s1", title: "Skill one" }, habit: null, phrase: null });
});

test("a Retired pattern and 'other' are never the habit", () => {
  const mission = pickMission({ skills: SKILLS, attempts: [], rows: [row("other", "Learning", 9), row("discuss_about", "Retired", 3)], bank: [], coreWords: CORE }, NOW);
  assert.strictEqual(mission.habit, null);
});

test("checkMission keeps only goals that are really mine", () => {
  const bank = [phrase(3, "pose a risk")];
  assert.deepStrictEqual(checkMission({ skillId: "s2", pattern: "comma_splice", phraseId: 3 }, { skills: SKILLS, bank }), { skillId: "s2", pattern: "comma_splice", phraseId: 3 });
  assert.deepStrictEqual(checkMission({ skillId: "nope", pattern: "other", phraseId: 99 }, { skills: SKILLS, bank }), { skillId: null, pattern: null, phraseId: null });
  assert.deepStrictEqual(checkMission(null, { skills: SKILLS, bank }), { skillId: null, pattern: null, phraseId: null });
});

test("the report: the habit avoided and the phrase used right is 2 of 2", () => {
  const bank = [phrase(3, "pose a risk")];
  const analysis = { mistakes: [{ pattern: "discuss_about", sentence: "x" }], phrase_uses: [{ phrase: "pose a risk", use: "correct" }] };
  const report = missionReport({ skillId: "s1", pattern: "comma_splice", phraseId: 3 }, analysis, [{ id: 3, phrase: "pose a risk", sentence: "y" }], [3, 1, 0], bank);
  assert.deepStrictEqual(report, {
    habit: { pattern: "comma_splice", count: 0, trend: [3, 1, 0], done: true },
    phrase: { id: 3, phrase: "pose a risk", use: "correct", done: true },
    goals: 2,
    done: 2,
  });
});

test("the report: the habit again, the phrase missing or not judged", () => {
  const bank = [phrase(3, "pose a risk")];
  const analysis = { mistakes: [{ pattern: "comma_splice" }, { pattern: "comma_splice" }] };
  const missing = missionReport({ skillId: null, pattern: "comma_splice", phraseId: 3 }, analysis, [], [2, 2], bank);
  assert.strictEqual(missing.habit.count, 2);
  assert.strictEqual(missing.habit.done, false);
  assert.strictEqual(missing.phrase.use, "missing");
  assert.strictEqual(missing.done, 0);
  const unjudged = missionReport({ skillId: null, pattern: null, phraseId: 3 }, analysis, [{ id: 3, phrase: "pose a risk" }], [], bank);
  assert.strictEqual(unjudged.habit, null);
  assert.strictEqual(unjudged.phrase.use, "not_used");
  assert.strictEqual(unjudged.goals, 1);
});
