// Tests for the check summaries (check-summary.js): the rows the problem log keeps for each check.
// Pure code, no database, no AI.
const test = require("node:test");
const assert = require("node:assert");
const { summariseTaskCheck, summariseFreeWrite, summarisePlacement, summariseLevelCheck } = require("../check-summary");

const result = {
  verdicts: [
    { id: "claim", verdict: "met", evidence: "x", reason: "r" },
    { id: "hedged", verdict: "not_yet", evidence: "x", reason: "r" },
    { id: "accuracy", verdict: "not_yet", evidence: "x", reason: "r" },
  ],
  on_topic: { verdict: "not_yet", reason: "r" },
  other_issues: [
    { pattern: "word_form", title: "Wrong word form", quote: "q", explanation: "e" },
    { pattern: "articles", title: "Missing 'the'", quote: "q", explanation: "e" },
  ],
  mistakes: [
    { pattern: "articles", sentence: "I saw cat.", words: "saw cat", fix: "saw a cat" },
    { pattern: "word_form", sentence: "It is economic.", words: "economic", fix: "economical" },
  ],
  small_things: [
    { id: "capital", blocking: true, title: "t", howToFix: "h" },
    { id: "double_space", blocking: false, title: "t", howToFix: "h" },
  ],
};

test("a task check: the try, the kind, what was not yet, small things, issues, mistakes and words", () => {
  const summary = summariseTaskCheck({ result, text: "one two three four", passed: false, tryNumber: 2, kind: "review", ms: 1234 });
  assert.deepStrictEqual(summary, {
    try: 2,
    kind: "review",
    passed: false,
    notYet: ["hedged", "accuracy"],
    onTopic: false,
    blocking: ["capital"],
    otherIssues: [
      { title: "Wrong word form", pattern: "word_form" },
      { title: "Missing 'the'", pattern: "articles" },
    ],
    mistakes: [
      { pattern: "articles", sentence: "I saw cat." },
      { pattern: "word_form", sentence: "It is economic." },
    ],
    words: 4,
    ms: 1234,
  });
});

test("a task check without a time (the backfill) leaves ms out; a pass has empty lists", () => {
  const met = {
    verdicts: [{ id: "claim", verdict: "met" }],
    on_topic: { verdict: "met" },
    other_issues: [],
    mistakes: [],
    small_things: [],
  };
  const summary = summariseTaskCheck({ result: met, text: "A short text.", passed: true, tryNumber: 1, kind: "learn" });
  assert.strictEqual("ms" in summary, false);
  assert.deepStrictEqual([summary.notYet, summary.blocking, summary.otherIssues, summary.mistakes], [[], [], [], []]);
  assert.strictEqual(summary.onTopic, true);
  assert.strictEqual(summary.words, 3);
});

test("a task check with missing parts still gives a summary (old or odd saved results)", () => {
  const summary = summariseTaskCheck({ result: {}, text: "Hello there.", passed: false, tryNumber: 1, kind: "learn" });
  assert.deepStrictEqual([summary.notYet, summary.onTopic, summary.otherIssues, summary.mistakes], [[], null, [], []]);
});

test("a Free write check: band, how many issues, the mistakes, words and time", () => {
  const summary = summariseFreeWrite({
    analysis: { band: "solid B2", issues: [{}, {}], mistakes: [{ pattern: "articles", sentence: "I saw cat.", words: "a", fix: "b" }] },
    text: "I saw cat and ran.",
    ms: 900,
  });
  assert.deepStrictEqual(summary, {
    band: "solid B2",
    issues: 2,
    mistakes: [{ pattern: "articles", sentence: "I saw cat." }],
    words: 5,
    ms: 900,
  });
});

test("a placement check: band, how many skills it found, mistakes, words and time", () => {
  const summary = summarisePlacement({
    result: { band: "high B2", mistakes: [{}, {}] },
    skillsFound: 4,
    text: "one two three",
    ms: 5000,
  });
  assert.deepStrictEqual(summary, { band: "high B2", skillsFound: 4, mistakes: 2, words: 3, ms: 5000 });
});

test("a level check: band, words and time", () => {
  assert.deepStrictEqual(summariseLevelCheck({ result: { band: "low C1" }, text: "one two", ms: 7000 }), { band: "low C1", words: 2, ms: 7000 });
});
