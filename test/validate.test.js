// Tests for validate.js. They use fake AI answers, so they cost nothing.
// Run with: npm test
const test = require("node:test");
const assert = require("node:assert");
const { validateAnalysis } = require("../validate");

const essay = "People is happy today. We discuss about the plan.\nI like it.";

// A fully valid answer. Each test copies it and breaks one thing.
function goodAnswer() {
  return {
    band: "solid B1",
    band_evidence: "Simple sentences are clear, but basic agreement slips appear.",
    strengths: ["Clear ideas.", "Good word choice."],
    issues: [
      { pattern: "subject_verb_agreement", quote: "People is", explanation: "The verb does not match the subject." },
      { pattern: "discuss_about", quote: "discuss about", explanation: "Discuss does not need a preposition." },
    ],
    mistakes: [
      { pattern: "subject_verb_agreement", sentence: "People is happy today." },
      { pattern: "discuss_about", sentence: "We discuss about the plan." },
    ],
  };
}

test("a valid answer has no problems", () => {
  assert.deepStrictEqual(validateAnalysis(goodAnswer(), essay), []);
});

test("zero issues and zero mistakes is allowed (a clean essay)", () => {
  const answer = goodAnswer();
  answer.issues = [];
  answer.mistakes = [];
  assert.deepStrictEqual(validateAnalysis(answer, essay), []);
});

test("a quote that is not in the essay is rejected", () => {
  const answer = goodAnswer();
  answer.issues[0].quote = "People are";
  assert.ok(validateAnalysis(answer, essay).length > 0);
});

test("a quote that crosses a line break still matches", () => {
  const answer = goodAnswer();
  answer.issues[0] = { pattern: "other", quote: "the plan. I like it.", explanation: "Test." };
  assert.deepStrictEqual(validateAnalysis(answer, essay), []);
});

test("a mistake sentence that is not in the essay is rejected", () => {
  const answer = goodAnswer();
  answer.mistakes[1].sentence = "We discuss the plan.";
  assert.ok(validateAnalysis(answer, essay).length > 0);
});

test("an unknown pattern tag is rejected (issues and mistakes)", () => {
  const a = goodAnswer();
  a.issues[0].pattern = "bad_grammar";
  assert.ok(validateAnalysis(a, essay).length > 0);

  const b = goodAnswer();
  b.mistakes[0].pattern = "bad_grammar";
  assert.ok(validateAnalysis(b, essay).length > 0);
});

test("a band that is not on the list is rejected", () => {
  for (const band of ["B2", "good B2", "solid B2.5", "solid D1", 7.6, undefined]) {
    const answer = goodAnswer();
    answer.band = band;
    assert.ok(validateAnalysis(answer, essay).length > 0, "should reject " + band);
  }
});

test("strengths must be 1 to 3", () => {
  const one = goodAnswer();
  one.strengths = ["Only one."];
  assert.deepStrictEqual(validateAnalysis(one, essay), []);

  const none = goodAnswer();
  none.strengths = [];
  assert.ok(validateAnalysis(none, essay).length > 0);

  const four = goodAnswer();
  four.strengths = ["a", "b", "c", "d"];
  assert.ok(validateAnalysis(four, essay).length > 0);

  const three = goodAnswer();
  three.strengths = ["a", "b", "c"];
  assert.deepStrictEqual(validateAnalysis(three, essay), []);
});

test("more than 3 issues is rejected", () => {
  const answer = goodAnswer();
  answer.issues = [answer.issues[0], answer.issues[0], answer.issues[1], answer.issues[1]];
  assert.ok(validateAnalysis(answer, essay).length > 0);
});

test("missing fields and wrong types are rejected", () => {
  assert.ok(validateAnalysis(null, essay).length > 0);
  assert.ok(validateAnalysis([], essay).length > 0);
  assert.ok(validateAnalysis({}, essay).length > 0);

  const noEvidence = goodAnswer();
  noEvidence.band_evidence = "";
  assert.ok(validateAnalysis(noEvidence, essay).length > 0);

  const noMistakes = goodAnswer();
  delete noMistakes.mistakes;
  assert.ok(validateAnalysis(noMistakes, essay).length > 0);
});

test("correct uses whose sentence is in the essay are accepted", () => {
  const answer = goodAnswer();
  answer.correct_uses = [{ pattern: "subject_verb_agreement", sentence: "I like it." }];
  assert.deepStrictEqual(validateAnalysis(answer, essay), []);
});

test("a correct use whose sentence is not in the essay is rejected", () => {
  const answer = goodAnswer();
  answer.correct_uses = [{ pattern: "subject_verb_agreement", sentence: "People are happy today." }];
  assert.ok(validateAnalysis(answer, essay).length > 0);
});

test("a pattern with no clear correct use (like repeated openers) cannot be a correct use", () => {
  const answer = goodAnswer();
  answer.correct_uses = [{ pattern: "repetitive_sentence_openers", sentence: "I like it." }];
  assert.ok(validateAnalysis(answer, essay).length > 0);
});
