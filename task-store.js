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

// All my attempts, oldest first, in the shape ladder.js expects (plus text, result,
// revealed: true when I asked to see the C1 version of that task, and practice: true when
// the task is a passed skill I picked from the ladder to practise again).
function getAttempts(userId) {
  return db
    .prepare(
      `SELECT a.task_id, a.skill_id, a.topic, a.text, a.passed, a.result, a.date, r.task_id AS revealed, p.task_id AS practice
       FROM task_attempts a
       LEFT JOIN task_reveals r ON r.user_id = a.user_id AND r.task_id = a.task_id
       LEFT JOIN task_practice p ON p.user_id = a.user_id AND p.task_id = a.task_id
       WHERE a.user_id = ? ORDER BY a.date, a.id`
    )
    .all(userId)
    .map((row) => ({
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

module.exports = { saveAttempt, getAttempts, saveReveal, savePractice };
