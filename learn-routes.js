// The web routes for the Learn words games. server.js hands requests to handleLearnRoute().
//   GET  /api/learn          -> today's round (5 words with everything the games need) and my words
//   POST /api/learn/answer   -> one answer { wordId, game, answer }; the server says if it is right
//   GET  /api/learn/learned  -> the words I have learned, for the blue underline in my writing
// No AI: the whole list is in vocab/upgrades-C1.json. A word I have just learned (right on 2
// different days) is also saved in my word bank, so the task check and Free write can see
// whether I use it in my own writing.
const { AnalysisError } = require("./analyze");
const { wordStatus, pickRound, checkAnswer, gapOf, learnedUpgrades, GAMES, LEARNED_DAYS } = require("./learn-words");
const { saveAnswer, getAnswers } = require("./learn-store");
const { savePhrase } = require("./word-bank-store");
const { findWeakWords } = require("./public/upgrade-hints");
const { logRouteError } = require("./usage-log");

const USER_ID = 1; // the only user until we add login

function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

// One word as the page needs it: the card, the gap sentence, the weak sentence with the weak
// word marked, and the wrong options for the games.
function wordView(item, answers) {
  const weak = findWeakWords(item.weakSentence, [{ weak: item.weak, c1: item.c1 }])[0];
  return {
    id: item.id,
    weak: item.weak,
    c1: item.c1,
    meaning: item.meaning,
    example: item.example,
    weakSentence: item.weakSentence,
    weakMark: weak ? { start: weak.start, end: weak.end } : null,
    underline: item.underline !== false,
    gap: gapOf(item),
    distractors: item.distractors,
    ...wordStatus(answers),
  };
}

// GET /api/learn
function page(content) {
  const items = content.upgradeWords.items;
  const answers = getAnswers(USER_ID);
  const status = (item) => wordStatus(answers[item.id]);
  const count = (name) => items.filter((item) => status(item).status === name).length;
  return {
    learnedDays: LEARNED_DAYS,
    round: pickRound(items, answers).map((item) => wordView(item, answers[item.id])),
    counts: { total: items.length, learned: count("learned"), learning: count("learning"), new: count("new") },
    words: items
      .filter((item) => status(item).status !== "new")
      .map((item) => ({ id: item.id, weak: item.weak[0], c1: item.c1, meaning: item.meaning, ...status(item) })),
  };
}

// POST /api/learn/answer -> { correct, answer, meaning, status, correctDays, justLearned }
function answer(body, content) {
  const item = content.upgradeWords.items.find((i) => i.id === body.wordId);
  if (!item) throw new AnalysisError("That word is not in the list. Reload the page.", 400);
  if (!GAMES.includes(body.game)) throw new AnalysisError("Unknown game.", 400);
  const before = wordStatus(getAnswers(USER_ID)[item.id]);
  const correct = checkAnswer(item, body.game, body.answer);
  saveAnswer(USER_ID, item.id, body.game, correct);
  const after = wordStatus(getAnswers(USER_ID)[item.id]);
  const justLearned = before.status !== "learned" && after.status === "learned";
  if (justLearned) {
    savePhrase(USER_ID, { phrase: item.c1, meaning: item.meaning, example: item.example, source: "learn", upgradeFrom: item.weak[0] });
  }
  return { correct, answer: item.c1, meaning: item.meaning, status: after.status, correctDays: after.correctDays, justLearned };
}

// GET /api/learn/learned
function learned(content) {
  return { upgrades: learnedUpgrades(content.upgradeWords.items, getAnswers(USER_ID)) };
}

// Returns true if the request was for one of our routes (and has been answered).
// content = { upgradeWords, ... }.
function handleLearnRoute(request, response, urlPath, readBody, content) {
  const isGet = request.method === "GET" && (urlPath === "/api/learn" || urlPath === "/api/learn/learned");
  const isPost = request.method === "POST" && urlPath === "/api/learn/answer";
  if (!isGet && !isPost) return false;

  (async () => {
    try {
      if (isGet) {
        sendJson(response, 200, urlPath === "/api/learn" ? page(content) : learned(content));
        return;
      }
      const body = JSON.parse(await readBody(request));
      if (typeof body !== "object" || body === null) throw new AnalysisError("Send a JSON object.", 400);
      sendJson(response, 200, answer(body, content));
    } catch (error) {
      logRouteError(USER_ID, urlPath, error);
      if (error instanceof SyntaxError) {
        sendJson(response, 400, { error: "That request was not valid JSON." });
      } else if (typeof error.status === "number") {
        sendJson(response, error.status, { error: error.message });
      } else {
        console.error("Unexpected error:", error);
        sendJson(response, 500, { error: "Something went wrong on the server. Check the server window." });
      }
    }
  })();
  return true;
}

module.exports = { handleLearnRoute };
