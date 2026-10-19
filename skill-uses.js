// Ladder skills shown in Free write ("you used skill X correctly here"). Pure code: no database,
// no AI. Golden rule 6: real mastery shows in free writing. The AI only says which skills a text
// clearly shows (with a quote); this file picks which skills are asked about, checks the answer
// and counts the uses (golden rule 1). It is evidence only: a Free write use never changes what
// is passed or secure on the ladder (ladder.js).
const { getLadder, dayOf } = require("./ladder");
const { squash } = require("./validate");

const MAX_SKILLS_JUDGED = 10; // the most skills one Free write check is asked about
const MAX_REASON_WORDS = 30; // a longer reason is cut, never rejected

// The skills a Free write text is judged on: the skills I have passed (a skill I have not passed
// is still being learned), the newest on the ladder first when there are more than the limit.
// Returns them in file order, each { id, title, canDo, checklist: [text] }.
function skillsToJudge(skills, attempts, now = new Date()) {
  const passed = new Set(getLadder(skills, attempts, now).skills.filter((s) => s.passed).map((s) => s.id));
  const picked = skills.filter((s) => passed.has(s.id)).slice(-MAX_SKILLS_JUDGED);
  return picked.map((s) => ({ id: s.id, title: s.title, canDo: s.canDo, checklist: s.checklist.map((item) => item.text) }));
}

// The part of the user message that lists these skills (none = no part), after the essay. It
// is here, not in the system prompt, so the cached prompt stays the same for everyone.
function buildSkillsMessage(skills) {
  if (skills.length === 0) return "";
  const list = skills.map((s) => "Skill " + s.id + ": " + s.title + "\nGoal: " + s.canDo + "\nChecklist:\n" + s.checklist.map((t) => "  - " + t).join("\n"));
  return "\n\n<ladder_skills>\n" + list.join("\n\n") + "\n</ladder_skills>";
}

function cutWords(text, max) {
  const words = text.trim().split(/\s+/);
  return words.length <= max ? words.join(" ") : words.slice(0, max).join(" ") + "…";
}

// True when the quoted words sit on a mistake the check tagged in the same text. A skill is only
// shown by correct English, so a quote that holds a wrong word does not count.
function overlapsMistake(evidence, mistakes) {
  const quote = squash(evidence);
  return (mistakes || []).some((m) => {
    if (typeof m.words === "string" && m.words.trim() !== "") return quote.includes(squash(m.words));
    const sentence = typeof m.sentence === "string" ? squash(m.sentence) : "";
    return sentence !== "" && (sentence.includes(quote) || quote.includes(sentence));
  });
}

// The skill uses of one answer, kept only where they are real: a skill that was asked about, once
// each, with a quote that is in my text and not on a tagged mistake, and a reason. Anything else
// is dropped (the check is never rejected over it); notes says what was dropped, for the log.
// Returns [{ id, title, evidence, reason }].
function tidySkillUses(raw, sent, text, mistakes, notes = []) {
  const list = Array.isArray(raw) ? raw : [];
  const kept = [];
  for (const use of list) {
    const skill = use && sent.find((s) => s.id === use.id);
    let problem = null;
    if (!skill) problem = "not a skill that was asked about";
    else if (kept.some((k) => k.id === skill.id)) problem = "given twice";
    else if (typeof use.evidence !== "string" || use.evidence.trim() === "" || !squash(text).includes(squash(use.evidence))) problem = "the quote is not in the text";
    else if (typeof use.reason !== "string" || use.reason.trim() === "") problem = "no reason";
    else if (overlapsMistake(use.evidence, mistakes)) problem = "the quote holds a tagged mistake";
    if (problem) {
      notes.push("skill_uses: dropped " + JSON.stringify(use) + " (" + problem + ")");
      continue;
    }
    kept.push({ id: skill.id, title: skill.title, evidence: use.evidence.trim(), reason: cutWords(use.reason, MAX_REASON_WORDS) });
  }
  return kept;
}

// How often I showed each skill in Free write, from the saved rows ({ skill_id, session_id, date }):
// { skillId: { texts (how many checked texts), days (how many different days), last (newest date) } }.
function useCounts(rows) {
  const counts = {};
  for (const row of rows) {
    const c = counts[row.skill_id] || (counts[row.skill_id] = { sessions: new Set(), days: new Set(), last: row.date });
    c.sessions.add(row.session_id);
    c.days.add(dayOf(row.date));
    if (row.date > c.last) c.last = row.date;
  }
  const result = {};
  for (const [id, c] of Object.entries(counts)) result[id] = { texts: c.sessions.size, days: c.days.size, last: c.last };
  return result;
}

module.exports = { skillsToJudge, buildSkillsMessage, tidySkillUses, useCounts, MAX_SKILLS_JUDGED };
