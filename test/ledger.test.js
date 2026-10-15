// Tests for the ledger rules in ledger.js. Run with: npm test
const test = require("node:test");
const assert = require("node:assert");
const { computeStatus, summarize, nextStep, textProgress } = require("../ledger");

const NOW = new Date("2026-10-11T12:00:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;

// Makes one event. daysAgo is counted back from NOW.
function ev(outcome, sessionId, daysAgo, source = "free_writing", pattern = "discuss_about", sentence = "s") {
  return { pattern, sentence, outcome, sessionId, source, date: new Date(NOW - daysAgo * DAY_MS).toISOString() };
}

// 5 correct uses across 3 sessions, oldest 30 days ago: enough for Retired.
function retiredHistory() {
  return [
    ev("correct", "s1", 30),
    ev("correct", "s1", 30),
    ev("correct", "s2", 25),
    ev("correct", "s2", 25),
    ev("correct", "s3", 20),
  ];
}

test("no events is Learning", () => {
  assert.strictEqual(computeStatus([], NOW), "Learning");
});

test("one lucky correct sentence stays Learning", () => {
  assert.strictEqual(computeStatus([ev("error", "s1", 10), ev("correct", "s2", 5)], NOW), "Learning");
});

test("many correct uses in one session count as one session: stays Learning", () => {
  const events = [1, 2, 3, 4, 5].map(() => ev("correct", "s1", 5));
  assert.strictEqual(computeStatus(events, NOW), "Learning");
});

test("3 correct uses across 2 sessions is Improving", () => {
  const events = [ev("correct", "s1", 10), ev("correct", "s1", 10), ev("correct", "s2", 5)];
  assert.strictEqual(computeStatus(events, NOW), "Improving");
});

test("enough corrects, sessions and free writing is Retired", () => {
  assert.strictEqual(computeStatus(retiredHistory(), NOW), "Retired");
});

test("practice-only corrects can never reach Retired", () => {
  const events = retiredHistory().map((event) => ({ ...event, source: "practice" }));
  assert.strictEqual(computeStatus(events, NOW), "Improving");
});

test("5 corrects in only 2 sessions is not Retired", () => {
  const events = retiredHistory().map((event) => ({ ...event, sessionId: event.sessionId === "s3" ? "s2" : event.sessionId }));
  assert.strictEqual(computeStatus(events, NOW), "Improving");
});

test("a recent error blocks Retired, even before the 3rd correct", () => {
  // The error (13 days ago) comes first, so it is not a relapse, but it is still recent.
  const events = [ev("error", "s0", 13), ev("correct", "s1", 12), ev("correct", "s1", 12), ev("correct", "s2", 11), ev("correct", "s2", 11), ev("correct", "s3", 10)];
  assert.strictEqual(computeStatus(events, NOW), "Improving");
});

test("one recent relapse drops Retired to Improving", () => {
  const events = [...retiredHistory(), ev("error", "s4", 5)];
  assert.strictEqual(computeStatus(events, NOW), "Improving");
});

test("several errors in one session count as one relapse", () => {
  const events = [...retiredHistory(), ev("error", "s4", 5), ev("error", "s4", 5), ev("error", "s4", 5)];
  assert.strictEqual(computeStatus(events, NOW), "Improving");
});

test("two relapses drop to Learning", () => {
  const events = [...retiredHistory(), ev("error", "s4", 6), ev("error", "s5", 3)];
  assert.strictEqual(computeStatus(events, NOW), "Learning");
});

test("one relapse drops Improving to Learning", () => {
  const events = [ev("correct", "s1", 10), ev("correct", "s1", 10), ev("correct", "s2", 5), ev("error", "s3", 2)];
  assert.strictEqual(computeStatus(events, NOW), "Learning");
});

test("an old relapse does not expire on its own", () => {
  const events = [...retiredHistory(), ev("error", "s4", 18)];
  assert.strictEqual(computeStatus(events, NOW), "Improving");
});

test("one new correct use after a relapse is not enough to move back up", () => {
  const events = [...retiredHistory(), ev("error", "s4", 18), ev("correct", "s5", 16)];
  assert.strictEqual(computeStatus(events, NOW), "Improving");
});

test("2 correct uses in a new session after a relapse clear it (earlier corrects still count)", () => {
  // Only 2 new corrects, but the 5 earlier ones still count toward Retired.
  const events = [...retiredHistory(), ev("error", "s4", 18), ev("correct", "s5", 16), ev("correct", "s5", 16)];
  assert.strictEqual(computeStatus(events, NOW), "Retired");
});

test("correct uses in the relapse session itself do not clear the relapse", () => {
  const events = [...retiredHistory(), ev("error", "s4", 18), ev("correct", "s4", 18), ev("correct", "s4", 18)];
  assert.strictEqual(computeStatus(events, NOW), "Improving");
});

test("a new error during recovery restarts the count", () => {
  // One correct in s5, then an error in s6: now 2 open relapses, and the s5 correct no longer helps.
  const events = [...retiredHistory(), ev("error", "s4", 18), ev("correct", "s5", 17), ev("error", "s6", 16), ev("correct", "s7", 15)];
  assert.strictEqual(computeStatus(events, NOW), "Learning");
});

test("two relapses clear together after 2 new correct uses", () => {
  const events = [...retiredHistory(), ev("error", "s4", 18), ev("error", "s5", 17), ev("correct", "s6", 16), ev("correct", "s6", 16)];
  assert.strictEqual(computeStatus(events, NOW), "Retired");
});

test("after recovery, a recent error still blocks Retired", () => {
  const events = [...retiredHistory(), ev("error", "s4", 5), ev("correct", "s5", 2), ev("correct", "s5", 2)];
  assert.strictEqual(computeStatus(events, NOW), "Improving");
});

test("practice corrects alone can reach Improving", () => {
  const events = [ev("correct", "s1", 10, "practice"), ev("correct", "s1", 10, "practice"), ev("correct", "s2", 5, "practice")];
  assert.strictEqual(computeStatus(events, NOW), "Improving");
});

test("avoided never counts as correct", () => {
  const avoidedOnly = [1, 2, 3, 4, 5, 6].map((n) => ev("avoided", "s" + n, n));
  assert.strictEqual(computeStatus(avoidedOnly, NOW), "Learning");

  const mixed = [ev("correct", "s1", 10), ev("correct", "s2", 5), ev("avoided", "s3", 2), ev("avoided", "s4", 1)];
  assert.strictEqual(computeStatus(mixed, NOW), "Learning");
});

test("event order does not matter", () => {
  const events = [...retiredHistory(), ev("error", "s4", 5)].reverse();
  assert.strictEqual(computeStatus(events, NOW), "Improving");
});

test("bad events are rejected", () => {
  assert.throws(() => computeStatus([{ ...ev("correct", "s1", 1), outcome: "maybe" }], NOW), /Unknown outcome/);
  assert.throws(() => computeStatus([{ ...ev("correct", "s1", 1), source: "quiz" }], NOW), /Unknown source/);
  assert.throws(() => computeStatus([{ ...ev("correct", "s1", 1), sessionId: "" }], NOW), /sessionId/);
  assert.throws(() => computeStatus([{ ...ev("correct", "s1", 1), date: "not a date" }], NOW), /bad date/);
  assert.throws(() => computeStatus([{ ...ev("correct", "s1", 1), pattern: "" }], NOW), /pattern/);
});

test("summarize keeps patterns separate and fills each row", () => {
  const events = [
    ev("error", "s1", 10, "free_writing", "discuss_about", "We discuss about it."),
    ev("error", "s2", 5, "free_writing", "discuss_about", "They discussed about money."),
    ev("error", "s3", 2, "free_writing", "discuss_about", "I discuss about films."),
    ev("correct", "s3", 2, "free_writing", "missing_article", "I saw a dog."),
    ev("avoided", "s3", 2, "free_writing", "missing_article", "Dogs are nice."),
  ];
  const rows = summarize(events, NOW);

  assert.strictEqual(rows.length, 2);
  const [discuss, article] = rows;
  assert.strictEqual(discuss.pattern, "discuss_about");
  assert.strictEqual(discuss.errors, 3);
  assert.strictEqual(discuss.opportunities, 3);
  assert.strictEqual(discuss.timesSeen, undefined);
  assert.strictEqual(discuss.status, "Learning");
  assert.strictEqual(discuss.lastSeen, events[2].date);
  assert.deepStrictEqual(discuss.examples, ["I discuss about films.", "They discussed about money."]);

  assert.strictEqual(article.pattern, "missing_article");
  assert.strictEqual(article.errors, 0);
  assert.strictEqual(article.correct, 1);
  assert.strictEqual(article.avoided, 1);
  assert.strictEqual(article.opportunities, 1); // avoided is not an opportunity
  assert.strictEqual(article.examples.length, 2);
});

test("summarize of nothing is an empty list", () => {
  assert.deepStrictEqual(summarize([], NOW), []);
});

// ---- Task writing (source "task", coach build step 6) ----

test("task corrects count toward Improving, but task-only corrects never reach Retired", () => {
  const events = retiredHistory().map((event) => ({ ...event, source: "task" }));
  assert.strictEqual(computeStatus(events, NOW), "Improving");
  // One of them in free writing is enough.
  events[4] = { ...events[4], source: "free_writing" };
  assert.strictEqual(computeStatus(events, NOW), "Retired");
});

test("a task error counts like a free-writing error: relapse and recent error", () => {
  const events = [...retiredHistory(), ev("error", "t1", 1, "task")];
  assert.strictEqual(computeStatus(events, NOW), "Improving");
});

test("the summary counts task writing as real writing", () => {
  const [row] = summarize([ev("error", "t1", 3, "task", "discuss_about", "We discuss about it."), ev("correct", "p1", 1, "practice")], NOW);
  assert.strictEqual(row.errors, 1);
  assert.strictEqual(row.practiceCorrect, 1);
  assert.deepStrictEqual(row.examples, ["We discuss about it."]);
});

// ---- nextStep() and textProgress(): what one text changed ----

test("nextStep: Learning needs 3 right uses (in new texts) for Improving", () => {
  assert.deepStrictEqual(nextStep([ev("error", "e1", 30)], NOW), { status: "Improving", uses: 3, after: null });
});

test("nextStep: Retired has no next step", () => {
  assert.strictEqual(nextStep(retiredHistory(), NOW), null);
});

test("nextStep: Improving needs 2 more right uses for Retired", () => {
  const events = [ev("correct", "s1", 10), ev("correct", "s1", 10), ev("correct", "s2", 8)];
  assert.strictEqual(computeStatus(events, NOW), "Improving");
  assert.deepStrictEqual(nextStep(events, NOW), { status: "Retired", uses: 2, after: null });
});

test("nextStep: a recent mistake means waiting until it is 2 weeks old", () => {
  const events = [
    ev("error", "s0", 5),
    ev("correct", "s1", 4), ev("correct", "s1", 4),
    ev("correct", "s2", 3), ev("correct", "s2", 3),
    ev("correct", "s3", 2),
  ];
  assert.strictEqual(computeStatus(events, NOW), "Improving");
  const step = nextStep(events, NOW);
  assert.strictEqual(step.status, "Retired");
  assert.strictEqual(step.uses, 0);
  assert.strictEqual(new Date(step.after).getTime(), NOW - 5 * DAY_MS + 14 * DAY_MS + 1);
});

test("textProgress: a pattern that moved up comes first, a new one after it", () => {
  const events = [
    ev("error", "e1", 20),
    ev("correct", "s1", 10), ev("correct", "s1", 10),
    ev("correct", "t", 0),
    ev("error", "t", 0, "free_writing", "article_error", "a"),
  ];
  const { moves, before } = textProgress(events, "t", NOW);
  assert.deepStrictEqual(moves, [
    { pattern: "discuss_about", before: "Learning", after: "Improving", errors: 0, corrects: 1, next: { status: "Retired", uses: 2, after: null } },
    { pattern: "article_error", before: null, after: "Learning", errors: 1, corrects: 0, next: { status: "Improving", uses: 3, after: null } },
  ]);
  assert.deepStrictEqual(before, { article_error: 0 });
});

test("textProgress: 'before' counts earlier mistakes in real writing only", () => {
  const events = [
    ev("error", "e1", 9),
    ev("error", "t1", 5, "task"),
    ev("error", "p1", 3, "practice"),
    ev("error", "now", 0),
  ];
  const { moves, before } = textProgress(events, "now", NOW);
  assert.deepStrictEqual(before, { discuss_about: 2 });
  assert.strictEqual(moves[0].before, "Learning");
  assert.strictEqual(moves[0].after, "Learning");
});

test("textProgress: a mistake after right uses shows a move down", () => {
  const events = [...retiredHistory(), ev("error", "now", 0)];
  const { moves } = textProgress(events, "now", NOW);
  assert.strictEqual(moves[0].before, "Retired");
  assert.strictEqual(moves[0].after, "Improving");
});
