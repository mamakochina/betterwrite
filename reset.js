// "Start fresh": deletes all of one user's learning data, so the app is like a first launch.
// Kept on purpose: the AI cost log (ai_calls). It is a record of money really spent, and the
// daily check limit and the monthly budget count it, so a reset must not hide costs or give
// extra checks. The problem log (usage_log) is kept on purpose too: it records errors, AI
// slips and my reports, so the coach can still be improved after a reset. The migrations table
// is kept as well: it holds no user data, only which one-time data fixes are done.
const db = require("./db");

// The tables a reset empties for this user. phrase_uses comes before word_bank,
// because each phrase use points to a row in word_bank.
const TABLES = [
  "events", // the ledger
  "warmups",
  "daily_warmups", // the daily warm-up on Today and its answers
  "daily_todos", // the daily to-do on Today
  "analyses", // Free write bands (progress page)
  "task_attempts",
  "task_reveals",
  "task_practice",
  "word_answers", // the Learn words games
  "phrase_uses",
  "skill_uses", // ladder skills shown in Free write
  "word_bank",
  "own_topic_words",
  "more_topic_words", // "More words" sets for a topic
  "topic_ideas",
  "plan_checks", // my last "Check my plan" on Free write
  "reasoning_events", // thinking faults found by the task check
  "think_checks", // my planning notes on Today and their checks
  "practice_answers", // my answers in the Practice page's sets; before practice_sets, each answer points to a set
  "practice_sets", // the practice sets made for me
  "placement", // no placement = it is offered again after setup
  "level_checks", // C1 level check bands (progress page)
  "profile", // no profile = the setup screen shows again
];

// Deletes everything in TABLES for this user, all or nothing (one transaction).
// Returns how many rows were deleted from each table.
function resetUserData(userId) {
  const deleted = {};
  db.exec("BEGIN");
  try {
    for (const table of TABLES) {
      deleted[table] = Number(db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(userId).changes);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return deleted;
}

module.exports = { resetUserData, TABLES };
