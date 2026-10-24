// Saves and loads ledger events in SQLite. All the rules live in ledger.js;
// this file only moves events in and out of the database.
const crypto = require("node:crypto");
const db = require("./db");
const { checkEvent, summarize, textProgress } = require("./ledger");
const { PATTERN_IDS, fitTag } = require("./patterns");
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
    words: row.words || "",
    fix: row.fix || "",
  };
}

// The AI says which exact words of a mistake's sentence are wrong ("words"). Code only keeps
// them when they really are in the sentence (and are short), so the ledger never marks words
// that are not there. Anything else becomes "" and the sentence is shown without a mark.
const MAX_WRONG_WORDS = 60;
function cleanWords(words, sentence) {
  if (typeof words !== "string" || typeof sentence !== "string") return "";
  const trimmed = words.trim();
  if (trimmed === "" || trimmed.length > MAX_WRONG_WORDS || !sentence.includes(trimmed)) return "";
  return trimmed;
}

// The AI also gives "fix": the right words that replace the wrong ones. Code keeps it only
// when the wrong words were kept, it is short and it really changes something; otherwise "".
function cleanFix(fix, words, sentence) {
  const kept = cleanWords(words, sentence);
  if (kept === "" || typeof fix !== "string") return "";
  const trimmed = fix.trim();
  if (trimmed === "" || trimmed.length > MAX_WRONG_WORDS || trimmed === kept) return "";
  return trimmed;
}

// The AI's mistakes with the tag their kept wrong and right words show (fitTag() in patterns.js): a mistake
// whose fix only adds a preposition is never saved as an a/an/the mistake. Done before anything compares tags.
function withFitTags(mistakes) {
  return (mistakes || []).map((mistake) => {
    const pattern = fitTag(mistake.pattern, cleanWords(mistake.words, mistake.sentence), cleanFix(mistake.fix, mistake.words, mistake.sentence));
    return pattern === mistake.pattern ? mistake : { ...mistake, pattern };
  });
}

const INSERT_EVENT =
  "INSERT INTO events (user_id, pattern, sentence, outcome, session_id, source, date, words, fix) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)";

function getEvents(userId) {
  const rows = db.prepare("SELECT * FROM events WHERE user_id = ? ORDER BY id").all(userId);
  return rows.map(rowToEvent);
}

// Like getEvents(), but each event also carries its database id: the daily warm-up remembers which
// old mistake an item came from (daily-warmup-store.js).
function getEventsWithIds(userId) {
  const rows = db.prepare("SELECT * FROM events WHERE user_id = ? ORDER BY id").all(userId);
  return rows.map((row) => ({ ...rowToEvent(row), id: row.id }));
}

// MOST correct uses saved per pattern per essay. Code decides this, not the AI.
const MAX_CORRECT_PER_ESSAY = 2;

// Patterns that already have at least one error in real writing (free writing or a task).
function patternsWithErrors(userId) {
  return db
    .prepare("SELECT DISTINCT pattern FROM events WHERE user_id = ? AND outcome = 'error' AND source IN ('free_writing', 'task')")
    .all(userId)
    .map((row) => row.pattern);
}

// Decides which of the AI's correct uses are saved. Pure code, so it can be tested:
// - only for patterns I have actually got wrong in free writing (before or in this essay),
//   so a skill I never struggled with does not fill the ledger;
// - never a sentence the AI also tagged as a mistake of the same pattern;
// - no repeated sentence, and at most MAX_CORRECT_PER_ESSAY per pattern.
function pickCorrectUses(analysis, earlierErrorPatterns) {
  const mistakes = analysis.mistakes || [];
  const known = new Set([...earlierErrorPatterns, ...mistakes.map((m) => m.pattern)]);
  const isMistake = (use) => mistakes.some((m) => m.pattern === use.pattern && m.sentence === use.sentence);
  const kept = [];
  for (const use of analysis.correct_uses || []) {
    if (!known.has(use.pattern) || isMistake(use)) continue;
    if (kept.some((k) => k.pattern === use.pattern && k.sentence === use.sentence)) continue;
    if (kept.filter((k) => k.pattern === use.pattern).length >= MAX_CORRECT_PER_ESSAY) continue;
    kept.push(use);
  }
  return kept;
}

// True when this exact sentence is already saved as free writing with the same pattern and
// outcome. Checking an unfixed text again (or the same sentence inside a slightly edited text)
// must not count the same slip or the same right use as a new session, because that would
// push a pattern towards Improving or Retired, or inflate its errors, without any new writing.
function alreadySavedInFreeWriting(userId, outcome, pattern, sentence) {
  return !!db
    .prepare("SELECT 1 FROM events WHERE user_id = ? AND source = 'free_writing' AND outcome = ? AND pattern = ? AND sentence = ? LIMIT 1")
    .get(userId, outcome, pattern, sentence);
}

// Called after each analysis. Every tagged mistake becomes one "error" event, and every
// kept correct use (see pickCorrectUses) one "correct" event, except a sentence that is
// already saved for the same pattern (see alreadySavedInFreeWriting).
// The whole essay is one session, and an essay is free writing.
// The band is saved too (one "analyses" row), so the progress page can show it over time,
// with the checked text and the whole answer, so the same text gets this result back.
// Returns the number of events saved. sessionId may be given, so the caller can ask
// textProgressOf() what this text changed.
function saveAnalysisEvents(userId, analysis, text = "", sessionId = crypto.randomUUID()) {
  analysis = { ...analysis, mistakes: withFitTags(analysis.mistakes) };
  const date = new Date().toISOString();
  const corrects = pickCorrectUses(analysis, patternsWithErrors(userId));
  const insert = db.prepare(INSERT_EVENT);
  db.prepare("INSERT INTO analyses (user_id, session_id, band, date, text, result) VALUES (?, ?, ?, ?, ?, ?)").run(
    userId, sessionId, analysis.band, date, text, JSON.stringify(analysis)
  );
  let saved = 0;
  for (const mistake of analysis.mistakes) {
    if (alreadySavedInFreeWriting(userId, "error", mistake.pattern, mistake.sentence)) continue;
    insert.run(userId, mistake.pattern, mistake.sentence, "error", sessionId, "free_writing", date, cleanWords(mistake.words, mistake.sentence), cleanFix(mistake.fix, mistake.words, mistake.sentence));
    saved++;
  }
  for (const use of corrects) {
    if (alreadySavedInFreeWriting(userId, "correct", use.pattern, use.sentence)) continue;
    insert.run(userId, use.pattern, use.sentence, "correct", sessionId, "free_writing", date, "", "");
    saved++;
  }
  return saved;
}

// Decides which events one task try adds to the ledger. Pure code, so it can be tested.
// All tries of a task are one session (like one essay), so a mistake I did not fix in the
// next try is not counted twice. result = the task check's answer; knownErrorPatterns =
// patterns I have got wrong in real writing; earlier = the events already saved for
// earlier tries of this task. Returns { errors, corrects }, each a list of { pattern, sentence }.
// - errors: every tagged mistake not already saved for this task.
// - corrects: the same rules as an essay (pickCorrectUses), but never for a pattern I got
//   wrong in an earlier try of this task (I fixed it after the check, not on my own),
//   never a sentence already saved, and at most MAX_CORRECT_PER_ESSAY per pattern per task.
function pickTaskEvents(result, knownErrorPatterns, earlier = []) {
  const saved = (outcome, entry) =>
    earlier.some((e) => e.outcome === outcome && e.pattern === entry.pattern && e.sentence === entry.sentence);
  const errors = [];
  for (const mistake of result.mistakes || []) {
    if (saved("error", mistake) || errors.some((e) => e.pattern === mistake.pattern && e.sentence === mistake.sentence)) continue;
    errors.push(mistake);
  }
  const fixedAfterCheck = new Set(earlier.filter((e) => e.outcome === "error").map((e) => e.pattern));
  const corrects = [];
  for (const use of pickCorrectUses(result, knownErrorPatterns)) {
    if (fixedAfterCheck.has(use.pattern) || saved("correct", use)) continue;
    const count = [...earlier.filter((e) => e.outcome === "correct"), ...corrects].filter((e) => e.pattern === use.pattern).length;
    if (count >= MAX_CORRECT_PER_ESSAY) continue;
    corrects.push(use);
  }
  return { errors, corrects };
}

// True when this exact sentence is already saved from real writing in ANOTHER session (another task,
// or free writing) with the same pattern and outcome. The same text put into a new task (2026-10-22:
// the trees text on the cause chain, then on the example skill) must not count "As result" twice.
function alreadySavedElsewhere(userId, sessionId, outcome, pattern, sentence) {
  return !!db
    .prepare("SELECT 1 FROM events WHERE user_id = ? AND source IN ('task', 'free_writing') AND session_id != ? AND outcome = ? AND pattern = ? AND sentence = ? LIMIT 1")
    .get(userId, sessionId, outcome, pattern, sentence);
}

// Called after each task try. Saves its mistakes and correct uses (see pickTaskEvents) as
// "task" events, except a sentence already saved from another task or from free writing for the
// same pattern (alreadySavedElsewhere). The session id is the task id. Returns the number of events saved.
function saveTaskEvents(userId, taskId, result) {
  result = { ...result, mistakes: withFitTags(result.mistakes) };
  const earlier = db
    .prepare("SELECT pattern, sentence, outcome FROM events WHERE user_id = ? AND session_id = ? AND source = 'task'")
    .all(userId, taskId);
  const picked = pickTaskEvents(result, patternsWithErrors(userId), earlier);
  const fresh = (outcome) => (entry) => !alreadySavedElsewhere(userId, taskId, outcome, entry.pattern, entry.sentence);
  const errors = picked.errors.filter(fresh("error"));
  const corrects = picked.corrects.filter(fresh("correct"));
  const date = new Date().toISOString();
  const insert = db.prepare(INSERT_EVENT);
  for (const mistake of errors) insert.run(userId, mistake.pattern, mistake.sentence, "error", taskId, "task", date, cleanWords(mistake.words, mistake.sentence), cleanFix(mistake.fix, mistake.words, mistake.sentence));
  for (const use of corrects) insert.run(userId, use.pattern, use.sentence, "correct", taskId, "task", date, "", "");
  return errors.length + corrects.length;
}

// Saves the mistakes of the placement paragraph as "error" events of free writing (CLAUDE.md:
// the placement paragraph counts as free writing). The whole paragraph is one session; the same
// sentence and tag are saved once. Returns the number of events saved.
function saveFreeWritingMistakes(userId, sessionId, mistakes) {
  const date = new Date().toISOString();
  const insert = db.prepare(INSERT_EVENT);
  const saved = [];
  for (const mistake of withFitTags(mistakes)) {
    if (alreadySavedInFreeWriting(userId, "error", mistake.pattern, mistake.sentence)) continue;
    if (saved.some((m) => m.pattern === mistake.pattern && m.sentence === mistake.sentence)) continue;
    insert.run(userId, mistake.pattern, mistake.sentence, "error", sessionId, "free_writing", date, cleanWords(mistake.words, mistake.sentence), cleanFix(mistake.fix, mistake.words, mistake.sentence));
    saved.push(mistake);
  }
  return saved.length;
}

// Saves one practice answer (a guided-fix attempt, a quiz answer or a warm-up answer) as ONE
// "practice" event. outcome ("correct" or "error") comes from the judge or from code.
// sessionId groups the answers that belong together. The ledger rules decide what it means
// (practice alone can never retire a pattern; see ledger.js). date (an ISO text) is for tests and for
// callers that already know the moment of the answer; it is right now when left out.
function savePracticeEvent(userId, { pattern, sentence, outcome, sessionId, date }) {
  const event = { pattern, sentence, outcome, sessionId, source: "practice", date: date || new Date().toISOString() };
  checkEvent(event);
  if (!PATTERN_IDS.includes(pattern)) throw new Error("Unknown pattern: " + pattern);
  db.prepare(INSERT_EVENT).run(userId, pattern, sentence, outcome, String(sessionId), "practice", event.date, "", "");
}

// Where the wrong words of a saved mistake are inside its sentence: { start, end, fix }, or
// null when they were never saved (older events) or are not found. fix is the right words
// ("" when not known). The newest error that has words wins.
function wrongSpan(events, pattern, sentence) {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.pattern !== pattern || e.sentence !== sentence || e.outcome !== "error" || e.words === "") continue;
    const start = sentence.indexOf(e.words);
    if (start >= 0) return { start, end: start + e.words.length, fix: e.fix };
  }
  return null;
}

// Rows for the ledger page: errors, opportunities, last seen, status, examples.
// Each row also gets "exampleIsMistake" (one true/false per example): the examples can
// include a sentence where I got the pattern right, and the ledger page must not show that
// one as a mistake. "exampleMarks" has, for each example, the span of the wrong words (or
// null) so the page can mark exactly where the mistake is.
function getLedger(userId) {
  const events = getEvents(userId);
  return summarize(events, new Date()).map((row) => ({
    ...row,
    exampleIsMistake: row.examples.map((sentence) =>
      events.some((e) => e.pattern === row.pattern && e.sentence === sentence && e.outcome === "error")
    ),
    exampleMarks: row.examples.map((sentence) => wrongSpan(events, row.pattern, sentence)),
    // How many saved errors each example stands for: one sentence checked again in several
    // checks is listed once but counted each time, so the page can say so.
    exampleCounts: row.examples.map(
      (sentence) => events.filter((e) => e.pattern === row.pattern && e.sentence === sentence && e.outcome === "error").length
    ),
  }));
}

// What one saved text (session) changed in my ledger: { moves, before } (see textProgress()
// in ledger.js).
function textProgressOf(userId, sessionId) {
  return textProgress(getEvents(userId), sessionId, new Date());
}

// How many mistakes of one pattern each of my latest Free write checks had: a list of counts,
// oldest first, at most `limit` checks (the newest is the one just saved).
function freeWriteTrend(userId, pattern, limit) {
  const sessions = db.prepare("SELECT session_id FROM analyses WHERE user_id = ? ORDER BY id DESC LIMIT ?").all(userId, limit).reverse();
  const count = db.prepare(
    "SELECT COUNT(*) AS n FROM events WHERE user_id = ? AND pattern = ? AND session_id = ? AND outcome = 'error' AND source = 'free_writing'"
  );
  return sessions.map((s) => count.get(userId, pattern, s.session_id).n);
}

// The newest Free write analysis with its text: { text, result }, or null when there is none
// (or it was saved before the text was kept).
function getLastAnalysis(userId) {
  const row = db.prepare("SELECT text, result FROM analyses WHERE user_id = ? ORDER BY id DESC LIMIT 1").get(userId);
  if (!row || !row.text || !row.result) return null;
  return { text: row.text, result: JSON.parse(row.result) };
}

// The saved Free write check of exactly this text (spaces and line breaks aside): { text, result },
// or null. Any saved check counts, not only the newest, so a past text opened from the history
// and checked again unchanged costs nothing. squash = the space-tidying function of validate.js.
function findAnalysisByText(userId, text, squash) {
  const target = squash(text);
  const rows = db.prepare("SELECT text, result FROM analyses WHERE user_id = ? AND text != '' ORDER BY id DESC").all(userId);
  const row = rows.find((r) => r.result && squash(r.text) === target);
  return row ? { text: row.text, result: JSON.parse(row.result) } : null;
}

// The texts of my past Free write checks that kept their text, newest first: [{ date, text }].
// Read-only. The Learn game "Upgrade your own writing" takes sentences from them.
function getAnalysisTexts(userId) {
  return db.prepare("SELECT date, text FROM analyses WHERE user_id = ? AND text != '' ORDER BY id DESC").all(userId);
}

// How many past checks the Free write history lists, and how many words of each it shows.
const HISTORY_LIMIT = 50;
const PREVIEW_WORDS = 12;

// The Free write history: my checks that kept their text, newest first, at most HISTORY_LIMIT.
// Each: { id, date, band, words (how many), preview (the first words), notes (how many) }.
// Checks saved before the text was kept (before 2026-10-14) are not listed.
function getAnalysisHistory(userId) {
  return db
    .prepare("SELECT id, date, band, text, result FROM analyses WHERE user_id = ? AND text != '' ORDER BY id DESC LIMIT ?")
    .all(userId, HISTORY_LIMIT)
    .map((row) => {
      const words = row.text.trim().split(/\s+/).filter(Boolean);
      let notes = 0;
      try {
        notes = (JSON.parse(row.result).issues || []).length;
      } catch {
        // A broken saved answer still lists the text.
      }
      return {
        id: row.id,
        date: row.date,
        band: row.band,
        words: words.length,
        preview: words.slice(0, PREVIEW_WORDS).join(" ") + (words.length > PREVIEW_WORDS ? " …" : ""),
        notes,
      };
    });
}

// One past check: { id, date, band, text, result }, or null (not mine, or no text kept).
function getAnalysisById(userId, id) {
  const row = db.prepare("SELECT id, date, band, text, result FROM analyses WHERE user_id = ? AND id = ?").get(userId, id);
  if (!row || !row.text || !row.result) return null;
  return { id: row.id, date: row.date, band: row.band, text: row.text, result: JSON.parse(row.result) };
}

// The id of the check saved under this session id (saveAnalysisEvents), or null.
function analysisIdOf(userId, sessionId) {
  const row = db.prepare("SELECT id FROM analyses WHERE user_id = ? AND session_id = ?").get(userId, sessionId);
  return row ? row.id : null;
}

// The check saved right before check `id`: { id, date, band, text, result }, or null (none, or it kept no text).
// Only the newest earlier check counts: "the previous check".
function getPreviousAnalysis(userId, id) {
  const row = db.prepare("SELECT id, date, band, text, result FROM analyses WHERE user_id = ? AND id < ? ORDER BY id DESC LIMIT 1").get(userId, id);
  if (!row || !row.text || !row.result) return null;
  return { id: row.id, date: row.date, band: row.band, text: row.text, result: JSON.parse(row.result) };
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
  const insert = db.prepare(INSERT_EVENT);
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
      insert.run(...values, cleanWords(e.words, e.sentence), cleanFix(e.fix, e.words, e.sentence));
      added++;
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return { added, skipped: data.events.length - added };
}

module.exports = { getEvents, getEventsWithIds, saveAnalysisEvents, textProgressOf, freeWriteTrend, pickCorrectUses, pickTaskEvents, saveTaskEvents, saveFreeWritingMistakes, savePracticeEvent, getLedger, getAnalyses, getLastAnalysis, analysisIdOf, getPreviousAnalysis, findAnalysisByText, getAnalysisTexts, getAnalysisHistory, getAnalysisById, countAnalyses, exportLedger, importLedger };
