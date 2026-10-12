// Checks the strong model's answers to the placement check and the C1 level check. Never trusts the AI.
// The schemas in level-prompt.js already fix the shape; these checks catch what a schema can't.
//
// Like task-validate.js, two kinds of checks:
// - validate...() returns a list of problems. Any problem rejects the whole answer (it would make
//   the result wrong or unreadable): a skill judged twice or not at all, an unknown band, a missing reason.
// - tidy...() fixes smaller problems instead, because these calls use the strong (expensive) model:
//   a "yes" whose quote is not in my writing becomes "no" (no proof, no pass), and a quote or
//   mistake sentence that is not in my writing is removed. It returns what it changed, for the log.
const { squash, isNonEmptyString } = require("./validate");
const { BANDS } = require("./config");
const { PATTERN_IDS } = require("./patterns");
const { placementSkills } = require("./placement");
const { MAX_LEVEL_EVIDENCE, MAX_MISSING } = require("./level-prompt");

// True when the quote is a non-empty piece of my writing (spaces and line breaks aside).
function isInWriting(quote, writing) {
  return isNonEmptyString(quote) && squash(writing).includes(squash(quote));
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Problems shared by both answers: the band, its reason and the summary.
function checkBand(result, problems) {
  if (!BANDS.includes(result.band)) problems.push("band is not an allowed value: " + JSON.stringify(result.band));
  if (!isNonEmptyString(result.band_reason)) problems.push("band_reason is missing.");
  if (!isNonEmptyString(result.summary)) problems.push("summary is missing.");
}

// ---- Placement ----

function validatePlacement(result, curriculum) {
  if (!isObject(result)) return ["The answer is not a JSON object."];
  const problems = [];
  checkBand(result, problems);
  if (!Array.isArray(result.mistakes)) problems.push("mistakes must be a list.");

  const ids = placementSkills(curriculum).map((s) => s.id);
  if (!Array.isArray(result.skills)) {
    problems.push("skills must be a list.");
    return problems;
  }
  for (const id of ids) {
    const count = result.skills.filter((s) => s && s.id === id).length;
    if (count === 0) problems.push("skill " + id + " is not judged.");
    if (count > 1) problems.push("skill " + id + " is judged " + count + " times.");
  }
  result.skills.forEach((skill, i) => {
    const label = "skills[" + i + "]";
    if (!skill || !ids.includes(skill.id)) problems.push(label + ": unknown skill id.");
    else if (skill.shown !== "yes" && skill.shown !== "no") problems.push(label + ": shown must be yes or no.");
    else if (!isNonEmptyString(skill.reason)) problems.push(label + ": reason is missing.");
  });
  return problems;
}

// Mistakes whose sentence is not in my writing, or with an unknown tag, are removed.
function tidyMistakes(result, writing, notes) {
  result.mistakes = result.mistakes.filter((m, i) => {
    const keep = m && PATTERN_IDS.includes(m.pattern) && isInWriting(m.sentence, writing);
    if (!keep) notes.push("mistakes[" + i + "] removed: not in the writing.");
    return keep;
  });
}

function tidyPlacement(result, writing) {
  const notes = [];
  for (const skill of result.skills) {
    if (skill.shown === "yes" && !isInWriting(skill.evidence, writing)) {
      notes.push("skill " + skill.id + ": the quote is not in the writing, so it counts as not shown.");
      skill.shown = "no";
    }
    if (skill.shown === "no") skill.evidence = "";
  }
  tidyMistakes(result, writing, notes);
  return notes;
}

// ---- C1 level check ----

function validateLevelCheck(result) {
  if (!isObject(result)) return ["The answer is not a JSON object."];
  const problems = [];
  checkBand(result, problems);
  if (!Array.isArray(result.evidence)) problems.push("evidence must be a list.");
  if (!Array.isArray(result.missing)) problems.push("missing must be a list.");
  else if (!result.missing.every(isNonEmptyString)) problems.push("every missing item must be a sentence.");
  return problems;
}

// Keeps evidence whose quote is in my writing and has a point (at most MAX_LEVEL_EVIDENCE), and at
// most MAX_MISSING missing items. Returns { notes, usable }: usable is false when no evidence is
// left, because a band without evidence from my text is never shown (golden rule 4).
function tidyLevelCheck(result, writing) {
  const notes = [];
  result.evidence = result.evidence.filter((e, i) => {
    const keep = e && isInWriting(e.quote, writing) && isNonEmptyString(e.point);
    if (!keep) notes.push("evidence[" + i + "] removed: the quote is not in the writing or has no point.");
    return keep;
  });
  if (result.evidence.length > MAX_LEVEL_EVIDENCE) {
    notes.push("evidence cut to " + MAX_LEVEL_EVIDENCE + ".");
    result.evidence = result.evidence.slice(0, MAX_LEVEL_EVIDENCE);
  }
  if (result.missing.length > MAX_MISSING) {
    notes.push("missing cut to " + MAX_MISSING + ".");
    result.missing = result.missing.slice(0, MAX_MISSING);
  }
  return { notes, usable: result.evidence.length > 0 };
}

module.exports = { validatePlacement, tidyPlacement, validateLevelCheck, tidyLevelCheck, isInWriting };
