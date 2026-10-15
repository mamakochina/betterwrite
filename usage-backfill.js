// A one-time data step (15 Oct 2026). The problem log (usage-log.js) did not exist yet when
// the tries in task_attempts were made. This turns each of them into a "check" row, so the first
// report already has data. A row in the "migrations" table remembers that it is done, so it can
// never run twice (same pattern as price-factor-fix.js; db.js runs it when the database opens).
//
// It writes its rows itself, not through usage-log.js: db.js loads this file, and usage-log.js
// loads db.js. The rows have the same shape as the live ones (check-summary.js), with no time
// (the AI time was not kept) and "backfilled: true".
const { summariseTaskCheck } = require("./check-summary");

const NAME = "usage_log_backfill_checks";

// Returns true when it added the rows now, false when it had already been done.
function backfillChecks(db) {
  if (db.prepare("SELECT 1 FROM migrations WHERE name = ?").get(NAME)) return false;

  const attempts = db.prepare("SELECT * FROM task_attempts ORDER BY date, id").all();
  const practice = new Set(db.prepare("SELECT user_id, task_id FROM task_practice").all().map((p) => p.user_id + "|" + p.task_id));
  const insert = db.prepare(
    "INSERT INTO usage_log (user_id, created_at, kind, name, skill_id, task_id, details) VALUES (?, ?, 'check', 'task', ?, ?, ?)"
  );

  const triesSoFar = new Map(); // "user|task" -> tries counted so far
  const passedSkills = new Set(); // "user|skill" -> passed in an earlier task (so a new task is a review)

  db.exec("BEGIN");
  try {
    for (const row of attempts) {
      const taskKey = row.user_id + "|" + row.task_id;
      const skillKey = row.user_id + "|" + row.skill_id;
      const result = row.result === null ? null : JSON.parse(row.result);

      // A placement pass has no check to summarise (the placement check is its own row), and a
      // try saved without its answer cannot be summarised. Both still count for "review".
      if (result && !result.placement) {
        const tryNumber = (triesSoFar.get(taskKey) || 0) + 1;
        triesSoFar.set(taskKey, tryNumber);
        const kind = practice.has(taskKey) ? "practice" : passedSkills.has(skillKey) ? "review" : "learn";
        const details = { ...summariseTaskCheck({ result, text: row.text, passed: row.passed === 1, tryNumber, kind }), backfilled: true };
        insert.run(row.user_id, row.date, row.skill_id, row.task_id, JSON.stringify(details));
      }
      if (row.passed === 1) passedSkills.add(skillKey);
    }
    db.prepare("INSERT INTO migrations (name) VALUES (?)").run(NAME);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return true;
}

module.exports = { backfillChecks, NAME };
