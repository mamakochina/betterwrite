// Checks the fixtures of the real-AI script (run-test-practice.js, folder test-practice/) without any AI:
// every fixture is well formed, its quotes are in its texts, its judge cases fit the step they are for, and
// the set builder reads each one the way the script expects (two own sentences, one of them from a closed task,
// and the hidden answer of the open task never reaches the model).
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { loadCurriculum } = require("../curriculum");
const { findSentence } = require("../guided-fix");
const mp = require("../move-practice");
const ps = require("../move-practice-set");

const FOLDER = path.join(__dirname, "..", "test-practice");
const { curriculum } = loadCurriculum();
const fixtures = fs.readdirSync(FOLDER).filter((name) => name.endsWith(".json")).sort().map((name) => ({ file: name, ...JSON.parse(fs.readFileSync(path.join(FOLDER, name), "utf8")) }));

test("there is a fixture for each of the three moves", () => {
  assert.deepStrictEqual(fixtures.map((f) => f.move).sort(), ["chain", "picture", "so_what"]);
  assert.strictEqual(fixtures.reduce((n, f) => n + f.judge.length, 0), 6, "six fixed answers for the judge");
});

for (const fixture of fixtures) {
  test(fixture.file + " is well formed", () => {
    assert.strictEqual(fixture.name, fixture.file.replace(".json", ""));
    const skill = curriculum.skills.find((s) => s.id === fixture.item.skillId);
    const item = skill && skill.checklist.find((i) => i.id === fixture.item.itemId);
    assert.ok(item, "the item is in the curriculum");
    assert.strictEqual(item.move, fixture.move, "the item trains the move");
    assert.ok(mp.PRACTICE_MOVES.includes(fixture.move));
    assert.ok(fixture.tries.some((t) => t.closed) && fixture.tries.some((t) => !t.closed), "one closed task and the open one");
    for (const t of fixture.tries) {
      assert.ok(findSentence(t.text, t.evidence), t.taskId + ": the quote is inside one sentence of the text");
      assert.ok(mp.wordsIn(findSentence(t.text, t.evidence)) <= mp.MAX_OWN_SENTENCE_WORDS);
    }
    const open = fixture.tries.find((t) => !t.closed);
    assert.ok(open.hidden, "the open task has a hidden answer: the leak check has something to catch");
    assert.deepStrictEqual(Object.keys(fixture.expect).sort(), ["minKept", "pair", "source"]);
    for (const test of fixture.judge) {
      assert.ok(["right", "not_yet"].includes(test.expect));
      assert.ok(["finish", "fix", "write"].includes(test.step));
      if (test.step === "finish") assert.strictEqual(test.given.frame, mp.MOVE_INFO[fixture.move].frame, test.name + ": the frame of the move");
      if (test.step === "fix") assert.ok(test.given.sentence && test.given.before, test.name);
      else assert.ok(test.given.point, test.name);
      assert.ok(mp.wordsIn(test.answer) >= 3 && mp.wordsIn(test.answer) <= 40, test.name);
    }
  });

  test(fixture.file + ": the set builder reads it, and the hidden answer never goes to the model", async () => {
    const now = new Date();
    const at = (days) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, 9).toISOString();
    const attempts = fixture.tries.map((t, i) => ({
      id: i + 1, taskId: t.taskId, skillId: fixture.item.skillId, topic: t.topic, text: t.text, passed: false, revealed: t.closed === true, practice: false, date: t.closed ? at(1) : at(0),
      result: { verdicts: [{ id: fixture.item.itemId, verdict: "not_yet", evidence: t.evidence, reason: "Not yet.", fault: fixture.fault, questions: t.questions || [], ...(t.hidden ? { answer: t.hidden } : {}) }] },
    }));
    const open = attempts.find((a) => !a.revealed);
    const prompts = [];
    const ask = async (request) => {
      prompts.push({ system: request.system, user: request.user });
      throw new Error("no AI in this test");
    };
    const built = await ps.buildSet(ask, { move: fixture.move, curriculum, content: mp.loadMovePractice(curriculum), attempts, item: fixture.item, fault: fixture.fault, openTaskId: open.taskId, level: { targetLevel: "C1" }, userId: 1, now });
    assert.strictEqual(built.source, "fixed", "the fake call failed: the fixed set");
    assert.strictEqual(built.set.fix.length, 2, "both of my sentences, the open one too");
    assert.strictEqual(prompts.length, 1);
    const hidden = fixture.tries.find((t) => !t.closed).hidden;
    assert.ok(!prompts[0].system.includes(hidden) && !prompts[0].user.includes(hidden), "the hidden answer is not in what the model is told");
    const candidates = prompts[0].user.split("<rewrite_candidates>")[1].split("</rewrite_candidates>")[0];
    const closed = fixture.tries.find((t) => t.closed);
    assert.ok(candidates.includes(findSentence(closed.text, closed.evidence)), "only the closed task's sentence can be rewritten");
    assert.ok(!candidates.includes(findSentence(open.text, fixture.tries.find((t) => !t.closed).evidence)), "never the open task's");
  });
}
