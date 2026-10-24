// Saves and loads task attempts (the task_attempts table in db.js).
// The rules that use them live in ladder.js; this file only reads and writes rows.
const db = require("./db");
const { checkAttempt } = require("./ladder");

// Saves one try. attempt = { taskId, skillId, topic, text, passed, result?, date? }.
// result is the task check's answer (any JSON value), or left out. Returns the new row's id.
function saveAttempt(userId, attempt) {
  const date = attempt.date || new Date().toISOString();
  checkAttempt({ ...attempt, date });
  if (typeof attempt.text !== "string" || attempt.text.trim() === "") throw new Error("Attempt has no text.");
  const info = db.prepare(
    "INSERT INTO task_attempts (user_id, task_id, skill_id, topic, text, passed, result, date) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  ).run(
    userId,
    attempt.taskId,
    attempt.skillId,
    attempt.topic,
    attempt.text,
    attempt.passed ? 1 : 0,
    attempt.result === undefined ? null : JSON.stringify(attempt.result),
    date
  );
  return Number(info.lastInsertRowid);
}

// Adds parts to the saved result of one try, in place: the records for the ledger, the C1 version,
// or what to do about one point arrive after the fast check. change(result) edits the result object
// (read fresh from the database, so two parts that arrive close together never undo each other).
// Returns the new result, or null when the try is not mine or has no result.
function updateAttemptResult(userId, id, change) {
  const row = db.prepare("SELECT result FROM task_attempts WHERE id = ? AND user_id = ?").get(id, userId);
  if (!row || row.result === null) return null;
  const result = JSON.parse(row.result);
  change(result);
  db.prepare("UPDATE task_attempts SET result = ? WHERE id = ? AND user_id = ?").run(JSON.stringify(result), id, userId);
  return result;
}

// All my attempts, oldest first, in the shape ladder.js expects (plus id = the row, text, result,
// revealed: true when I asked to see the C1 version of that task, and practice: true when
// the task is a passed skill I picked from the ladder to practise again).
function getAttempts(userId) {
  return db
    .prepare(
      `SELECT a.id, a.task_id, a.skill_id, a.topic, a.text, a.passed, a.result, a.date, r.task_id AS revealed, p.task_id AS practice
       FROM task_attempts a
       LEFT JOIN task_reveals r ON r.user_id = a.user_id AND r.task_id = a.task_id
       LEFT JOIN task_practice p ON p.user_id = a.user_id AND p.task_id = a.task_id
       WHERE a.user_id = ? ORDER BY a.date, a.id`
    )
    .all(userId)
    .map((row) => ({
      id: row.id,
      taskId: row.task_id,
      skillId: row.skill_id,
      topic: row.topic,
      text: row.text,
      passed: row.passed === 1,
      result: row.result === null ? null : JSON.parse(row.result),
      date: row.date,
      revealed: row.revealed !== null,
      practice: row.practice !== null,
    }));
}

// Sets whether one try passed. Only the second check ("I think this is right", today-routes.js) uses it: the
// kinder of two checks on the same text decides, so a try saved as not passed can become a pass.
function setAttemptPassed(userId, id, passed) {
  db.prepare("UPDATE task_attempts SET passed = ? WHERE id = ? AND user_id = ?").run(passed ? 1 : 0, id, userId);
}

// Saves that I asked to see the C1 version of a task (once per task; a second time does nothing).
function saveReveal(userId, taskId, date = new Date().toISOString()) {
  if (typeof taskId !== "string" || taskId === "") throw new Error("Reveal has no taskId.");
  db.prepare("INSERT OR IGNORE INTO task_reveals (user_id, task_id, date) VALUES (?, ?, ?)").run(userId, taskId, date);
}

// Saves that a task is practice: a passed skill I picked from the ladder (once per task).
function savePractice(userId, taskId, date = new Date().toISOString()) {
  if (typeof taskId !== "string" || taskId === "") throw new Error("Practice has no taskId.");
  db.prepare("INSERT OR IGNORE INTO task_practice (user_id, task_id, date) VALUES (?, ?, ?)").run(userId, taskId, date);
}

module.exports = { saveAttempt, updateAttemptResult, setAttemptPassed, getAttempts, saveReveal, savePractice };
