// The rules of the "Learn words" games. Pure code: no database, no AI.
//
// Each word in vocab/upgrades-C1.json is a weak word (or phrase) and the C1 word that can
// replace it. I learn a word by answering about it in the games (pick, gap, match).
// - new: I have never answered about it.
// - learning: I have answered, but not right on enough different days.
// - learned: I answered right on 2 different days (one lucky answer never counts).
// Only learned words get the blue underline in my writing and go into my word bank.
const { dayOf } = require("./ladder");

const LEARNED_DAYS = 2; // right answers on this many different days make a word learned
const ROUND_SIZE = 5; // words in one round
const GAMES = ["pick", "gap", "match"]; // the games that count (the "meet" cards only teach)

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

// answers = [{ game, correct, date }] for one word.
// Returns { status: "new" | "learning" | "learned", correctDays }.
function wordStatus(answers) {
  const list = Array.isArray(answers) ? answers : [];
  const days = new Set(list.filter((a) => a.correct).map((a) => dayOf(a.date)));
  if (list.length === 0) return { status: "new", correctDays: 0 };
  return { status: days.size >= LEARNED_DAYS ? "learned" : "learning", correctDays: days.size };
}

// The words for today's round, at most ROUND_SIZE (items in file order):
// 1. words I am learning that I have not answered right today (their next day),
// 2. new words,
// 3. words I am learning that I already answered right today,
// 4. learned words, the least recently answered first (a review when nothing else is left).
// answersById = { wordId: [{ game, correct, date }] }.
function pickRound(items, answersById, today = new Date()) {
  const todayKey = dayOf(today);
  const rows = items.map((item) => {
    const answers = answersById[item.id] || [];
    const last = answers.reduce((latest, a) => (a.date > latest ? a.date : latest), "");
    return {
      item,
      status: wordStatus(answers).status,
      doneToday: answers.some((a) => a.correct && dayOf(a.date) === todayKey),
      last,
    };
  });
  const learningOpen = rows.filter((r) => r.status === "learning" && !r.doneToday);
  const fresh = rows.filter((r) => r.status === "new");
  const learningDone = rows.filter((r) => r.status === "learning" && r.doneToday);
  const learned = rows.filter((r) => r.status === "learned").sort((a, b) => (a.last < b.last ? -1 : a.last > b.last ? 1 : 0));
  return [...learningOpen, ...fresh, ...learningDone, ...learned].slice(0, ROUND_SIZE).map((r) => r.item);
}

// Is this answer right? Games "pick" and "gap": the answer is the C1 word. "match": the answer
// is the word's meaning. The server checks, so the browser cannot just say "I was right".
function checkAnswer(item, game, answer) {
  if (!GAMES.includes(game)) throw new Error("Unknown game: " + game);
  if (typeof answer !== "string") return false;
  return sameText(answer, game === "match" ? item.meaning : item.c1);
}

// The example sentence with the C1 word replaced by a gap: { text, firstLetter }.
function gapOf(item) {
  const words = item.c1.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
  const regex = new RegExp("(^|[^A-Za-z])" + words + "(?![A-Za-z])", "i");
  const text = item.example.replace(regex, (match, before) => before + "___");
  return { text, firstLetter: item.c1[0].toLowerCase() };
}

// The words I have learned, as the browser needs them for the blue underline. A word with
// "underline": false (its weak word is too common to mark) is learned but not underlined.
function learnedUpgrades(items, answersById) {
  return items
    .filter((item) => item.underline !== false && wordStatus(answersById[item.id]).status === "learned")
    .map((item) => ({ id: item.id, weak: item.weak, c1: item.c1, meaning: item.meaning }));
}

module.exports = { LEARNED_DAYS, ROUND_SIZE, GAMES, sameText, wordStatus, pickRound, checkAnswer, gapOf, learnedUpgrades };
