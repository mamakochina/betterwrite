// Free write and the ladder: the check is asked about the skills I have passed, the skills it says
// the text shows are saved once, shown in the answer, counted on the Today ladder, and never change
// what is passed. Real server and database (in memory), fake AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { server, ai } = require("../server");
const { saveAttempt } = require("../task-store");
const { loadCurriculum } = require("../curriculum");
const { tidySkillUses } = require("../skill-uses");
const db = require("../db");

const { curriculum } = loadCurriculum();
const [first, second, third] = curriculum.skills;

let baseUrl;
let sentSkills = null;
let rawUses = [];

test.before(async () => {
  // The fake does what analyzeEssay() does with the skills: it tidies the model's raw answer.
  ai.analyze = async (text, userId, purpose, phrases, skills) => {
    sentSkills = skills;
    const mistakes = [];
    return {
      analysis: {
        band: "solid B2",
        band_evidence: "Some evidence.",
        target_feedback: "",
        strengths: ["A clear start."],
        issues: [],
        mistakes,
        correct_uses: [],
        phrase_uses: [],
        skill_uses: tidySkillUses(rawUses, skills, text, mistakes),
      },
      costUsd: 0,
    };
  };
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => server.close());

async function analyze(text) {
  const response = await fetch(baseUrl + "/api/analyze", { method: "POST", headers: { "Content-Type": "application/json", Cookie: "" }, body: JSON.stringify({ text }) });
  return response.json();
}
const today = async () => (await fetch(baseUrl + "/api/today")).json();
const pass = (skillId, date) => saveAttempt(1, { taskId: "t-" + skillId + date, skillId, topic: "x", text: "Some text.", passed: true, date });

test("with no skill passed, the check is asked about none and the answer has no skill uses", async () => {
  rawUses = [{ id: first.id, evidence: "Cities grow.", reason: "x" }];
  const result = await analyze("Cities grow. People move there for work.");
  assert.deepStrictEqual(sentSkills, []);
  assert.deepStrictEqual(result.skill_uses, []);
  assert.deepStrictEqual((await today()).ladder.flatMap((s) => s.skills).map((s) => s.freeWriting), curriculum.skills.map(() => 0));
});

test("the passed skills are sent; a shown skill is in the answer, saved once and counted on the ladder", async () => {
  pass(first.id, "2026-10-01T10:00:00.000Z");
  pass(second.id, "2026-10-02T10:00:00.000Z");
  const text = "Although rents rose, many students stayed in the city. Others left for smaller towns.";
  rawUses = [
    { id: second.id, evidence: "Although rents rose, many students stayed in the city.", reason: "A concession clause sets two facts against each other." },
    { id: third.id, evidence: "Others left for smaller towns.", reason: "Not a skill I passed, so it was never asked about." },
  ];
  const result = await analyze(text);
  assert.deepStrictEqual(sentSkills.map((s) => s.id), [first.id, second.id]);
  assert.deepStrictEqual(result.skill_uses, [
    { id: second.id, title: second.title, evidence: "Although rents rose, many students stayed in the city.", reason: "A concession clause sets two facts against each other." },
  ]);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM skill_uses WHERE user_id = 1").get().n, 1);

  const flat = (await today()).ladder.flatMap((s) => s.skills);
  assert.strictEqual(flat.find((s) => s.id === second.id).freeWriting, 1);
  assert.strictEqual(flat.find((s) => s.id === first.id).freeWriting, 0);
});

test("the same text again gets its saved result back, skill uses included, and adds no use", async () => {
  const text = "Although rents rose, many students stayed in the city. Others left for smaller towns.";
  const again = await analyze(text);
  assert.strictEqual(again.reused, true);
  assert.strictEqual(again.skill_uses.length, 1);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM skill_uses WHERE user_id = 1").get().n, 1);
});

test("a new text that shows the skill again counts as a second text, and the ladder is unchanged", async () => {
  const before = (await today()).ladder.flatMap((s) => s.skills).map((s) => [s.id, s.passed, s.secure]);
  rawUses = [{ id: second.id, evidence: "Even though the pay was low, she took the job.", reason: "Another concession clause." }];
  await analyze("Even though the pay was low, she took the job. It turned out well.");
  const flat = (await today()).ladder.flatMap((s) => s.skills);
  assert.strictEqual(flat.find((s) => s.id === second.id).freeWriting, 2);
  assert.deepStrictEqual(flat.map((s) => [s.id, s.passed, s.secure]), before, "passed and secure do not change");
});

test("a fake answer without skill_uses still works (an older result or a check that listed none)", async () => {
  rawUses = undefined;
  const result = await analyze("A fresh text with nothing special in it at all.");
  assert.deepStrictEqual(result.skill_uses, []);
});
