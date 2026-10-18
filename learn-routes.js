// The web routes for the Learn words games. server.js hands requests to handleLearnRoute().
//   GET  /api/learn          -> today's round (5 words with everything the games need, and why each
//                               is there), the games in order with their level, and my words
//   POST /api/learn/answer   -> one answer { wordId, game, answer, practice }; the server says if it is
//                               right. practice: true is a second chance, it is checked but not saved
//   GET  /api/learn/learned  -> the words I have learned, for the blue underline in my writing
// No AI for the games, except "Write your own sentence": the small model judges if I used the word
// well (learn-sentence.js, one tiny call, logged in ai_calls). The list is in vocab/upgrades-C1.json. A word I have just learned (right on 2
// different days) is also saved in my word bank, so the task check and Free write can see
// whether I use it in my own writing.
const { AnalysisError } = require("./analyze");
const { wordStatus, planRound, checkAnswer, gapOf, learnedUpgrades, GAMES, GAME_LIST, STAGES, LEVELS, LEARNED_DAYS, REVIEW_AFTER_DAYS, OWN_MIN_WORDS, OWN_MAX_WORDS } = require("./learn-words");
const { findSmallThings } = require("./small-things");
const { saveAnswer, getAnswers } = require("./learn-store");
const { savePhrase, getBank } = require("./word-bank-store");
const { savedUpgradeHints } = require("./word-bank");
const { findWeakWords } = require("./public/upgrade-hints");
const { judgeOwnSentence } = require("./learn-sentence");
const { getProfile } = require("./profile"); // my target level sets the English of the reason
const { checkDailyLimit } = require("./cost-guard");
const { logUsage, logRouteError } = require("./usage-log");
const { currentUserId } = require("./people");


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

// The games in the order I play them, with their level, as the page draws them.
function gamesView() {
  return GAME_LIST.map((game, index) => ({
    id: game.id,
    order: index + 1,
    stage: game.stage,
    name: game.name,
    about: game.about,
    level: game.level,
    levelName: LEVELS[game.level - 1],
    counts: game.counts,
  }));
}

// GET /api/learn
function page(content) {
  const items = content.upgradeWords.items;
  const answers = getAnswers(currentUserId());
  const status = (item) => wordStatus(answers[item.id]);
  const count = (name) => items.filter((item) => status(item).status === name).length;
  return {
    learnedDays: LEARNED_DAYS,
    reviewAfterDays: REVIEW_AFTER_DAYS,
    ownMinWords: OWN_MIN_WORDS,
    ownMaxWords: OWN_MAX_WORDS,
    levels: LEVELS,
    stages: STAGES,
    games: gamesView(),
    round: planRound(items, answers).map(({ item, kind }) => ({ ...wordView(item, answers[item.id]), kind })),
    counts: { total: items.length, learned: count("learned"), learning: count("learning"), new: count("new") },
    words: items
      .filter((item) => status(item).status !== "new")
      .map((item) => ({ id: item.id, weak: item.weak[0], c1: item.c1, meaning: item.meaning, ...status(item) })),
  };
}

// POST /api/learn/answer -> { correct, answer, meaning, example, status, correctDays, justLearned, notes, practice,
//                              judged, reason, howToFix }
// A second chance (practice: true) is checked like any answer but not saved, because I have
// already seen the right answer: it only helps me remember, it never counts.
// notes = quiet small things in a sentence I wrote (a capital letter, a full stop).
// "Write your own sentence": code checks the basics first (free). Only a sentence that passes goes
// to the small model (judged: true, with reason and howToFix); it is right only when the model says
// "correct". If the model cannot answer, nothing is saved and the page says to try again.
async function answer(body, content, ai) {
  const item = content.upgradeWords.items.find((i) => i.id === body.wordId);
  if (!item) throw new AnalysisError("That word is not in the list. Reload the page.", 400);
  if (!GAMES.includes(body.game)) throw new AnalysisError("Unknown game.", 400);
  const practice = body.practice === true;
  const before = wordStatus(getAnswers(currentUserId())[item.id]);
  let correct = checkAnswer(item, body.game, body.answer);
  let judgement = null;
  if (body.game === "own" && correct) {
    checkDailyLimit(currentUserId());
    judgement = await judgeOwnSentence(ai.askModel, { item, text: body.answer, level: getProfile(currentUserId()), userId: currentUserId(), wordId: item.id });
    correct = judgement.verdict === "correct";
    logUsage(currentUserId(), "action", "learn_sentence_checked", { wordId: item.id, verdict: judgement.verdict });
  }
  if (!practice) saveAnswer(currentUserId(), item.id, body.game, correct);
  const after = wordStatus(getAnswers(currentUserId())[item.id]);
  const justLearned = before.status !== "learned" && after.status === "learned";
  if (justLearned) {
    savePhrase(currentUserId(), { phrase: item.c1, meaning: item.meaning, example: item.example, source: "learn", upgradeFrom: item.weak[0] });
  }
  const writesSentence = body.game === "rewrite" || body.game === "own";
  const notes = writesSentence && typeof body.answer === "string" ? findSmallThings(body.answer).map((t) => t.howToFix) : [];
  return {
    correct,
    answer: item.c1,
    meaning: item.meaning,
    example: item.example,
    status: after.status,
    correctDays: after.correctDays,
    justLearned,
    notes,
    practice,
    judged: judgement !== null,
    reason: judgement ? judgement.reason : "",
    howToFix: judgement ? judgement.howToFix : "",
  };
}

// GET /api/learn/learned
function learned(content) {
  // The words learned in Learn, plus the word upgrades I saved from checks: both get the blue underline.
  const fromLearn = learnedUpgrades(content.upgradeWords.items, getAnswers(currentUserId()));
  const fromBank = savedUpgradeHints(getBank(currentUserId()), fromLearn.map((u) => u.c1));
  return { upgrades: [...fromLearn, ...fromBank] };
}

// Returns true if the request was for one of our routes (and has been answered).
// content = { upgradeWords, ... }.
function handleLearnRoute(request, response, urlPath, readBody, content, ai) {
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
      sendJson(response, 200, await answer(body, content, ai));
    } catch (error) {
      logRouteError(currentUserId(), urlPath, error);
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
