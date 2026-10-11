// Checks the AI's answer to a task check against our rules. Never trusts the AI.
// validateTaskCheck returns a list of problems. An empty list means the answer is valid.
// The schema in task-prompt.js already fixes the shape; these checks catch what a schema can't.
const { squash, isNonEmptyString } = require("./validate");
const { PATTERN_IDS, CORRECT_USE_IDS } = require("./patterns");
const { ACCURACY_ID } = require("./ladder");
const { MAX_OTHER_ISSUES } = require("./task-prompt");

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
    });
    for (const id of neededIds) {
      if (!seen.has(id)) problems.push("verdicts: no verdict for " + id + ".");
    }
  }

  if (!Array.isArray(result.other_issues) || result.other_issues.length > MAX_OTHER_ISSUES) {
    problems.push("other_issues must be a list of at most " + MAX_OTHER_ISSUES + " items.");
  } else {
    result.other_issues.forEach((issue, i) => {
      const label = "other_issues[" + i + "]";
      if (!issue || !PATTERN_IDS.includes(issue.pattern)) problems.push(label + ": unknown pattern tag.");
      checkQuote(issue && issue.quote, writing, label + ": quote", problems);
      if (!issue || !isNonEmptyString(issue.explanation)) problems.push(label + ": explanation is missing.");
    });
  }

  checkSentences(result.mistakes, "mistakes", PATTERN_IDS, writing, problems);
  checkSentences(result.correct_uses, "correct_uses", CORRECT_USE_IDS, writing, problems);

  if (!isNonEmptyString(result.summary)) problems.push("summary is missing.");

  return problems;
}

module.exports = { validateTaskCheck };
