// The rules of the "Learn words" games. Pure code: no database, no AI.
//
// Each word in vocab/upgrades-C1.json is a weak word (or phrase) and the C1 word that can
// replace it. A word is only really yours when you can bring it back from memory and use it,
// so the games go in three steps, easiest first:
//   1. Get to know the words: meet them, pick, match, spot the weak word, build the sentence.
//      You choose or arrange. These help, but they do not count towards "learned".
//   2. Remember them: fill the gap and say it from the meaning. You TYPE the word.
//   3. Use them: rewrite a sentence with the word, upgrade a sentence I really wrote, write my
//      own sentence (the small model judges if the word is used well: learn-sentence.js).
// Word status:
// - new: I have never answered about it.
// - learning: I have answered, but not typed it right on enough different days.
// - learned: I answered right in a game that counts (typed, see COUNTING_GAMES) on 2 different
//   days. One lucky answer never counts.
// A learned word comes back for a review, after a longer wait each time (REVIEW_STEPS), so it
// stays with me.
// A list word goes into my word bank on its first saved answer (so Today and Free write find it
// and suggest it); every word I have started (practising or learned) gets the blue underline.
// A list word may also have "partners": whole phrases that go with the C1 word ("a substantial
// increase"). A phrase is learned best as one unit, so with partners "Fill the gap" hides the whole
// phrase and "Say it from memory" shows one with a gap (see "Partners" below). A word with no
// partners plays exactly as before.
const { dayOf } = require("./ladder");
const { findPhrase, phraseSpans } = require("./word-bank");
const { findWeakWords } = require("./public/upgrade-hints");
const { stem } = require("./task-validate");

const LEARNED_DAYS = 2; // right answers (in a game that counts) on this many different days make a word learned
const ROUND_SIZE = 5; // words in one round
// A learned word is due for a review this many days after its last typed answer. The wait grows
// with the days I typed it right: 2 days (just learned) -> 3, 3 days -> 7, 4 or more -> 21.
const REVIEW_STEPS = [3, 7, 21];
const MAX_REVIEWS_PER_ROUND = 2; // so new words keep coming
const MIN_NEW_WORDS_PER_ROUND = 2; // places kept for new words (my Word bank words first), so every round teaches something new
const REWRITE_MIN_SHARE = 0.6; // a rewrite has at least this share of the words of the weak sentence
const OWN_MIN_WORDS = 6; // my own sentence has at least this many words
const OWN_MAX_WORDS = 60; // and at most this many: it is one sentence, not an essay

const LEVELS = ["Easy", "Medium", "Hard", "Very hard"]; // level 1 to 4 of a game

// The steps, in the order I play them.
const STAGES = [
  { id: "know", title: "Get to know the words", about: "You choose or arrange. These help you notice the words, but they do not count towards “learned”." },
  { id: "remember", title: "Remember them", about: "You type the word from memory. Right answers on 2 different days make a word learned." },
  { id: "use", title: "Use them", about: "You write whole sentences with the words. This is how a word becomes part of your writing." },
];

// The games in the order I play them. level = 1 (easy) to 4 (very hard). counts = a right
// answer counts towards "learned". answers = the game sends answers (the "meet" cards only teach).
const GAME_LIST = [
  { id: "meet", stage: "know", level: 1, counts: false, answers: false, name: "Meet the words", about: "See each word with its meaning and an example sentence." },
  { id: "pick", stage: "know", level: 1, counts: false, answers: true, name: "Pick the stronger word", about: "Choose the C1 word that can replace a weak one." },
  { id: "match", stage: "know", level: 1, counts: false, answers: true, name: "Match pairs", about: "Match each C1 word to its meaning." },
  { id: "spot", stage: "know", level: 2, counts: false, answers: true, name: "Spot the weak word", about: "Find the word in a sentence that a C1 word can replace." },
  { id: "build", stage: "know", level: 2, counts: false, answers: true, name: "Build the sentence", about: "Put the words in order and see which words go with the C1 word." },
  { id: "gap", stage: "remember", level: 3, counts: true, answers: true, name: "Fill the gap", about: "Type the C1 word that fits the sentence." },
  { id: "recall", stage: "remember", level: 3, counts: true, answers: true, name: "Say it from memory", about: "Read the meaning and type the C1 word. No sentence to help you." },
  { id: "rewrite", stage: "use", level: 4, counts: true, answers: true, name: "Rewrite the sentence", about: "Write the whole sentence again with the stronger word." },
  { id: "mine", stage: "use", level: 4, counts: true, answers: true, name: "Upgrade your own writing", about: "Rewrite a sentence you really wrote, with the stronger word." },
  { id: "own", stage: "use", level: 4, counts: true, answers: true, name: "Write your own sentence", about: "Use the C1 word in a sentence about your own life. The coach checks it." },
];

const GAMES = GAME_LIST.filter((g) => g.answers).map((g) => g.id); // the games that send answers
const COUNTING_GAMES = GAME_LIST.filter((g) => g.counts).map((g) => g.id); // right answers here make a word learned

// The same text for comparing answers: no capitals, no spare spaces or end marks.
function sameText(a, b) {
  const clean = (s) =>
    String(s)
      .toLowerCase()
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/\s+/g, " ")
      .replace(/^[\s.,;!?]+|[\s.,;!?]+$/g, "");
  return clean(a) === clean(b);
}

// ---- Partners: whole phrases that go with the C1 word ----
// An item of vocab/upgrades-<level>.json may have `partners`: 2 or 3 whole phrases that hold the C1
// word, for example substantial -> ["a substantial increase", "a substantial amount"]. At least one
// of them stands, word for word, in the example sentence. With partners:
//   fill the gap   hides the WHOLE phrase of the example and asks for the phrase,
//   say it from memory   shows a partner with the C1 word hidden ("a ___ amount") and accepts the
//                  C1 word alone or a whole partner.
// Capitals, spaces, punctuation and an -s, -ed or -ing ending on the C1 word do not matter in an
// answer. Only phrases that really hold the C1 word count; an item with no usable partners plays as
// before.

// The words of a text with their place: letters, with ' or - inside a word, in lower case.
function wordsWithPlace(text) {
  const straight = String(text).replace(/[\u2018\u2019]/g, "'"); // one character for one, so the places stay right
  return [...straight.matchAll(/[A-Za-z]+(?:['-][A-Za-z]+)*/g)].map((m) => ({ word: m[0].toLowerCase(), start: m.index, end: m.index + m[0].length }));
}

// Where the C1 word (one word or a phrase like "contribute to") stands in a phrase: { start, end } or
// null. Its words must be next to each other (only spaces between them); an -s, -ed or -ing ending
// is fine ("mitigating" for "mitigate").
function findStrong(c1, phrase) {
  const wanted = wordsWithPlace(c1).map((w) => stem(w.word));
  if (wanted.length === 0) return null;
  const text = String(phrase);
  const words = wordsWithPlace(text);
  for (let i = 0; i + wanted.length <= words.length; i++) {
    const fits = wanted.every((stemmed, k) => stem(words[i + k].word) === stemmed && (k === 0 || /^\s+$/.test(text.slice(words[i + k - 1].end, words[i + k].start))));
    if (fits) return { start: words[i].start, end: words[i + wanted.length - 1].end };
  }
  return null;
}

// Where a phrase stands in a text, word for word: { start, end } or null. Capitals and the kind of
// space (a line break too) do not matter; the words and the punctuation between them must be the
// same ("and, moreover," is not "and moreover"); it must not start or end inside a word.
function findWords(text, phrase) {
  const straight = (s) => String(s).replace(/[\u2018\u2019]/g, "'"); // one character for one, so the places stay right
  const pieces = straight(phrase).trim().split(/\s+/).filter(Boolean);
  if (pieces.length === 0) return null;
  const first = /^[A-Za-z]/.test(pieces[0]) ? "(?<![A-Za-z])" : "";
  const last = /[A-Za-z]$/.test(pieces[pieces.length - 1]) ? "(?![A-Za-z])" : "";
  const regex = new RegExp(first + pieces.map((piece) => piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+") + last, "i");
  const found = regex.exec(straight(text));
  return found ? { start: found.index, end: found.index + found[0].length } : null;
}

// The partners of an item that can be used: text only, spaces tidied, no repeats, and each one holds
// the C1 word. No `partners`, an empty list or a list of the wrong kind means none.
function partnersOf(item) {
  const list = Array.isArray(item.partners) ? item.partners : [];
  const kept = [];
  for (const raw of list) {
    if (typeof raw !== "string") continue;
    const phrase = raw.trim().replace(/\s+/g, " ");
    if (phrase !== "" && findStrong(item.c1, phrase) !== null && !kept.some((k) => k.toLowerCase() === phrase.toLowerCase())) kept.push(phrase);
  }
  return kept;
}

// The partner that stands in the example sentence (word for word, any capitals): the first one in
// the list that does. { phrase, start, end } with the place in the example, or null.
function gapPartner(item) {
  if (typeof item.example !== "string") return null;
  for (const phrase of partnersOf(item)) {
    const place = findWords(item.example, phrase);
    if (place) return { phrase, ...place };
  }
  return null;
}

// Is the typed answer this phrase? Capitals, spaces and punctuation do not matter, and the C1 word
// may have an -s, -ed or -ing ending. Every other word must be exactly the same, in the same order.
function samePhrase(answer, phrase, c1) {
  const typed = wordsWithPlace(answer).map((w) => w.word);
  const wanted = wordsWithPlace(phrase).map((w) => w.word);
  if (typed.length === 0 || typed.length !== wanted.length) return false;
  const strong = new Set(wordsWithPlace(c1).map((w) => stem(w.word)));
  return wanted.every((word, i) => typed[i] === word || (strong.has(stem(word)) && stem(typed[i]) === stem(word)));
}

// "Say it from memory": one partner with the C1 word hidden ("a ___ amount"), or null when the item
// has no partners. It is a partner the gap did not use, so I meet two of them; else the first one.
function recallGapOf(item) {
  const list = partnersOf(item);
  if (list.length === 0) return null;
  const used = gapPartner(item);
  const phrase = list.find((p) => !used || p !== used.phrase) || list[0];
  const place = findStrong(item.c1, phrase);
  return phrase.slice(0, place.start) + "___" + phrase.slice(place.end);
}

// The right answer the page shows after an answer: the hidden phrase for "fill the gap" with
// partners, the C1 word otherwise.
function answerOf(item, game) {
  const hidden = game === "gap" ? gapPartner(item) : null;
  return hidden ? hidden.phrase : item.c1;
}

// answers = [{ game, correct, date }] for one word.
// Returns { status: "new" | "learning" | "learned", correctDays }. Only right answers in a
// game that counts (COUNTING_GAMES) give days; any answer makes a new word "learning".
function wordStatus(answers) {
  const list = Array.isArray(answers) ? answers : [];
  if (list.length === 0) return { status: "new", correctDays: 0 };
  const days = new Set(list.filter((a) => a.correct && COUNTING_GAMES.includes(a.game)).map((a) => dayOf(a.date)));
  return { status: days.size >= LEARNED_DAYS ? "learned" : "learning", correctDays: days.size };
}

// Where a word is on the one journey the pages show, in the same words everywhere:
//   new -> practising (answered, right on fewer than LEARNED_DAYS days) -> learned (you remember it)
//   -> owned (you used it right in your own writing on 2 different days: the Word bank rule).
// status = wordStatus().status; owned = the Word bank says the phrase is Owned.
function journeyOf(status, owned) {
  if (owned) return "owned";
  if (status === "learned") return "learned";
  if (status === "learning") return "practising";
  return "new";
}

// The date of the answer that made a word learned (its right answer on the LEARNED_DAYS-th
// different day), or null while it is not learned.
function learnedAt(answers) {
  const right = (Array.isArray(answers) ? answers : [])
    .filter((a) => a.correct && COUNTING_GAMES.includes(a.game))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const days = new Set();
  for (const a of right) {
    days.add(dayOf(a.date));
    if (days.size >= LEARNED_DAYS) return a.date;
  }
  return null;
}

// Whole days between two dates (calendar days, so a late night does not count as a new day).
function daysBetween(from, to) {
  const toUtc = (date) => {
    const d = new Date(date);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
  };
  return toUtc(to) - toUtc(from);
}

// How many days a learned word waits for its next review: it grows each time I get it right.
function reviewWait(correctDays) {
  const step = Math.max(0, Math.min(correctDays - LEARNED_DAYS, REVIEW_STEPS.length - 1));
  return REVIEW_STEPS[step];
}

// Is a learned word due for a review? Yes when my last answer in a game that counts was
// reviewWait() or more days ago, or was wrong on an earlier day (I forgot it, so it comes
// back tomorrow). A word that is not learned is never "due": it is still being learned.
function dueForReview(answers, today = new Date()) {
  const { status, correctDays } = wordStatus(answers);
  if (status !== "learned") return false;
  const counting = answers.filter((a) => COUNTING_GAMES.includes(a.game));
  const last = counting.reduce((latest, a) => (!latest || a.date > latest.date ? a : latest), null);
  if (!last) return false;
  const days = daysBetween(last.date, today);
  return days >= reviewWait(correctDays) || (!last.correct && days >= 1);
}

// Can the example sentence be turned into a gap exercise (it holds the C1 word)?
function hasGap(item) {
  return typeof item.example === "string" && item.example.trim() !== "" && gapOf(item).text.includes("___");
}

// Does the weak sentence hold one of the weak words (so "Rewrite the sentence" makes sense)?
function hasWeakSentence(item) {
  return typeof item.weakSentence === "string" && findWeakWords(item.weakSentence, [{ weak: item.weak, c1: item.c1 }]).length > 0;
}

// Which exercise the coach picks for a word in the round (code, so I do not have to choose).
// row = { item, kind, correctDays }, kind as in planRound():
//   "see"     a new word with a usable example: meet the card, then fill the gap,
//   "gap"     a word I am learning that I have never typed right yet, with a usable example,
//   "recall"  type the word from its meaning only: a new word with no example, or a word I am
//             learning (it has been typed right before, or has no example),
//   "mine"    a LIST word due for review, when a sentence I really wrote holds its weak word
//             (item.ownSentence, see learn-items.js); Word bank upgrades keep "rewrite" below,
//             because their weak sentence already is my own,
//   "rewrite" a word due for review, when it has a sentence with a weak word in it,
//   "own"     a word due for review otherwise: write my own sentence (the small model checks it).
function exerciseFor(row) {
  const { item, kind } = row;
  if (kind === "new") return hasGap(item) ? "see" : "recall";
  if (kind === "again") return (row.correctDays || 0) === 0 && hasGap(item) ? "gap" : "recall";
  if (item.ownSentence && !String(item.id).startsWith("bank-")) return "mine";
  return hasWeakSentence(item) ? "rewrite" : "own";
}

// The words for today's round, at most ROUND_SIZE, each with why it is there and which
// exercise it gets ({ item, kind, exercise }):
//   "again"  a word I am learning (I have not typed it right today),
//   "review" a learned word that is due (at most MAX_REVIEWS_PER_ROUND), or, when nothing else
//            is left, a learned word, the least recently answered first,
//   "new"    a word I have never answered about.
// Order: again, due reviews, new, again (already typed right today), the other learned words.
// The order of `items` decides between words of the same kind: put my own Word bank words first
// and they come before the list words. New words (my Word bank words first) always keep
// MIN_NEW_WORDS_PER_ROUND places, so every round teaches me something new and words I am still
// learning can never fill the whole round.
// answersById = { wordId: [{ game, correct, date }] }.
function planRound(items, answersById, today = new Date()) {
  const todayKey = dayOf(today);
  const rows = items.map((item) => {
    const answers = answersById[item.id] || [];
    const last = answers.reduce((latest, a) => (a.date > latest ? a.date : latest), "");
    const { status, correctDays } = wordStatus(answers);
    return {
      item,
      status,
      correctDays,
      doneToday: answers.some((a) => a.correct && COUNTING_GAMES.includes(a.game) && dayOf(a.date) === todayKey),
      due: dueForReview(answers, today),
      last,
    };
  });
  const byOldest = (a, b) => (a.last < b.last ? -1 : a.last > b.last ? 1 : 0);
  const learningOpen = rows.filter((r) => r.status === "learning" && !r.doneToday);
  const due = rows.filter((r) => r.due).sort(byOldest);
  // New words keep MIN_NEW_WORDS_PER_ROUND places, even when words I am learning would fill the
  // whole round. My Word bank words come first in `items`, so they are the ones kept.
  const kept = rows.filter((r) => r.status === "new").slice(0, MIN_NEW_WORDS_PER_ROUND);
  const fresh = rows.filter((r) => r.status === "new" && !kept.includes(r));
  const learningDone = rows.filter((r) => r.status === "learning" && r.doneToday);
  const learnedRest = rows.filter((r) => r.status === "learned" && !due.slice(0, MAX_REVIEWS_PER_ROUND).includes(r)).sort(byOldest);
  const plan = [
    ...learningOpen.map((r) => ({ row: r, kind: "again" })),
    ...due.slice(0, MAX_REVIEWS_PER_ROUND).map((r) => ({ row: r, kind: "review" })),
    ...fresh.map((r) => ({ row: r, kind: "new" })),
    ...learningDone.map((r) => ({ row: r, kind: "again" })),
    ...learnedRest.map((r) => ({ row: r, kind: "review" })),
  ];
  const head = plan.slice(0, ROUND_SIZE - kept.length);
  const firstNew = head.findIndex((p) => p.kind === "new");
  head.splice(firstNew === -1 ? head.length : firstNew, 0, ...kept.map((r) => ({ row: r, kind: "new" })));
  return head.map(({ row, kind }) => ({ item: row.item, kind, exercise: exerciseFor({ item: row.item, kind, correctDays: row.correctDays }) }));
}

// Only the words of today's round (see planRound for the order).
function pickRound(items, answersById, today = new Date()) {
  return planRound(items, answersById, today).map((r) => r.item);
}

function wordCount(text) {
  return String(text).trim().split(/\s+/).filter(Boolean).length;
}

// "Rewrite the sentence": the whole sentence again, with the C1 word in it (-s, -ed, -ing are
// fine) and the weak word gone. It must not be much shorter than the weak sentence.
function rewriteIsRight(item, text) {
  if (wordCount(item.weakSentence || "") === 0) return false; // no sentence to rewrite
  const needed = Math.ceil(wordCount(item.weakSentence) * REWRITE_MIN_SHARE);
  const weakLeft = findWeakWords(text, [{ weak: item.weak, c1: item.c1 }]).length;
  return wordCount(text) >= needed && findPhrase(item.c1, text) !== null && weakLeft === 0;
}

// "Write your own sentence", the first check (code, free): the C1 word is in it (-s, -ed, -ing
// are fine), it is a real sentence (OWN_MIN_WORDS to OWN_MAX_WORDS words) and it is not just the
// example. Only a sentence that passes goes on to the small model, which judges if the word is
// used well (learn-sentence.js). Code cannot judge that, so this is never enough on its own.
function ownIsRight(item, text) {
  return wordCount(text) >= OWN_MIN_WORDS && wordCount(text) <= OWN_MAX_WORDS && findPhrase(item.c1, text) !== null && !sameText(text, item.example);
}

// "Build the sentence": there can be more than one good order ("The new results demonstrate
// that ..." and "The results demonstrate that the new ..." are both fine), and code cannot judge
// grammar. The game is about which words go WITH the C1 word, so an order is right when it is
// the example's order, or when the C1 word keeps the same word before it and the same word
// after it as in the example.
function buildIsRight(item, answer) {
  if (!item.example) return false; // a Word bank word may have no example sentence
  if (sameText(answer, item.example)) return true;
  const tokens = (s) => String(s).toLowerCase().replace(/[‘’]/g, "'").match(/[a-z0-9]+(?:['-][a-z0-9]+)*/g) || [];
  const spans = phraseSpans(item.c1, item.example);
  if (spans.length === 0) return false;
  const before = tokens(item.example.slice(0, spans[0].start));
  const phrase = tokens(item.example.slice(spans[0].start, spans[spans.length - 1].end));
  const after = tokens(item.example.slice(spans[spans.length - 1].end));
  const built = tokens(answer);
  if (built.length !== before.length + phrase.length + after.length) return false;
  const at = built.findIndex((_, i) => phrase.every((p, k) => built[i + k] === p));
  if (at === -1) return false;
  const sameWord = (a, b) => a === b; // both undefined = nothing there (start or end of sentence)
  return sameWord(built[at - 1], before[before.length - 1]) && sameWord(built[at + phrase.length], after[0]);
}

// Is this answer right? The server checks, so the browser cannot just say "I was right".
// pick, gap, recall: the answer is the C1 word. match: the meaning. spot: the place (a number)
// of the tapped word in the weak sentence, which must be inside the weak word. build: the words
// in the order the learner built them, which must be the example sentence. rewrite and own: the
// learner's sentence (for own, only the code check: the route then asks the small model).
// With partners (see above): gap is the whole phrase that the example sentence has, and recall is
// the C1 word or any whole partner.
function checkAnswer(item, game, answer) {
  if (!GAMES.includes(game)) throw new Error("Unknown game: " + game);
  if (typeof answer !== "string") return false;
  if (game === "match") return sameText(answer, item.meaning);
  if (game === "build") return buildIsRight(item, answer);
  if (game === "rewrite") return rewriteIsRight(item, answer);
  if (game === "mine") return rewriteIsRight({ ...item, weakSentence: item.ownSentence || "" }, answer); // my own sentence, found by the server
  if (game === "own") return ownIsRight(item, answer);
  if (game === "spot") {
    const place = /^\d+$/.test(answer.trim()) ? Number(answer) : -1;
    return findWeakWords(item.weakSentence, [{ weak: item.weak, c1: item.c1 }]).some((w) => place >= w.start && place < w.end);
  }
  if (game === "gap") {
    const hidden = gapPartner(item);
    if (hidden) return samePhrase(answer, hidden.phrase, item.c1);
  }
  if (game === "recall") {
    const partners = partnersOf(item);
    if (partners.length > 0) return [item.c1, ...partners].some((phrase) => samePhrase(answer, phrase, item.c1));
  }
  return sameText(answer, item.c1); // pick, gap, recall
}

// The example sentence with the C1 word replaced by a gap: { text, firstLetter }. With partners the
// whole partner phrase of the example is the gap, and the answer also says how many words it has
// and where it stands: { text, firstLetter, words, mark: { start, end } }.
function gapOf(item) {
  const hidden = gapPartner(item);
  if (hidden) {
    const example = String(item.example);
    return {
      text: example.slice(0, hidden.start) + "___" + example.slice(hidden.end),
      firstLetter: wordsWithPlace(hidden.phrase)[0].word[0],
      words: wordsWithPlace(hidden.phrase).length,
      mark: { start: hidden.start, end: hidden.end },
    };
  }
  const words = item.c1.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
  const regex = new RegExp("(^|[^A-Za-z])" + words + "(?![A-Za-z])", "i");
  const text = String(item.example || "").replace(regex, (match, before) => before + "___");
  return { text, firstLetter: item.c1[0].toLowerCase() };
}

// The words I have started (practising or learned), as the browser needs them for the blue
// underline, each with its status so the tip can say "you are learning" or "you learned". A word
// I have never answered about gets no underline, and neither does a word with "underline": false
// (its weak word is too common to mark).
function startedUpgrades(items, answersById) {
  return items
    .map((item) => ({ item, status: wordStatus(answersById[item.id]).status }))
    .filter(({ item, status }) => item.underline !== false && status !== "new")
    .map(({ item, status }) => ({ id: item.id, weak: item.weak, c1: item.c1, meaning: item.meaning, status: status === "learned" ? "learned" : "practising" }));
}

module.exports = {
  LEARNED_DAYS,
  ROUND_SIZE,
  REVIEW_STEPS,
  MAX_REVIEWS_PER_ROUND,
  OWN_MIN_WORDS,
  OWN_MAX_WORDS,
  LEVELS,
  STAGES,
  GAME_LIST,
  GAMES,
  COUNTING_GAMES,
  sameText,
  wordStatus,
  journeyOf,
  learnedAt,
  dueForReview,
  exerciseFor,
  planRound,
  pickRound,
  checkAnswer,
  gapOf,
  partnersOf,
  recallGapOf,
  answerOf,
  startedUpgrades,
};
