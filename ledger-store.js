// Saves and loads ledger events in SQLite. All the rules live in ledger.js;
// this file only moves events in and out of the database.
const crypto = require("node:crypto");
const db = require("./db");
const { checkEvent, summarize } = require("./ledger");
const { PATTERN_IDS } = require("./patterns");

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
function saveAnalysisEvents(userId, analysis) {
  const sessionId = crypto.randomUUID();
  const date = new Date().toISOString();
  const insert = db.prepare(
    "INSERT INTO events (user_id, pattern, sentence, outcome, session_id, source, date) VALUES (?, ?, ?, ?, ?, ?, ?)"
  );
  for (const mistake of analysis.mistakes) {
    insert.run(userId, mistake.pattern, mistake.sentence, "error", sessionId, "free_writing", date);
  }
  return analysis.mistakes.length;
}

// Saves the user's guided-fix attempt as ONE practice event.
// outcome ("correct" or "error") comes from the judge. sessionId groups the attempts from one feedback screen.
function savePracticeEvent(userId, { pattern, attempt, outcome, sessionId }) {
  const event = { pattern, sentence: attempt, outcome, sessionId, source: "practice", date: new Date().toISOString() };
  checkEvent(event);
  if (!PATTERN_IDS.includes(pattern)) throw new Error("Unknown pattern: " + pattern);
  db.prepare(
    "INSERT INTO events (user_id, pattern, sentence, outcome, session_id, source, date) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).run(userId, pattern, attempt, outcome, String(sessionId), "practice", event.date);
}

// Rows for the ledger page: errors, opportunities, last seen, status, examples.
function getLedger(userId) {
  return summarize(getEvents(userId), new Date());
}

function exportLedger(userId) {
  return { app: "betterwrite", version: 1, exportedAt: new Date().toISOString(), events: getEvents(userId) };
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

  const exists = db.prepare(
    "SELECT 1 FROM events WHERE user_id = ? AND pattern = ? AND sentence = ? AND outcome = ? AND session_id = ? AND source = ? AND date = ?"
  );
  const insert = db.prepare(
    "INSERT INTO events (user_id, pattern, sentence, outcome, session_id, source, date) VALUES (?, ?, ?, ?, ?, ?, ?)"
  );
  let added = 0;
  db.exec("BEGIN");
  try {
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

module.exports = { saveAnalysisEvents, savePracticeEvent, getLedger, exportLedger, importLedger };
