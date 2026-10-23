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
const MAX_PARTNERS = 3; // "Goes with": at most this many partner phrases are sent for a Learn list word

// Words a phrase may start with that my text does not have to repeat:
// "a return policy" is found in "our return policy", "be attributable to" in "is attributable to".
const SKIPPED_START = new Set(["a", "an", "the", "be"]);

// The same phrase written with other capitals, spaces or "..." gaps is the same phrase:
// "The widespread use of ..." and "the widespread use of" have the same key.
// public/today.js and public/words.js use the same rule.
function phraseKey(phrase) {
  return String(phrase)
    .replace(/\.\.\.|…/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;]+|[\s,;]+$/g, "")
    .toLowerCase();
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

// Where the phrase is in one of my sentences, so the Word bank page can highlight only the
// phrase (not the whole sentence): [{ start, end }] character positions, one per "..." part,
// or [] when the phrase is not found. Same matching rules as findPhrase().
function phraseSpans(phrase, sentence) {
  const pattern = phrasePattern(phrase);
  const text = String(sentence);
  const tokens = [...text.toLowerCase().replace(/[’‘]/g, "'").matchAll(/[a-z]+(?:['-][a-z]+)*/g)];
  const stems = tokens.map((t) => stem(t[0]));
  if (pattern.length === 0) return [];
  const spans = [];
  let at = 0;
  for (const part of pattern) {
    const i = findPart(stems, part, at);
    if (i === -1) return [];
    const first = tokens[i];
    const last = tokens[i + part.length - 1];
    spans.push({ start: first.index, end: last.index + last[0].length });
    at = i + part.length;
  }
  return spans;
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
// to the skill (or saved from this skill's card) or a word I learned in the Learn words games,
// oldest saved first. skillId null (Free write,
// no skill): from my whole bank.
// bank = [{ id, phrase, meaning, groupId, skillId, savedAt, uses }]; coreWords = vocab/C1.json.
function pickTryToUse(bank, coreWords, skillId) {
  const groups = new Set(coreWords.groups.filter((g) => g.skills.includes(skillId)).map((g) => g.id));
  return bank
    .filter((e) => skillId === null || e.source === "learn" || e.source === "coach" || groups.has(e.groupId) || e.skillId === skillId)
    .filter((e) => phraseStatus(e.uses) !== "owned")
    .sort((a, b) => (a.savedAt < b.savedAt ? -1 : a.savedAt > b.savedAt ? 1 : a.id - b.id))
    .slice(0, MAX_TRY_TO_USE)
    .map((e) => ({ id: e.id, phrase: e.phrase, meaning: e.meaning }));
}

// What the Today page needs from my bank: which phrases are saved already (their keys, so the
// save buttons show a tick), and up to 2 "try to use" phrases for the skill on screen.
function todayWords(bank, coreWords, skillId) {
  return {
    saved: bank.map((e) => phraseKey(e.phrase)),
    tryToUse: skillId ? pickTryToUse(bank, coreWords, skillId) : [],
  };
}

// "Goes with" (research on collocations: a word is learned best with the phrases it is normally
// used in). Each word of the Learn list (vocab/upgrades-<level>.json) may have `partners`: 2 or 3
// whole phrases that hold it, like "a substantial increase". Wherever the app suggests a stronger
// word it can show them. A word without `partners` shows nothing, so the pages stay as they were.

// partnerLookup(listItems) gives a function: stronger word -> its partner phrases ([] when it is not a
// Learn list word of this level, or has none). The word is matched the way the word bank matches
// phrases (phraseKey), so capitals and spaces do not matter. listItems = the items of the Learn list.
function partnerLookup(listItems) {
  const byWord = new Map();
  for (const item of Array.isArray(listItems) ? listItems : []) {
    if (!item || typeof item.c1 !== "string" || !Array.isArray(item.partners)) continue;
    const partners = item.partners
      .filter((p) => typeof p === "string" && p.trim() !== "")
      .map((p) => p.trim())
      .slice(0, MAX_PARTNERS);
    if (partners.length > 0) byWord.set(phraseKey(item.c1), partners);
  }
  return (word) => (typeof word === "string" && byWord.has(phraseKey(word)) ? [...byWord.get(phraseKey(word))] : []);
}

// A word upgrade of a check as the Today page gets it: the same upgrade with its `partners` when the
// stronger word has some, and exactly the same object when it has none.
function upgradeWithPartners(upgrade, partnersOf) {
  const partners = upgrade && typeof upgrade === "object" ? partnersOf(upgrade.to) : [];
  return partners.length > 0 ? { ...upgrade, partners } : upgrade;
}

// Where a saved phrase came from, in plain words.
function sourceLabel(entry, curriculum, coreWords) {
  if (entry.source === "learn") return "From Learn";
  if (entry.source === "coach") return "A frame from the coach";
  if (entry.source === "stepup") return "From your step-up version";
  if (entry.upgradeFrom) return "Upgrade for “" + entry.upgradeFrom + "”";
  if (entry.source === "core") {
    const group = coreWords.groups.find((g) => g.id === entry.groupId);
    return group ? group.name : "Core list";
  }
  if (entry.source === "skill") {
    const skill = curriculum.skills.find((s) => s.id === entry.skillId);
    return skill ? skill.title : "A skill card";
  }
  if (entry.source === "topic") return "Words for " + (entry.topic || "a topic");
  return "Word upgrade";
}

// Everything the word bank page shows:
// - mine: my phrases with meaning, example, where they came from, status, on how many days I
//   used them correctly, and the sentences I used them in (newest first, each sentence once). Owned phrases go to the bottom; the
//   rest are newest saved first.
// - counts: how many are saved, tried and owned.
// - core: the core list (vocab/C1.json) by group, each phrase marked when I saved it.
// - learnOf (optional): learnOf(entry) gives { status, correctDays } of the word in the Learn
//   games, or null when I have never answered about it. It is sent as `learn` ({ journey, correctDays }).
// - partnersOf (optional): partnersOf(phrase) gives the partner phrases of a Learn list word
//   (partnerLookup()). They are sent as `partners` ("Goes with"), only for a phrase that has some.
function bankPage(bank, curriculum, coreWords, learnOf = () => null, partnersOf = () => []) {
  const mine = bank.map((e) => {
    const sentences = [];
    for (const use of [...e.uses].reverse()) {
      if (!sentences.some((s) => s.sentence === use.sentence)) {
        sentences.push({ sentence: use.sentence, correct: use.correct, date: use.date, marks: phraseSpans(e.phrase, use.sentence) });
      }
    }
    const status = phraseStatus(e.uses);
    const inLearn = learnOf(e);
    const partners = partnersOf(e.phrase);
    return {
      id: e.id,
      phrase: e.phrase,
      meaning: e.meaning,
      example: e.example,
      from: sourceLabel(e, curriculum, coreWords),
      learn: inLearn ? { journey: status === "owned" ? "owned" : inLearn.status === "learned" ? "learned" : "practising", correctDays: inLearn.correctDays } : null,
      ...(partners.length > 0 ? { partners } : {}),
      source: e.source,
      upgradeFrom: e.upgradeFrom || "",
      status,
      correctDays: new Set(e.uses.filter((u) => u.correct).map((u) => dayOf(u.date))).size,
      savedAt: e.savedAt,
      uses: sentences,
    };
  });
  const newestFirst = (a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : b.id - a.id);
  const ordered = [
    ...mine.filter((e) => e.status !== "owned").sort(newestFirst),
    ...mine.filter((e) => e.status === "owned").sort(newestFirst),
  ];
  const count = (status) => mine.filter((e) => e.status === status).length;
  const saved = new Set(bank.map((e) => phraseKey(e.phrase)));
  return {
    mine: ordered,
    counts: { saved: count("saved"), tried: count("tried"), owned: count("owned") },
    core: coreWords.groups.map((g) => ({
      id: g.id,
      name: g.name,
      items: coreWords.items
        .filter((i) => i.group === g.id)
        .map((i) => ({ id: i.id, phrase: i.phrase, meaning: i.meaning, example: i.example, saved: saved.has(phraseKey(i.phrase)) })),
    })),
  };
}

// Words that stand for "any person or thing". A phrase with one of them inside ("put someone at
// ease") could never be found in my text, so it could never become Tried or Owned.
const PLACEHOLDER_WORDS = new Set(["one's", "oneself", "someone", "someone's", "somebody", "something"]);

// The key of a phrase without a first "a", "an", "the" or "to": "the food miles" and
// "food miles" are the same word for "More words".
function sameWordKey(phrase) {
  return phraseKey(phrase).replace(/^(?:a|an|the|to) /, "");
}

// Checks the small model's topic words (my own topic, or "More words"): { words: [{ phrase, meaning }] }.
// shown = the phrases already shown for this topic ("More words"); a repeat of one is dropped.
// Returns { words, problems }: words = the first 6 good ones (trimmed, no doubles);
// problems is empty when there are 6.
function checkTopicWords(answer, { shown = [] } = {}) {
  if (!answer || !Array.isArray(answer.words)) return { words: [], problems: ["The answer has no list of words."] };
  const words = [];
  const notes = [];
  const seen = new Set();
  const before = new Set(shown.map(sameWordKey));
  for (const w of answer.words) {
    const phrase = w && typeof w.phrase === "string" ? w.phrase.trim() : "";
    const meaning = w && typeof w.meaning === "string" ? w.meaning.trim() : "";
    if (!phrase || !meaning) notes.push("a word without a phrase or a meaning");
    else if (wordsOf(phrase).length > MAX_TOPIC_WORD_WORDS) notes.push('"' + phrase + '" is too long');
    else if (wordsOf(phrase).some((word) => PLACEHOLDER_WORDS.has(word))) notes.push('"' + phrase + '" has a placeholder word');
    else if (before.has(sameWordKey(phrase))) notes.push('"' + phrase + '" was already shown');
    else if (seen.has(phraseKey(phrase))) notes.push('"' + phrase + '" is there twice');
    else {
      seen.add(phraseKey(phrase));
      words.push({ phrase, meaning });
    }
  }
  if (words.length >= WORDS_PER_TOPIC) return { words: words.slice(0, WORDS_PER_TOPIC), problems: [] };
  return { words, problems: ["only " + words.length + " usable words, " + WORDS_PER_TOPIC + " needed", ...notes] };
}

// The saved word upgrades (from a check or the core list) as blue-underline hints:
// [{ weak: ["a lot of"], c1, meaning }]. bank = getBank() rows. Words from Learn are left out
// (the Learn list has them, with its own rules); so are phrases without known weak words and
// weak words that are not a short plain word or phrase.
// Everyday words that would be underlined all over my text ("have", "going to"): a weak phrase
// made only of these is never underlined, because one upgrade ("have goals" -> "pursue goals")
// does not fit every "have".
const EVERYDAY_WORDS = new Set(
  ("a an the to of in on at for from with by and or but is are was were be been being am do does did done have has had " +
    "make makes made get gets got go goes going went use used using take takes took give gives gave thing things " +
    "good bad it this that").split(" ")
);

// statusOf(entry) (optional) gives each hint a `status` ("practising", "learned" or "saved") for
// the tip: "you are learning" for practising, "you learned" for the others.
function savedUpgradeHints(bank, skipC1 = [], statusOf = null) {
  const skip = new Set(skipC1.map((c1) => phraseKey(c1)));
  const hints = [];
  for (const entry of bank) {
    if (entry.source === "learn" || skip.has(phraseKey(entry.phrase))) continue;
    const weak = String(entry.upgradeFrom || "").replace(/\s+/g, " ").trim();
    if (weak === "" || weak.length > 40 || weak.split(" ").length > 4 || !/^[A-Za-z' -]+$/.test(weak)) continue;
    if (weak.toLowerCase().split(" ").every((word) => EVERYDAY_WORDS.has(word))) continue;
    hints.push({ weak: [weak], c1: entry.phrase, meaning: entry.meaning || "", ...(statusOf ? { status: statusOf(entry) } : {}) });
  }
  return hints;
}

module.exports = {
  savedUpgradeHints,
  phraseKey,
  phrasePattern,
  wordsOf,
  findPart,
  findPhrase,
  sentencesOf,
  phraseSpans,
  findPhraseUses,
  phraseStatus,
  pickTryToUse,
  todayWords,
  partnerLookup,
  upgradeWithPartners,
  bankPage,
  checkTopicWords,
  OWNED_DAYS,
  OWNED_SESSIONS,
  MAX_TRY_TO_USE,
  MAX_PARTNERS,
  WORDS_PER_TOPIC,
};
