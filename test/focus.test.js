// Tests for focus.js: the "Your focus" card on Today. Pure code, no database, no AI.
const test = require("node:test");
const assert = require("node:assert");
const { focusView, leadingFault, HABITS, FOCUS_TEST, MIN_TRIES, RECENT_TRIES } = require("../focus");
const { loadCurriculum } = require("../curriculum");
const { LESSONS } = require("../practice");

const { curriculum } = loadCurriculum();
const SKILL = "c1-example-comment"; // idea items: point, specific-example, comment

const at = (day, hour = 12) => new Date(2026, 9, day, hour).toISOString();
const NOW = new Date(2026, 9, 21, 15);

let n = 0;
// One task try. verdicts: { id: "met" | fault id | "not_yet" }; items left out are met.
function attempt({ passed = false, misses = {}, quote = "improved his life", c1 = null, taskId, revealed = false, day = 20 } = {}) {
  n++;
  const ids = ["point", "specific-example", "comment", "accuracy"];
  const verdicts = ids.map((id) => {
    const miss = misses[id];
    if (!miss) return { id, verdict: "met", evidence: "x" };
    return { id, verdict: "not_yet", evidence: quote, ...(miss === true ? {} : { fault: miss }) };
  });
  const result = { verdicts, on_topic: { verdict: "met" }, ...(c1 ? { c1_version: c1 } : {}) };
  return { taskId: taskId || "t" + n, skillId: SKILL, topic: "technology helping older people", text: "Some text.", passed, result, date: at(day), revealed };
}

const many = (count, options) => Array.from({ length: count }, () => attempt(options));

test("no card with fewer than " + MIN_TRIES + " tries", () => {
  assert.strictEqual(focusView(curriculum, many(MIN_TRIES - 1, { misses: { comment: true } }), [], [], LESSONS, NOW), null);
});

test("no card when no idea point stopped a try", () => {
  assert.strictEqual(focusView(curriculum, many(6, { passed: true }), [], [], LESSONS, NOW), null);
  // A language slip (accuracy) is not an idea point.
  assert.strictEqual(focusView(curriculum, many(6, { misses: { accuracy: true } }), [], [], LESSONS, NOW), null);
});

test("without faults the habit is idea points in general, counted over the recent tries", () => {
  const tries = [...many(4, { misses: { comment: true } }), ...many(2, { passed: true })];
  const focus = focusView(curriculum, tries, [], [], LESSONS, NOW);
  assert.deepStrictEqual(focus.habit, { kind: "idea", ...HABITS.idea });
  assert.strictEqual(focus.habit.name, "Say the exact change, not a general result");
  assert.strictEqual(focus.stopped, 4);
  assert.strictEqual(focus.of, 6);
  assert.strictEqual(focus.test, FOCUS_TEST);
});

test("only the newest " + RECENT_TRIES + " tries count, and placement passes are left out", () => {
  const old = many(10, { misses: { comment: true } });
  const recent = many(RECENT_TRIES, { passed: true });
  recent[0] = attempt({ misses: { point: true } });
  const placement = { ...attempt({ passed: true }), result: { placement: true, evidence: "x" } };
  const focus = focusView(curriculum, [...old, ...recent, placement], [], [], LESSONS, NOW);
  assert.strictEqual(focus.of, RECENT_TRIES);
  assert.strictEqual(focus.stopped, 1);
});

test("a fault leading in 3+ different tasks names the habit in plain words; the count stays every idea stop", () => {
  const tries = [
    attempt({ taskId: "a", misses: { "specific-example": "vague_example" } }),
    attempt({ taskId: "b", misses: { "specific-example": "vague_example" } }),
    attempt({ taskId: "c", misses: { "specific-example": "vague_example" } }),
    attempt({ taskId: "d", misses: { comment: "restates_point" } }),
    attempt({ taskId: "e", passed: true }),
  ];
  const events = [
    { fault: "vague_example", taskId: "a" },
    { fault: "vague_example", taskId: "b" },
    { fault: "vague_example", taskId: "c" },
    { fault: "restates_point", taskId: "d" },
  ];
  const focus = focusView(curriculum, tries, events, [], LESSONS, NOW);
  assert.strictEqual(focus.habit.kind, "fault");
  assert.strictEqual(focus.habit.fault, "vague_example");
  assert.strictEqual(focus.habit.name, "Give an example a reader can picture", "never the fault's short name");
  assert.strictEqual(focus.habit.short, "an example to picture");
  assert.strictEqual(focus.stopped, 4, "every try an idea point stopped, not only the tagged ones");
  assert.strictEqual(focus.of, 5);
});

test("a tie, too few tasks, or events of old tasks: no leading fault", () => {
  const ids = new Set(["a", "b", "c", "d", "e", "f"]);
  const tie = ["a", "b", "c"].map((taskId) => ({ fault: "jump", taskId })).concat(["d", "e", "f"].map((taskId) => ({ fault: "repeat", taskId })));
  assert.strictEqual(leadingFault(tie, ids), null);
  assert.strictEqual(leadingFault([{ fault: "jump", taskId: "a" }, { fault: "jump", taskId: "b" }], ids), null);
  // The same task three times is one task.
  assert.strictEqual(leadingFault([{ fault: "jump", taskId: "a" }, { fault: "jump", taskId: "a" }, { fault: "jump", taskId: "a" }], ids), null);
  assert.strictEqual(leadingFault(["x", "y", "z"].map((taskId) => ({ fault: "jump", taskId })), ids), null);
  assert.strictEqual(leadingFault(["a", "b", "c"].map((taskId) => ({ fault: "not_a_fault", taskId })), ids), null);
});

test("every fault has a plain habit, and chain faults share one", () => {
  const { FAULTS } = require("../reasoning");
  for (const fault of FAULTS) {
    assert.ok(HABITS[fault.id], fault.id);
    assert.notStrictEqual(HABITS[fault.id].name, fault.name);
  }
  assert.strictEqual(HABITS.jump.name, "Say the exact next step, not a general result");
  assert.strictEqual(HABITS.repeat, HABITS.jump);
});

test("pairs: my not-yet words next to the C1 words, only from tasks whose C1 version I may see", () => {
  const c1 = { text: "...", changes: [{ from: "improved his life", to: "gave him a sense of closeness", why: "Say what changed." }] };
  const seen = attempt({ misses: { comment: true }, c1, revealed: true });
  const held = attempt({ misses: { comment: true }, quote: "has an impact", c1: { text: "...", changes: [{ from: "has an impact", to: "secret words" }] } });
  const focus = focusView(curriculum, [seen, held, ...many(3, { misses: { comment: true } })], [], [], LESSONS, NOW);
  assert.deepStrictEqual(focus.pairs, [
    { mine: "improved his life", c1: "gave him a sense of closeness", why: "Say what changed.", topic: "technology helping older people", skillTitle: curriculum.skills.find((s) => s.id === SKILL).title },
  ]);
});

test("pairs: a change that holds the quote counts, at most 3, newest first, no doubles", () => {
  const tries = ["one", "two", "three", "four", "two"].map((word, i) =>
    attempt({ misses: { point: true }, quote: word, passed: false, revealed: true, c1: { text: "...", changes: [{ from: "it was " + word + " here", to: "C1 " + i }] } })
  );
  const focus = focusView(curriculum, tries, [], [], LESSONS, NOW);
  assert.deepStrictEqual(focus.pairs.map((p) => p.c1), ["C1 4", "C1 3", "C1 2"]);
});

test("pairs: only short, clean ones (my words at most 6, the C1 words at most 8, no whole clause)", () => {
  const pair = (from, to) => attempt({ misses: { comment: true }, quote: "his life", revealed: true, c1: { text: "...", changes: [{ from, to, why: "" }] } });
  const tries = [
    pair("improved his life", ", which left him with a sense of being close to his son again"), // C1 side is a clause
    pair("the video calls really improved his life a lot", "gave him back his week"), // my side too long
    pair("improved his life,", "a sense of closeness."),
    ...many(2, { misses: { comment: true } }),
  ];
  const focus = focusView(curriculum, tries, [], [], LESSONS, NOW);
  assert.deepStrictEqual(focus.pairs.map((p) => [p.mine, p.c1]), [["improved his life", "a sense of closeness"]]);
});

test("the grammar line: the Learning pattern with the most errors in real writing (3 or more)", () => {
  const errors = (pattern, count, source = "task") =>
    Array.from({ length: count }, (_, i) => ({ pattern, sentence: "s" + i, outcome: "error", sessionId: pattern + i, source, date: at(19) }));
  const events = [...errors("missing_article", 5), ...errors("subject_verb_agreement", 3), ...errors("other", 9), ...errors("tense_error", 6, "practice")];
  const focus = focusView(curriculum, many(5, { misses: { comment: true } }), [], events, LESSONS, NOW);
  assert.deepStrictEqual(focus.grammar, { pattern: "missing_article", title: LESSONS.missing_article.title, errors: 5 });

  const few = focusView(curriculum, many(5, { misses: { comment: true } }), [], errors("missing_article", 2), LESSONS, NOW);
  assert.strictEqual(few.grammar, null);
});
