// Tests for saving and loading task attempts (task-store.js).
// Uses a temporary in-memory database, so your real data is never touched.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { saveAttempt, updateAttemptResult, getAttempts, saveReveal, savePractice } = require("../task-store");

const base = { taskId: "task-1", skillId: "c1-hedging", topic: "online shopping", text: "It could be argued that ...", passed: false };

function clear() {
  db.exec("DELETE FROM task_attempts");
}

test("an attempt is saved with user_id and comes back in the shape ladder.js uses", () => {
  clear();
  const id = saveAttempt(1, { ...base, date: "2026-10-11T10:00:00.000Z", result: { items: [] } });
  const rows = db.prepare("SELECT * FROM task_attempts").all();
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].user_id, 1);
  assert.strictEqual(id, rows[0].id);
  assert.deepStrictEqual(getAttempts(1), [{ id, ...base, result: { items: [] }, date: "2026-10-11T10:00:00.000Z", revealed: false, practice: false }]);
});

test("parts of a check that arrive later are added to the saved result of that try only, and only for its user", () => {
  clear();
  const id = saveAttempt(1, { ...base, result: { verdicts: [] } });
  const other = saveAttempt(1, { ...base, result: { verdicts: [] } });
  const updated = updateAttemptResult(1, id, (result) => {
    result.mistakes = [{ pattern: "spelling" }];
  });
  assert.deepStrictEqual(updated, { verdicts: [], mistakes: [{ pattern: "spelling" }] });
  updateAttemptResult(1, id, (result) => {
    result.c1_version = { text: "C1.", changes: [] };
  });
  const [first, second] = getAttempts(1);
  assert.deepStrictEqual(first.result, { verdicts: [], mistakes: [{ pattern: "spelling" }], c1_version: { text: "C1.", changes: [] } });
  assert.deepStrictEqual(second.result, { verdicts: [] });
  assert.strictEqual(other, second.id);
  // Another user's id, or a try without a result: nothing changes.
  assert.strictEqual(updateAttemptResult(2, id, () => {}), null);
  const empty = saveAttempt(1, { ...base });
  assert.strictEqual(updateAttemptResult(1, empty, () => {}), null);
});

test("a reveal marks every try of that task, once, and only for that user", () => {
  clear();
  db.exec("DELETE FROM task_reveals");
  db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (2)");
  saveAttempt(1, { ...base, taskId: "seen" });
  saveAttempt(1, { ...base, taskId: "seen" });
  saveAttempt(1, { ...base, taskId: "other" });
  saveAttempt(2, { ...base, taskId: "seen" });
  saveReveal(1, "seen");
  saveReveal(1, "seen"); // a second time does nothing
  assert.deepStrictEqual(getAttempts(1).map((a) => [a.taskId, a.revealed]), [["seen", true], ["seen", true], ["other", false]]);
  assert.deepStrictEqual(getAttempts(2).map((a) => a.revealed), [false]);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM task_reveals").get().n, 1);
  assert.throws(() => saveReveal(1, ""));
});

test("passed comes back as true or false, and no result as null", () => {
  clear();
  saveAttempt(1, { ...base, passed: true });
  const [attempt] = getAttempts(1);
  assert.strictEqual(attempt.passed, true);
  assert.strictEqual(attempt.result, null);
  assert.ok(!Number.isNaN(new Date(attempt.date).getTime())); // a date is added when none is given
});

test("attempts come back oldest first and only for that user", () => {
  clear();
  db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (2)");
  saveAttempt(1, { ...base, taskId: "late", date: "2026-10-11T10:00:00.000Z" });
  saveAttempt(1, { ...base, taskId: "early", date: "2026-10-10T10:00:00.000Z" });
  saveAttempt(2, { ...base, taskId: "someone else", date: "2026-10-09T10:00:00.000Z" });
  assert.deepStrictEqual(getAttempts(1).map((a) => a.taskId), ["early", "late"]);
});

test("a broken attempt is refused and nothing is saved", () => {
  clear();
  assert.throws(() => saveAttempt(1, { ...base, skillId: "" }));
  assert.throws(() => saveAttempt(1, { ...base, passed: 1 }));
  assert.throws(() => saveAttempt(1, { ...base, text: "   " }));
  assert.strictEqual(getAttempts(1).length, 0);
});

test("a practice task marks every try of that task, once, and only for that user", () => {
  clear();
  db.exec("DELETE FROM task_practice");
  db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (2)");
  saveAttempt(1, { ...base, taskId: "picked" });
  saveAttempt(1, { ...base, taskId: "picked" });
  saveAttempt(1, { ...base, taskId: "today" });
  saveAttempt(2, { ...base, taskId: "picked" });
  savePractice(1, "picked");
  savePractice(1, "picked"); // a second time does nothing
  assert.deepStrictEqual(getAttempts(1).map((a) => [a.taskId, a.practice]), [["picked", true], ["picked", true], ["today", false]]);
  assert.deepStrictEqual(getAttempts(2).map((a) => a.practice), [false]);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM task_practice").get().n, 1);
  assert.throws(() => savePractice(1, ""));
});
