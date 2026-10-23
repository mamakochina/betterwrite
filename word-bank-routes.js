// The web routes for the word bank. server.js hands requests to handleWordBankRoute().
//   GET  /api/words        -> the word bank page: my phrases with status ("partners": the phrases a Learn
//                             list word goes with), and the core list (no AI)
//   POST /api/words/save   -> saves one phrase to my bank (no AI)
//   POST /api/words/topic  -> the 6 "Words for this topic" (no AI for a curriculum topic;
//                             one small-model call the first time for my own topic)
//   POST /api/words/more   -> "More words": 6 new words for the same topic (one small-model call
//                             the first time a set is made, free after; more-topic-words.js)
// A phrase can only be saved from a place the app showed it: the core list, a skill card's
// useful language, the words for a topic, or a check's word upgrade. The server looks the
// phrase up there, so the meaning and example always come from our own files.
const { AnalysisError } = require("./analyze");
const { checkOwnTopic } = require("./ladder");
const { bankPage, phraseKey, partnerLookup, sentencesOf } = require("./word-bank");
const { savePhrase, getBank, getOwnTopicWords, getMoreTopicWords, fillUpgradeFrom } = require("./word-bank-store");
const { getAttempts } = require("./task-store");
const { wordsForTopic, builtInWords } = require("./topic-words");
const { moreWordsForTopic, MAX_MORE_SETS } = require("./more-topic-words");
const { wordStatus } = require("./learn-words");
const { getAnswers } = require("./learn-store");
const { logRouteError, logUsage } = require("./usage-log");
const { currentUserId } = require("./people");


function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

// A core list phrase with the same words (any capitals), as a phrase to save, or null.
function coreEntry(coreWords, phrase) {
  const item = coreWords.items.find((i) => phraseKey(i.phrase) === phraseKey(phrase));
  return item ? { phrase: item.phrase, meaning: item.meaning, example: item.example, source: "core", groupId: item.group } : null;
}

// What to save for a request, looked up where the app showed the phrase.
// body = { source: "core", id } | { source: "skill", skillId, phrase } |
//        { source: "topic", topic, phrase } | { source: "upgrade", taskId, phrase }
function findSavable(body, { curriculum, coreWords, topicWords }) {
  const notFound = () => new AnalysisError("That phrase is not one the app showed you. Reload the page.", 400);

  if (body.source === "core") {
    const item = coreWords.items.find((i) => i.id === body.id);
    if (!item) throw notFound();
    return coreEntry(coreWords, item.phrase);
  }

  if (body.source === "skill") {
    const skill = curriculum.skills.find((s) => s.id === body.skillId);
    if (!skill || !skill.usefulLanguage.includes(body.phrase)) throw notFound();
    // A useful-language phrase that is also in the core list is saved as the core phrase,
    // with its meaning and example.
    return coreEntry(coreWords, body.phrase) || { phrase: body.phrase, source: "skill", skillId: skill.id };
  }

  if (body.source === "topic") {
    if (typeof body.topic !== "string") throw notFound();
    // The first 6 words, then every "More words" set made for this topic at this level.
    const first = builtInWords(topicWords, body.topic) || getOwnTopicWords(currentUserId(), body.topic) || [];
    const words = [...first, ...getMoreTopicWords(currentUserId(), curriculum.level, body.topic).flat()];
    const word = words.find((w) => w.phrase === body.phrase);
    if (!word) throw notFound();
    return coreEntry(coreWords, word.phrase) || { phrase: word.phrase, meaning: word.meaning, source: "topic", topic: body.topic };
  }

  if (body.source === "upgrade") {
    const tries = getAttempts(currentUserId()).filter((a) => a.taskId === body.taskId);
    const upgrade = tries
      .flatMap((a) => (a.result && Array.isArray(a.result.word_upgrade) ? a.result.word_upgrade : []))
      .find((u) => u.to === body.phrase);
    if (!upgrade) throw notFound();
    const core = coreEntry(coreWords, upgrade.to);
    return core ? { ...core, upgradeFrom: upgrade.from } : { phrase: upgrade.to, meaning: upgrade.meaning, source: "upgrade", upgradeFrom: upgrade.from };
  }

  // Words of the one-step-up version (task-stepup.js): only a "to" of a change of a try that passed. The
  // sentence of the version that holds the words is the example.
  if (body.source === "stepup") {
    const passed = getAttempts(currentUserId()).filter((a) => a.taskId === body.taskId && a.passed);
    const version = passed.map((a) => a.result && a.result.step_up).find((v) => v && Array.isArray(v.changes) && v.changes.some((c) => c.to === body.phrase));
    if (!version) throw notFound();
    const example = sentencesOf(version.text).find((s) => s.includes(body.phrase)) || "";
    return { phrase: body.phrase, example, source: "stepup", skillId: passed[0].skillId };
  }

  throw new AnalysisError("Unknown source.", 400);
}

// How a saved phrase stands in the Learn games, for the Word bank page: its list word (same
// words) or its own "bank-<id>" word, whichever I have answered about more. null = never answered.
function learnStatusOf(userId, listItems) {
  const answers = getAnswers(userId);
  const listIds = new Map(listItems.map((i) => [phraseKey(i.c1), i.id]));
  return (entry) => {
    const found = [listIds.get(phraseKey(entry.phrase)), "bank-" + entry.id]
      .filter(Boolean)
      .map((id) => wordStatus(answers[id]))
      .filter((st) => st.status !== "new")
      .sort((a, b) => b.correctDays - a.correctDays);
    return found[0] || null;
  };
}

// POST /api/words/save -> { phrase, alreadySaved }
function save(body, content) {
  const { entry, alreadySaved } = savePhrase(currentUserId(), findSavable(body, content));
  return { phrase: entry.phrase, alreadySaved };
}

// The topic as the app uses it: a curriculum topic as it is, my own topic checked and tidied.
function topicName(body, topicWords) {
  if (typeof body.topic !== "string") throw new AnalysisError("Send a topic.", 400);
  if (builtInWords(topicWords, body.topic)) return body.topic;
  const own = checkOwnTopic(body.topic);
  if (own.error) throw new AnalysisError(own.error, 400);
  return own.topic;
}

// Each word with whether it is in my word bank already.
function withSaved(words) {
  const saved = new Set(getBank(currentUserId()).map((e) => phraseKey(e.phrase)));
  return words.map((w) => ({ ...w, saved: saved.has(phraseKey(w.phrase)) }));
}

// POST /api/words/topic { topic, free? } -> { topic, words: [{ phrase, meaning, saved }] }
// free: true never calls the model (the "Words that could do this job" chips under a vocabulary point,
// COACHING-CHECK S4): a curriculum topic gives its words, my own topic gives them only when they were
// written and saved before, else an empty list.
async function topic(body, { curriculum, topicWords }, ai) {
  const name = topicName(body, topicWords);
  const words = body.free === true && !builtInWords(topicWords, name) ? getOwnTopicWords(currentUserId(), name) || [] : await wordsForTopic(topicWords, name, ai.askModel, currentUserId(), curriculum);
  return { topic: name, words: withSaved(words) };
}

// POST /api/words/more { topic, set } -> { topic, set, last, words: [{ phrase, meaning, saved }] }
// set = the set wanted: 1 to MAX_MORE_SETS for new words, 0 for the first 6 again. The answer's set
// is the one given (a set that would skip one gives the next new set instead); last = no newer set.
async function more(body, { curriculum, topicWords }, ai) {
  const name = topicName(body, topicWords);
  if (!Number.isInteger(body.set) || body.set < 0 || body.set > MAX_MORE_SETS) throw new AnalysisError("Send a set from 0 to " + MAX_MORE_SETS + ".", 400);
  const { set, last, words } = await moreWordsForTopic(topicWords, name, body.set, ai.askModel, currentUserId(), curriculum);
  logUsage(currentUserId(), "action", "more_words", { topic: name, set });
  return { topic: name, set, last, words: withSaved(words) };
}

const POST_ROUTES = { "/api/words/save": save, "/api/words/topic": topic, "/api/words/more": more };

// Returns true if the request was for one of our routes (and has been answered).
// content = { curriculum, coreWords, topicWords }; ai holds { askModel }.
function handleWordBankRoute(request, response, urlPath, readBody, content, ai) {
  const isGet = request.method === "GET" && urlPath === "/api/words";
  const isPost = request.method === "POST" && POST_ROUTES[urlPath] !== undefined;
  if (!isGet && !isPost) return false;

  (async () => {
    try {
      if (isGet) {
        fillUpgradeFrom(currentUserId(), getAttempts(currentUserId())); // old upgrades: find the words they replaced, once
        // level = "C1" or "B2": the core list is this level's ("Core B2 phrases"), my phrases are all mine.
        // A phrase that is a Learn list word of this level also gets the phrases it goes with (`partners`).
        const listItems = content.upgradeWords.items;
        const page = bankPage(getBank(currentUserId()), content.curriculum, content.coreWords, learnStatusOf(currentUserId(), listItems), partnerLookup(listItems));
        sendJson(response, 200, { level: content.curriculum.level, ...page });
        return;
      }
      const body = JSON.parse(await readBody(request));
      if (typeof body !== "object" || body === null) throw new AnalysisError("Send a JSON object.", 400);
      sendJson(response, 200, await POST_ROUTES[urlPath](body, content, ai));
    } catch (error) {
      logRouteError(currentUserId(), urlPath, error);
      if (error instanceof SyntaxError) {
        sendJson(response, 400, { error: "That request was not valid JSON." });
      } else if (typeof error.status === "number") {
        sendJson(response, error.status, { error: error.message }); // AnalysisError, GuidedFixError, or "too long" from readBody
      } else {
        console.error("Unexpected error:", error);
        sendJson(response, 500, { error: "Something went wrong on the server. Check the server window." });
      }
    }
  })();
  return true;
}

module.exports = { handleWordBankRoute };
