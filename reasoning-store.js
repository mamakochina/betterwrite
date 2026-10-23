// Saves and loads thinking faults (the reasoning_events table in db.js). The counting rules are in
// reasoning-ledger.js; this file only reads and writes rows.
const db = require("./db");
const { pickTaskFaults, pickFreeWriteThinking } = require("./reasoning-ledger");

// Called after each task try. Saves the faults of the check (source "task"), once per task.
// Returns how many rows were saved.
function saveTaskFaults(userId, taskId, skill, result, date = new Date().toISOString()) {
  const earlier = db
    .prepare("SELECT item_id AS itemId, fault FROM reasoning_events WHERE user_id = ? AND task_id = ? AND source = 'task'")
    .all(userId, taskId);
  const faults = pickTaskFaults(result, skill, earlier);
  const insert = db.prepare(
    "INSERT INTO reasoning_events (user_id, source, skill_id, item_id, move, fault, quote, task_id, date) VALUES (?, 'task', ?, ?, ?, ?, ?, ?, ?)"
  );
  for (const f of faults) insert.run(userId, skill.id, f.itemId, f.move, f.fault, f.quote, taskId, date);
  return faults.length;
}

// Called after each fresh Free write check. Saves the thinking tags of its idea notes and its target feedback
// (source "free_write"; the check's session id plays the part of the task id, so a text counts like a task in
// "Your focus"). Evidence only: it never touches progress or the ledger's mistakes. The same move, fault and
// exact words already saved by an earlier Free write check are not saved again (pickFreeWriteThinking).
// Returns how many rows were saved.
function saveFreeWriteThinking(userId, sessionId, analysis, date = new Date().toISOString()) {
  const known = db.prepare("SELECT 1 FROM reasoning_events WHERE user_id = ? AND source = 'free_write' AND move = ? AND fault = ? AND quote = ? LIMIT 1");
  const picked = pickFreeWriteThinking(analysis, (move, fault, quote) => !!known.get(userId, move, fault, quote));
  const insert = db.prepare(
    "INSERT INTO reasoning_events (user_id, source, skill_id, item_id, move, fault, quote, task_id, date) VALUES (?, 'free_write', 'free_write', ?, ?, ?, ?, ?, ?)"
  );
  for (const p of picked) insert.run(userId, p.itemId, p.move, p.fault, p.quote, sessionId, date);
  return picked.length;
}

// All my events, oldest first, as { skillId, itemId, move, fault, quote, taskId, source, date }.
function getReasoningEvents(userId) {
  return db
    .prepare("SELECT skill_id, item_id, move, fault, quote, task_id, source, date FROM reasoning_events WHERE user_id = ? ORDER BY date, id")
    .all(userId)
    .map((r) => ({ skillId: r.skill_id, itemId: r.item_id, move: r.move, fault: r.fault, quote: r.quote, taskId: r.task_id, source: r.source, date: r.date }));
}

module.exports = { saveTaskFaults, saveFreeWriteThinking, getReasoningEvents };
