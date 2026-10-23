// Saves and loads practice sets and my answers (the practice_sets and practice_answers tables in db.js).
// The rules live in move-practice.js: the run is rebuilt from the answers saved here, so this file only
// reads and writes rows. Every row has a user_id, and a set that is not mine is never returned.
const db = require("./db");

// Saves a new set. set = the items { see, spot, finish, fix, write }; source = "tailored" or "fixed";
// taskId / pointKey = the coach point it came from, or null when it started on the Practice page.
// Returns the new set's id.
function createSet(userId, { move, skillId, itemId, taskId = null, pointKey = null, source, set, date = new Date().toISOString() }) {
  const info = db
    .prepare("INSERT INTO practice_sets (user_id, move, skill_id, item_id, task_id, point_key, source, items, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'started', ?)")
    .run(userId, move, skillId, itemId, taskId, pointKey, source, JSON.stringify(set), date);
  return Number(info.lastInsertRowid);
}

const toSet = (row) => ({
  id: row.id,
  move: row.move,
  skillId: row.skill_id,
  itemId: row.item_id,
  taskId: row.task_id,
  pointKey: row.point_key,
  source: row.source,
  status: row.status,
  createdAt: row.created_at,
  finishedAt: row.finished_at,
});

// One of my sets, with its items, or null.
function getSet(userId, id) {
  const row = db.prepare("SELECT * FROM practice_sets WHERE id = ? AND user_id = ?").get(Number(id), userId);
  return row ? { ...toSet(row), set: JSON.parse(row.items) } : null;
}

// All my sets, newest first, without their items.
function listSets(userId) {
  return db.prepare("SELECT * FROM practice_sets WHERE user_id = ? ORDER BY created_at DESC, id DESC").all(userId).map(toSet);
}

// Saves one answer. answer = { step, itemIndex, easier, answer, verdict, line, question }: verdict is
// "right" or "wrong" (a not-yet writing answer is "wrong"), question = what the judge asked after it ("" for
// a choice or a right answer).
function saveAnswer(userId, setId, { step, itemIndex, easier, answer, verdict, line, question = "", date = new Date().toISOString() }) {
  db.prepare("INSERT INTO practice_answers (user_id, set_id, step, item_index, easier, answer, verdict, line, question, date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    userId, Number(setId), step, itemIndex, easier ? 1 : 0, String(answer), verdict, String(line), String(question), date
  );
}

const toAnswer = (row) => ({ step: row.step, itemIndex: row.item_index, easier: row.easier === 1, answer: row.answer, verdict: row.verdict, line: row.line, question: row.question, correct: row.verdict === "right", date: row.date });

// My answers in one set, in the order I gave them.
function getAnswers(userId, setId) {
  return db.prepare("SELECT * FROM practice_answers WHERE set_id = ? AND user_id = ? ORDER BY id").all(Number(setId), userId).map(toAnswer);
}

// All my answers, grouped by set id: { [setId]: [answer, ...] }.
function getAnswersBySet(userId) {
  const by = {};
  for (const row of db.prepare("SELECT * FROM practice_answers WHERE user_id = ? ORDER BY id").all(userId)) (by[row.set_id] = by[row.set_id] || []).push(toAnswer(row));
  return by;
}

// Where a set stands: "started", "ended" or "ready" (finished_at is the day a run ended).
function saveStatus(userId, setId, status, date = new Date().toISOString()) {
  const finished = status === "started" ? null : date;
  db.prepare("UPDATE practice_sets SET status = ?, finished_at = ? WHERE id = ? AND user_id = ?").run(status, finished, Number(setId), userId);
}

// My newest set for one point of one task (a coach point, or an item of the "What to fix" list: both are
// "c-<item id>"), or null (so a point starts a practice once).
function setForPoint(userId, taskId, pointKey) {
  const row = db.prepare("SELECT * FROM practice_sets WHERE user_id = ? AND task_id = ? AND point_key = ? ORDER BY id DESC").get(userId, taskId, pointKey);
  return row ? toSet(row) : null;
}

// All my sets that came from a point of one task, oldest first, without their items (the "What to fix" list
// shows Carry on / the line after a Ready practice from these).
function setsForTask(userId, taskId) {
  return db.prepare("SELECT * FROM practice_sets WHERE user_id = ? AND task_id = ? ORDER BY id").all(userId, taskId).map(toSet);
}

module.exports = { createSet, getSet, listSets, saveAnswer, getAnswers, getAnswersBySet, saveStatus, setForPoint, setsForTask };
