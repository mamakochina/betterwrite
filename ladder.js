// The skill ladder: which skill I work on, when a passed skill comes back as a review,
// when a skill is secure, when a stage is done, and which topic a task uses.
// Pure code: no database, no AI, no web page. The AI only judges my text; this file
// decides what that means (golden rule 1).
//
// The input is the list of my task attempts, one per check (try):
//   { taskId, skillId, topic, passed, date }
// Several tries of one task share a taskId. passed is true when that try met C1.
//
// The rules (from CLAUDE.md):
// - Current skill = the first skill in file order that has never been passed.
// - A skill is secure after passes on 2 different days. Reviews stop once it is secure.
// - A passed skill that is not secure comes back as a review on a later day.
// - Each session: at most 1 due review first, then the current skill.
// - A stage is done when all its skills are secure. The last stage done = ladder done.

const { findSmallThings, hasBlockingSmallThing } = require("./small-things");

const PASS_DAYS_TO_SECURE = 2; // passes on this many different days make a skill secure
const MAX_OWN_TOPIC_CHARS = 80; // longest topic I can type myself
const ACCURACY_ID = "accuracy"; // the id of the level's accuracy line in a check's verdicts

// The calendar day of a date, as "YYYY-MM-DD" in this computer's time zone.
// "Different days" means different calendar days, not 24 hours apart.
function dayOf(date) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Throws on a broken attempt, so a bug never quietly moves me up or down.
function checkAttempt(attempt) {
  if (!attempt || typeof attempt.skillId !== "string" || attempt.skillId === "") throw new Error("Attempt has no skillId.");
  if (typeof attempt.taskId !== "string" || attempt.taskId === "") throw new Error("Attempt has no taskId.");
  if (typeof attempt.topic !== "string" || attempt.topic === "") throw new Error("Attempt has no topic.");
  if (typeof attempt.passed !== "boolean") throw new Error("Attempt has no passed true/false.");
  if (Number.isNaN(new Date(attempt.date).getTime())) throw new Error("Attempt has a bad date: " + attempt.date);
}

// My tries on the skills of ONE level. The app teaches more than one level (curriculum.js) and a
// profile can switch between them, but each level keeps its own ladder: a try on a skill that is
// not in `skills` (another level's id) is ignored. Every place that reads tries together with a
// curriculum drops the others with this first. skills = the level's skills.
function attemptsOfSkills(attempts, skills) {
  const ids = new Set(skills.map((skill) => skill.id));
  return attempts.filter((a) => ids.has(a.skillId));
}

// Small slips (the accuracy line) stop a pass only from this stage on. On stages 1 and 2 (one sentence,
// two to three sentences) a slip is "Good to fix", never the reason for a "not yet": the audit of my 137
// live tries (2026-10-24, reports/verdict-audit-2026-10-24.md) found 34 of 103 not-yet tries blocked by
// one small slip alone, with every skill point met. The slips are still named, with their right words.
const SLIPS_BLOCK_FROM_STAGE = 3;

// True when a not-yet accuracy line stops a pass on this skill (a skill with no stage: yes, the strict rule).
function slipsBlock(skill) {
  return !Number.isInteger(skill.stage) || skill.stage >= SLIPS_BLOCK_FROM_STAGE;
}

// Marks a check's accuracy verdict with `blocks: false` when its slips do not stop the pass on this skill,
// so the page and the coach can show it as "Good to fix" (they read the flag, isPass() reads the stage: both
// follow slipsBlock()). A met accuracy line, or a skill where slips block, is left as it is.
function markSlips(skill, result) {
  const verdicts = result && Array.isArray(result.verdicts) ? result.verdicts : [];
  const accuracy = verdicts.find((v) => v.id === ACCURACY_ID);
  if (accuracy && accuracy.verdict === "not_yet" && !slipsBlock(skill)) accuracy.blocks = false;
  return result;
}

// Every checklist item AND the accuracy line are "met" (one part of the pass, see isTaskPass); on stages
// 1 and 2 the accuracy line is not needed (slipsBlock()).
// verdicts = [{ id, verdict: "met" | "not_yet" }] from the task check.
// A missing item counts as not yet, so a half answer from the AI can never be a pass.
function isPass(skill, verdicts) {
  const needed = [...skill.checklist.map((item) => item.id), ...(slipsBlock(skill) ? [ACCURACY_ID] : [])];
  return needed.every((id) => verdicts.some((v) => v.id === id && v.verdict === "met"));
}

// Pass = every checklist item, the accuracy line AND "on topic" are "met", and my writing has
// no blocking small thing (a capital letter at the start, . ! or ? at the end). Anything else
// is "not yet". result = the task check's answer; text = my writing (code looks at it again).
function isTaskPass(skill, result, text) {
  if (!result || !Array.isArray(result.verdicts)) return false;
  const onTopic = Boolean(result.on_topic) && result.on_topic.verdict === "met";
  return isPass(skill, result.verdicts) && onTopic && !hasBlockingSmallThing(findSmallThings(text));
}

// True when a checklist item is about an idea (what the writing says), not about language (how it
// is said). Only an idea item gets thinking questions and thinking hints. The accuracy line is
// language, and so is an item without a "kind" (an older or test skill).
function isIdeaItem(skill, itemId) {
  const item = skill.checklist.find((i) => i.id === itemId);
  return Boolean(item) && item.kind === "idea";
}

// The state of every skill, in file order:
// { id, stage, passDays (how many different days I passed it), passed, secure, lastPassDay }
function skillStates(skills, attempts) {
  attempts.forEach(checkAttempt);
  return skills.map((skill) => {
    const days = new Set(attempts.filter((a) => a.skillId === skill.id && a.passed).map((a) => dayOf(a.date)));
    const sorted = [...days].sort();
    return {
      id: skill.id,
      stage: skill.stage,
      passDays: days.size,
      passed: days.size >= 1,
      secure: days.size >= PASS_DAYS_TO_SECURE,
      lastPassDay: sorted.length > 0 ? sorted[sorted.length - 1] : null,
    };
  });
}

// The whole ladder for today:
// { skills: skillStates, stages: [{ stage, done }], current, review, ladderDone }
// current = the skill id to learn (null when every skill is passed).
// review  = one passed-but-not-secure skill id to review first (null when none is due).
function getLadder(skills, attempts, now = new Date()) {
  const states = skillStates(skills, attempts);
  const today = dayOf(now);

  const current = states.find((s) => !s.passed);

  // A review is due when the skill was passed on an earlier day, is not secure yet,
  // and I have not tried it today (so a failed review waits until tomorrow).
  const triedToday = new Set(attempts.filter((a) => dayOf(a.date) === today).map((a) => a.skillId));
  const due = states.filter((s) => s.passed && !s.secure && s.lastPassDay < today && !triedToday.has(s.id));
  // Most overdue first. sort() keeps file order for skills passed on the same day.
  due.sort((a, b) => a.lastPassDay.localeCompare(b.lastPassDay));

  const stageNumbers = [...new Set(states.map((s) => s.stage))].sort((a, b) => a - b);
  const stages = stageNumbers.map((stage) => ({
    stage,
    done: states.filter((s) => s.stage === stage).every((s) => s.secure),
  }));

  return {
    skills: states,
    stages,
    current: current ? current.id : null,
    review: due.length > 0 ? due[0].id : null,
    ladderDone: stages.length > 0 && stages[stages.length - 1].done,
  };
}

// The topic to show for a task. Topics I have not used for this skill come first
// (in file order), then used ones, least recently used first. A topic counts as
// used once I have checked writing on it. My own topics are not in the list.
// currentTopic = the topic on screen now: the "Different topic" button passes it and
// gets the next one in that order (going round), so it can be pressed as often as I like.
function nextTopic(skill, attempts, currentTopic = null) {
  attempts.forEach(checkAttempt);
  const lastUsed = new Map(); // topic -> newest attempt time
  for (const a of attempts) {
    if (a.skillId !== skill.id) continue;
    const time = new Date(a.date).getTime();
    if (!lastUsed.has(a.topic) || time > lastUsed.get(a.topic)) lastUsed.set(a.topic, time);
  }
  const unused = skill.topics.filter((t) => !lastUsed.has(t));
  const used = skill.topics.filter((t) => lastUsed.has(t)).sort((a, b) => lastUsed.get(a) - lastUsed.get(b));
  const order = [...unused, ...used];

  const at = order.indexOf(currentTopic);
  return at === -1 ? order[0] : order[(at + 1) % order.length];
}

// My own topic, cleaned up (extra spaces removed), or an error message in plain words.
// Returns { topic } or { error }.
function checkOwnTopic(text) {
  const topic = typeof text === "string" ? text.trim().replace(/\s+/g, " ") : "";
  if (topic === "") return { error: "Type a topic first." };
  if (topic.length > MAX_OWN_TOPIC_CHARS) return { error: `Keep the topic under ${MAX_OWN_TOPIC_CHARS} characters.` };
  return { topic };
}

// The task text with the topic put in.
function fillTask(skill, topic) {
  return skill.task.split("{topic}").join(topic);
}

// Same rule as countWords() in analyze.js.
function countWords(text) {
  const words = text.trim().split(/\s+/);
  return words[0] === "" ? 0 : words.length;
}

// A quiet note when my text is outside the stage's word limits, or null when it is inside.
// Never a block, and never a "not yet" on its own. stage = { words: [min, max] } from the curriculum.
function wordCountNote(stage, text) {
  const count = countWords(text);
  const [min, max] = stage.words;
  if (count >= min && count <= max) return null;
  return { count, min, max, note: `${count} words: this stage usually takes ${min}-${max}.` };
}

module.exports = {
  getLadder,
  attemptsOfSkills,
  skillStates,
  isPass,
  isTaskPass,
  slipsBlock,
  markSlips,
  SLIPS_BLOCK_FROM_STAGE,
  isIdeaItem,
  nextTopic,
  checkOwnTopic,
  fillTask,
  wordCountNote,
  dayOf,
  checkAttempt,
  PASS_DAYS_TO_SECURE,
  MAX_OWN_TOPIC_CHARS,
  ACCURACY_ID,
};
