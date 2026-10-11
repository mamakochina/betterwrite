// Creates warm-ups and saves their results. Connects the pieces:
// warmup.js (what is due), warmup-ai.js (exercises and judging) and the database.
const crypto = require("node:crypto");
const db = require("./db");
const { getEvents } = require("./ledger-store");
const { pickWarmupItems, nextDueDate } = require("./warmup");
const { AnalysisError } = require("./analyze");
const { MAX_ANSWER_CHARS } = require("./warmup-ai");

// What the browser may see: never the old sentence, only the new exercise.
const forBrowser = (items) => items.map((item) => ({ pattern: item.pattern, sentence: item.sentence }));

// Today's warm-up. If one was made earlier and not answered yet, it is reused (no new AI call).
// Returns { id, items, nextDue }. items is empty when nothing is due.
async function getWarmup(userId, ai, now = new Date()) {
  const pending = db
    .prepare("SELECT id, items FROM warmups WHERE user_id = ? AND submitted_at IS NULL ORDER BY created_at DESC LIMIT 1")
    .get(userId);
  if (pending) return { id: pending.id, items: forBrowser(JSON.parse(pending.items)), nextDue: null };

  const events = getEvents(userId);
  const picked = pickWarmupItems(events, now);
  if (picked.length === 0) return { id: null, items: [], nextDue: nextDueDate(events, now) };

  const exercises = await ai.makeExercises(picked, userId);
  const id = crypto.randomUUID();
  db.prepare("INSERT INTO warmups (id, user_id, created_at, items) VALUES (?, ?, ?, ?)").run(
    id,
    userId,
    new Date(now).toISOString(),
    JSON.stringify(exercises)
  );
  return { id, items: forBrowser(exercises), nextDue: null };
}

// Judges my answers and saves one "practice" event per answer. The whole warm-up is one session.
// Returns { results: [{ pattern, correct, note }], nextDue }.
async function submitWarmup(userId, id, answers, ai, now = new Date()) {
  const row = db.prepare("SELECT items, submitted_at FROM warmups WHERE id = ? AND user_id = ?").get(String(id), userId);
  if (!row) throw new AnalysisError("That warm-up was not found.", 404);
  if (row.submitted_at) throw new AnalysisError("That warm-up was already answered.", 409);
  const items = JSON.parse(row.items);

  if (!Array.isArray(answers) || answers.length !== items.length) {
    throw new AnalysisError("Send one answer for each sentence.", 400);
  }
  const cleaned = answers.map((a) => (typeof a === "string" ? a.trim() : ""));
  if (cleaned.some((a) => a === "")) throw new AnalysisError("Please fix every sentence before submitting.", 400);
  if (cleaned.some((a) => a.length > MAX_ANSWER_CHARS)) throw new AnalysisError("An answer is too long.", 400);

  const judged = await ai.judgeAnswers(items, cleaned, userId);

  const date = new Date(now).toISOString();
  const insert = db.prepare(
    "INSERT INTO events (user_id, pattern, sentence, outcome, session_id, source, date) VALUES (?, ?, ?, ?, ?, ?, ?)"
  );
  db.exec("BEGIN");
  try {
    // Claim the warm-up first: a second submit at the same time changes 0 rows and stops here.
    const claimed = db.prepare("UPDATE warmups SET submitted_at = ? WHERE id = ? AND submitted_at IS NULL").run(date, String(id));
    if (claimed.changes !== 1) throw new AnalysisError("That warm-up was already answered.", 409);
    items.forEach((item, i) => {
      insert.run(userId, item.pattern, cleaned[i], judged[i].correct ? "correct" : "error", "warmup-" + id, "practice", date);
    });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  return {
    results: items.map((item, i) => ({ pattern: item.pattern, correct: judged[i].correct, note: judged[i].note })),
    nextDue: nextDueDate(getEvents(userId), now),
  };
}

module.exports = { getWarmup, submitWarmup };
