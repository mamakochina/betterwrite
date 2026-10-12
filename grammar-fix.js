// Grammar fixes: which recurring mistake the Today page offers a short fix for (build step 8).
// Pure code: no database, no AI. The fix itself is the lesson and quiz ladder in lessons.json
// (practice.js); a quiz run is one session "quiz-<id>" of practice events.
//
// Rules (CLAUDE.md, "Grammar fixes"):
//   - a pattern qualifies when it has GRAMMAR_FIX_MIN_ERRORS or more errors in real writing
//     (Free write and tasks, never practice) and its status is still Learning;
//   - "other" never qualifies (it has no lesson);
//   - at most one fix is offered, and none once I have finished a fix today.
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

// The one grammar fix to offer today, or null.
// events = all my ledger events; lessons = lessons.json (only patterns with a lesson qualify).
// Order: most errors in real writing, then the most recent error, then alphabetical.
// Returns { pattern, title, errors }.
function pickGrammarFix(events, lessons, now = new Date()) {
  if (fixDoneToday(events, now)) return null;
  const learning = new Set(summarize(events, now).filter((row) => row.status === "Learning").map((row) => row.pattern));

  const candidates = [];
  for (const pattern of learning) {
    if (pattern === "other" || !lessons[pattern]) continue;
    const errors = events.filter((e) => e.pattern === pattern && e.outcome === "error" && REAL_WRITING.includes(e.source));
    if (errors.length < GRAMMAR_FIX_MIN_ERRORS) continue;
    const lastError = errors.map((e) => e.date).sort().pop();
    candidates.push({ pattern, title: lessons[pattern].title, errors: errors.length, lastError });
  }
  candidates.sort(
    (a, b) => b.errors - a.errors || new Date(b.lastError) - new Date(a.lastError) || a.pattern.localeCompare(b.pattern)
  );
  if (candidates.length === 0) return null;
  const { pattern, title, errors } = candidates[0];
  return { pattern, title, errors };
}

module.exports = { pickGrammarFix, fixDoneToday, GRAMMAR_FIX_MIN_ERRORS, FIX_STEPS };
