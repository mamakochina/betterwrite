// Quiet writing checks. Plain rules (regex and word counts): no AI.
// Each rule finds spans of text: { rule, start, end, message }.
// "ledgerPattern" links a rule to a ledger pattern, so we can stop warning once
// the ledger says that pattern is Improving or Retired. good/very has no ledger pattern.
// This file runs in the browser (script.js) and in the tests (node).

const REPEAT_LIMIT = 3; // 3 or more triggers a warning

const CHECK_RULES = [
  { id: "discuss_about", ledgerPattern: "discuss_about", message: 'No "about" needed: "discuss the topic".' },
  { id: "people_is", ledgerPattern: "subject_verb_agreement", message: '"People" takes "are" / "were".' },
  { id: "i_think", ledgerPattern: "overused_i_think", message: '"I think" is used 3 or more times.' },
  { id: "openers", ledgerPattern: "repetitive_sentence_openers", message: "3 or more sentences in a row start with the same word." },
  { id: "good_very", ledgerPattern: null, message: '"good" or "very" is used 3 or more times.' },
];

// All matches of a regex as { start, end } spans.
function spansOf(regex, text) {
  return [...text.matchAll(regex)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

// The first word of each sentence, with its position.
// A sentence ends at . ! ? or a new line.
function sentenceOpeners(text) {
  const openers = [];
  for (const piece of text.matchAll(/[^.!?\n]+[.!?]*/g)) {
    const first = piece[0].match(/^(\s*)([A-Za-z]+)/);
    // A sentence that does not start with a word breaks any run.
    if (!first) {
      openers.push(null);
      continue;
    }
    const start = piece.index + first[1].length;
    openers.push({ word: first[2].toLowerCase(), start, end: start + first[2].length });
  }
  return openers;
}

// Spans for 3+ sentences in a row that start with the same word.
function repeatedOpenerSpans(text) {
  const spans = [];
  let run = [];
  const closeRun = () => {
    if (run.length >= REPEAT_LIMIT) spans.push(...run);
    run = [];
  };
  for (const opener of sentenceOpeners(text)) {
    if (opener && run.length > 0 && run[0].word === opener.word) {
      run.push(opener);
    } else {
      closeRun();
      run = opener ? [opener] : [];
    }
  }
  closeRun();
  return spans.map(({ start, end }) => ({ start, end }));
}

// If a word is used 3+ times, all its uses are marked. "good" and "very" count separately.
function overusedWordSpans(text, words) {
  const spans = [];
  for (const word of words) {
    const found = spansOf(new RegExp("\\b" + word + "\\b", "gi"), text);
    if (found.length >= REPEAT_LIMIT) spans.push(...found);
  }
  return spans;
}

const RULE_FINDERS = {
  discuss_about: (text) => spansOf(/\bdiscuss(?:es|ed|ing)?\s+about\b/gi, text),
  people_is: (text) => spansOf(/\bpeople\s+(?:is|was)\b/gi, text),
  i_think: (text) => {
    const found = spansOf(/\bI think\b/g, text);
    return found.length >= REPEAT_LIMIT ? found : [];
  },
  openers: repeatedOpenerSpans,
  good_very: (text) => overusedWordSpans(text, ["good", "very"]),
};

// Returns the spans to underline, sorted by position.
// "skipRules" is a list of rule ids to leave out.
function findWritingIssues(text, skipRules = []) {
  const issues = [];
  for (const rule of CHECK_RULES) {
    if (skipRules.includes(rule.id)) continue;
    for (const span of RULE_FINDERS[rule.id](text)) {
      issues.push({ rule: rule.id, start: span.start, end: span.end, message: rule.message });
    }
  }
  return issues.sort((a, b) => a.start - b.start);
}

// Which rules to switch off, given the ledger rows from /api/ledger.
// A pattern the ledger marks Improving or Retired is no longer warned about.
function rulesToSkip(ledgerRows) {
  const done = new Set(
    ledgerRows.filter((row) => row.status === "Improving" || row.status === "Retired").map((row) => row.pattern)
  );
  return CHECK_RULES.filter((rule) => rule.ledgerPattern && done.has(rule.ledgerPattern)).map((rule) => rule.id);
}

if (typeof module !== "undefined") {
  module.exports = { findWritingIssues, rulesToSkip, CHECK_RULES };
}
