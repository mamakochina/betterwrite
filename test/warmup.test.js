// Tests for the warm-up scheduling rules in warmup.js. Run with: npm test
const test = require("node:test");
const assert = require("node:assert");
const { getSchedule, pickWarmupItems, nextDueDate } = require("../warmup");

const NOW = new Date("2026-10-11T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (d) => new Date(NOW.getTime() - d * DAY).toISOString();
let n = 0;

// Quick event builder. Each call gets its own session unless one is given.
function event(pattern, outcome, ago, extra = {}) {
  n++;
  return { pattern, sentence: "sentence " + n, outcome, sessionId: "s" + n, source: "free_writing", date: daysAgo(ago), ...extra };
}
const error = (pattern, ago, extra) => event(pattern, "error", ago, extra);
const practice = (pattern, outcome, ago, sessionId) => event(pattern, outcome, ago, { source: "practice", sessionId });

test("nothing is due before 1 day has passed", () => {
  const events = [error("discuss_about", 0.5)];
  assert.deepStrictEqual(pickWarmupItems(events, NOW), []);
  assert.strictEqual(getSchedule(events, NOW)[0].due, false);
});

test("a mistake comes back 1 day later (exactly 1 day counts)", () => {
  assert.strictEqual(pickWarmupItems([error("discuss_about", 1)], NOW).length, 1);
  const justBefore = new Date(NOW.getTime() - 1000); // 1 second before the 1 day mark
  assert.strictEqual(pickWarmupItems([error("discuss_about", 1)], justBefore).length, 0);
});

test("after one passed warm-up the next is 3 days later", () => {
  const events = [error("discuss_about", 10), practice("discuss_about", "correct", 2, "w1")];
  assert.strictEqual(getSchedule(events, NOW)[0].stage, 1);
  assert.strictEqual(pickWarmupItems(events, NOW).length, 0); // only 2 days since
  const later = [error("discuss_about", 10), practice("discuss_about", "correct", 3, "w1")];
  assert.strictEqual(pickWarmupItems(later, NOW).length, 1);
});

test("after two passed warm-ups the next is 7 days later", () => {
  const base = [error("discuss_about", 30), practice("discuss_about", "correct", 12, "w1")];
  assert.strictEqual(pickWarmupItems([...base, practice("discuss_about", "correct", 6, "w2")], NOW).length, 0);
  const due = [...base, practice("discuss_about", "correct", 7, "w2")];
  assert.strictEqual(getSchedule(due, NOW)[0].stage, 2);
  assert.strictEqual(pickWarmupItems(due, NOW).length, 1);
});

test("after three passed warm-ups the pattern stops coming back", () => {
  const events = [
    error("discuss_about", 60),
    practice("discuss_about", "correct", 40, "w1"),
    practice("discuss_about", "correct", 30, "w2"),
    practice("discuss_about", "correct", 20, "w3"),
  ];
  assert.deepStrictEqual(getSchedule(events, NOW), []);
  assert.strictEqual(nextDueDate(events, NOW), null);
});

test("a failed warm-up restarts the ladder at 1 day", () => {
  const events = [
    error("discuss_about", 30),
    practice("discuss_about", "correct", 20, "w1"),
    practice("discuss_about", "correct", 15, "w2"),
    practice("discuss_about", "error", 2, "w3"),
  ];
  const row = getSchedule(events, NOW)[0];
  assert.strictEqual(row.stage, 0);
  assert.strictEqual(row.due, true); // 2 days since the failure, interval is 1 day
});

test("a new error in free writing also restarts the ladder", () => {
  const events = [error("discuss_about", 30), practice("discuss_about", "correct", 20, "w1"), error("discuss_about", 0.2)];
  const row = getSchedule(events, NOW)[0];
  assert.strictEqual(row.stage, 0);
  assert.strictEqual(row.due, false);
});

test("the day count starts from the last practice, not the first mistake", () => {
  const events = [error("discuss_about", 30), practice("discuss_about", "correct", 0.5, "w1")];
  const row = getSchedule(events, NOW)[0];
  assert.strictEqual(row.due, false);
  assert.strictEqual(nextDueDate(events, NOW), new Date(NOW.getTime() - 0.5 * DAY + 3 * DAY).toISOString());
});

test("only warm-ups AFTER the newest error count as passed", () => {
  const events = [practice("discuss_about", "correct", 20, "w1"), practice("discuss_about", "correct", 19, "w2"), error("discuss_about", 5)];
  assert.strictEqual(getSchedule(events, NOW)[0].stage, 0);
});

test("a warm-up session counts once, even with several correct answers", () => {
  const events = [error("discuss_about", 10), practice("discuss_about", "correct", 5, "w1"), practice("discuss_about", "correct", 5, "w1")];
  assert.strictEqual(getSchedule(events, NOW)[0].stage, 1);
});

test("patterns without an error, the 'other' tag, and Retired patterns are never practiced", () => {
  const correctOnly = [event("tense_error", "correct", 5), event("tense_error", "avoided", 5)];
  assert.deepStrictEqual(getSchedule(correctOnly, NOW), []);
  assert.deepStrictEqual(getSchedule([error("other", 5)], NOW), []);

  // Retired: 5 correct uses in 3 sessions with free writing, last error long ago.
  const retired = [error("articles", 60)];
  for (let i = 0; i < 5; i++) retired.push(event("articles", "correct", 40 - i, { sessionId: "r" + (i % 3) }));
  assert.deepStrictEqual(getSchedule(retired, NOW), []);
});

test("at most 3 sentences, one per pattern first, most overdue pattern first", () => {
  const events = [
    error("discuss_about", 2),
    error("missing_article", 9),
    error("wrong_preposition", 5),
    error("tense_error", 3),
  ];
  const items = pickWarmupItems(events, NOW);
  assert.deepStrictEqual(items.map((i) => i.pattern), ["missing_article", "wrong_preposition", "tense_error"]);
});

test("one due pattern with several old sentences gives up to 3 different ones", () => {
  const events = [error("discuss_about", 4), error("discuss_about", 5), error("discuss_about", 6), error("discuss_about", 7)];
  const items = pickWarmupItems(events, NOW);
  assert.strictEqual(items.length, 3);
  assert.strictEqual(new Set(items.map((i) => i.sentence)).size, 3);
});

test("one due pattern with one sentence gives one item; the same sentence is never repeated", () => {
  const events = [error("discuss_about", 3, { sentence: "We discuss about it." }), error("discuss_about", 4, { sentence: "We discuss about it." })];
  assert.strictEqual(pickWarmupItems(events, NOW).length, 1);
});

test("a wrong warm-up answer is never reused as the sentence to practice", () => {
  const events = [error("discuss_about", 5, { sentence: "Real mistake." }), practice("discuss_about", "error", 3, "w1")];
  assert.deepStrictEqual(pickWarmupItems(events, NOW).map((i) => i.sentence), ["Real mistake."]);
});

test("no events means no items and no next date", () => {
  assert.deepStrictEqual(pickWarmupItems([], NOW), []);
  assert.strictEqual(nextDueDate([], NOW), null);
});

test("nextDueDate is the earliest waiting pattern, and null when something is already due", () => {
  const events = [error("discuss_about", 0.5), error("missing_article", 0.2)];
  assert.strictEqual(nextDueDate(events, NOW), new Date(NOW.getTime() - 0.5 * DAY + DAY).toISOString());
});

test("events given in any order give the same schedule", () => {
  const events = [error("discuss_about", 30), practice("discuss_about", "correct", 5, "w1"), practice("discuss_about", "correct", 4, "w2")];
  assert.deepStrictEqual(getSchedule([...events].reverse(), NOW), getSchedule(events, NOW));
});

test("a bad event throws instead of being silently scheduled", () => {
  assert.throws(() => getSchedule([{ pattern: "x", outcome: "oops", source: "practice", sessionId: "a", date: daysAgo(3) }], NOW));
});

test("a task mistake is a real-writing mistake: it brings the pattern back with its sentence", () => {
  const events = [error("tense_error", 2, { source: "task", sentence: "Yesterday I go home." })];
  const [row] = getSchedule(events, NOW);
  assert.strictEqual(row.due, true);
  assert.deepStrictEqual(row.sentences, ["Yesterday I go home."]);
});
