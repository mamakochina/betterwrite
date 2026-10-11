// The word bank rules: finding saved phrases in my writing, each phrase's status, and which
// phrases the Today page suggests. Pure code: no database, no AI.
//
// Status (CLAUDE.md, "Word bank"):
// - Saved: I saved it and have not used it yet.
// - Tried: I used it at least once in my writing (right or wrong).
// - Owned: I used it correctly in 2 sessions on 2 different days.
// One session = one task (all its tries). Code finds the phrases in my text; the task check
// only says whether each one is used correctly.
const { stem } = require("./task-validate");
const { dayOf } = require("./ladder");

const OWNED_DAYS = 2; // correct uses on this many different days make a phrase Owned
const OWNED_SESSIONS = 2; // ... in at least this many different sessions
const MAX_TRY_TO_USE = 2; // "try to use" phrases shown under the task
const WORDS_PER_TOPIC = 6; // "Words for this topic"
const MAX_TOPIC_WORD_WORDS = 6; // longest topic word the small model may write (in words)

// Words a phrase may start with that my text does not have to repeat:
// "a return policy" is found in "our return policy", "be attributable to" in "is attributable to".
const SKIPPED_START = new Set(["a", "an", "the", "be"]);

// The same phrase written with other capitals or spaces is the same phrase.
function phraseKey(phrase) {
  return String(phrase).trim().replace(/\s+/g, " ").toLowerCase();
}

// The words of a text, in order, lower case: letters, with ' or - inside a word.
function wordsOf(text) {
  return (text.toLowerCase().replace(/[’‘]/g, "'").match(/[a-z]+(?:['-][a-z]+)*/g) || []);
}

// What to look for in my text, from a phrase as it is written in the files.
// Returns a list of parts that must all appear, in order, in one sentence. Each part is a list
// of word choices: [["rise", "declin"], ["in"]] means "rise in" or "decline in" (word endings
// already removed).
// - "..." separates the parts: "not only ... but also" -> two parts.
// - "a / b" is a choice between the single words on each side: "widen / narrow the gap".
// - Notes in brackets and grammar notes after "+" are left out: "address (a problem)",
//   "Having + past participle ...".
function phrasePattern(phrase) {
  const clean = String(phrase)
    .replace(/\([^)]*\)/g, " ")
    .replace(/\+[^.,/]*/g, " ")
    .replace(/\s*\/\s*/g, " / ");
  const parts = [];
  for (const piece of clean.split(/\.\.\.|…/)) {
    const part = [];
    let choice = false; // the last token was a slash: the next word joins the previous choice
    for (const token of piece.split(/\s+/)) {
      if (token === "/") {
        choice = part.length > 0;
        continue;
      }
      const words = wordsOf(token).map(stem);
      if (words.length === 0) continue;
      if (choice) part[part.length - 1].push(words[0]);
      else part.push([words[0]]);
      for (const extra of words.slice(1)) part.push([extra]);
      choice = false;
    }
    // A leading "a", "the" or "be" (with no choice) does not have to match.
    while (part.length > 1 && part[0].length === 1 && SKIPPED_START.has(part[0][0])) part.shift();
    if (part.length > 0) parts.push(part);
  }
  return parts;
}

// My text cut into sentences (each ends at . ! or ?), without the spaces around them.
function sentencesOf(text) {
  return (String(text).match(/[^.!?]+[.!?]*/g) || []).map((s) => s.trim()).filter(Boolean);
}

// Where a part starts in a list of word stems, at or after "from". -1 = not found.
function findPart(stems, part, from) {
  for (let i = from; i + part.length <= stems.length; i++) {
    if (part.every((choices, j) => choices.includes(stems[i + j]))) return i;
  }
  return -1;
}

// The first sentence of my text that holds the phrase, or null. Capitals and simple endings
// (-s, -ed, -ing) do not matter; the words must be next to each other.
function findPhrase(phrase, text) {
  const pattern = phrasePattern(phrase);
  if (pattern.length === 0) return null;
  for (const sentence of sentencesOf(text)) {
    const stems = wordsOf(sentence).map(stem);
    let at = 0;
    const found = pattern.every((part) => {
      const i = findPart(stems, part, at);
      if (i === -1) return false;
      at = i + part.length;
      return true;
    });
    if (found) return sentence;
  }
  return null;
}

// The saved phrases I used in a text: [{ id, phrase, sentence }], in the bank's order.
// bank = [{ id, phrase, ... }].
function findPhraseUses(bank, text) {
  const found = [];
  for (const entry of bank) {
    const sentence = findPhrase(entry.phrase, text);
    if (sentence) found.push({ id: entry.id, phrase: entry.phrase, sentence });
  }
  return found;
}

// "saved", "tried" or "owned". uses = [{ sessionId, date, correct }].
function phraseStatus(uses) {
  if (!Array.isArray(uses) || uses.length === 0) return "saved";
  const correct = uses.filter((u) => u.correct);
  const days = new Set(correct.map((u) => dayOf(u.date)));
  const sessions = new Set(correct.map((u) => u.sessionId));
  return days.size >= OWNED_DAYS && sessions.size >= OWNED_SESSIONS ? "owned" : "tried";
}

// Up to 2 phrases to try in today's task: Saved or Tried (not Owned), from a word group linked
// to the skill (or saved from this skill's card), oldest saved first.
// bank = [{ id, phrase, meaning, groupId, skillId, savedAt, uses }]; coreWords = vocab/C1.json.
function pickTryToUse(bank, coreWords, skillId) {
  const groups = new Set(coreWords.groups.filter((g) => g.skills.includes(skillId)).map((g) => g.id));
  return bank
    .filter((e) => groups.has(e.groupId) || e.skillId === skillId)
    .filter((e) => phraseStatus(e.uses) !== "owned")
    .sort((a, b) => (a.savedAt < b.savedAt ? -1 : a.savedAt > b.savedAt ? 1 : a.id - b.id))
    .slice(0, MAX_TRY_TO_USE)
    .map((e) => ({ id: e.id, phrase: e.phrase, meaning: e.meaning }));
}

// Checks the small model's topic words for my own topic: { words: [{ phrase, meaning }] }.
// Returns { words, problems }: words = the first 6 good ones (trimmed, no doubles);
// problems is empty when there are 6.
function checkTopicWords(answer) {
  if (!answer || !Array.isArray(answer.words)) return { words: [], problems: ["The answer has no list of words."] };
  const words = [];
  const notes = [];
  const seen = new Set();
  for (const w of answer.words) {
    const phrase = w && typeof w.phrase === "string" ? w.phrase.trim() : "";
    const meaning = w && typeof w.meaning === "string" ? w.meaning.trim() : "";
    if (!phrase || !meaning) notes.push("a word without a phrase or a meaning");
    else if (wordsOf(phrase).length > MAX_TOPIC_WORD_WORDS) notes.push('"' + phrase + '" is too long');
    else if (seen.has(phraseKey(phrase))) notes.push('"' + phrase + '" is there twice');
    else {
      seen.add(phraseKey(phrase));
      words.push({ phrase, meaning });
    }
  }
  if (words.length >= WORDS_PER_TOPIC) return { words: words.slice(0, WORDS_PER_TOPIC), problems: [] };
  return { words, problems: ["only " + words.length + " usable words, " + WORDS_PER_TOPIC + " needed", ...notes] };
}

module.exports = {
  phraseKey,
  phrasePattern,
  findPhrase,
  findPhraseUses,
  phraseStatus,
  pickTryToUse,
  checkTopicWords,
  OWNED_DAYS,
  OWNED_SESSIONS,
  MAX_TRY_TO_USE,
  WORDS_PER_TOPIC,
};
