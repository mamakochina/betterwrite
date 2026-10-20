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

test("there are 10 faults and each belongs to a real move", () => {
  assert.deepStrictEqual(FAULTS.map((f) => f.id), ["jump", "repeat", "wrong_direction", "vague_example", "restates_point", "no_reason", "unanswered", "no_limit", "no_comparison", "topic_only"]);
  for (const fault of FAULTS) {
    assert.ok(fault.name.length > 0, fault.id);
    assert.ok(isMove(fault.move), `${fault.id} belongs to ${fault.move}`);
  }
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
