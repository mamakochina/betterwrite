// Tests for grammar-fix.js: which recurring mistake the Today page offers a fix for.
const test = require("node:test");
const assert = require("node:assert");
const { pickGrammarFix, fixDoneToday, finishedFixes, rankPatterns, GRAMMAR_FIX_MIN_ERRORS } = require("../grammar-fix");
const LESSONS = require("../lessons.json");

const NOW = new Date(2026, 9, 12, 18, 0); // 12 October 2026, 18:00 local time
const day = (d, hour = 10) => new Date(2026, 9, d, hour, 0).toISOString();

let counter = 0;
function event(pattern, outcome, source, date, sessionId) {
  counter++;
  return { pattern, sentence: "Sentence " + counter + ".", outcome, source, date, sessionId: sessionId || "s" + counter };
}
// n errors of a pattern in real writing, one per session, on 1, 2, 3 ... October.
function errors(pattern, n, source = "task") {
  return Array.from({ length: n }, (_, i) => event(pattern, "error", source, day(i + 1)));
}
// One finished quiz run (an answer for each of the 4 steps) on a given day.
function quizRun(pattern, d, id = "quiz-" + pattern + d) {
  return ["correct", "error", "correct", "correct"].map((outcome, i) => event(pattern, outcome, "practice", day(d, 9 + i), id));
}

test("3 errors in real writing and still Learning: offered, with the lesson title", () => {
  assert.strictEqual(GRAMMAR_FIX_MIN_ERRORS, 3);
  assert.deepStrictEqual(pickGrammarFix(errors("comma_splice", 3), LESSONS, NOW), {
    pattern: "comma_splice",
    title: LESSONS.comma_splice.title,
    errors: 3,
  });
});

test("fewer than 3 errors: nothing offered", () => {
  assert.strictEqual(pickGrammarFix(errors("comma_splice", 2), LESSONS, NOW), null);
  assert.strictEqual(pickGrammarFix([], LESSONS, NOW), null);
});

test("Free write and task errors both count; practice errors never do", () => {
  const mixed = [...errors("word_order", 1, "free_writing"), ...errors("word_order", 1, "task")];
  mixed.push(event("word_order", "error", "practice", day(5), "quiz-a"));
  assert.strictEqual(pickGrammarFix(mixed, LESSONS, NOW), null);
  mixed.push(event("word_order", "error", "free_writing", day(6)));
  assert.strictEqual(pickGrammarFix(mixed, LESSONS, NOW).pattern, "word_order");
});

test("a pattern that is no longer Learning is not offered", () => {
  // 3 old errors, then enough correct uses in 3 sessions (one in Free write) to retire it.
  const events = errors("passive_form", 3);
  for (const d of [20, 21, 22, 23, 24]) events.push(event("passive_form", "correct", "free_writing", day(d)));
  assert.strictEqual(pickGrammarFix(events, LESSONS, new Date(2026, 9, 30)), null);
});

test("other is never offered, and neither is a pattern without a lesson", () => {
  assert.strictEqual(pickGrammarFix(errors("other", 5), LESSONS, NOW), null);
  const noLesson = { ...LESSONS };
  delete noLesson.word_form;
  assert.strictEqual(pickGrammarFix(errors("word_form", 4), noLesson, NOW), null);
});

test("only one fix: most errors first, then the most recent error, then alphabetical", () => {
  const events = [...errors("comma_splice", 3), ...errors("word_form", 4)];
  assert.strictEqual(pickGrammarFix(events, LESSONS, NOW).pattern, "word_form");

  const tie = [...errors("comma_splice", 3), ...errors("word_form", 3)];
  tie.push(event("comma_splice", "correct", "task", day(4))); // a correct use does not change the order
  tie[0].date = day(9); // comma_splice now has the more recent error
  assert.strictEqual(pickGrammarFix(tie, LESSONS, NOW).pattern, "comma_splice");

  const sameDays = [...errors("word_form", 3), ...errors("comma_splice", 3)];
  assert.strictEqual(pickGrammarFix(sameDays, LESSONS, NOW).pattern, "comma_splice");
});

test("once a fix is finished today, nothing more is offered today; tomorrow it comes back", () => {
  const events = [...errors("comma_splice", 3), ...errors("word_form", 3), ...quizRun("comma_splice", 12)];
  assert.strictEqual(pickGrammarFix(events, LESSONS, NOW), null);
  assert.strictEqual(pickGrammarFix(events, LESSONS, new Date(2026, 9, 13, 9, 0)).pattern, "comma_splice");
});

test("rankPatterns: the shared order (most errors, most recent error, alphabetical), with its own minimum", () => {
  const events = [...errors("comma_splice", 3), ...errors("word_form", 4), ...errors("word_order", 1)];
  // The default is the grammar fix's rule: Learning, at least 3 errors.
  assert.deepStrictEqual(rankPatterns(events, LESSONS, NOW).map((r) => r.pattern), ["word_form", "comma_splice"]);
  assert.deepStrictEqual(rankPatterns(events, LESSONS, NOW, { minErrors: 1 }).map((r) => r.pattern), ["word_form", "comma_splice", "word_order"]);
  assert.deepStrictEqual(rankPatterns(events, LESSONS, NOW, { minErrors: 1 })[0], {
    pattern: "word_form",
    title: LESSONS.word_form.title,
    errors: 4,
    lastError: day(4),
  });
  // pickGrammarFix is the first of that list (plus the "finished a fix today" gate).
  assert.strictEqual(pickGrammarFix(events, LESSONS, NOW).pattern, rankPatterns(events, LESSONS, NOW)[0].pattern);
});

test("rankPatterns: statuses can include Improving, but never other, Retired or a pattern without a lesson", () => {
  const events = errors("passive_form", 3);
  for (const d of [4, 5, 6]) events.push(event("passive_form", "correct", "free_writing", day(d)));
  assert.deepStrictEqual(rankPatterns(events, LESSONS, NOW), []); // Improving: not for the grammar fix
  assert.deepStrictEqual(rankPatterns(events, LESSONS, NOW, { statuses: ["Learning", "Improving"] }).map((r) => r.pattern), ["passive_form"]);

  const retired = errors("passive_form", 3);
  for (const d of [20, 21, 22, 23, 24]) retired.push(event("passive_form", "correct", "free_writing", day(d)));
  const later = new Date(2026, 9, 30);
  assert.deepStrictEqual(rankPatterns(retired, LESSONS, later, { statuses: ["Learning", "Improving"] }), []);

  assert.deepStrictEqual(rankPatterns(errors("other", 5), LESSONS, NOW, { minErrors: 1 }), []);
  const noLesson = { ...LESSONS };
  delete noLesson.word_form;
  assert.deepStrictEqual(rankPatterns(errors("word_form", 4), noLesson, NOW, { minErrors: 1 }), []);
});

test("fixDoneToday: a finished run today counts; a half run, another day or avoided answers do not", () => {
  assert.strictEqual(fixDoneToday(quizRun("tense_error", 12), NOW), true);
  assert.strictEqual(fixDoneToday(quizRun("tense_error", 11), NOW), false);
  assert.strictEqual(fixDoneToday(quizRun("tense_error", 12).slice(0, 3), NOW), false);

  const withAvoided = quizRun("tense_error", 12).slice(0, 3);
  withAvoided.push(event("tense_error", "avoided", "practice", day(12, 15), withAvoided[0].sessionId));
  assert.strictEqual(fixDoneToday(withAvoided, NOW), false);

  // Guided-fix and warm-up answers are practice too, but not quiz runs.
  const warmup = quizRun("tense_error", 12, "warmup-7");
  assert.strictEqual(fixDoneToday(warmup, NOW), false);
});

test("finishedFixes: every finished quiz run with its pattern and the moment it was finished, oldest first", () => {
  const half = quizRun("spelling", 9).slice(0, 3); // three of four steps: not finished
  const avoided = [...quizRun("word_order", 8).slice(0, 3), event("word_order", "avoided", "practice", day(8, 13), "quiz-word_order8")];
  const runs = finishedFixes([...quizRun("missing_article", 10), ...quizRun("comma_splice", 4), ...half, ...avoided, ...errors("spelling", 3)]);
  assert.deepStrictEqual(runs, [
    { pattern: "comma_splice", date: day(4, 12) },
    { pattern: "missing_article", date: day(10, 12) },
  ]);
  assert.deepStrictEqual(finishedFixes([]), []);
});
