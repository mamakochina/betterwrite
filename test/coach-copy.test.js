// Tests for the copy check (coach-copy.js): only a near-copy of a C1 version I have SEEN counts.
const test = require("node:test");
const assert = require("node:assert");
const { copyCheck, shownC1Texts, ownWords, wordSimilarity, COPY_THRESHOLD } = require("../coach-copy");

// The real case from 2026-10-12: try 1, its hidden C1 version, and my try 2.
const TRY1 = "A growing body of evidence suggests that air pollution is about to bypass air quality standards, which raise concerns about respiratory illnesses.";
const C1 = "A growing body of evidence suggests that air pollution is about to exceed air quality standards, which raises concerns about respiratory illnesses.";
const TRY2 = C1;

const attempt = (taskId, text, c1, extra = {}) => ({
  taskId,
  skillId: "c1-collocation",
  topic: "air pollution",
  text,
  passed: false,
  revealed: false,
  result: { c1_version: { text: c1, changes: [] } },
  ...extra,
});

test("a C1 version the server still holds back was never shown, so it is not compared", () => {
  const attempts = [attempt("t1", TRY1, C1)]; // try 1 of 5, not passed, not revealed
  assert.deepStrictEqual(shownC1Texts(attempts), []);
  assert.deepStrictEqual(copyCheck(attempts, TRY2, []), { score: 0, copy: false });
});

test("a C1 version I was shown (revealed, passed or last try) is compared", () => {
  for (const extra of [{ revealed: true }, { passed: true }]) {
    const attempts = [attempt("t1", TRY1, C1, extra)];
    assert.deepStrictEqual(copyCheck(attempts, TRY2, []), { score: 1, copy: true });
  }
  const usedUp = [attempt("t1", "One.", "x"), attempt("t1", "Two.", "y"), attempt("t1", "Three.", "z"), attempt("t1", "Four.", "w"), attempt("t1", TRY1, C1)];
  assert.strictEqual(copyCheck(usedUp, TRY2, []).copy, true);
  // Only the newest try's C1 version is on screen, not older ones of the same task.
  assert.deepStrictEqual(shownC1Texts(usedUp), [C1]);
});

test("only near-identical text counts: about 90% of the words the same", () => {
  const shown = [attempt("t1", TRY1, C1, { revealed: true })];
  const oneWord = C1.replace("exceed", "go beyond"); // 1 word out, 2 in: 21 words, 2 edits
  assert.ok(copyCheck(shown, oneWord, []).score >= COPY_THRESHOLD);
  const reworded = "Studies increasingly show that air pollution will soon break the legal limits, raising fears about lung disease.";
  assert.strictEqual(copyCheck(shown, reworded, []).copy, false);
});

test("suggested phrases do not count toward similarity", () => {
  const c1 = "A growing body of evidence suggests that plastic waste poses a threat to marine life.";
  const shown = [attempt("t1", "x", c1, { revealed: true })];
  const mine = "A growing body of evidence suggests that noise poses a threat to sleep.";
  const phrases = ["a growing body of evidence", "pose a threat / risk"];
  // Without the phrases removed, the shared chips make the texts look alike.
  assert.ok(copyCheck(shown, mine, []).score > copyCheck(shown, mine, phrases).score);
  assert.deepStrictEqual(ownWords(mine, phrases), ["a", "suggest", "that", "nois", "to", "sleep"]);
  assert.strictEqual(copyCheck(shown, mine, phrases).copy, false);
});

test("word similarity: identical = 1, nothing in common = 0, nothing left = 0", () => {
  assert.strictEqual(wordSimilarity(["a", "b"], ["a", "b"]), 1);
  assert.strictEqual(wordSimilarity(["a"], ["b"]), 0);
  assert.strictEqual(wordSimilarity([], []), 0);
  assert.strictEqual(wordSimilarity(["a", "b", "c", "d"], ["a", "b", "c", "x"]), 0.75);
});

test("my own text from an earlier try is never a copy, even when the C1 version is almost the same", () => {
  const attempts = [attempt("t1", TRY1, TRY1.replace("bypass", "exceed"), { revealed: true })];
  assert.deepStrictEqual(copyCheck(attempts, "  " + TRY1.toUpperCase() + " ", []), { score: 0, copy: false });
});

test("a text closer to my own earlier writing than to the C1 version is never a copy", () => {
  // The C1 version only fixed a comma in my passed text; my new try changes a few more words of mine.
  const mineBefore = "Take my friend for example when he was doing an online degree, he used to drift away and scroll on his phone for hours, which he considered flexible pacing.";
  const c1 = mineBefore.replace("for example when", "for example: when");
  const attempts = [attempt("t1", mineBefore, c1, { passed: true })];
  const now = "Take my friend, for example while he was doing an online degree, he used to drift away and scroll on his phone for hours, which he considered flexible pacing.";
  assert.strictEqual(copyCheck(attempts, now, []).copy, false);
  // Still a copy when I take the C1 version and it is closer to it than to anything I wrote.
  const shown = [attempt("t1", TRY1, C1, { revealed: true })];
  assert.strictEqual(copyCheck(shown, C1, []).copy, true);
});
