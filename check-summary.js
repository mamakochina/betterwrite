// What the problem log keeps about each check (usage-log.js, kind "check"): one small summary,
// with no learner text except the sentences of the mistakes. Pure code: no database, no AI.
// The live checks and the one-time backfill (usage-backfill.js) both build their rows here,
// so the rows always have the same shape.

function countWords(text) {
  const words = typeof text === "string" ? text.trim().split(/\s+/) : [""];
  return words[0] === "" ? 0 : words.length;
}

// Only the tag and the sentence of each mistake (not the exact words), like the report needs.
function mistakeList(mistakes) {
  return (Array.isArray(mistakes) ? mistakes : []).map((m) => ({ pattern: m.pattern, sentence: m.sentence }));
}

// One Today check. Input:
//   result  the task check's answer (as saved in task_attempts), with small_things
//   text, passed, tryNumber (1, 2, 3)
//   kind    "learn" (a new skill), "review" (a skill I passed before) or "practice"
//   ms      how long the AI took (left out when not known)
//   sinceLastMs  from the second try: how long after my last try this one came (S16: the time I
//           needed to fix a "not yet"; left out on a first try)
// Output: { try, kind, passed, notYet: [item ids, accuracy included], onTopic (true / false, or
//   null when the answer has no on_topic), blocking: [small things that block the pass],
//   otherIssues: [{ title, pattern }], mistakes: [{ pattern, sentence }], words, ms? }
function summariseTaskCheck({ result, text, passed, tryNumber, kind, ms, sinceLastMs }) {
  const verdicts = Array.isArray(result.verdicts) ? result.verdicts : [];
  const issues = Array.isArray(result.other_issues) ? result.other_issues : [];
  const things = Array.isArray(result.small_things) ? result.small_things : [];
  const summary = {
    try: tryNumber,
    kind,
    passed: passed === true,
    notYet: verdicts.filter((v) => v.verdict === "not_yet").map((v) => v.id),
    onTopic: result.on_topic ? result.on_topic.verdict === "met" : null,
    blocking: things.filter((t) => t.blocking).map((t) => t.id),
    otherIssues: issues.map((i) => ({ title: i.title, pattern: i.pattern })),
    mistakes: mistakeList(result.mistakes),
    words: countWords(text),
  };
  if (typeof ms === "number") summary.ms = ms;
  if (typeof sinceLastMs === "number") summary.sinceLastMs = sinceLastMs;
  return summary;
}

// One Free write analysis: { band, issues (how many), mistakes, words, ms }.
function summariseFreeWrite({ analysis, text, ms }) {
  return {
    band: analysis.band,
    issues: Array.isArray(analysis.issues) ? analysis.issues.length : 0,
    mistakes: mistakeList(analysis.mistakes),
    words: countWords(text),
    ms,
  };
}

// The placement check: { band, skillsFound (how many skills it showed), mistakes (how many), words, ms }.
function summarisePlacement({ result, skillsFound, text, ms }) {
  return {
    band: result.band,
    skillsFound,
    mistakes: Array.isArray(result.mistakes) ? result.mistakes.length : 0,
    words: countWords(text),
    ms,
  };
}

// The C1 level check: { band, words, ms }.
function summariseLevelCheck({ result, text, ms }) {
  return { band: result.band, words: countWords(text), ms };
}

module.exports = { summariseTaskCheck, summariseFreeWrite, summarisePlacement, summariseLevelCheck };
