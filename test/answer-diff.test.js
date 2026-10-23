// The words of the shown answer that are not in my sentence (public/answer-diff.js): they are shown in
// bold, so the learner sees their own sentence plus the small piece. Plain code, no AI.
const test = require("node:test");
const assert = require("node:assert");
const { answerPieces } = require("../public/answer-diff");

const MINE = "This experience helped me realise that everyday habits can vary significantly across cultures.";

test("my sentence stays plain and the piece that was added is the only bold part", () => {
  const answer = "This experience helped me realise that everyday habits can vary significantly across cultures, because each place develops its own customs.";
  assert.deepStrictEqual(answerPieces(answer, MINE), [
    { text: "This experience helped me realise that everyday habits can vary significantly across cultures,", added: false },
    { text: "because each place develops its own customs.", added: true },
  ]);
});

test("replaced words in the middle are marked, my words around them stay plain", () => {
  const mine = "This suggests that technology has not only improved his life but also gave him reminiscence.";
  const answer = "This suggests that technology has not only improved his life but also given him back a sense of closeness to his son.";
  assert.deepStrictEqual(answerPieces(answer, mine), [
    { text: "This suggests that technology has not only improved his life but also", added: false },
    { text: "given", added: true },
    { text: "him", added: false },
    { text: "back a sense of closeness to his son.", added: true },
  ]);
});

test("capitals and punctuation do not matter when words are compared", () => {
  assert.deepStrictEqual(answerPieces("Talking to him, again.", "talking to him"), [
    { text: "Talking to him,", added: false },
    { text: "again.", added: true },
  ]);
  assert.deepStrictEqual(answerPieces("It’s ready", "it's ready"), [{ text: "It’s ready", added: false }], "a curly apostrophe is the same word");
});

test("a dash on its own goes with the word before it and never makes a piece alone", () => {
  assert.deepStrictEqual(answerPieces("The calls help him — and his son.", "The calls help him."), [
    { text: "The calls help him —", added: false },
    { text: "and his son.", added: true },
  ]);
  // Between two new words it is new too, so the new piece stays in one piece.
  assert.deepStrictEqual(answerPieces("The calls help him and — most of all — his son.", "The calls help him."), [
    { text: "The calls help him", added: false },
    { text: "and — most of all — his son.", added: true },
  ]);
});

test("a sentence with nothing in common is all new; no sentence of mine means all new too", () => {
  assert.deepStrictEqual(answerPieces("Completely different words here.", MINE), [{ text: "Completely different words here.", added: true }]);
  assert.deepStrictEqual(answerPieces("One two three.", ""), [{ text: "One two three.", added: true }]);
  assert.deepStrictEqual(answerPieces("", MINE), []);
});

test("my own sentence kept whole is one plain piece (nothing is bold)", () => {
  assert.deepStrictEqual(answerPieces(MINE, MINE), [{ text: MINE, added: false }]);
});
