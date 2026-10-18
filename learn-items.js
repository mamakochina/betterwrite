// Turns a phrase from my Word bank into a Learn item, so the Learn page can train MY words first.
// Pure code: no database, no AI. The rules of the games stay in learn-words.js.
//
// A Learn item has the same shape as a word of vocab/upgrades-C1.json:
//   { id, source, c1, meaning, weak, weakSentence, example, distractors, underline }
// A word upgrade from one of my checks gets MY sentence as the weak sentence and the matching
// sentence of the C1 version as the example, so "Use it" rewrites a sentence I really wrote.
const { phraseKey, findPhrase, sentencesOf } = require("./word-bank");
const { findWeakWords } = require("./public/upgrade-hints");

const TRAINABLE_SOURCES = ["upgrade", "core", "topic"]; // skill-card chips are templates; "learn" words are already list words
const MAX_WORDS = 5; // a longer phrase cannot be typed from memory
const DISTRACTORS = 2;
const OWN_SENTENCE_MIN_WORDS = 6; // a sentence of mine to upgrade is a real sentence...
const OWN_SENTENCE_MAX_WORDS = 40; // ...but not a very long one

// Can this Word bank phrase be trained? It needs a plain meaning, and it must be a short phrase
// that can be typed: no "..." gaps, no "a / b" choices, no brackets, no "+ grammar notes".
// row = a word bank entry from getBank(): { source, phrase, meaning }.
// Owned phrases are left out by the route, not here.
function isTrainable(row) {
  if (!row || !TRAINABLE_SOURCES.includes(row.source)) return false;
  const phrase = String(row.phrase || "").trim();
  if (phrase === "" || String(row.meaning || "").trim() === "") return false;
  if (/\.\.\.|…|\/|\(|\+/.test(phrase)) return false;
  return phrase.split(/\s+/).length <= MAX_WORDS;
}

// The word upgrade of one of my tries that gave this phrase: { attempt, upgrade } or null.
// attempts = getAttempts(userId). Found the same way as fillUpgradeFrom() in word-bank-store.js.
function findUpgradeTry(row, attempts) {
  const key = phraseKey(row.phrase);
  for (const attempt of attempts || []) {
    const list = attempt.result && Array.isArray(attempt.result.word_upgrade) ? attempt.result.word_upgrade : [];
    const upgrade = list.find((u) => typeof u.to === "string" && typeof u.from === "string" && u.from.trim() !== "" && phraseKey(u.to) === key);
    if (upgrade) return { attempt, upgrade };
  }
  return null;
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// The first sentence of a text that holds these words (any capitals), or "".
function sentenceWith(text, words) {
  const regex = new RegExp("(?<![a-z'’-])" + escapeRegex(words.trim().toLowerCase()).replace(/ +/g, "\\s+") + "(?![a-z'’])", "i");
  return sentencesOf(text || "").find((sentence) => regex.test(sentence)) || "";
}

// Two C1 words of the list that are NOT this phrase, the same two every time for the same row.
function pickDistractors(row, listItems) {
  const own = phraseKey(row.phrase);
  const pool = [...new Set((listItems || []).map((i) => i.c1))].filter((c1) => phraseKey(c1) !== own);
  if (pool.length === 0) return [];
  const start = (Number(row.id) || 0) * 7;
  const picked = [];
  for (let i = 0; i < pool.length && picked.length < DISTRACTORS; i++) picked.push(pool[(start + i) % pool.length]);
  return picked;
}

// One Word bank entry as a Learn item. attempts = getAttempts(userId); listItems = the words of
// vocab/upgrades-C1.json (only their C1 words are used, as wrong options).
// weakSentence and example are "" when they cannot be found: the page then picks other exercises.
function bankItem(row, attempts, listItems) {
  const weakFrom = String(row.upgradeFrom || "").trim();
  let weakSentence = "";
  let example = String(row.example || "").trim();
  if (row.source === "upgrade" || weakFrom !== "") {
    const found = findUpgradeTry(row, attempts);
    if (found) {
      weakSentence = sentenceWith(found.attempt.text, weakFrom || found.upgrade.from);
      const c1Text = found.attempt.result.c1_version ? found.attempt.result.c1_version.text : "";
      if (example === "" && typeof c1Text === "string") example = findPhrase(row.phrase, c1Text) || "";
    }
  }
  return {
    id: "bank-" + row.id,
    source: row.source,
    c1: String(row.phrase).trim(),
    meaning: row.meaning,
    weak: weakFrom !== "" ? [weakFrom] : [],
    weakSentence,
    example,
    distractors: pickDistractors(row, listItems),
    underline: false, // the blue underline for saved upgrades is drawn from the word bank, not from Learn
  };
}

// A sentence I really wrote that holds a weak word of this word: the NEWEST one, or "".
// texts = my past writing, newest first (strings). A sentence needs 6 to 40 words, and it must
// not hold the C1 word already.
function ownSentenceFor(item, texts) {
  const upgrade = [{ weak: item.weak || [], c1: item.c1 }];
  const words = (s) => s.split(/\s+/).filter(Boolean).length;
  for (const text of texts || []) {
    const found = sentencesOf(text || "").find(
      (sentence) => words(sentence) >= OWN_SENTENCE_MIN_WORDS && words(sentence) <= OWN_SENTENCE_MAX_WORDS && findWeakWords(sentence, upgrade).length > 0 && findPhrase(item.c1, sentence) === null
    );
    if (found) return found;
  }
  return "";
}

// The sentence of mine for "Upgrade your own writing": a word upgrade from one of my checks
// already has my sentence (its weak sentence); any other word looks in my past writing.
function ownSentenceOf(item, texts) {
  if (String(item.id).startsWith("bank-") && item.source === "upgrade" && item.weakSentence) return item.weakSentence;
  return ownSentenceFor(item, texts);
}

module.exports = { isTrainable, bankItem, ownSentenceFor, ownSentenceOf, TRAINABLE_SOURCES, MAX_WORDS };
