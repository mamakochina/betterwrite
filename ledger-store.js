// Saves and loads ledger events in SQLite. All the rules live in ledger.js;
// this file only moves events in and out of the database.
const crypto = require("node:crypto");
const db = require("./db");
const { checkEvent, summarize } = require("./ledger");
const { PATTERN_IDS } = require("./patterns");
const { BANDS } = require("./config");

// Turns the database columns into the event shape that ledger.js expects.
function rowToEvent(row) {
  return {
    pattern: row.pattern,
    sentence: row.sentence,
    outcome: row.outcome,
    sessionId: row.session_id,
    source: row.source,
    date: row.date,
  };
}

function getEvents(userId) {
  const rows = db.prepare("SELECT * FROM events WHERE user_id = ? ORDER BY id").all(userId);
  return rows.map(rowToEvent);
}

// Called after each analysis. Every tagged mistake becomes one "error" event.
// The whole essay is one session, and an essay is free writing.
// The band is saved too (one "analyses" row), so the progress page can show it over time.
function saveAnalysisEvents(userId, analysis) {
  const sessionId = crypto.randomUUID();
  const date = new Date().toISOString();
  const insert = db.prepare(
    "INSERT INTO events (user_id, pattern, sentence, outcome, session_id, source, date) VALUES (?, ?, ?, ?, ?, ?, ?)"
  );
  db.prepare("INSERT INTO analyses (user_id, session_id, band, date) VALUES (?, ?, ?, ?)").run(
    userId, sessionId, analysis.band, date
  );
  for (const mistake of analysis.mistakes) {
    insert.run(userId, mistake.pattern, mistake.sentence, "error", sessionId, "free_writing", date);
  }
  return analysis.mistakes.length;
}

// Saves one practice answer (a guided-fix attempt, a quiz answer or a warm-up answer) as ONE
// "practice" event. outcome ("correct" or "error") comes from the judge or from code.
// sessionId groups the answers that belong together. The ledger rules decide what it means
// (practice alone can never retire a pattern; see ledger.js).
function savePracticeEvent(userId, { pattern, sentence, outcome, sessionId }) {
  const event = { pattern, sentence, outcome, sessionId, source: "practice", date: new Date().toISOString() };
  checkEvent(event);
  if (!PATTERN_IDS.includes(pattern)) throw new Error("Unknown pattern: " + pattern);
  db.prepare(
    "INSERT INTO events (user_id, pattern, sentence, outcome, session_id, source, date) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).run(userId, pattern, sentence, outcome, String(sessionId), "practice", event.date);
}

// Rows for the ledger page: errors, opportunities, last seen, status, examples.
function getLedger(userId) {
  return summarize(getEvents(userId), new Date());
}

// Saved analyses, oldest first, for the progress page and the export.
function getAnalyses(userId) {
  return db
    .prepare("SELECT session_id, band, date FROM analyses WHERE user_id = ? ORDER BY id")
    .all(userId)
    .map((row) => ({ sessionId: row.session_id, band: row.band, date: row.date }));
}

// How many essays have been analyzed.
function countAnalyses(userId) {
  return db.prepare("SELECT COUNT(*) AS n FROM analyses WHERE user_id = ?").get(userId).n;
}

function exportLedger(userId) {
  return {
    app: "betterwrite",
    version: 1,
    exportedAt: new Date().toISOString(),
    events: getEvents(userId),
    analyses: getAnalyses(userId),
  };
}

// Adds events from an export file. Checks ALL of them first, so a bad file changes nothing.
// Events already in the database (same everything) are skipped, so importing twice is safe.
function importLedger(userId, data) {
  if (!data || data.app !== "betterwrite" || !Array.isArray(data.events)) {
    throw new Error("That is not a BetterWrite export file.");
  }
  data.events.forEach((event, index) => {
    try {
      checkEvent(event);
      if (!PATTERN_IDS.includes(event.pattern)) throw new Error("Unknown pattern: " + event.pattern);
      if (typeof event.sentence !== "string" || event.sentence === "") throw new Error("Event has no sentence.");
    } catch (error) {
      throw new Error("Event " + (index + 1) + ": " + error.message);
    }
  });

  const analyses = data.analyses === undefined ? [] : data.analyses;
  if (!Array.isArray(analyses)) throw new Error("analyses must be a list.");
  analyses.forEach((a, index) => {
    const label = "Analysis " + (index + 1) + ": ";
    if (!a || !BANDS.includes(a.band)) throw new Error(label + "unknown band.");
    if (a.sessionId === undefined || a.sessionId === null || a.sessionId === "") throw new Error(label + "no sessionId.");
    if (Number.isNaN(new Date(a.date).getTime())) throw new Error(label + "bad date.");
  });

  const exists = db.prepare(
    "SELECT 1 FROM events WHERE user_id = ? AND pattern = ? AND sentence = ? AND outcome = ? AND session_id = ? AND source = ? AND date = ?"
  );
  const insert = db.prepare(
    "INSERT INTO events (user_id, pattern, sentence, outcome, session_id, source, date) VALUES (?, ?, ?, ?, ?, ?, ?)"
  );
  const analysisExists = db.prepare("SELECT 1 FROM analyses WHERE user_id = ? AND session_id = ?");
  const insertAnalysis = db.prepare("INSERT INTO analyses (user_id, session_id, band, date) VALUES (?, ?, ?, ?)");
  let added = 0;
  db.exec("BEGIN");
  try {
    for (const a of analyses) {
      if (!analysisExists.get(userId, String(a.sessionId))) insertAnalysis.run(userId, String(a.sessionId), a.band, a.date);
    }
    for (const e of data.events) {
      const values = [userId, e.pattern, e.sentence, e.outcome, String(e.sessionId), e.source, e.date];
      if (exists.get(...values)) continue;
      insert.run(...values);
      added++;
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return { added, skipped: data.events.length - added };
}

module.exports = { getEvents, saveAnalysisEvents, savePracticeEvent, getLedger, getAnalyses, countAnalyses, exportLedger, importLedger };
