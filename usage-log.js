// The problem log: one table (usage_log) that records what goes wrong or where I get stuck,
// so the prompts and the curriculum can be improved later. Nothing here changes what the app does.
//
// Every part of the server calls logUsage() with one line. Logging must NEVER break a check,
// so logUsage() catches every problem and only prints it to the server window.
//
// kind says what sort of row it is:
//   check   one summary of a check (Today, Free write, placement, level check)
//   action  something I did (asked for a hint, saw the C1 version, swapped the topic ...)
//   quality an AI slip that code caught or fixed quietly
//   error   a server or browser error
//   report  my "Helpful" / "Not helpful" vote on a piece of feedback (report-routes.js)
// A reset ("Start fresh") keeps this table on purpose (see reset.js).
const db = require("./db");

// When this is false, only "report" rows are saved (I send those on purpose).
// This is the switch for the paid version's opt-out.
const USAGE_LOG_ON = true;
const MAX_TEXT = 2000; // every text in a row is cut to this many characters
const MAX_DETAILS = 8 * 1024; // the details of a whole row, as JSON text, are cut to this size
const MAX_REPORTS_PER_DAY = 100; // "Helpful" / "Not helpful" votes per user per day
const MAX_BROWSER_ERRORS_PER_DAY = 200; // so a broken page cannot flood the table
const KINDS = ["check", "action", "quality", "error", "report"];
const MAX_DEPTH = 6; // how deep inside lists and objects texts are cut

let logOn = USAGE_LOG_ON;

// For tests: turns the log on or off.
function setUsageLogOn(value) {
  logOn = value === true;
}

// Copies a value, cutting every text to MAX_TEXT characters.
function cutTexts(value, depth = 0) {
  if (typeof value === "string") return value.length > MAX_TEXT ? value.slice(0, MAX_TEXT) + "…" : value;
  if (typeof value === "bigint") return Number(value);
  if (value === null || typeof value !== "object") return value;
  if (depth >= MAX_DEPTH) return "[too deep]";
  if (Array.isArray(value)) return value.map((item) => cutTexts(item, depth + 1));
  const copy = {};
  for (const [key, item] of Object.entries(value)) copy[key] = cutTexts(item, depth + 1);
  return copy;
}

// The details as JSON text, never longer than about MAX_DETAILS. A too long row is kept as
// { cut: true, text: <the start of it> }, which is still valid JSON.
function detailsText(details) {
  const json = JSON.stringify(cutTexts(details));
  if (json.length <= MAX_DETAILS) return json;
  return JSON.stringify({ cut: true, text: json.slice(0, MAX_DETAILS - 100) });
}

// Saves one row. Never throws.
//   logUsage(userId, "quality", "tidied", { skillId, taskId, ...details })
// skillId and taskId get their own columns; everything else goes into details (JSON).
function logUsage(userId, kind, name, info) {
  try {
    const { skillId, taskId, ...details } = info || {};
    if (!KINDS.includes(kind)) throw new Error("Unknown log kind: " + kind);
    if (!logOn && kind !== "report") return;
    db.prepare(
      "INSERT INTO usage_log (user_id, created_at, kind, name, skill_id, task_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(
      userId,
      new Date().toISOString(),
      kind,
      String(name),
      typeof skillId === "string" ? skillId : null,
      typeof taskId === "string" ? taskId : null,
      detailsText(details)
    );
  } catch (error) {
    console.error("Could not write to the problem log:", error.message);
  }
}

// One error row for a route that failed. The status is the one the page gets: the error's own
// (AnalysisError and others), 400 for a bad JSON request, 500 for anything unexpected.
// Only an unexpected error keeps its stack.
function logRouteError(userId, route, error) {
  try {
    const known = error && typeof error.status === "number";
    const status = known ? error.status : error instanceof SyntaxError ? 400 : 500;
    const details = { route, status, message: error && error.message ? String(error.message) : String(error) };
    if (!known && status === 500 && error && error.stack) details.stack = String(error.stack);
    logUsage(userId, "error", "route", details);
  } catch (problem) {
    console.error("Could not write to the problem log:", problem.message);
  }
}

// My rows since a date (ISO text), oldest first, in the shape the report reads.
function listUsage(userId, sinceIso) {
  return db
    .prepare("SELECT * FROM usage_log WHERE user_id = ? AND created_at >= ? ORDER BY created_at, id")
    .all(userId, sinceIso)
    .map((row) => ({
      id: row.id,
      userId: row.user_id,
      createdAt: row.created_at,
      kind: row.kind,
      name: row.name,
      skillId: row.skill_id,
      taskId: row.task_id,
      details: JSON.parse(row.details),
    }));
}

// How many rows of one kind and name I have since a date (for the daily limits).
function countUsageSince(userId, kind, name, sinceIso) {
  return db
    .prepare("SELECT COUNT(*) AS n FROM usage_log WHERE user_id = ? AND kind = ? AND name = ? AND created_at >= ?")
    .get(userId, kind, name, sinceIso).n;
}

// How many rows of one kind I have since a date, whatever their name (the daily vote limit).
function countUsageKindSince(userId, kind, sinceIso) {
  return db
    .prepare("SELECT COUNT(*) AS n FROM usage_log WHERE user_id = ? AND kind = ? AND created_at >= ?")
    .get(userId, kind, sinceIso).n;
}

module.exports = {
  logUsage,
  logRouteError,
  listUsage,
  countUsageSince,
  countUsageKindSince,
  setUsageLogOn,
  USAGE_LOG_ON,
  MAX_TEXT,
  MAX_DETAILS,
  MAX_REPORTS_PER_DAY,
  MAX_BROWSER_ERRORS_PER_DAY,
  KINDS,
};
