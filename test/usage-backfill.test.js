// Tests for the one-time backfill (usage-backfill.js): the tries made before the problem log
// existed become "check" rows. In-memory database, no AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { backfillChecks, NAME } = require("../usage-backfill");
const { listUsage } = require("../usage-log");

const SINCE = "2000-01-01T00:00:00.000Z";

const met = (id) => ({ id, verdict: "met", evidence: "x", reason: "r" });
const notYet = (id) => ({ id, verdict: "not_yet", evidence: "x", reason: "r" });
function result(verdicts, extra = {}) {
  return { verdicts, on_topic: { verdict: "met", reason: "r" }, other_issues: [], mistakes: [], small_things: [], ...extra };
}

const insertAttempt = db.prepare(
  "INSERT INTO task_attempts (user_id, task_id, skill_id, topic, text, passed, result, date) VALUES (?, ?, ?, 't', ?, ?, ?, ?)"
);
function attempt(userId, taskId, skillId, text, passed, res, date) {
  insertAttempt.run(userId, taskId, skillId, text, passed ? 1 : 0, res === null ? null : JSON.stringify(res), date);
}

function clean() {
  db.exec("DELETE FROM usage_log");
  db.exec("DELETE FROM task_attempts");
  db.exec("DELETE FROM task_practice");
  db.exec("DELETE FROM migrations WHERE name = '" + NAME + "'");
}

test("the migration is already done on a fresh database, so the app never runs it twice", () => {
  assert.ok(db.prepare("SELECT 1 FROM migrations WHERE name = ?").get(NAME));
});

test("every saved try becomes a check row: tries counted per task, kind, dates, no time", () => {
  clean();
  // Task a: skill s1, not yet then pass. Task b: skill s1 again later (a review). Task c: a practice task.
  attempt(1, "a", "s1", "First try text here.", false, result([met("claim"), notYet("hedged")], { mistakes: [{ pattern: "articles", sentence: "I saw cat.", words: "cat", fix: "a cat" }] }), "2026-10-01T09:00:00.000Z");
  attempt(1, "a", "s1", "Second try text here.", true, result([met("claim"), met("hedged")]), "2026-10-01T09:05:00.000Z");
  attempt(1, "b", "s1", "A review text.", true, result([met("claim"), met("hedged")]), "2026-10-03T09:00:00.000Z");
  attempt(1, "c", "s1", "A practice text.", false, result([notYet("claim")]), "2026-10-04T09:00:00.000Z");
  db.prepare("INSERT INTO task_practice (user_id, task_id, date) VALUES (1, 'c', '2026-10-04')").run();

  assert.strictEqual(backfillChecks(db), true);

  const rows = listUsage(1, SINCE);
  assert.strictEqual(rows.length, 4);
  assert.deepStrictEqual(rows.map((r) => [r.kind, r.name, r.taskId, r.skillId]), [
    ["check", "task", "a", "s1"],
    ["check", "task", "a", "s1"],
    ["check", "task", "b", "s1"],
    ["check", "task", "c", "s1"],
  ]);
  assert.deepStrictEqual(rows.map((r) => r.createdAt), [
    "2026-10-01T09:00:00.000Z",
    "2026-10-01T09:05:00.000Z",
    "2026-10-03T09:00:00.000Z",
    "2026-10-04T09:00:00.000Z",
  ]);
  assert.deepStrictEqual(rows.map((r) => r.details.try), [1, 2, 1, 1]);
  assert.deepStrictEqual(rows.map((r) => r.details.kind), ["learn", "learn", "review", "practice"]);
  assert.deepStrictEqual(rows.map((r) => r.details.passed), [false, true, true, false]);
  assert.deepStrictEqual(rows[0].details.notYet, ["hedged"]);
  assert.deepStrictEqual(rows[0].details.mistakes, [{ pattern: "articles", sentence: "I saw cat." }]);
  assert.strictEqual(rows[0].details.words, 4);
  assert.strictEqual(rows[0].details.backfilled, true);
  assert.strictEqual("ms" in rows[0].details, false);
});

test("placement passes and tries without a result are skipped; a placement pass makes the skill a review later", () => {
  clean();
  attempt(1, "placement-x", "s1", "Placement text.", true, { placement: true, evidence: "e", reason: "r" }, "2026-10-01T09:00:00.000Z");
  attempt(1, "old", "s2", "No saved result.", false, null, "2026-10-01T09:01:00.000Z");
  attempt(1, "t1", "s1", "A later try.", true, result([met("claim")]), "2026-10-02T09:00:00.000Z");
  backfillChecks(db);
  const rows = listUsage(1, SINCE);
  assert.deepStrictEqual(rows.map((r) => r.taskId), ["t1"]);
  assert.strictEqual(rows[0].details.kind, "review");
});

test("each user's tries are counted on their own", () => {
  clean();
  db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (2)");
  attempt(1, "same", "s1", "One.", false, result([notYet("claim")]), "2026-10-01T09:00:00.000Z");
  attempt(2, "same", "s1", "Two.", false, result([notYet("claim")]), "2026-10-01T09:01:00.000Z");
  backfillChecks(db);
  assert.deepStrictEqual(listUsage(1, SINCE).map((r) => r.details.try), [1]);
  assert.deepStrictEqual(listUsage(2, SINCE).map((r) => r.details.try), [1]);
});

test("a second run does nothing", () => {
  clean();
  attempt(1, "a", "s1", "Some text.", false, result([notYet("claim")]), "2026-10-01T09:00:00.000Z");
  assert.strictEqual(backfillChecks(db), true);
  assert.strictEqual(backfillChecks(db), false);
  assert.strictEqual(listUsage(1, SINCE).length, 1);
});
