// The ledger rules: turns a list of evidence events into a status for each pattern.
// Pure code: no database, no AI, no web page. The AI never decides a status.
//
// An event looks like:
// { pattern, sentence, outcome: "correct" | "error" | "avoided", sessionId, date, source: "free_writing" | "task" | "practice" }
//
// Sources: "free_writing" (Free write), "task" (a task on the Today page), "practice"
// (warm-ups, quizzes, guided fixes). Task writing is real writing: its errors count like
// free writing, and its correct uses count toward Improving. Retired still needs a
// correct use in free writing.

// All the numbers live here, so they are easy to change.
const IMPROVING_MIN_CORRECT = 3; // correct uses needed for Improving
const IMPROVING_MIN_SESSIONS = 2; // ...spread across at least this many sessions
const RETIRED_MIN_CORRECT = 5; // correct uses needed for Retired
const RETIRED_MIN_SESSIONS = 3; // ...spread across at least this many sessions
const RECENT_DAYS = 14; // an error this recent blocks Retired
const RELAPSE_AFTER_CORRECT = 3; // an error after this many correct uses is a relapse
const RECOVERY_CORRECT = 2; // correct uses needed after a relapse, in a new session, to clear it

const OUTCOMES = ["correct", "error", "avoided"];
const SOURCES = ["free_writing", "task", "practice"];
const REAL_WRITING = ["free_writing", "task"]; // everything except practice
const STATUSES = ["Learning", "Improving", "Retired"];
const DAY_MS = 24 * 60 * 60 * 1000;

// Throws if an event is missing something or has an unknown value.
function checkEvent(event) {
  if (!event || typeof event.pattern !== "string" || event.pattern === "") {
    throw new Error("Event has no pattern.");
  }
  if (!OUTCOMES.includes(event.outcome)) {
    throw new Error("Unknown outcome: " + event.outcome);
  }
  if (!SOURCES.includes(event.source)) {
    throw new Error("Unknown source: " + event.source);
  }
  if (event.sessionId === undefined || event.sessionId === null || event.sessionId === "") {
    throw new Error("Event has no sessionId.");
  }
  if (Number.isNaN(new Date(event.date).getTime())) {
    throw new Error("Event has a bad date: " + event.date);
  }
}

// Oldest first. Events with the same date keep their original order.
function sortByDate(events) {
  return [...events].sort((a, b) => new Date(a.date) - new Date(b.date));
}

// Status for ONE pattern's events.
function computeStatus(events, now = new Date()) {
  events.forEach(checkEvent);
  // A wrong answer in practice is part of learning, so it never counts as a relapse
  // or as a recent error. Only mistakes in real writing (free writing or a task) do.
  const sorted = sortByDate(events.filter((event) => !(event.source === "practice" && event.outcome === "error")));
  const nowMs = new Date(now).getTime();
  const isRecent = (event) => nowMs - new Date(event.date).getTime() < RECENT_DAYS * DAY_MS;

  // "Avoided" is ignored here: it is never correct and never an error.
  const corrects = sorted.filter((event) => event.outcome === "correct");
  const correctSessions = new Set(corrects.map((event) => event.sessionId)).size;
  const hasFreeWritingCorrect = corrects.some((event) => event.source === "free_writing");

  // 1. Level from ALL correct uses, including ones before a relapse
  // (0 = Learning, 1 = Improving, 2 = Retired). Practice counts here too.
  let level = 0;
  if (corrects.length >= IMPROVING_MIN_CORRECT && correctSessions >= IMPROVING_MIN_SESSIONS) {
    level = 1;
  }
  if (
    corrects.length >= RETIRED_MIN_CORRECT &&
    correctSessions >= RETIRED_MIN_SESSIONS &&
    hasFreeWritingCorrect
  ) {
    level = 2;
  }

  // 2. Relapses: sessions with an error that came after the 3rd correct use.
  // Several errors in one session count as one relapse. Relapses never expire:
  // they only clear after 2 new correct uses in a session that is not a relapse session.
  const openRelapses = new Set();
  let correctSoFar = 0;
  let correctSinceRelapse = 0;
  for (const event of sorted) {
    if (event.outcome === "error" && correctSoFar >= RELAPSE_AFTER_CORRECT) {
      openRelapses.add(event.sessionId);
      correctSinceRelapse = 0;
    }
    if (event.outcome === "correct") {
      correctSoFar++;
      if (openRelapses.size > 0 && !openRelapses.has(event.sessionId)) {
        correctSinceRelapse++;
        if (correctSinceRelapse >= RECOVERY_CORRECT) openRelapses.clear();
      }
    }
  }
  if (openRelapses.size === 1) level -= 1;
  if (openRelapses.size >= 2) level = 0;

  // 3. Any recent error at all blocks Retired.
  if (level === 2 && sorted.some((event) => event.outcome === "error" && isRecent(event))) {
    level = 1;
  }

  return STATUSES[Math.max(level, 0)];
}

// One summary row per pattern, for the ledger page.
function summarize(events, now = new Date()) {
  events.forEach(checkEvent);
  const byPattern = new Map();
  for (const event of events) {
    if (!byPattern.has(event.pattern)) byPattern.set(event.pattern, []);
    byPattern.get(event.pattern).push(event);
  }

  const rows = [];
  for (const [pattern, patternEvents] of byPattern) {
    const allSorted = sortByDate(patternEvents);
    // The numbers, last seen date and examples describe real writing. Practice answers
    // only feed the status (and are counted separately). If there is no real writing, show all.
    const realWriting = allSorted.filter((event) => REAL_WRITING.includes(event.source));
    const sorted = realWriting.length > 0 ? realWriting : allSorted;
    const count = (outcome) => sorted.filter((event) => event.outcome === outcome).length;

    // Up to 2 different example sentences, newest errors first, then anything else.
    const newestFirst = [...sorted].reverse();
    const examples = [];
    for (const event of [...newestFirst.filter((e) => e.outcome === "error"), ...newestFirst]) {
      if (examples.length < 2 && !examples.includes(event.sentence)) examples.push(event.sentence);
    }

    // "errors" is the headline number. Opportunities = errors + correct uses.
    // Avoided is kept separate and is not an opportunity.
    rows.push({
      pattern,
      errors: count("error"),
      opportunities: count("error") + count("correct"),
      correct: count("correct"),
      avoided: count("avoided"),
      practiceCorrect: allSorted.filter((e) => e.source === "practice" && e.outcome === "correct").length,
      lastSeen: sorted[sorted.length - 1].date,
      status: computeStatus(allSorted, now),
      examples,
    });
  }
  return rows.sort((a, b) => a.pattern.localeCompare(b.pattern));
}

module.exports = { computeStatus, summarize, checkEvent, REAL_WRITING };
