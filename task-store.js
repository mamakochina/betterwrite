// Saves and loads task attempts (the task_attempts table in db.js).
// The rules that use them live in ladder.js; this file only reads and writes rows.
const db = require("./db");
const { checkAttempt } = require("./ladder");

// Saves one try. attempt = { taskId, skillId, topic, text, passed, result?, date? }.
// result is the task check's answer (any JSON value), or left out.
function saveAttempt(userId, attempt) {
  const date = attempt.date || new Date().toISOString();
  checkAttempt({ ...attempt, date });
  if (typeof attempt.text !== "string" || attempt.text.trim() === "") throw new Error("Attempt has no text.");
  db.prepare(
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
}

// All my attempts, oldest first, in the shape ladder.js expects (plus text and result).
function getAttempts(userId) {
  return db
    .prepare("SELECT task_id, skill_id, topic, text, passed, result, date FROM task_attempts WHERE user_id = ? ORDER BY date, id")
    .all(userId)
    .map((row) => ({
      taskId: row.task_id,
      skillId: row.skill_id,
      topic: row.topic,
      text: row.text,
      passed: row.passed === 1,
      result: row.result === null ? null : JSON.parse(row.result),
      date: row.date,
    }));
}

module.exports = { saveAttempt, getAttempts };
