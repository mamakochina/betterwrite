// The rule for the Practice offer on Free write (free-write-practice.js): pure code, so the AI never decides it.
// The same thinking move must be on an idea note of this check AND of the previous one, the move must have practice,
// and the offer goes on the first note that has the move. The start route and the server are in
// test/free-write-practice-e2e.test.js.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { ideaNotes, offerMoves, offerableFor } = require("../free-write-practice");
const { loadCurriculum } = require("../curriculum");
const mp = require("../move-practice");

const note = (move, over = {}) => ({ pattern: "other", quote: "q " + move, explanation: "x", questions: ["Why is it so?"], move, fault: "", ...over });
const check = (...issues) => ({ issues });
const everything = () => true;

test("ideaNotes: only a note tagged other that kept questions and has a move", () => {
  const notes = ideaNotes(check(note("picture"), note("chain", { pattern: "tense_error" }), note("so_what", { questions: [] }), note("", {}), note("because", { move: undefined })));
  assert.deepStrictEqual(notes.map((n) => [n.index, n.move]), [[0, "picture"]]);
  assert.deepStrictEqual(ideaNotes(null), []);
  assert.deepStrictEqual(ideaNotes({}), []);
  assert.deepStrictEqual(ideaNotes({ issues: [null, 5, "x"] }), []);
});

test("an offer needs the same move on an idea note of the previous check", () => {
  const now = check(note("picture", { fault: "vague_example" }), note("so_what"));
  assert.deepStrictEqual(offerMoves(now, check(note("picture")), everything), [{ move: "picture", issueIndex: 0, fault: "vague_example" }]);
  assert.deepStrictEqual(offerMoves(now, check(note("chain")), everything), []);
  assert.deepStrictEqual(offerMoves(now, null, everything), [], "no previous check, no offer");
  assert.deepStrictEqual(offerMoves(now, check(), everything), []);
});

test("the previous note must itself be an idea note: a grammar note with that move does not count", () => {
  const now = check(note("picture"));
  assert.deepStrictEqual(offerMoves(now, check(note("picture", { pattern: "tense_error" })), everything), []);
  assert.deepStrictEqual(offerMoves(now, check(note("picture", { questions: [] })), everything), []);
});

test("an older saved check with no tags gives no offer", () => {
  const old = check({ pattern: "other", quote: "x", explanation: "x", questions: ["Why is it so?"] });
  assert.deepStrictEqual(offerMoves(check(note("picture")), old, everything), []);
});

test("no offer for a move without practice", () => {
  const onlyPicture = (move) => move === "picture";
  const now = check(note("chain"), note("picture"));
  assert.deepStrictEqual(offerMoves(now, check(note("chain"), note("picture")), onlyPicture).map((o) => o.move), ["picture"]);
  assert.deepStrictEqual(offerMoves(check(note("chain")), check(note("chain")), onlyPicture), []);
});

test("one offer per move per check, on the first note that has the move (the AI's most important first)", () => {
  const now = check(note("picture", { quote: "first" }), note("so_what"), note("picture", { quote: "second" }));
  const offers = offerMoves(now, check(note("picture"), note("so_what")), everything);
  assert.deepStrictEqual(offers.map((o) => [o.move, o.issueIndex]), [["picture", 0], ["so_what", 1]]);
});

test("the offer carries the fault of the note", () => {
  assert.strictEqual(offerMoves(check(note("so_what", { fault: "restates_point" })), check(note("so_what")), everything)[0].fault, "restates_point");
});

test("offerableFor: a move is offered only when it is a Practice move and this level has content for it", () => {
  const { curriculum } = loadCurriculum();
  const offerable = offerableFor(curriculum);
  for (const move of mp.PRACTICE_MOVES) assert.strictEqual(offerable(move), true, move);
  assert.strictEqual(offerable("not_a_move"), false);
  assert.strictEqual(offerable(""), false);
  // A move with no content at this level is not offered, whatever the list says.
  const level = { ...curriculum, level: "C2" };
  assert.strictEqual(offerableFor(level)("picture"), false);
});
