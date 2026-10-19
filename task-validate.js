// Checks the AI's answer to a task check against our rules. Never trusts the AI.
// The schema in task-prompt.js already fixes the shape; these checks catch what a schema can't.
//
// Two kinds of checks:
// - validateTaskCheck() returns a list of problems. Any problem rejects the whole answer
//   (it would make the verdict wrong or unreadable). An empty list means the answer is valid.
// - tidyTaskCheck() fixes smaller problems instead of rejecting: it removes an example that
//   shares content words with my writing (beyond the one key word of the slip), a broken
//   "correct" of an other issue, and drops a
//   broken C1 version. The rest of the
//   check is still shown. It returns what it removed, so the server can log why.
const { squash, isNonEmptyString } = require("./validate");
const { PATTERN_IDS, CORRECT_USE_IDS } = require("./patterns");
const { ACCURACY_ID, isIdeaItem } = require("./ladder");
const { plainWords } = require("./plain-words");
const { MAX_OTHER_ISSUES, MAX_C1_CHANGES, MAX_CORRECT_WORDS, MAX_QUESTIONS, MAX_QUESTION_WORDS, PHRASE_USES } = require("./task-prompt");

const MAX_UPGRADE_WORDS = 4; // the C1 word of a word upgrade is a word or a short phrase, never a sentence
// A thinking question starts with one of these (an open question, never yes/no), or with a short
// word before one ("At what moment?", "In which town?").
const QUESTION_WORDS = ["what", "which", "why", "how", "who", "whom", "whose", "where", "when"];
const QUESTION_LEAD_WORDS = ["at", "in", "on", "for", "by", "with", "from", "to", "of", "about", "after", "before"];
// A question that has this many words in a row from the C1 version, and not from my writing,
// gives the answer away.
const LEAK_RUN = 4;
// A "not yet" quote of at most this many words points at one slip, so an other issue on the
// same words is the same slip again. A longer quote (a whole sentence, when something is
// missing) points at no slip in particular, so it never hides an other issue.
const MAX_PINPOINT_WORDS = 8;

// Small everyday words that do not count as "content words" when an example is compared
// with my writing. Everything else of 3 letters or more counts.
const FUNCTION_WORDS = new Set(
  (
    "a an the and or but if so as at by for from in into of on onto to with without about above after before " +
    "between through during under over up down out off than then that this these those there here it its " +
    "they them their we us our you your he him his she her me my is am are was were be been being have has " +
    "had do does did can could may might must shall should will would not no nor all any both each few more " +
    "most other some such only own same too very just also what which who whom whose when where why how " +
    "because while although though since until unless whether yet even ever often many much one lot lots"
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

// The content words an example shares with my writing that it may NOT share. An example may
// keep ONE word of the slip itself, so it can show the right pattern: for "a ban of cars" the
// example "The new ban on phones starts in May." keeps "ban". That word must be in a short quote
// (one slip, at most MAX_PINPOINT_WORDS words); any second shared word, or a word from the rest
// of my writing, means the example is about my topic again.
function sharedTooMuch(example, writing, quote) {
  const shared = sharedContentWords(example, writing);
  const quoteWords = typeof quote === "string" && quote.trim().split(/\s+/).length <= MAX_PINPOINT_WORDS ? contentWords(quote) : new Set();
  if (shared.length === 1 && quoteWords.has(shared[0])) return [];
  return shared;
}

// Adds a problem when "value" is not a non-empty piece of my writing.
function checkQuote(value, writing, label, problems) {
  if (!isNonEmptyString(value)) problems.push(label + " is missing.");
  else if (!writing.includes(squash(value))) problems.push(label + " is not in the writing: " + JSON.stringify(value));
}

// Checks a list of { pattern, sentence } (mistakes or correct uses).
function checkSentences(list, name, allowed, writing, problems) {
  if (!Array.isArray(list)) {
    problems.push(name + " must be a list.");
    return;
  }
  list.forEach((entry, i) => {
    const label = name + "[" + i + "]";
    if (!entry || !allowed.includes(entry.pattern)) problems.push(label + ": pattern is not allowed here.");
    checkQuote(entry && entry.sentence, writing, label + ": sentence", problems);
  });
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
      // A "not yet" must say what to do. (A missing example is allowed: tidyTaskCheck may drop it anyway.)
      if (v && v.verdict === "not_yet" && !isNonEmptyString(v.how_to_fix)) problems.push(label + ": how_to_fix is missing.");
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
      if (!issue || !isNonEmptyString(issue.how_to_fix)) problems.push(label + ": how_to_fix is missing.");
    });
  }

  checkSentences(result.mistakes, "mistakes", PATTERN_IDS, writing, problems);
  checkSentences(result.correct_uses, "correct_uses", CORRECT_USE_IDS, writing, problems);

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

// Fixes the small things in a valid answer, in place. Returns a list of notes saying what was
// removed and why (empty when nothing was). Run it after validateTaskCheck().
// - "met" verdicts keep no how_to_fix or example.
// - An example that shares content words with my writing is removed (it must be on another topic),
//   except the one key word of a short quote (sharedTooMuch()).
// - An other issue's "correct" (the right words, shown when I ask) is kept only when it is short
//   and really different from the quote; otherwise it becomes "" and the page shows no button.
// - An other issue about the same words as a short "not yet" quote is dropped: one slip is one
//   item in "What to fix", never two.
// - A broken C1 version is dropped (set to null): the check is still shown without it.
// - A grammar word in any text I read (reasons, what to do, titles, the summary, the C1
//   version's "why") is swapped for plain words (plain-words.js).
// - Phrase uses are kept only for the word bank phrases code sent (bankPhrases), and the word
//   upgrade only when its "from" is in my writing (missing lists become empty).
// - Thinking questions are kept only on a "not yet" idea item, and only the simple ones
//   (tidyQuestions()); a missing "questions" is fine.
// level = my target level: which grammar words are too hard for me (plain-words.js).
// skill = the skill that was checked: its checklist says which items are ideas.
function tidyTaskCheck(result, text, bankPhrases = [], level, skill) {
  const notes = [];
  const clearExample = (entry, label, quote) => {
    if (!isNonEmptyString(entry.example)) return;
    const shared = sharedTooMuch(entry.example, text, quote);
    if (shared.length > 0) {
      notes.push(label + ": example removed, it shares words with the writing: " + shared.join(", "));
      entry.example = "";
    }
  };

  result.verdicts.forEach((v, i) => {
    if (v.verdict === "met") {
      v.how_to_fix = "";
      v.example = "";
    } else {
      clearExample(v, "verdicts[" + i + "]", v.evidence);
    }
  });
  result.other_issues = result.other_issues.filter((issue, i) => {
    const same = sameSlip(issue.quote, result.verdicts, text);
    if (same) notes.push("other_issues[" + i + "] dropped, the same slip as " + same + ": " + JSON.stringify(issue.quote));
    return !same;
  });
  result.other_issues.forEach((issue, i) => {
    clearExample(issue, "other_issues[" + i + "]", issue.quote);
    issue.correct = tidyCorrect(issue, notes, "other_issues[" + i + "]");
  });

  const c1Problems = validateC1Version(result.c1_version, text);
  if (c1Problems.length > 0) {
    notes.push("c1_version dropped: " + c1Problems.join(" "));
    result.c1_version = null;
  }

  tidyQuestions(result, text, skill, notes);
  plainTexts(result, text, notes, level);
  result.phrase_uses = tidyPhraseUses(result.phrase_uses, bankPhrases, notes);
  result.word_upgrade = tidyWordUpgrade(result.word_upgrade, text, notes);
  return notes;
}

// Swaps the grammar words that are too hard for my level, in every text I read, in place.
function plainTexts(result, text, notes, level) {
  const tidy = (entry, field, label) => {
    const { text: plain, swapped } = plainWords(entry[field], text, level);
    if (swapped.length === 0) return;
    notes.push(label + "." + field + ": grammar words swapped for plain words: " + swapped.join(", "));
    entry[field] = plain;
  };
  result.verdicts.forEach((v, i) => ["reason", "how_to_fix"].forEach((f) => tidy(v, f, "verdicts[" + i + "]")));
  result.verdicts.forEach((v, i) => v.questions.forEach((_, j) => tidy(v.questions, j, "verdicts[" + i + "].questions")));
  tidy(result.on_topic, "reason", "on_topic");
  result.other_issues.forEach((issue, i) => ["title", "explanation", "how_to_fix"].forEach((f) => tidy(issue, f, "other_issues[" + i + "]")));
  tidy(result, "summary", "result");
  if (result.c1_version) result.c1_version.changes.forEach((c, i) => tidy(c, "why", "c1_version.changes[" + i + "]"));
}

// The thinking questions of every verdict. Only a "not yet" idea item keeps any (accuracy and
// language items never have questions), at most MAX_QUESTIONS, and each must be simple: one
// question mark at the end, an open question word at the start, at most MAX_QUESTION_WORDS words,
// and no run of LEAK_RUN words from the C1 version that my writing does not have (that would
// give the missing thought away). A missing or broken list becomes an empty one, never a rejection.
function tidyQuestions(result, text, skill, notes) {
  const c1Runs = new Set(result.c1_version ? runs(plainList(result.c1_version.text)) : []);
  const myRuns = new Set(runs(plainList(text)));
  result.verdicts.forEach((v, i) => {
    const asked = Array.isArray(v.questions) ? v.questions : [];
    const label = "verdicts[" + i + "].questions";
    v.questions = [];
    if (asked.length === 0) return;
    if (v.verdict !== "not_yet" || !skill || !isIdeaItem(skill, v.id)) {
      notes.push(label + ": removed, only a not-yet idea item has questions: " + JSON.stringify(asked));
      return;
    }
    for (const question of asked) {
      const problem = questionProblem(question, c1Runs, myRuns);
      if (problem) notes.push(label + ": dropped, " + problem + ": " + JSON.stringify(question));
      else if (v.questions.length >= MAX_QUESTIONS) notes.push(label + ": dropped, more than " + MAX_QUESTIONS + ": " + JSON.stringify(question));
      else v.questions.push(question.trim().replace(/\s+/g, " "));
    }
  });
}

// Why a thinking question is not simple enough, or "" when it is fine.
function questionProblem(question, c1Runs, myRuns) {
  if (!isNonEmptyString(question)) return "empty";
  const words = question.trim().split(/\s+/);
  if (!question.trim().endsWith("?") || question.split("?").length !== 2) return "not exactly one question";
  if (words.length > MAX_QUESTION_WORDS) return "more than " + MAX_QUESTION_WORDS + " words";
  const [first, second] = plainList(question);
  if (!QUESTION_WORDS.includes(first) && !(QUESTION_LEAD_WORDS.includes(first) && QUESTION_WORDS.includes(second))) {
    return "not an open question";
  }
  const leaked = runs(plainList(question)).find((run) => c1Runs.has(run) && !myRuns.has(run));
  return leaked ? "it uses the C1 version's words '" + leaked + "'" : "";
}

// Lower-case words of a text, without punctuation (an apostrophe stays inside a word).
function plainList(text) {
  return String(text).toLowerCase().replace(/[’‘]/g, "'").match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) || [];
}

// Every stretch of LEAK_RUN words in a row, each as one string.
function runs(words) {
  const found = [];
  for (let i = 0; i + LEAK_RUN <= words.length; i++) found.push(words.slice(i, i + LEAK_RUN).join(" "));
  return found;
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

// The id of a "not yet" verdict whose short quote shares words with this quote, or null.
function sameSlip(quote, verdicts, text) {
  const mine = wordRange(quote, text);
  if (!mine) return null;
  for (const v of verdicts) {
    if (v.verdict !== "not_yet") continue;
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

module.exports = { validateTaskCheck, validateC1Version, tidyTaskCheck, tidyPhraseUses, questionProblem, sharedContentWords, stem };
