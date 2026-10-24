// Checks the AI's answer to a task check against our rules. Never trusts the AI.
// The schema in task-prompt.js already fixes the shape; these checks catch what a schema can't.
//
// A try is checked in parts (task-prompt.js): the fast check, the records for the ledger, the C1
// version, and what to do about one point (task-fix.js). For each part:
// - validateTaskCheck() (the fast check) returns a list of problems. Any problem rejects the whole
//   answer (it would make the verdict wrong or unreadable). An empty list means the answer is valid.
// - tidyTaskCheck() fixes smaller problems in the fast check instead of rejecting (a broken
//   question, a fault that does not fit, a grammar word too hard for me, a broken word upgrade).
// - tidyRecords() keeps only the records that are really in my text (the background call is never
//   rejected as a whole: one bad sentence is dropped, the rest is saved).
// - tidyC1() checks the C1 version: every "from" in my text, every "to" in the C1 text; a broken
//   one is dropped.
// - tidyExample() removes an example that shares content words with my writing (beyond the one
//   key word of the slip and the words the skill teaches), and tidyCorrect() a broken "correct"
//   (both used by task-fix.js).
// Each tidy function returns or adds notes on what it removed, so the server can log why.
const { squash, isNonEmptyString } = require("./validate");
const { PATTERN_IDS, CORRECT_USE_IDS } = require("./patterns");
const { ACCURACY_ID, isIdeaItem } = require("./ladder");
const { plainWords } = require("./plain-words");
const { MAX_OTHER_ISSUES, MAX_C1_CHANGES, MAX_CORRECT_WORDS, PHRASE_USES } = require("./task-prompt");
const { tidyQuestionList, leakRuns } = require("./think-questions");
const { faultsForItem } = require("./reasoning");

const MAX_UPGRADE_WORDS = 4; // the C1 word of a word upgrade is a word or a short phrase, never a sentence
// A "not yet" quote of at most this many words points at one slip, so an other issue on the
// same words is the same slip again. A longer quote (a whole sentence, when something is
// missing) points at no slip in particular, so it never hides an other issue.
const MAX_PINPOINT_WORDS = 8;

// Small everyday words that do not count as "content words" when an example is compared
// with my writing. Everything else of 3 letters or more counts. The last line holds linking
// words and small adverbs: they show how ideas connect, never what a text is about.
const FUNCTION_WORDS = new Set(
  (
    "a an the and or but if so as at by for from in into of on onto to with without about above after before " +
    "between through during under over up down out off than then that this these those there here it its " +
    "they them their we us our you your he him his she her me my is am are was were be been being have has " +
    "had do does did can could may might must shall should will would not no nor all any both each few more " +
    "most other some such only own same too very just also what which who whom whose when where why how " +
    "because while although though since until unless whether yet even ever often many much one lot lots " +
    "now still already again instead rather quite less least however therefore thus hence moreover " +
    "furthermore nevertheless nonetheless whereas whilst indeed perhaps"
  ).split(" ")
);

// A word without simple endings, so "workers", "worked" and "working" all match "work".
// A doubled last letter before -ed or -ing is undone too ("stemmed" -> "stem"), except
// letters that are often doubled in the word itself ("filled" stays "fill").
// Also used by word-bank.js to find saved phrases in my text.
function stem(word) {
  let w = word.replace(/'s$/, "");
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 5 && w.endsWith("ing")) w = undouble(w.slice(0, -3));
  else if (w.length > 4 && w.endsWith("ed")) w = undouble(w.slice(0, -2));
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  return w.endsWith("e") && w.length > 3 ? w.slice(0, -1) : w;
}

function undouble(w) {
  const last = w[w.length - 1];
  return w.length > 3 && last === w[w.length - 2] && !"lsfzaeiou".includes(last) ? w.slice(0, -1) : w;
}

function contentWords(text) {
  const words = text.toLowerCase().match(/[a-z']+/g) || [];
  return new Set(words.filter((w) => w.length >= 3 && !FUNCTION_WORDS.has(w)).map(stem));
}

// The content words an example shares with my writing (an empty list = a truly different topic).
function sharedContentWords(example, writing) {
  const mine = contentWords(writing);
  return [...contentWords(example)].filter((w) => mine.has(w));
}

// The words a skill teaches, as stems: the content words of its useful language ("This trend /
// shift ...", "As a result, ...", "A case in point is ..."). An example that shows the skill's
// pattern needs them, and they say nothing about my topic. Brackets and "+ grammar notes" are
// left out, as in word-bank.js ("owing / due to + noun" gives "owing" and "due", not "noun").
function skillWords(skill) {
  const lines = skill && Array.isArray(skill.usefulLanguage) ? skill.usefulLanguage : [];
  const text = lines.map((line) => String(line).replace(/\([^)]*\)/g, " ").replace(/\+[^.,/]*/g, " ")).join(" ");
  return [...contentWords(text)];
}

// The content words an example shares with my writing that it may NOT share. An example may
// keep ONE word of the slip itself, so it can show the right pattern: for "a ban of cars" the
// example "The new ban on phones starts in May." keeps "ban". That word must be in a short quote
// (one slip, at most MAX_PINPOINT_WORDS words); any second shared word, or a word from the rest
// of my writing, means the example is about my topic again. "allowed" = the words the skill
// teaches (skillWords()): an example may share any of them, they never count.
function sharedTooMuch(example, writing, quote, allowed = []) {
  const free = new Set(allowed);
  const shared = sharedContentWords(example, writing).filter((word) => !free.has(word));
  const quoteWords = typeof quote === "string" && quote.trim().split(/\s+/).length <= MAX_PINPOINT_WORDS ? contentWords(quote) : new Set();
  if (shared.length === 1 && quoteWords.has(shared[0])) return [];
  return shared;
}

// Adds a problem when "value" is not a non-empty piece of my writing.
function checkQuote(value, writing, label, problems) {
  if (!isNonEmptyString(value)) problems.push(label + " is missing.");
  else if (!writing.includes(squash(value))) problems.push(label + " is not in the writing: " + JSON.stringify(value));
}

// Keeps the entries of a list of { pattern, sentence } (mistakes or correct uses) whose pattern is
// allowed and whose sentence is really in my writing. Each dropped entry gets a note.
function keepSentences(list, name, allowed, writing, notes) {
  if (!Array.isArray(list)) return [];
  return list.filter((entry, i) => {
    const problems = [];
    if (!entry || !allowed.includes(entry.pattern)) problems.push("pattern is not allowed here");
    checkQuote(entry && entry.sentence, writing, "sentence", problems);
    if (problems.length > 0) notes.push(name + "[" + i + "] removed: " + problems.join("; "));
    return problems.length === 0;
  });
}

// The records for the ledger (the background call), in place: mistakes and correct uses really in
// my writing with allowed tags, and phrase uses only for the phrases code sent. Returns the notes.
function tidyRecords(result, text, bankPhrases = []) {
  const notes = [];
  const writing = squash(text);
  result.mistakes = keepSentences(result.mistakes, "mistakes", PATTERN_IDS, writing, notes);
  result.correct_uses = keepSentences(result.correct_uses, "correct_uses", CORRECT_USE_IDS, writing, notes);
  result.phrase_uses = tidyPhraseUses(result.phrase_uses, bankPhrases, notes);
  // The word upgrade comes with the records (background), not with the fast check.
  result.word_upgrade = tidyWordUpgrade(result.word_upgrade, text, notes);
  return notes;
}

function validateTaskCheck(result, skill, text) {
  if (typeof result !== "object" || result === null || Array.isArray(result)) {
    return ["The answer is not a JSON object."];
  }
  const problems = [];
  const writing = squash(text);

  // Exactly one verdict for every checklist item and for the accuracy line.
  const neededIds = [...skill.checklist.map((item) => item.id), ACCURACY_ID];
  if (!Array.isArray(result.verdicts)) {
    problems.push("verdicts must be a list.");
  } else {
    const seen = new Set();
    result.verdicts.forEach((v, i) => {
      const label = "verdicts[" + i + "]";
      if (!v || !neededIds.includes(v.id)) problems.push(label + ": unknown id " + JSON.stringify(v && v.id));
      else if (seen.has(v.id)) problems.push(label + ": " + v.id + " is judged twice.");
      else seen.add(v.id);
      if (!v || (v.verdict !== "met" && v.verdict !== "not_yet")) problems.push(label + ': verdict must be "met" or "not_yet".');
      checkQuote(v && v.evidence, writing, label + ": evidence", problems);
      if (!v || !isNonEmptyString(v.reason)) problems.push(label + ": reason is missing.");
    });
    for (const id of neededIds) {
      if (!seen.has(id)) problems.push("verdicts: no verdict for " + id + ".");
    }
  }

  // On topic counts toward the pass, so it must be there.
  const onTopic = result.on_topic;
  if (!onTopic || (onTopic.verdict !== "met" && onTopic.verdict !== "not_yet")) {
    problems.push('on_topic: verdict must be "met" or "not_yet".');
  } else if (!isNonEmptyString(onTopic.reason)) {
    problems.push("on_topic: reason is missing.");
  }

  if (!Array.isArray(result.other_issues) || result.other_issues.length > MAX_OTHER_ISSUES) {
    problems.push("other_issues must be a list of at most " + MAX_OTHER_ISSUES + " items.");
  } else {
    result.other_issues.forEach((issue, i) => {
      const label = "other_issues[" + i + "]";
      if (!issue || !PATTERN_IDS.includes(issue.pattern)) problems.push(label + ": unknown pattern tag.");
      if (!issue || !isNonEmptyString(issue.title)) problems.push(label + ": title is missing.");
      checkQuote(issue && issue.quote, writing, label + ": quote", problems);
      if (!issue || !isNonEmptyString(issue.explanation)) problems.push(label + ": explanation is missing.");
    });
  }

  if (!isNonEmptyString(result.summary)) problems.push("summary is missing.");

  return problems;
}

// Checks the C1 version: { text, changes: [{ from, to, why }] }. Returns a list of problems.
// Every "from" must be in my writing and every "to" in the C1 text.
function validateC1Version(c1, text) {
  if (typeof c1 !== "object" || c1 === null || Array.isArray(c1)) return ["c1_version is not an object."];
  const problems = [];
  if (!isNonEmptyString(c1.text)) problems.push("c1_version: text is empty.");
  if (!Array.isArray(c1.changes)) {
    problems.push("c1_version: changes must be a list.");
    return problems;
  }
  if (c1.changes.length > MAX_C1_CHANGES) problems.push("c1_version: more than " + MAX_C1_CHANGES + " changes.");
  const writing = squash(text);
  const better = isNonEmptyString(c1.text) ? squash(c1.text) : "";
  c1.changes.forEach((change, i) => {
    const label = "c1_version.changes[" + i + "]";
    checkQuote(change && change.from, writing, label + ": from", problems);
    if (!change || !isNonEmptyString(change.to)) problems.push(label + ": to is missing.");
    else if (!better.includes(squash(change.to))) problems.push(label + ": to is not in the C1 text: " + JSON.stringify(change.to));
    if (!change || !isNonEmptyString(change.why)) problems.push(label + ": why is missing.");
  });
  return problems;
}

// Fixes the small things in a valid fast check, in place. Returns a list of notes saying what was
// removed and why (empty when nothing was). Run it after validateTaskCheck().
// - An other issue about the same words as a short "not yet" quote of a language item or accuracy
//   is dropped: one slip is one item in "What to fix", never two (an idea item's quote is no slip).
// - Two not-yet items of the same kind that fail on the SAME words are one weakness: the later one
//   gets `same_as` (the id of the first), so the Today list and the coach show ONE entry that names
//   both items (markSameWords()). Both verdicts stay, because both still count for the pass.
// - Thinking questions are kept only on a "not yet" idea item, and only the simple ones
//   (tidyQuestions()); a missing "questions" is fine. Faults only where they fit (tidyFaults()).
// - A grammar word in any text I read (reasons, titles, the summary) is swapped for plain words
//   (plain-words.js).
// - The word upgrade is kept only when its "from" is in my writing (a missing list becomes empty).
// level = my target level: which grammar words are too hard for me (plain-words.js).
// skill = the skill that was checked: its checklist says which items are ideas.
function tidyTaskCheck(result, text, level, skill) {
  const notes = [];
  result.other_issues = result.other_issues.filter((issue, i) => {
    const same = sameSlip(issue.quote, result.verdicts, text, skill);
    if (same) notes.push("other_issues[" + i + "] dropped, the same slip as " + same + ": " + JSON.stringify(issue.quote));
    return !same;
  });
  tidyQuestions(result, text, skill, notes);
  tidyFaults(result, skill, notes);
  plainTexts(result, text, notes, level);
  markSameWords(result, skill);
  return notes;
}

// ---- One weakness, one entry (COACHING-CHECK S2) ----

// A quote as a list of lowercase words.
const quoteWords = (quote) => String(quote || "").toLowerCase().match(/[a-z0-9]+(?:['’-][a-z0-9]+)*/g) || [];

// The longest run of words two lists share.
function longestSharedRun(a, b) {
  let best = 0;
  let previous = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const current = [0];
    for (let j = 1; j <= b.length; j++) {
      current[j] = a[i - 1] === b[j - 1] ? previous[j - 1] + 1 : 0;
      best = Math.max(best, current[j]);
    }
    previous = current;
  }
  return best;
}

// True when two quotes point at the same words: one is inside the other, or they share a run of
// at least 3 words, and that run is at least 60% of the shorter quote. A one-word quote never counts.
function sameWords(quoteA, quoteB) {
  const a = quoteWords(quoteA);
  const b = quoteWords(quoteB);
  const shorter = Math.min(a.length, b.length);
  if (shorter < 2) return false;
  const run = longestSharedRun(a, b);
  return run >= Math.min(3, shorter) && run >= 0.6 * shorter;
}

// Marks the later of two not-yet items that fail on the same words with `same_as` (the first one's
// id), in place. Only checklist items, and only items of the same kind (an idea with an idea, a
// language item with a language item): a grammar slip inside an idea item's quote is a second, real
// problem, and the accuracy line counts slips, which no checklist item reports. The first one is the
// first in the skill's checklist order. Without a skill every item counts as language.
function markSameWords(result, skill) {
  const order = skill ? skill.checklist.map((item) => item.id) : result.verdicts.map((v) => v.id);
  const kindOf = (v) => (skill && isIdeaItem(skill, v.id) ? "idea" : "language");
  const firsts = [];
  for (const v of result.verdicts) delete v.same_as;
  const notYet = order.map((id) => result.verdicts.find((v) => v.id === id && v.verdict === "not_yet")).filter(Boolean);
  for (const v of notYet) {
    const first = firsts.find((f) => kindOf(f) === kindOf(v) && sameWords(f.evidence, v.evidence));
    if (first) v.same_as = first.id;
    else firsts.push(v);
  }
}

// The C1 version, checked: { c1 (null when broken), notes }. Its "why" lines get plain words.
// passed = the check says every point is met (the writing already passes). A change that adds an idea is
// then only an optional polish, so its "why" always starts with "Optional:": the model is asked to write
// it (versionInstructions()), code makes sure (23 Oct: a real C1 version of a pass came back without it).
function tidyC1(c1, text, level, passed = false) {
  const notes = [];
  const problems = validateC1Version(c1, text);
  if (problems.length > 0) {
    notes.push("c1_version dropped: " + problems.join(" "));
    return { c1: null, notes };
  }
  const changes = c1.changes.map((change, i) => {
    let { text: why, swapped } = plainWords(change.why, text, level);
    if (swapped.length > 0) notes.push("c1_version.changes[" + i + "].why: grammar words swapped for plain words: " + swapped.join(", "));
    // adds_idea: the change adds an idea I never wrote (the page says "New idea: write your own").
    if (passed && change.adds_idea === true && !/^optional\b/i.test(why.trim())) {
      why = "Optional: " + why.trim();
      notes.push("c1_version.changes[" + i + "].why: 'Optional:' added, the check passed so the new idea is only a polish");
    }
    return { from: change.from, to: change.to, why, ...(change.adds_idea === true ? { adds_idea: true } : {}) };
  });
  return { c1: { text: c1.text, changes }, notes };
}

// An example of a point that shares content words with my writing is removed (it must be on
// another topic), except the one key word of a short quote and the words the skill teaches
// (sharedTooMuch()). Returns the example to keep ("" when removed) and adds a note.
function tidyExample(example, text, quote, label, notes, allowed = []) {
  if (!isNonEmptyString(example)) return "";
  const shared = sharedTooMuch(example, text, quote, allowed);
  if (shared.length === 0) return example.trim();
  notes.push(label + ": example removed, it shares words with the writing: " + shared.join(", "));
  return "";
}

// Swaps the grammar words that are too hard for my level, in every text of the fast check I read, in place.
function plainTexts(result, text, notes, level) {
  const tidy = (entry, field, label) => {
    const { text: plain, swapped } = plainWords(entry[field], text, level);
    if (swapped.length === 0) return;
    notes.push(label + "." + field + ": grammar words swapped for plain words: " + swapped.join(", "));
    entry[field] = plain;
  };
  result.verdicts.forEach((v, i) => tidy(v, "reason", "verdicts[" + i + "]"));
  result.verdicts.forEach((v, i) => v.questions.forEach((_, j) => tidy(v.questions, j, "verdicts[" + i + "].questions")));
  tidy(result.on_topic, "reason", "on_topic");
  result.other_issues.forEach((issue, i) => ["title", "explanation"].forEach((f) => tidy(issue, f, "other_issues[" + i + "]")));
  tidy(result, "summary", "result");
}

// The thinking questions of every verdict. Only a "not yet" idea item keeps any (accuracy and
// language items never have questions), at most 3 (MAX_QUESTIONS), and each must follow the question
// rule (think-questions.js). The C1 version is written later (only once I may see it), so the
// questions are written before it and there is no C1 text to compare them with here (the leak
// check runs in task-fix.js when a point's questions are written after a C1 version exists). A
// missing or broken list becomes an empty one, never a rejection.
function tidyQuestions(result, text, skill, notes) {
  tidyAnswers(result, skill, notes);
  result.verdicts.forEach((v, i) => {
    const asked = Array.isArray(v.questions) ? v.questions : [];
    const label = "verdicts[" + i + "].questions";
    v.questions = [];
    if (asked.length === 0) return;
    if (v.verdict !== "not_yet" || !skill || !isIdeaItem(skill, v.id)) {
      notes.push(label + ": removed, only a not-yet idea item has questions: " + JSON.stringify(asked));
      return;
    }
    // The questions are made from the item's hidden answer: one that copies 4 words in a row of it
    // (words that are not mine) would give it away.
    const leak = leakRuns([result.c1_version ? result.c1_version.text : "", v.answer || ""].join(" "), text);
    v.questions = tidyQuestionList(asked, { label, notes, leak });
  });
}

const MAX_ANSWER_WORDS = 40; // the hidden answer of an idea item: one sentence

// The hidden answer of an idea item (the sentence the questions are made from, shown only on "Show me
// the answer"): kept only on a not-yet idea item, one sentence of at most MAX_ANSWER_WORDS words.
// Anywhere else, or broken, it is removed quietly (never a rejection).
function tidyAnswers(result, skill, notes) {
  result.verdicts.forEach((v, i) => {
    const answer = typeof v.answer === "string" ? v.answer.trim().replace(/\s+/g, " ") : "";
    delete v.answer;
    if (answer === "") return;
    const words = answer.split(" ").length;
    if (v.verdict !== "not_yet" || !skill || !isIdeaItem(skill, v.id)) notes.push("verdicts[" + i + "].answer: removed, only a not-yet idea item has one");
    else if (words < 3 || words > MAX_ANSWER_WORDS) notes.push("verdicts[" + i + "].answer: removed, " + words + " words");
    else v.answer = answer;
  });
}

// The faults that all mean "this says the same thing again, nothing new": the note before (repeat), the point
// (restates_point), the start of the text at its end (no_new_ending).
const SAME_AGAIN_FAULTS = ["repeat", "restates_point", "no_new_ending"];

// The fault tag of every verdict. Only a "not yet" idea item keeps one, and only a fault its thinking
// move can show (an idea item without a move may show any fault). Anything else becomes "" quietly, except
// one "same thing again" fault given for an item that allows exactly one other of them: it becomes that one
// (2026-10-24, real check: the closing sentence of an essay that only said the writer's view again was tagged
// "repeat", the chain's fault, where the item allows only "no_new_ending"; it was dropped, so the habit never
// reached "Your focus").
function tidyFaults(result, skill, notes) {
  result.verdicts.forEach((v, i) => {
    const fault = typeof v.fault === "string" ? v.fault : "";
    if (fault === "") return;
    v.fault = "";
    const item = skill && skill.checklist.find((c) => c.id === v.id);
    const tagged = v.verdict === "not_yet" && item && isIdeaItem(skill, v.id);
    const allowed = tagged ? faultsForItem(item).map((f) => f.id) : [];
    const sameAgain = allowed.filter((id) => SAME_AGAIN_FAULTS.includes(id));
    if (allowed.includes(fault)) v.fault = fault;
    else if (SAME_AGAIN_FAULTS.includes(fault) && sameAgain.length === 1) {
      v.fault = sameAgain[0];
      notes.push("verdicts[" + i + "].fault: " + JSON.stringify(fault) + " read as " + JSON.stringify(sameAgain[0]));
    } else notes.push("verdicts[" + i + "].fault: dropped " + JSON.stringify(fault));
  });
}

// Which words of my text a quote covers: [first, last] word numbers, or null when not found.
function wordRange(quote, text) {
  const words = (t) => squash(String(t)).toLowerCase().match(/[a-z0-9]+(?:['’-][a-z0-9]+)*/g) || [];
  const all = words(text);
  const part = words(quote);
  if (part.length === 0) return null;
  for (let i = 0; i + part.length <= all.length; i++) {
    if (part.every((w, j) => all[i + j] === w)) return [i, i + part.length - 1];
  }
  return null;
}

// The id of a "not yet" verdict whose short quote shares words with this quote, or null. Only a
// LANGUAGE item or accuracy can be the same slip: an idea item's quote shows where a thought is
// missing, not a slip, so a grammar point on the same words is a second, real problem (2026-10-22:
// "a better air quality" and "less ... illnesses" were dropped this way and never shown). skill =
// the checked skill (without it, every item counts, as before).
function sameSlip(quote, verdicts, text, skill) {
  const mine = wordRange(quote, text);
  if (!mine) return null;
  for (const v of verdicts) {
    if (v.verdict !== "not_yet") continue;
    if (skill && v.id !== ACCURACY_ID && isIdeaItem(skill, v.id)) continue;
    const theirs = wordRange(v.evidence, text);
    if (!theirs || theirs[1] - theirs[0] + 1 > MAX_PINPOINT_WORDS) continue;
    if (mine[0] <= theirs[1] && theirs[0] <= mine[1]) return v.id;
  }
  return null;
}

// The right words for an other issue: at most MAX_CORRECT_WORDS words, not the same as the quote.
function tidyCorrect(issue, notes, label) {
  if (!isNonEmptyString(issue.correct)) return "";
  const correct = issue.correct.trim().replace(/\s+/g, " ");
  if (correct.split(" ").length > MAX_CORRECT_WORDS || normal(correct) === normal(issue.quote)) {
    notes.push(label + ": correct dropped: " + JSON.stringify(issue.correct));
    return "";
  }
  return correct;
}

// The phrase uses, kept only for phrases code sent (bankPhrases), once each, with a known use.
function tidyPhraseUses(list, bankPhrases, notes) {
  if (!Array.isArray(list)) return [];
  const sent = new Map(bankPhrases.map((p) => [normal(p), p]));
  const kept = [];
  for (const entry of list) {
    const phrase = entry && typeof entry.phrase === "string" ? sent.get(normal(entry.phrase)) : undefined;
    if (!phrase || !PHRASE_USES.includes(entry.use) || kept.some((k) => k.phrase === phrase)) {
      notes.push("phrase_uses: dropped " + JSON.stringify(entry));
      continue;
    }
    kept.push({ phrase, use: entry.use });
  }
  return kept;
}

// The word upgrade: at most one, its "from" really in my writing, a short "to" and a meaning.
function tidyWordUpgrade(list, text, notes) {
  if (!Array.isArray(list) || list.length === 0) return [];
  const [first] = list;
  const ok =
    first &&
    isNonEmptyString(first.from) &&
    squash(text).includes(squash(first.from)) &&
    isNonEmptyString(first.to) &&
    first.to.trim().split(/\s+/).length <= MAX_UPGRADE_WORDS &&
    normal(first.to) !== normal(first.from) &&
    isNonEmptyString(first.meaning);
  if (!ok) {
    notes.push("word_upgrade dropped: " + JSON.stringify(first));
    return [];
  }
  return [{ from: first.from, to: first.to.trim(), meaning: first.meaning.trim() }];
}

function normal(text) {
  return String(text).trim().replace(/\s+/g, " ").toLowerCase();
}

module.exports = {
  validateTaskCheck,
  validateC1Version,
  tidyTaskCheck,
  tidyRecords,
  tidyC1,
  tidyExample,
  tidyCorrect,
  tidyPhraseUses,
  sharedContentWords,
  skillWords,
  sameWords,
  markSameWords,
  stem,
};
