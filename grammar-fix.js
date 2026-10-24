// Grammar fixes: which recurring mistake the Today page offers a short fix for (build step 8).
// Pure code: no database, no AI. The fix itself is the lesson and quiz ladder in lessons.json
// (practice.js); a quiz run is one session "quiz-<id>" of practice events.
//
// Rules (CLAUDE.md, "Grammar fixes"):
//   - a pattern qualifies when it has GRAMMAR_FIX_MIN_ERRORS or more errors in real writing
//     (Free write and tasks, never practice) and its status is still Learning;
//   - "other" never qualifies (it has no lesson);
//   - at most one fix is offered, and none once I have finished a fix today.
//
// The order of the patterns lives in rankPatterns(), so that every part of the app that talks about
// "the pattern to work on" (the grammar fix offer, the daily warm-up on Today) uses the same order.
const { summarize, REAL_WRITING } = require("./ledger");
const { dayOf } = require("./ladder");

const GRAMMAR_FIX_MIN_ERRORS = 3; // errors in real writing before a fix is offered
const FIX_STEPS = 4; // pick, fill, rewrite, own: one answer each finishes a quiz run

// True when a quiz run was finished today: one session "quiz-..." with an answer for every
// step. An "avoided" answer (my own sentence did not use the pattern) lets me try that step
// again, so it does not count as an answer.
function fixDoneToday(events, now = new Date()) {
  const today = dayOf(now);
  const answers = new Map();
  for (const event of events) {
    if (event.source !== "practice" || event.outcome === "avoided") continue;
    if (!String(event.sessionId).startsWith("quiz-") || dayOf(event.date) !== today) continue;
    answers.set(event.sessionId, (answers.get(event.sessionId) || 0) + 1);
  }
  return [...answers.values()].some((count) => count >= FIX_STEPS);
}

// Every quiz run I finished, oldest first: [{ pattern, date }] (date = the answer that finished it). The to-do on
// Today reads it: when I last did a grammar fix, and which one I did today.
function finishedFixes(events) {
  const runs = new Map();
  for (const event of events) {
    if (event.source !== "practice" || event.outcome === "avoided" || !String(event.sessionId).startsWith("quiz-")) continue;
    const run = runs.get(event.sessionId) || { pattern: event.pattern, count: 0, date: "" };
    run.count++;
    if (run.count === FIX_STEPS) run.date = event.date;
    runs.set(event.sessionId, run);
  }
  return [...runs.values()].filter((run) => run.count >= FIX_STEPS).map((run) => ({ pattern: run.pattern, date: run.date })).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// The patterns I could work on, in the order they are offered: most errors in real writing, then the
// most recent error, then alphabetical. events = all my ledger events; lessons = lessons.json (only
// patterns with a lesson qualify, so never "other").
// options.minErrors = errors in real writing a pattern needs (default GRAMMAR_FIX_MIN_ERRORS);
// options.statuses = the ledger statuses that qualify (default only "Learning").
// Returns [{ pattern, title, errors, lastError }].
function rankPatterns(events, lessons, now = new Date(), options = {}) {
  const minErrors = options.minErrors === undefined ? GRAMMAR_FIX_MIN_ERRORS : options.minErrors;
  const statuses = options.statuses || ["Learning"];
  const wanted = new Set(summarize(events, now).filter((row) => statuses.includes(row.status)).map((row) => row.pattern));

  const candidates = [];
  for (const pattern of wanted) {
    if (pattern === "other" || !lessons[pattern]) continue;
    const errors = events.filter((e) => e.pattern === pattern && e.outcome === "error" && REAL_WRITING.includes(e.source));
    if (errors.length < minErrors) continue;
    const lastError = errors.map((e) => e.date).sort().pop();
    candidates.push({ pattern, title: lessons[pattern].title, errors: errors.length, lastError });
  }
  candidates.sort(
    (a, b) => b.errors - a.errors || new Date(b.lastError) - new Date(a.lastError) || a.pattern.localeCompare(b.pattern)
  );
  return candidates;
}

// The one grammar fix to offer today, or null: the first pattern of rankPatterns(), unless a fix
// was finished today. Returns { pattern, title, errors }.
function pickGrammarFix(events, lessons, now = new Date()) {
  if (fixDoneToday(events, now)) return null;
  const first = rankPatterns(events, lessons, now)[0];
  if (!first) return null;
  return { pattern: first.pattern, title: first.title, errors: first.errors };
}

module.exports = { pickGrammarFix, rankPatterns, fixDoneToday, finishedFixes, GRAMMAR_FIX_MIN_ERRORS, FIX_STEPS };
