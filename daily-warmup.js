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
const { tagFitsChange } = require("./patterns");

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

// Adds a value to the list under a key of a map.
function addTo(map, key, value) {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(value);
}

// My old mistakes as sources: one per sentence and pattern, whatever the number of times it was saved.
// events = my ledger events, each with its database id. Only errors in real writing count (not practice,
// not correct uses), and only sentences of 3 to 40 words. A source is
// { id (the first event's id), pattern, sentence, date (the first mistake), words, fix, others, moreSlips }:
// - words and fix (the wrong words and the right words) come from the newest event of this tag that saved
//   both, or are "" when none did;
// - others = the other mistakes tagged on the same sentence, under any pattern, whose wrong and right words
//   were saved: [{ words, fix }], so the right version can fix them too;
// - moreSlips = true when the sentence has another tagged mistake whose right words were not saved (a tag of
//   another pattern, or other wrong words of this one), so the right version cannot fix everything.
// The same mistake saved again (the same wrong words, or an older event of this tag with no words at all)
// is not another mistake.
function warmupSources(events) {
  const bySentence = new Map(); // a sentence -> every mistake tagged on it, under any pattern
  const groups = new Map(); // a pattern and a sentence -> the events of that tag
  for (const event of events) {
    if (event.outcome !== "error" || !REAL_WRITING.includes(event.source) || typeof event.sentence !== "string") continue;
    const count = wordCount(event.sentence);
    if (count < MIN_WORDS || count > MAX_WORDS) continue;
    addTo(bySentence, event.sentence, event);
    addTo(groups, event.pattern + "\u0000" + event.sentence, event);
  }
  const oldestFirst = (a, b) => new Date(a.date) - new Date(b.date) || a.id - b.id;
  const newestFirst = (a, b) => oldestFirst(b, a);

  const sources = [];
  for (const list of groups.values()) {
    const first = [...list].sort(oldestFirst)[0];
    const withWords = [...list].sort(newestFirst).find((event) => event.words && event.fix);
    const words = withWords ? withWords.words : "";
    // A tag the saved fix shows is wrong (an a/an/the mistake whose fix changes no a, an or the) would make
    // the card say something untrue ("This sentence has a mistake with a, an or the"): that sentence is left out.
    if (withWords && !tagFitsChange(first.pattern, withWords.words, withWords.fix)) continue;
    const others = [];
    let moreSlips = false;
    for (const event of [...bySentence.get(first.sentence)].sort(newestFirst)) {
      if (words !== "" && event.words === words) continue; // this mistake, saved again
      if (event.words && event.fix) {
        if (!others.some((other) => other.words === event.words)) others.push({ words: event.words, fix: event.fix });
      } else if (event.words || event.pattern !== first.pattern) {
        moreSlips = true;
      }
    }
    sources.push({
      id: Math.min(...list.map((event) => event.id)),
      pattern: first.pattern,
      sentence: first.sentence,
      date: first.date,
      words,
      fix: withWords ? withWords.fix : "",
      others,
      moreSlips,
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
// so far: [{ day (the warm-up's day), kind, pattern, sentence (of a "find" item), eventId, answeredAt, correct }]
// (an item that was not answered is left out or has no answeredAt).
// A sentence has ONE schedule, whatever tag it was found under: an answer to it under any pattern counts, so a
// sentence tagged twice does not come back early under its other tag.
// An item is { n (1, 2, 3), kind: "find", pattern, eventId, sentence, words, fix, others, moreSlips, showFix,
// rightBefore } or { n, kind: "own", pattern }. showFix = show the wrong and the right words (a rote form the
// first time). rightBefore = my right answers in a row to this sentence on earlier days (the page says "it's
// sticking" after a right answer when there was one). words and fix are this item's own mistake; others and moreSlips are the rest of the sentence (see
// warmupSources()).
function pickItems({ events, lessons, history = [], now = new Date() }) {
  const today = dayOf(now);
  const answered = history.filter((h) => h && h.answeredAt);
  const answersOf = new Map(); // a sentence (plain) -> my answers to it
  for (const h of answered) {
    if (h.kind !== "find" || typeof h.sentence !== "string") continue;
    addTo(answersOf, plain(h.sentence), { answeredAt: h.answeredAt, correct: h.correct === true });
  }

  const sources = warmupSources(events);
  const items = [];
  const used = new Set(); // sentences already picked today (never the same sentence twice)
  for (const { pattern } of rankPatterns(events, lessons, now, { minErrors: MIN_ERRORS, statuses: STATUSES })) {
    if (items.length >= WARMUP_ITEMS) break;
    const due = [];
    for (const source of sources) {
      if (source.pattern !== pattern) continue;
      const key = plain(source.sentence);
      const when = nextDue(source, answersOf.get(key) || []);
      if (when.stopped || when.dueDay > today) continue;
      due.push({ source, key, dueDay: when.dueDay, asked: answersOf.has(key), streak: when.streak || 0 });
    }
    // Sentences that come back first, the most overdue first; then new ones, the newest mistake first.
    due.sort((a, b) => {
      if (a.asked !== b.asked) return a.asked ? -1 : 1;
      if (a.asked) return a.dueDay.localeCompare(b.dueDay) || a.source.id - b.source.id;
      return new Date(b.source.date) - new Date(a.source.date) || b.source.id - a.source.id;
    });
    for (const { source, key, asked, streak } of due) {
      if (items.length >= WARMUP_ITEMS) break;
      if (used.has(key)) continue;
      used.add(key);
      items.push({
        kind: "find",
        pattern: source.pattern,
        eventId: source.id,
        sentence: source.sentence,
        words: source.words,
        fix: source.fix,
        others: source.others,
        moreSlips: source.moreSlips,
        showFix: !asked && ROTE_PATTERNS.includes(source.pattern) && source.words !== "" && source.fix !== "",
        rightBefore: streak,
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

// My old sentence with only THIS item's wrong words replaced by the right words, or null when either is not
// known (or the wrong words are not in the sentence). item = { sentence, words, fix }.
function expectedSentence({ sentence, words, fix }) {
  if (typeof sentence !== "string" || !words || !fix) return null;
  const at = sentence.indexOf(words);
  if (at < 0) return null;
  return sentence.slice(0, at) + fix + sentence.slice(at + words.length);
}

// My old sentence with every fix that is known: this item's own fix and the saved fixes of the other mistakes
// tagged on the same sentence (item.others), so the right version never shows another slip as right. Each fix
// replaces its wrong words where they first come in the OLD sentence; one that cannot be applied (its words are
// not there, or they overlap an earlier fix) is left out. Returns { text, marks, complete }: marks = where the
// right words are in text ([{ start, end }]), complete = false when an other fix was left out. null when this
// item's own fix is not known.
function fixedSentence(item) {
  const { sentence, words, fix } = item;
  if (typeof sentence !== "string" || !words || !fix) return null;
  const own = sentence.indexOf(words);
  if (own < 0) return null;
  const spans = [{ start: own, end: own + words.length, fix }];
  let complete = true;
  for (const other of item.others || []) {
    const start = other.words && other.fix ? sentence.indexOf(other.words) : -1;
    const end = start + (other.words || "").length;
    if (start < 0 || spans.some((span) => start < span.end && end > span.start)) {
      complete = false;
      continue;
    }
    spans.push({ start, end, fix: other.fix });
  }
  spans.sort((a, b) => a.start - b.start);
  let text = "";
  let at = 0;
  const marks = [];
  for (const span of spans) {
    text += sentence.slice(at, span.start);
    marks.push({ start: text.length, end: text.length + span.fix.length });
    text += span.fix;
    at = span.end;
  }
  return { text: text + sentence.slice(at), marks, complete };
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
  fixedSentence,
};