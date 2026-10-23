// The daily warm-up ("fix your own slips", 2-3 minutes at the top of the Today page): which of my
// own old sentences come back today, and when. Pure code: no database, no AI, no web page. The AI
// never picks a sentence or a date (golden rule 1); it only judges an answer (daily-warmup-store.js).
//
// What comes back: sentences from MY real writing (Free write and tasks) that a check tagged as a
// mistake. They belong to the patterns I should work on, in the order the grammar fix uses
// (grammar-fix.js: most errors first). Up to WARMUP_ITEMS a day: the sentences of the focus pattern
// first, and when it has fewer than that due, the next pattern in the same order.
//
// When a sentence comes back (calendar days, in the server's local time zone like the rest of the
// app, dayOf() in ladder.js):
//   - a new slip comes back the day after the mistake;
//   - a wrong answer comes back after 1 day;
//   - a right answer comes back after 3 days, then 7, then 21 (each one after another right answer
//     in a row), and one more right answer in a row stops it. A wrong answer starts the climb again;
//   - the sentences that come back are asked before new ones, the most overdue first;
//   - never the same sentence twice in one day (also not under two tags, or with other capitals);
//     only one warm-up a day (the store keeps that).
//
// Two kinds of items: "find" (one of my old sentences: I type it again, fixed) and "own" (write a new
// sentence that follows the rule). The "own" item comes on a pattern's 2nd, 4th, 6th ... warm-up and
// takes the third place, so a warm-up never has more than WARMUP_ITEMS items. For the rote forms
// (ROTE_PATTERNS: no rule tells me which preposition or spelling is right) the wrong and the right
// words are shown the first time a sentence comes; after that I must recall them.
const { REAL_WRITING } = require("./ledger");
const { dayOf } = require("./ladder");
const { rankPatterns } = require("./grammar-fix");

// ---- The numbers (change them here) ----
const WARMUP_ITEMS = 3; // items in one warm-up
const FIRST_WAIT_DAYS = 1; // a new slip comes back this many days after the mistake
const WRONG_WAIT_DAYS = 1; // a wrong answer comes back after this many days
const RIGHT_WAIT_DAYS = [3, 7, 21]; // days to wait after the 1st, 2nd and 3rd right answer in a row; the next one stops it
const MIN_WORDS = 3; // a sentence needs 3 to 40 words to be worth typing again
const MAX_WORDS = 40;
// Patterns with at least this many errors in real writing can be practised. The grammar fix itself
// waits for 3; here one old sentence is enough to bring that sentence back.
const MIN_ERRORS = 1;
// Patterns that still need work. Practice answers count toward "Improving" (ledger.js), so with
// "Learning" alone a pattern would drop out of the warm-up after a day or two and its sentences would
// never come back at 3, 7 and 21 days. Only a Retired pattern (right in free writing) stops.
// Set this to ["Learning"] to follow the grammar fix's rule exactly.
const STATUSES = ["Learning", "Improving"];
// Rote forms: a wrong preposition, a word partner, a spelling, a word form, a counted uncountable noun.
const ROTE_PATTERNS = ["wrong_preposition", "collocation_error", "spelling", "word_form", "uncountable_noun"];
const OWN_EVERY = 2; // the "write a new sentence" item comes on every 2nd warm-up of a pattern, from its 2nd on

// ---- Small helpers ----

// "2026-10-31" plus 1 day = "2026-11-01". Calendar days, so month ends and clock changes do not matter.
function addDays(day, n) {
  const [year, month, date] = day.split("-").map(Number);
  return dayOf(new Date(year, month - 1, date + n));
}

function wordCount(text) {
  return String(text).trim().split(/\s+/).filter(Boolean).length;
}

// A sentence reduced to what matters for "the same sentence": no capitals, curly quotes, doubled
// spaces or final . ! ? (the same idea as normalize() in practice.js, kept here so this file never
// loads the database).
function plain(text) {
  return String(text)
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!?]+$/, "")
    .trim();
}

function sameAnswer(a, b) {
  return plain(a) === plain(b);
}

// ---- Which sentences can come back ----

// My old mistakes as sources: one per sentence and pattern, whatever the number of times it was saved.
// events = my ledger events, each with its database id. Only errors in real writing count (not practice,
// not correct uses), and only sentences of 3 to 40 words. A source is { id (the first event's id), pattern,
// sentence, date (the first mistake), words, fix }: words and fix (the wrong words and the right words)
// come from the newest event that saved both, or are "" when none did.
function warmupSources(events) {
  const groups = new Map();
  for (const event of events) {
    if (event.outcome !== "error" || !REAL_WRITING.includes(event.source) || typeof event.sentence !== "string") continue;
    const count = wordCount(event.sentence);
    if (count < MIN_WORDS || count > MAX_WORDS) continue;
    const key = event.pattern + "\u0000" + event.sentence;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(event);
  }
  const sources = [];
  for (const list of groups.values()) {
    const oldestFirst = [...list].sort((a, b) => new Date(a.date) - new Date(b.date) || a.id - b.id);
    const withWords = [...oldestFirst].reverse().find((event) => event.words && event.fix);
    sources.push({
      id: Math.min(...list.map((event) => event.id)),
      pattern: oldestFirst[0].pattern,
      sentence: oldestFirst[0].sentence,
      date: oldestFirst[0].date,
      words: withWords ? withWords.words : "",
      fix: withWords ? withWords.fix : "",
    });
  }
  return sources.sort((a, b) => a.id - b.id);
}

// When one sentence comes back. source = { id, date }; answers = my answers to it so far, in any order:
// [{ answeredAt (ISO), correct }]. Returns { dueDay ("YYYY-MM-DD", null when stopped), stopped, streak }
// where streak is the number of right answers in a row at the end.
function nextDue(source, answers) {
  const sorted = [...answers].sort((a, b) => new Date(a.answeredAt) - new Date(b.answeredAt));
  if (sorted.length === 0) return { dueDay: addDays(dayOf(source.date), FIRST_WAIT_DAYS), stopped: false, streak: 0 };
  const last = sorted[sorted.length - 1];
  let streak = 0;
  for (let i = sorted.length - 1; i >= 0 && sorted[i].correct; i--) streak++;
  if (streak === 0) return { dueDay: addDays(dayOf(last.answeredAt), WRONG_WAIT_DAYS), stopped: false, streak };
  if (streak > RIGHT_WAIT_DAYS.length) return { dueDay: null, stopped: true, streak };
  return { dueDay: addDays(dayOf(last.answeredAt), RIGHT_WAIT_DAYS[streak - 1]), stopped: false, streak };
}

// ---- Today's items ----

// The pattern the "write a new sentence" item is about, or null: the first pattern of today's items that
// had a warm-up before (a day on which one of its items was answered) and whose number of such days is
// odd (1, 3, 5 ...: today is its 2nd, 4th, 6th ... warm-up).
function ownPattern(items, answered, today) {
  for (const pattern of [...new Set(items.map((item) => item.pattern))]) {
    const days = new Set(answered.filter((h) => h.pattern === pattern && h.day < today).map((h) => h.day)).size;
    if (days >= 1 && days % OWN_EVERY === OWN_EVERY - 1) return pattern;
  }
  return null;
}

// Today's warm-up: up to WARMUP_ITEMS items, [] when nothing is due (and then there is no warm-up today).
// events = my ledger events with their ids; lessons = lessons.json; history = my answered warm-up items
// so far: [{ day (the warm-up's day), kind, pattern, eventId, answeredAt, correct }] (an item that was
// not answered is left out or has no answeredAt).
// An item is { n (1, 2, 3), kind: "find", pattern, eventId, sentence, words, fix, showFix } or
// { n, kind: "own", pattern }. showFix = show the wrong and the right words (a rote form the first time).
function pickItems({ events, lessons, history = [], now = new Date() }) {
  const today = dayOf(now);
  const answered = history.filter((h) => h && h.answeredAt);
  const answersOf = new Map(); // source id -> its answers
  for (const h of answered) {
    if (h.kind !== "find" || h.eventId === null || h.eventId === undefined) continue;
    if (!answersOf.has(h.eventId)) answersOf.set(h.eventId, []);
    answersOf.get(h.eventId).push({ answeredAt: h.answeredAt, correct: h.correct === true });
  }

  const sources = warmupSources(events);
  const items = [];
  const used = new Set(); // sentences already picked today (never the same sentence twice)
  for (const { pattern } of rankPatterns(events, lessons, now, { minErrors: MIN_ERRORS, statuses: STATUSES })) {
    if (items.length >= WARMUP_ITEMS) break;
    const due = [];
    for (const source of sources) {
      if (source.pattern !== pattern) continue;
      const when = nextDue(source, answersOf.get(source.id) || []);
      if (when.stopped || when.dueDay > today) continue;
      due.push({ source, dueDay: when.dueDay, asked: answersOf.has(source.id) });
    }
    // Sentences that come back first, the most overdue first; then new ones, the newest mistake first.
    due.sort((a, b) => {
      if (a.asked !== b.asked) return a.asked ? -1 : 1;
      if (a.asked) return a.dueDay.localeCompare(b.dueDay) || a.source.id - b.source.id;
      return new Date(b.source.date) - new Date(a.source.date) || b.source.id - a.source.id;
    });
    for (const { source, asked } of due) {
      if (items.length >= WARMUP_ITEMS) break;
      const key = plain(source.sentence);
      if (used.has(key)) continue;
      used.add(key);
      items.push({
        kind: "find",
        pattern: source.pattern,
        eventId: source.id,
        sentence: source.sentence,
        words: source.words,
        fix: source.fix,
        showFix: !asked && ROTE_PATTERNS.includes(source.pattern) && source.words !== "" && source.fix !== "",
      });
    }
  }
  if (items.length === 0) return [];

  const own = ownPattern(items, answered, today);
  if (own) {
    if (items.length >= WARMUP_ITEMS) items.pop();
    items.push({ kind: "own", pattern: own });
  }
  return items.map((item, i) => ({ n: i + 1, ...item }));
}

// ---- Checking an answer ----

// My old sentence with the wrong words replaced by the right words, or null when either is not known
// (or the wrong words are not in the sentence). item = { sentence, words, fix }.
function expectedSentence({ sentence, words, fix }) {
  if (typeof sentence !== "string" || !words || !fix) return null;
  const at = sentence.indexOf(words);
  if (at < 0) return null;
  return sentence.slice(0, at) + fix + sentence.slice(at + words.length);
}

// Where the right words are inside expectedSentence(item): { start, end }, or null.
function rightMark(item) {
  if (expectedSentence(item) === null) return null;
  const start = item.sentence.indexOf(item.words);
  return { start, end: start + item.fix.length };
}

module.exports = {
  WARMUP_ITEMS,
  FIRST_WAIT_DAYS,
  WRONG_WAIT_DAYS,
  RIGHT_WAIT_DAYS,
  MIN_WORDS,
  MAX_WORDS,
  MIN_ERRORS,
  STATUSES,
  ROTE_PATTERNS,
  OWN_EVERY,
  addDays,
  plain,
  sameAnswer,
  warmupSources,
  nextDue,
  pickItems,
  expectedSentence,
  rightMark,
};
