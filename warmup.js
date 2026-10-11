// Warm-up scheduling: decides WHICH old mistakes come back, and WHEN.
// Pure code: no database, no AI, no web page. The AI never schedules anything.
//
// How it works, per pattern (e.g. "discuss_about"):
// - The pattern first comes back 1 day after your last mistake or last warm-up on it.
// - Pass a warm-up (all answers correct): the next one is 3 days later, then 7 days later.
// - After 3 passed warm-ups in a row the pattern stops coming back (it is "done").
// - Any error (in a warm-up, a task OR free writing) starts the 1-3-7 ladder again.
// - "Last practice" means the newest error or warm-up event for that pattern.

const { computeStatus, checkEvent, REAL_WRITING } = require("./ledger");

const INTERVAL_DAYS = [1, 3, 7]; // days to wait after 0, 1 and 2 passed warm-ups
const MAX_ITEMS = 3; // sentences per warm-up
const NOT_PRACTICED = ["other"]; // "other" is a grab-bag, so there is no one skill to drill
const DAY_MS = 24 * 60 * 60 * 1000;

const time = (event) => new Date(event.date).getTime();

// Schedule info for ONE pattern's events, or null if it should never be practiced.
function scheduleForPattern(pattern, events, now) {
  if (NOT_PRACTICED.includes(pattern)) return null;
  const errors = events.filter((e) => e.outcome === "error");
  if (errors.length === 0) return null; // nothing of mine to practice
  if (computeStatus(events, now) === "Retired") return null; // already mastered

  // Only warm-ups that happened AFTER my newest error count toward the ladder.
  const newestError = Math.max(...errors.map(time));
  const sessions = new Map(); // warm-up session -> its events for this pattern
  for (const event of events) {
    if (event.source !== "practice" || time(event) <= newestError) continue;
    if (!sessions.has(event.sessionId)) sessions.set(event.sessionId, []);
    sessions.get(event.sessionId).push(event);
  }
  // A warm-up with an error is never in this list (the error would be my newest
  // error, and only newer events are listed). So any warm-up here with a correct answer passed.
  let passed = 0;
  for (const list of sessions.values()) {
    if (list.some((e) => e.outcome === "correct")) passed++;
  }

  if (passed >= INTERVAL_DAYS.length) return null; // finished the 1-3-7 ladder

  const lastPractice = Math.max(...events.filter((e) => e.outcome === "error" || e.source === "practice").map(time));
  const dueAt = lastPractice + INTERVAL_DAYS[passed] * DAY_MS;

  // Sentences to rewrite: my real writing mistakes, newest first, no repeats.
  // (A wrong warm-up answer is not a good sentence to practice from, so it is only
  // used if there is no real-writing mistake at all.)
  const realErrors = errors.filter((e) => REAL_WRITING.includes(e.source));
  const sentences = [];
  for (const event of [...(realErrors.length > 0 ? realErrors : errors)].sort((a, b) => time(b) - time(a))) {
    if (!sentences.includes(event.sentence)) sentences.push(event.sentence);
  }

  return { pattern, stage: passed, dueAt: new Date(dueAt).toISOString(), due: new Date(now).getTime() >= dueAt, sentences };
}

// Schedule info for every practiceable pattern, most overdue first.
function getSchedule(events, now = new Date()) {
  events.forEach(checkEvent);
  const byPattern = new Map();
  for (const event of events) {
    if (!byPattern.has(event.pattern)) byPattern.set(event.pattern, []);
    byPattern.get(event.pattern).push(event);
  }
  const rows = [];
  for (const [pattern, patternEvents] of byPattern) {
    const row = scheduleForPattern(pattern, patternEvents, now);
    if (row) rows.push(row);
  }
  return rows.sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.pattern.localeCompare(b.pattern));
}

// The old sentences for today's warm-up: up to 3, as [{ pattern, sentence }].
// Goes round the due patterns one sentence at a time, so no pattern takes over.
function pickWarmupItems(events, now = new Date()) {
  const due = getSchedule(events, now).filter((row) => row.due);
  const items = [];
  for (let round = 0; items.length < MAX_ITEMS; round++) {
    let addedThisRound = false;
    for (const row of due) {
      if (items.length >= MAX_ITEMS) break;
      if (round >= row.sentences.length) continue; // this pattern has no more sentences
      // Start at a different sentence each stage, so repeat warm-ups feel fresh.
      const sentence = row.sentences[(row.stage + round) % row.sentences.length];
      items.push({ pattern: row.pattern, sentence });
      addedThisRound = true;
    }
    if (!addedThisRound) break;
  }
  return items;
}

// When the next warm-up becomes due (an ISO date), or null if nothing is scheduled.
function nextDueDate(events, now = new Date()) {
  const waiting = getSchedule(events, now).filter((row) => !row.due);
  return waiting.length > 0 ? waiting[0].dueAt : null;
}

module.exports = { getSchedule, pickWarmupItems, nextDueDate, INTERVAL_DAYS, MAX_ITEMS };
