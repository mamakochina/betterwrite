// The daily warm-up on the Today page ("fix your own slips"): saves today's warm-up, checks each
// answer and saves it. It connects daily-warmup.js (what comes back and when: pure code), the
// small-model judges (warmup-ai.js for an old sentence, practice.js for "write a new sentence") and
// the database (the daily_warmups table and the ledger's practice events).
//
// One warm-up per user per day, made on the first visit of the day when something is due, and kept:
// the same 3 items come back after a reload. An answer is saved as ONE "practice" event in the
// session "warmup-<id>" (ledger.js rules do not change) and inside the warm-up row, which the spacing
// reads. Checking is code first: the right sentence (my old one with every fix that is known put in, or only
// this item's fix) is right with no AI call; anything else goes to the small model. A check the AI could
// not do is never a wrong answer: nothing is saved and my answer stays on the page.
const crypto = require("node:crypto");
const db = require("./db");
const { LESSONS, gradeAnswer } = require("./practice");
const { getEventsWithIds, savePracticeEvent } = require("./ledger-store");
const { dayOf } = require("./ladder");
const { pickItems, expectedSentence, fixedSentence, sameAnswer, plain } = require("./daily-warmup");
const { AnalysisError } = require("./analyze");
const { MAX_ANSWER_CHARS } = require("./warmup-ai");
const { getProfile } = require("./profile");
const { logUsage } = require("./usage-log");

const CANNOT_CHECK = "That could not be checked just now. Your answer is still here, so press Check again in a moment.";
const SAME_SENTENCE = "That is still your old sentence. Find the slip and change it.";

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const rowOf = (userId, id) => db.prepare("SELECT * FROM daily_warmups WHERE user_id = ? AND id = ?").get(userId, String(id));

// ---- What the browser may see ----

// One item as the page gets it. The wrong and the right words are only sent when they are meant to be
// seen: a rote form the first time (showFix), or once the item is answered. Where the slip is never
// goes out before that, so "find it" stays a real exercise. showFix itself is sent for such an item
// (also after the answer), so the page can say "Fix the slip" instead of "Find the slip".
function itemView(item) {
  const entry = LESSONS[item.pattern];
  const view = { n: item.n, kind: item.kind, pattern: item.pattern, title: capitalize(entry.title), rule: (entry.warmup && entry.warmup.rule) || entry.lesson.pattern, find: (entry.warmup && entry.warmup.find) || "a mistake", answered: Boolean(item.answeredAt) };
  if (item.kind === "own") view.prompt = entry.quiz.own;
  else view.sentence = item.sentence;
  if (item.kind === "find" && item.showFix) view.showFix = true;

  if (!view.answered) {
    if (item.kind === "find" && item.showFix && item.sentence.includes(item.words)) {
      const start = item.sentence.indexOf(item.words);
      view.mark = { start, end: start + item.words.length };
      view.fix = item.fix;
    }
    return view;
  }
  view.answer = item.answer;
  view.correct = item.correct === true;
  view.rightBefore = Number.isInteger(item.rightBefore) ? item.rightBefore : 0; // a warm-up made before this field: 0
  view.note = item.note || "";
  if (item.kind === "find") {
    // The right version has every fix that is known for the sentence (this item's and the saved ones of the
    // other mistakes tagged on it), so it never shows another slip as right. moreSlips = the sentence has
    // another slip that is not fixed here: the page says so.
    const fixed = fixedSentence(item);
    if (fixed !== null) {
      view.rightVersion = fixed.text;
      view.rightMarks = fixed.marks;
      if (item.moreSlips === true || !fixed.complete) view.moreSlips = true;
    }
  }
  return view;
}

// The whole warm-up as the page gets it: { id, day, state ("open", "done" or "skipped"), shown (the page told
// me it drew the card, see markShown()), total, answered, right, items }. Each item has its own pattern, title
// and rule: a warm-up can have sentences of more than one pattern.
function view(row) {
  const items = JSON.parse(row.items);
  const answered = items.filter((item) => item.answeredAt);
  return {
    id: row.id,
    day: row.day,
    state: row.skipped_at ? "skipped" : answered.length === items.length ? "done" : "open",
    shown: Boolean(row.shown_at),
    total: items.length,
    answered: answered.length,
    right: answered.filter((item) => item.correct).length,
    items: items.map(itemView),
  };
}

// ---- Making today's warm-up ----

// My answered items so far, for the spacing: [{ day, kind, pattern, sentence, eventId, answeredAt, correct }]. The
// spacing follows the sentence (see pickItems()), so every answer carries it.
function historyOf(userId) {
  const history = [];
  for (const row of db.prepare("SELECT day, items FROM daily_warmups WHERE user_id = ? ORDER BY day").all(userId)) {
    for (const item of JSON.parse(row.items)) {
      if (!item.answeredAt) continue;
      history.push({ day: row.day, kind: item.kind, pattern: item.pattern, sentence: item.sentence, eventId: item.eventId, answeredAt: item.answeredAt, correct: item.correct === true });
    }
  }
  return history;
}

// Today's warm-up, made on the first call of the day when sentences are due, or null when none are.
// The same warm-up comes back on every call of that day, answered or not, skipped or not.
function dailyWarmupFor(userId, now = new Date()) {
  const day = dayOf(now);
  let row = db.prepare("SELECT * FROM daily_warmups WHERE user_id = ? AND day = ?").get(userId, day);
  if (!row) {
    const items = pickItems({ events: getEventsWithIds(userId), lessons: LESSONS, history: historyOf(userId), now });
    if (items.length === 0) return null;
    const id = crypto.randomUUID();
    const made = db
      .prepare("INSERT OR IGNORE INTO daily_warmups (id, user_id, day, created_at, items) VALUES (?, ?, ?, ?, ?)")
      .run(id, userId, day, new Date(now).toISOString(), JSON.stringify(items));
    row = db.prepare("SELECT * FROM daily_warmups WHERE user_id = ? AND day = ?").get(userId, day);
  }
  return view(row);
}

// POST /api/today/warmup/seen { id } -> { ok: true }. The Today page says it drew the card, once per warm-up,
// so that "warmup_shown" in the problem log means "the card was on screen". The warm-up itself is made by
// GET /api/today, which other pages (Progress) call too, so making it proves nothing. Only the first call for
// a warm-up logs; asking again changes nothing.
function markShown(userId, body, now = new Date()) {
  const row = rowOf(userId, body.id);
  if (!row) throw new AnalysisError("That warm-up was not found. Reload the page.", 404);
  const first = db.prepare("UPDATE daily_warmups SET shown_at = ? WHERE id = ? AND user_id = ? AND shown_at IS NULL").run(new Date(now).toISOString(), row.id, userId);
  if (Number(first.changes) === 1) {
    const items = JSON.parse(row.items);
    logUsage(userId, "action", "warmup_shown", {
      warmupId: row.id,
      items: items.length,
      patterns: [...new Set(items.map((item) => item.pattern))],
      own: items.filter((item) => item.kind === "own").length,
      showFix: items.filter((item) => item.showFix).length,
    });
  }
  return { ok: true };
}

// ---- Answering ----

// Code first: the answer is right when it is my old sentence with every known fix put in, or with only THIS
// item's fix (capitals, spaces and the final full stop do not matter), and not yet when it is the old sentence
// again, unchanged. Anything else is not for code to decide: the small model judges it, and it ignores slips
// that are not this item's. Returns { correct, note, by: "code" } or null.
function checkByCode(item, answer) {
  const everything = fixedSentence(item);
  const onlyThis = expectedSentence(item);
  if ((everything !== null && sameAnswer(answer, everything.text)) || (onlyThis !== null && sameAnswer(answer, onlyThis))) {
    return { correct: true, note: "", by: "code" };
  }
  if (sameAnswer(answer, item.sentence)) return { correct: false, note: SAME_SENTENCE, by: "code" };
  return null;
}

// A check the AI could not do: it goes to the problem log, and the page says it could not be checked.
function cannotCheck(userId, error, item) {
  logUsage(userId, "error", "warmup_judge", { message: error && error.message ? String(error.message) : String(error), status: error && error.status, pattern: item.pattern, kind: item.kind });
  return new AnalysisError(CANNOT_CHECK, 502);
}

// The verdict on one answer: { correct, note, by } or, for an own sentence that does not use the pattern
// at all, { avoided: true, note } (I may try again, nothing is saved).
async function judge(userId, item, answer, ai) {
  if (item.kind === "own") {
    let graded;
    try {
      graded = await gradeAnswer({ pattern: item.pattern, step: "own", answer }, ai.askModel, getProfile(userId), userId);
    } catch (error) {
      if (error && error.status === 400) throw new AnalysisError(error.message, 400); // "Write a full sentence."
      throw cannotCheck(userId, error, item);
    }
    if (graded.outcome === "avoided") return { avoided: true, note: graded.feedback };
    // The page says "Right." or "Not yet." itself: only the comment is kept.
    return { correct: graded.outcome === "correct", note: graded.feedback.replace(/^(Correct|Not quite)\.\s*/, ""), by: "ai" };
  }
  const byCode = checkByCode(item, answer);
  if (byCode) return byCode;
  try {
    // The judge gets the wrong words and the saved right words, so it judges THOSE words in my answer and takes
    // any other right fix too ('around the stadium' as well as 'of the stadium').
    const [judged] = await ai.judgeAnswers([{ pattern: item.pattern, sentence: item.sentence, words: item.words, fix: item.fix }], [answer], userId);
    return { correct: judged.correct, note: judged.note, by: "ai" };
  } catch (error) {
    throw cannotCheck(userId, error, item);
  }
}

// POST /api/today/warmup/answer { id, n, answer } -> { item, warmup } (item = the answered item as the page
// gets it, warmup = the whole warm-up), or { avoided: true, note, item } for an own sentence that did not
// use the pattern. ai = { judgeAnswers, askModel }.
async function answerItem(userId, body, ai, now = new Date()) {
  const row = rowOf(userId, body.id);
  if (!row) throw new AnalysisError("That warm-up was not found. Reload the page.", 404);
  const n = Number(body.n);
  const item = Number.isInteger(n) ? JSON.parse(row.items)[n - 1] : undefined;
  if (!item) throw new AnalysisError("That sentence was not found. Reload the page.", 404);
  if (row.skipped_at) throw new AnalysisError("You skipped this warm-up for today.", 409);
  if (item.answeredAt) throw new AnalysisError("You already answered this sentence.", 409);
  const answer = typeof body.answer === "string" ? body.answer.trim() : "";
  if (answer === "") throw new AnalysisError("Type your sentence first.", 400);
  if (answer.length > MAX_ANSWER_CHARS) throw new AnalysisError("That answer is too long.", 400);

  const verdict = await judge(userId, item, answer, ai);
  if (verdict.avoided) return { avoided: true, note: verdict.note, item: itemView(item) };

  // Save: the answer in the warm-up (read again, because the AI took time) and one practice event.
  const date = new Date(now).toISOString();
  let saved;
  db.exec("BEGIN");
  try {
    const fresh = rowOf(userId, body.id);
    const items = JSON.parse(fresh.items);
    if (items[n - 1].answeredAt) throw new AnalysisError("You already answered this sentence.", 409);
    Object.assign(items[n - 1], { answer, correct: verdict.correct, by: verdict.by, note: verdict.note, answeredAt: date });
    db.prepare("UPDATE daily_warmups SET items = ? WHERE id = ? AND user_id = ?").run(JSON.stringify(items), fresh.id, userId);
    savePracticeEvent(userId, { pattern: item.pattern, sentence: answer, outcome: verdict.correct ? "correct" : "error", sessionId: "warmup-" + fresh.id, date });
    db.exec("COMMIT");
    saved = rowOf(userId, body.id);
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  const warmup = view(saved);
  logUsage(userId, "action", "warmup_answered", {
    warmupId: saved.id,
    n,
    kind: item.kind,
    pattern: item.pattern,
    correct: verdict.correct,
    by: verdict.by,
    // For the question "is a rote form recalled once its words are no longer shown?": were the wrong and
    // the right words shown with this sentence, and how many times has this sentence been answered (this one included).
    showFix: item.showFix === true,
    appearance: item.kind === "find" ? historyOf(userId).filter((h) => h.kind === "find" && typeof h.sentence === "string" && plain(h.sentence) === plain(item.sentence)).length : null,
    answered: warmup.answered,
    right: warmup.right,
    total: warmup.total,
  });
  return { item: warmup.items[n - 1], warmup };
}

// POST /api/today/warmup/skip { id } -> { warmup }: "Skip today" folds today's warm-up; it comes back
// tomorrow (its sentences are still due, so the next day's warm-up takes them again). A finished or
// already skipped warm-up stays as it is.
function skipWarmup(userId, body, now = new Date()) {
  const row = rowOf(userId, body.id);
  if (!row) throw new AnalysisError("That warm-up was not found. Reload the page.", 404);
  const before = view(row);
  if (before.state !== "open") return { warmup: before };
  db.prepare("UPDATE daily_warmups SET skipped_at = ? WHERE id = ? AND user_id = ?").run(new Date(now).toISOString(), row.id, userId);
  const warmup = view(rowOf(userId, body.id));
  logUsage(userId, "action", "warmup_skipped", { warmupId: row.id, answered: warmup.answered, right: warmup.right, total: warmup.total });
  return { warmup };
}

module.exports = { dailyWarmupFor, markShown, answerItem, skipWarmup, checkByCode, itemView, CANNOT_CHECK, SAME_SENTENCE };
