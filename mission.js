// "Your mission for this text" on the Free write page: three goals that tie my free writing to
// the rest of the app, and the report on them after the check. Pure code: no database, no AI.
// - Show a skill: my newest passed skill on the ladder (today's skill when none is passed yet).
//   (This file only picks it. Which passed skills a text shows is judged in the Free write check
//   itself: skill-uses.js. The mission report does not use that yet.)
// - Avoid a habit: the mistake pattern my ledger says to watch (chooseFocus(), as "Watch out for").
// - Try a phrase: the first "try to use" phrase from my word bank (pickTryToUse()).
// The page shows the mission and sends it back with the check; code keeps only goals that are
// really mine (checkMission()), and missionReport() says how each judged goal went.
const { chooseFocus } = require("./blueprint");
const { getLadder } = require("./ladder");
const { pickTryToUse } = require("./word-bank");
const { PATTERN_IDS } = require("./patterns");

const TREND_TEXTS = 5; // how many of my latest Free write checks the habit line shows

// The mission for my next text: { skill, habit, phrase }, each null when there is nothing to pick.
// skill = { id, title }; habit = { pattern, errors, lastSlip }; phrase = { id, phrase, meaning }.
// rows = my ledger rows (summarize() in ledger.js); bank = getBank(); coreWords = vocab/C1.json.
function pickMission({ skills, attempts, rows, bank, coreWords }, now = new Date()) {
  const ladder = getLadder(skills, attempts, now);
  const passed = ladder.skills.filter((s) => s.passed);
  const skillId = passed.length > 0 ? passed[passed.length - 1].id : ladder.current;
  const skill = skillId ? skills.find((s) => s.id === skillId) : null;

  const focus = chooseFocus(rows);
  const habit = focus
    ? { pattern: focus.pattern, errors: focus.errors, lastSlip: focus.errors > 0 ? focus.examples[0] : null }
    : null;

  const [phrase] = pickTryToUse(bank, coreWords, null);
  return {
    skill: skill ? { id: skill.id, title: skill.title } : null,
    habit,
    phrase: phrase || null,
  };
}

// The mission the page sent back with my text, kept only where it is really mine: a skill in
// the curriculum, a known pattern, a phrase in my bank. Anything else becomes null, so a
// strange request can never invent a goal. Returns { skillId, pattern, phraseId }.
function checkMission(sent, { skills, bank }) {
  const m = sent && typeof sent === "object" ? sent : {};
  return {
    skillId: skills.some((s) => s.id === m.skillId) ? m.skillId : null,
    pattern: PATTERN_IDS.includes(m.pattern) && m.pattern !== "other" ? m.pattern : null,
    phraseId: bank.some((e) => e.id === m.phraseId) ? m.phraseId : null,
  };
}

// How my text did on its mission. mission = checkMission(); analysis = the Free write answer
// (mistakes, phrase_uses); found = my bank phrases code found in the text ([{ id, phrase }]);
// trend = this pattern's mistakes in my latest Free write checks, oldest first, this one last.
// Returns { habit, phrase, done, goals } (habit and phrase null when not in the mission):
// - habit = { pattern, count (in this text), trend, done (count is 0) }
// - phrase = { id, phrase, use: "correct" | "wrong" | "not_used" | "missing", done (correct) }
//   "not_used" = the words are there but the check says they are not this phrase;
//   "missing" = code did not find the phrase in my text at all.
// goals = how many goals were judged; done = how many went well.
function missionReport(mission, analysis, found, trend, bank) {
  let habit = null;
  if (mission.pattern) {
    const count = (analysis.mistakes || []).filter((m) => m.pattern === mission.pattern).length;
    habit = { pattern: mission.pattern, count, trend, done: count === 0 };
  }
  let phrase = null;
  if (mission.phraseId) {
    const entry = bank.find((e) => e.id === mission.phraseId);
    const spotted = found.find((f) => f.id === mission.phraseId);
    const judged = spotted ? (analysis.phrase_uses || []).find((u) => u.phrase === spotted.phrase) : null;
    // Code found it but the check said nothing about it: not counted as used.
    const use = !spotted ? "missing" : judged ? judged.use : "not_used";
    phrase = { id: entry.id, phrase: entry.phrase, use, done: use === "correct" };
  }
  const judged = [habit, phrase].filter(Boolean);
  return { habit, phrase, goals: judged.length, done: judged.filter((g) => g.done).length };
}

module.exports = { pickMission, checkMission, missionReport, TREND_TEXTS };
