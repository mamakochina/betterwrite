// The web routes for the Learn words games. server.js hands requests to handleLearnRoute().
//   GET  /api/learn          -> today's round (5 words with everything the games need, why each
//                               is there, which exercise it gets and where it comes from), the games
//                               in order with their level, and my words
//   POST /api/learn/answer   -> one answer { wordId, game, answer, practice }; the server says if it is
//                               right. practice: true is a second chance, it is checked but not saved
//   GET  /api/learn/learned  -> the words I have learned, for the blue underline in my writing
// No AI for the games, except "Write your own sentence": the small model judges if I used the word
// well (learn-sentence.js, one tiny call, logged in ai_calls). The list is in vocab/upgrades-C1.json.
// My own Word bank phrases come first in the round (learn-items.js turns them into Learn items,
// ids "bank-<row id>"). A list word goes into my word bank (source "learn") on my first saved
// answer about it, so Today's task check and Free write find it in my own writing and judge it,
// and Today suggests it under "Try to use". Only a LEARNED word gets the blue underline.
// A list word may have `partners` (whole phrases that go with the C1 word, see learn-words.js): the
// page gets them and shows them, "Fill the gap" hides the whole phrase of the example, and "Say it
// from memory" shows one with a gap. A word with no partners, and every Word bank word, works as before.
const { AnalysisError } = require("./analyze");
const { wordStatus, journeyOf, learnedAt, planRound, exerciseFor, checkAnswer, gapOf, partnersOf, recallGapOf, answerOf, startedUpgrades, GAMES, GAME_LIST, STAGES, LEVELS, LEARNED_DAYS, REVIEW_STEPS, OWN_MIN_WORDS, OWN_MAX_WORDS } = require("./learn-words");
const { isTrainable, bankItem, ownSentenceOf } = require("./learn-items");
const { findSmallThings } = require("./small-things");
const { saveAnswer, getAnswers } = require("./learn-store");
const { savePhrase, getBank, fillUpgradeFrom } = require("./word-bank-store");
const { getAttempts } = require("./task-store");
const { getAnalysisTexts } = require("./ledger-store");
const { savedUpgradeHints, phraseStatus, phraseKey } = require("./word-bank");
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

// A word of my Word bank has an id like "bank-12"; a word of the list has an id like "up-...".
const isBankItem = (item) => String(item.id).startsWith("bank-");

// Where the word comes from: "writing" (a word upgrade from one of my checks), "bank" (another
// Word bank phrase) or "list" (the level's word list: "From the B2 word list"), and a plain line
// that says so. level = "C1" or "B2".
function sourceOf(item, level) {
  if (!isBankItem(item)) return { source: "list", sourceLine: "From the " + level + " word list" };
  if (item.source !== "upgrade") return { source: "bank", sourceLine: "From your Word bank" };
  const from = item.weak[0];
  return { source: "writing", sourceLine: from ? "From your writing: “" + from + "” → " + item.c1 : "From your writing" };
}

const BANK_ORDER = ["upgrade", "core", "topic"]; // which Word bank words a round takes first

// My trainable Word bank phrases as Learn items: word upgrades from my own checks first (the
// words my writing needs), then core phrases, then topic words; oldest saved first in each.
// Each item also says if the phrase is Owned (an Owned phrase is already mine, so it is not
// practised). Old upgrades without their weak word get it filled in first (once), like on the
// Word bank page.
function myBankItems(listItems) {
  const attempts = getAttempts(currentUserId());
  fillUpgradeFrom(currentUserId(), attempts);
  return getBank(currentUserId())
    .filter(isTrainable)
    .sort((a, b) => BANK_ORDER.indexOf(a.source) - BANK_ORDER.indexOf(b.source))
    .map((row) => ({ item: bankItem(row, attempts, listItems), owned: phraseStatus(row.uses) === "owned" }));
}

// My past writing as texts, newest first: Today tasks (every try) and Free write checks.
// "Upgrade your own writing" takes its sentences from here. Read-only.
function myWritingTexts() {
  const tries = getAttempts(currentUserId()).map((a) => ({ date: a.date, text: a.text }));
  const checks = getAnalysisTexts(currentUserId());
  return [...tries, ...checks].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).map((w) => w.text);
}

// One word as the page needs it: the card, the gap sentence, the weak sentence with the weak
// word marked, and the wrong options for the games. A Word bank word may have no example or
// no weak sentence: then gap and weakMark are null.
// partners = the whole phrases that go with the C1 word ([] when it has none, and always for a
// Word bank word); recallGap = one of them with the C1 word hidden, for "Say it from memory" (null
// when there are none). With partners the gap also says how many words the hidden phrase has
// (words) and where it stands in the example (mark).
function wordView(item, answers, owned, level) {
  const weak = findWeakWords(item.weakSentence, [{ weak: item.weak, c1: item.c1 }])[0];
  const own = findWeakWords(item.ownSentence || "", [{ weak: item.weak, c1: item.c1 }])[0];
  return {
    id: item.id,
    weak: item.weak,
    c1: item.c1,
    meaning: item.meaning,
    example: item.example,
    weakSentence: item.weakSentence,
    weakMark: weak ? { start: weak.start, end: weak.end } : null,
    ownSentence: item.ownSentence || "",
    ownMark: own ? { start: own.start, end: own.end } : null,
    underline: item.underline !== false,
    gap: item.example ? gapOf(item) : null,
    partners: partnersOf(item),
    recallGap: recallGapOf(item),
    distractors: item.distractors,
    ...wordStatus(answers),
    journey: journeyOf(wordStatus(answers).status, owned),
    ...sourceOf(item, level),
  };
}

// Puts a list word into my word bank (source "learn", its first weak word as upgradeFrom). Saving
// twice is harmless: a phrase is saved once. Used on my first saved answer about the word, and on
// the Learn page for words I practised before the bank took a word on its first answer.
function saveListWord(item) {
  return savePhrase(currentUserId(), { phrase: item.c1, meaning: item.meaning, example: item.example, source: "learn", upgradeFrom: item.weak[0] });
}

// The games in the order I play them, with their level, as the page draws them.
function gamesView(level) {
  return GAME_LIST.map((game, index) => ({
    id: game.id,
    order: index + 1,
    stage: game.stage,
    name: game.name,
    about: game.about.replace(/\bC1\b/g, level), // "the C1 word" is "the B2 word" on the B2 list
    level: game.level,
    levelName: LEVELS[game.level - 1],
    counts: game.counts,
  }));
}

// GET /api/learn
// Round: my Word bank words (not Owned yet) come first, then the list words. A list word that
// is also a saved phrase of mine and has no answers yet is left out, so it is not there twice.
// counts = the list only (as before). path = where my words are on the way to my own writing,
// over Word bank and list words together, each word in one place only:
//   practising = answered, but not learned yet; learned = typed right on 2 days;
//   owned = Word bank phrases that are Owned (used right in Today or Free write on 2 days).
function page(content) {
  const level = content.curriculum.level; // "C1" or "B2": the page says it ("From the B2 word list")
  const listItems = content.upgradeWords.items;
  const answers = getAnswers(currentUserId());
  const mine = myBankItems(listItems);
  const bankItems = mine.filter((m) => !m.owned).map((m) => m.item);
  const bankKeys = new Set(mine.map((m) => phraseKey(m.item.c1)));
  const freshList = listItems.filter((item) => !bankKeys.has(phraseKey(item.c1)) || (answers[item.id] || []).length > 0);
  const texts = myWritingTexts();
  const status = (item) => wordStatus(answers[item.id]);
  const count = (name) => listItems.filter((item) => status(item).status === name).length;

  const ownedKeys = new Set(
    getBank(currentUserId())
      .filter((e) => (isTrainable(e) || e.source === "learn") && phraseStatus(e.uses) === "owned")
      .map((e) => phraseKey(e.phrase))
  );
  const withAnswers = [...mine.map((m) => m.item), ...listItems].filter((item) => status(item).status !== "new");
  for (const item of listItems) if (status(item).status !== "new") saveListWord(item);
  const isOwned = (item) => ownedKeys.has(phraseKey(item.c1));
  const notOwned = withAnswers.filter((item) => !ownedKeys.has(phraseKey(item.c1)));

  return {
    level,
    learnedDays: LEARNED_DAYS,
    reviewAfterDays: REVIEW_STEPS[0], // the first wait; the page does not need the others
    reviewSteps: REVIEW_STEPS,
    ownMinWords: OWN_MIN_WORDS,
    ownMaxWords: OWN_MAX_WORDS,
    levels: LEVELS,
    stages: STAGES,
    games: gamesView(level),
    round: planRound([...bankItems, ...freshList], answers).map(({ item, kind }) => {
      const withOwn = { ...item, ownSentence: ownSentenceOf(item, texts) }; // a sentence of mine, for "mine"
      const view = wordView(withOwn, answers[item.id], isOwned(item), level);
      return { ...view, kind, exercise: exerciseFor({ item: withOwn, kind, correctDays: view.correctDays }) };
    }),
    counts: { total: listItems.length, learned: count("learned"), learning: count("learning"), new: count("new") },
    path: {
      practising: notOwned.filter((item) => status(item).status === "learning").length,
      learned: notOwned.filter((item) => status(item).status === "learned").length,
      owned: ownedKeys.size,
    },
    words: withAnswers.map((item) => ({
      id: item.id,
      weak: item.weak[0] || "",
      c1: item.c1,
      meaning: item.meaning,
      ...status(item),
      journey: journeyOf(status(item).status, isOwned(item)),
      learnedAt: learnedAt(answers[item.id]),
      source: sourceOf(item, level).source,
    })),
  };
}

// POST /api/learn/answer -> { correct, answer, meaning, example, status, journey, correctDays, justLearned, notes, practice,
//                              judged, reason, howToFix }
// A second chance (practice: true) is checked like any answer but not saved, because I have
// already seen the right answer: it only helps me remember, it never counts.
// notes = quiet small things in a sentence I wrote (a capital letter, a full stop).
// "Write your own sentence": code checks the basics first (free). Only a sentence that passes goes
// to the small model (judged: true, with reason and howToFix); it is right only when the model says
// "correct". If the model cannot answer, nothing is saved and the page says to try again.
async function answer(body, content, ai) {
  const listItems = content.upgradeWords.items;
  // A word of the list, or one of my own Word bank phrases ("bank-<row id>", only mine).
  const item = String(body.wordId).startsWith("bank-")
    ? myBankItems(listItems).map((m) => m.item).find((i) => i.id === body.wordId)
    : listItems.find((i) => i.id === body.wordId);
  if (!item) throw new AnalysisError("That word is not in the list. Reload the page.", 400);
  if (!GAMES.includes(body.game)) throw new AnalysisError("Unknown game.", 400);
  const practice = body.practice === true;
  const before = wordStatus(getAnswers(currentUserId())[item.id]);
  let checked = item;
  if (body.game === "mine") {
    // The sentence is found again on the server, never taken from the browser.
    checked = { ...item, ownSentence: ownSentenceOf(item, myWritingTexts()) };
    if (checked.ownSentence === "") throw new AnalysisError("No sentence of yours uses this word yet.", 400);
  }
  let correct = checkAnswer(checked, body.game, body.answer);
  let judgement = null;
  if (body.game === "own" && correct) {
    checkDailyLimit(currentUserId());
    judgement = await judgeOwnSentence(ai.askModel, { item, text: body.answer, level: getProfile(currentUserId()), goal: content.curriculum.level, userId: currentUserId(), wordId: item.id });
    correct = judgement.verdict === "correct";
    logUsage(currentUserId(), "action", "learn_sentence_checked", { wordId: item.id, verdict: judgement.verdict });
  }
  if (!practice) saveAnswer(currentUserId(), item.id, body.game, correct);
  const after = wordStatus(getAnswers(currentUserId())[item.id]);
  const justLearned = before.status !== "learned" && after.status === "learned";
  if (!practice && !isBankItem(item)) saveListWord(item); // on the first saved answer; a Word bank word is already there
  const owned = getBank(currentUserId()).some((e) => phraseKey(e.phrase) === phraseKey(item.c1) && phraseStatus(e.uses) === "owned");
  const writesSentence = body.game === "rewrite" || body.game === "mine" || body.game === "own";
  const notes = writesSentence && typeof body.answer === "string" ? findSmallThings(body.answer).map((t) => t.howToFix) : [];
  return {
    correct,
    answer: answerOf(item, body.game), // the C1 word; for a gap with partners, the phrase that was hidden
    meaning: item.meaning,
    example: item.example,
    status: after.status,
    journey: journeyOf(after.status, owned),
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
// Every word I have started in Learn (practising or learned, each with its status), plus the word
// upgrades I saved from checks (with their Learn status when I have answered about them): all get
// the blue underline. A word I have never answered about is not underlined.
function learned(content) {
  const answers = getAnswers(currentUserId());
  const fromLearn = startedUpgrades(content.upgradeWords.items, answers);
  const statusOf = (entry) => {
    const st = wordStatus(answers["bank-" + entry.id]).status;
    return st === "new" ? "saved" : st === "learned" ? "learned" : "practising";
  };
  const fromBank = savedUpgradeHints(getBank(currentUserId()), fromLearn.map((u) => u.c1), statusOf);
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
