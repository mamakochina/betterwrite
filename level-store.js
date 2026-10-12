// Saves and loads the placement check and the C1 level checks (the placement and level_checks
// tables in db.js). The rules that use them live in placement.js and level-check.js.
const db = require("./db");

// My placement row: { status, topic, text, result, date }, or null before I took or skipped it.
function getPlacement(userId) {
  const row = db.prepare("SELECT status, topic, text, result, date FROM placement WHERE user_id = ?").get(userId);
  if (!row) return null;
  return { status: row.status, topic: row.topic, text: row.text, result: row.result === null ? null : JSON.parse(row.result), date: row.date };
}

// Saves the placement (once: a second time throws, so it can never be taken twice).
// placement = { status: "done" | "skipped", topic?, text?, result?, date? }.
function savePlacement(userId, placement) {
  if (placement.status !== "done" && placement.status !== "skipped") throw new Error("Placement status must be done or skipped.");
  db.prepare("INSERT INTO placement (user_id, status, topic, text, result, date) VALUES (?, ?, ?, ?, ?, ?)").run(
    userId,
    placement.status,
    placement.topic || null,
    placement.text || null,
    placement.result === undefined ? null : JSON.stringify(placement.result),
    placement.date || new Date().toISOString()
  );
}

// Saves one level check. check = { question, text, result, date? }; the band comes from the result.
function saveLevelCheck(userId, check) {
  db.prepare("INSERT INTO level_checks (user_id, question, text, result, band, date) VALUES (?, ?, ?, ?, ?, ?)").run(
    userId,
    check.question,
    check.text,
    JSON.stringify(check.result),
    check.result.band,
    check.date || new Date().toISOString()
  );
}

// All my level checks, oldest first: [{ question, text, result, band, date }].
function getLevelChecks(userId) {
  return db
    .prepare("SELECT question, text, result, band, date FROM level_checks WHERE user_id = ? ORDER BY date, id")
    .all(userId)
    .map((row) => ({ question: row.question, text: row.text, result: JSON.parse(row.result), band: row.band, date: row.date }));
}

module.exports = { getPlacement, savePlacement, saveLevelCheck, getLevelChecks };
