// Tests for the thinking moves and faults (reasoning.js).
const test = require("node:test");
const assert = require("node:assert");
const { MOVES, FAULTS, moveById, faultById, isMove, isFault } = require("../reasoning");

test("there are 9 moves, in the order of the plan", () => {
  assert.deepStrictEqual(MOVES.map((m) => m.id), ["point", "because", "chain", "picture", "so_what", "other_side", "limit", "weigh", "what_follows"]);
});

test("every move has a plain name and 1-3 self-tests with a short name", () => {
  for (const move of MOVES) {
    assert.ok(move.name.length > 0, move.id);
    assert.ok(move.tests.length >= 1 && move.tests.length <= 3, move.id);
    for (const t of move.tests) {
      assert.ok(t.name && t.ask, move.id);
      assert.ok(t.ask.endsWith("?"), `${move.id}: a self-test is a question`);
    }
  }
});

test("the chain move has the Gap, Repeat and Direction tests", () => {
  assert.deepStrictEqual(moveById("chain").tests.map((t) => t.name), ["Gap test", "Repeat test", "Direction test"]);
});

test("there are 11 faults and each belongs to a real move", () => {
  assert.deepStrictEqual(FAULTS.map((f) => f.id), ["jump", "repeat", "wrong_direction", "vague_example", "restates_point", "off_point", "no_reason", "unanswered", "no_limit", "no_comparison", "topic_only"]);
  for (const fault of FAULTS) {
    assert.ok(fault.name.length > 0, fault.id);
    assert.ok(isMove(fault.move), `${fault.id} belongs to ${fault.move}`);
  }
});

test("every fault has one plain sentence for the learner, and says which note it is about", () => {
  for (const fault of FAULTS) {
    assert.ok(typeof fault.plain === "string" && fault.plain.split(/\s+/).length <= 20, fault.id);
    assert.ok(fault.on === undefined || fault.on === "first", fault.id);
  }
  assert.strictEqual(faultById("topic_only").on, "first");
});

test("the helpers find moves and faults and reject unknown ids", () => {
  assert.strictEqual(moveById("picture").name, "Picture it");
  assert.strictEqual(moveById("nope"), undefined);
  assert.strictEqual(faultById("jump").move, "chain");
  assert.strictEqual(faultById("nope"), undefined);
  assert.strictEqual(isMove("so_what"), true);
  assert.strictEqual(isMove("jump"), false);
  assert.strictEqual(isFault("jump"), true);
  assert.strictEqual(isFault("chain"), false);
});

// ---- Think first helpers (slice 3) ----
const { skillMoves, skillFaults, linkingFor, thinkView } = require("../reasoning");
const { loadCurriculum } = require("../curriculum");
const { curriculum } = loadCurriculum();
const skillOf = (id) => curriculum.skills.find((s) => s.id === id);

test("skillMoves lists the moves of a skill once, in checklist order", () => {
  assert.deepStrictEqual(skillMoves(skillOf("c1-cause-chain")), ["chain"]);
  assert.deepStrictEqual(skillMoves(skillOf("c1-example-comment")), ["point", "picture", "so_what"]);
  assert.deepStrictEqual(skillMoves(skillOf("c1-hedging")), ["point"]); // its idea item got a move on 22 Oct (S11)
});

test("skillFaults gives only the faults of the skill's moves", () => {
  assert.deepStrictEqual(skillFaults(skillOf("c1-cause-chain")).map((f) => f.id), ["jump", "repeat", "wrong_direction"]);
  assert.deepStrictEqual(skillFaults(skillOf("c1-example-comment")).map((f) => f.id), ["vague_example", "restates_point", "off_point", "topic_only"]);
});

test("linking words follow the arrow: the chain's lists in turn, the example skill's by move", () => {
  assert.deepStrictEqual(linkingFor(["chain"], 0), ["As a result, ...", "..., which means that ..."]);
  assert.deepStrictEqual(linkingFor(["chain"], 1), ["This, in turn, ...", "..., leading to ..."]);
  assert.deepStrictEqual(linkingFor(["chain"], 5), ["This, in turn, ...", "..., leading to ..."]);
  const moves = ["point", "picture", "so_what"];
  assert.deepStrictEqual(linkingFor(moves, 0), ["For instance, ...", "A case in point is ..."]);
  assert.deepStrictEqual(linkingFor(moves, 1), ["This suggests that ...", "..., which is how ..."]);
  assert.deepStrictEqual(linkingFor(moves, 2), ["This suggests that ...", "..., which is how ..."]);
  assert.deepStrictEqual(linkingFor([], 0), []);
});

test("thinkView gives the page its rows, notes, self-tests and one linking list per arrow", () => {
  const view = thinkView(skillOf("c1-cause-chain"));
  assert.strictEqual(view.rows.length, 4);
  assert.strictEqual(view.rows[3].optional, true);
  assert.ok(view.rows.every((r) => r.example));
  assert.strictEqual(view.arrow, "how exactly?");
  assert.strictEqual(thinkView(skillOf("c1-example-comment")).arrow, "");
  assert.strictEqual(view.modelNotes.length, 4);
  assert.deepStrictEqual(view.tests.map((t) => t.move), ["chain"]);
  assert.strictEqual(view.tests[0].tests.length, 3);
  assert.strictEqual(view.linking.length, 3);
  assert.deepStrictEqual(view.faults.map((f) => f.id), ["jump", "repeat", "wrong_direction"]);
  assert.strictEqual(view.faults[0].name, "Jump");
  assert.strictEqual(view.faults[0].on, "second");
  assert.match(view.faults[0].plain, /step is missing/);
  assert.strictEqual(thinkView(skillOf("c1-hedging")), null);
});
