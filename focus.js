// "Your focus" on Today (COACH-MODE.md, slice 2): the one thinking habit that stops most of my
// tries, how often it stopped me, a few of my own sentences next to their C1 words, and one
// grammar mistake that keeps coming back. Pure code: no database, no AI, no cost.
//
// Rules:
// - Only my newest RECENT_TRIES task tries count (a placement pass is not a task try).
//   With fewer than MIN_TRIES of them there is no card (null).
// - A try is "stopped by an idea point" when it is not passed and one of the skill's idea
//   items (kind "idea", isIdeaItem() in ladder.js) is "not yet".
// - The habit is the thinking fault (reasoning.js) found in the most different tasks, when it
//   leads clearly: in FAULT_MIN_TASKS or more tasks, and in more tasks than any other fault.
//   Otherwise (or when there are no faults: tagging only started on 2026-10-20) the habit is
//   "idea points" in general.
// - The pairs are my words from an idea point that was not yet, next to the C1 words for them:
//   the not-yet quote must be (part of) a change in the C1 version of the same try. Only tries
//   whose C1 version I may see (the task is passed, closed or used up; golden rule 3).
// - The grammar line: the mistake pattern with the most errors in real writing (at least
//   GRAMMAR_MIN_ERRORS) that is still Learning. "other" never counts (it has no name).
const { isIdeaItem } = require("./ladder");
const { faultById } = require("./reasoning");
const { summarize, REAL_WRITING } = require("./ledger");
const { taskState, canSeeC1 } = require("./today");

const RECENT_TRIES = 20; // the newest task tries the card looks at
const MIN_TRIES = 5; // fewer tries than this: no card yet
const FAULT_MIN_TASKS = 3; // a fault must be found in this many different tasks to be the habit
const MAX_PAIRS = 3; // my sentences next to their C1 words
const GRAMMAR_MIN_ERRORS = 3; // errors in real writing before a grammar pattern is named

// The habit when no single fault leads: plain B1 words, because I read them.
const IDEA_HABIT = {
  kind: "idea",
  name: "A general idea instead of the exact change",
  plain: "Your idea stays general. At C1 you say exactly what changes, for whom, and why.",
};

// The one-line test on the card.
const FOCUS_TEST = "If the sentence would fit any topic, it is not C1 yet.";

// Small helper: the same words, ignoring capitals and spaces.
const squash = (text) => String(text || "").toLowerCase().replace(/\s+/g, " ").trim();

// The not-yet idea verdicts of one try ([] for a pass or a try without verdicts).
function ideaMisses(skill, attempt) {
  if (attempt.passed || !skill) return [];
  const verdicts = attempt.result && Array.isArray(attempt.result.verdicts) ? attempt.result.verdicts : [];
  return verdicts.filter((v) => v.verdict === "not_yet" && isIdeaItem(skill, v.id));
}

// The fault found in the most different tasks, if it leads clearly; otherwise null.
// events = reasoning_events rows ({ fault, taskId }); taskIds = the tasks of my recent tries.
function leadingFault(events, taskIds) {
  const tasks = {};
  for (const e of events) {
    if (!taskIds.has(e.taskId) || !faultById(e.fault)) continue;
    (tasks[e.fault] = tasks[e.fault] || new Set()).add(e.taskId);
  }
  const ranked = Object.entries(tasks)
    .map(([fault, set]) => ({ fault, tasks: set.size }))
    .sort((a, b) => b.tasks - a.tasks || (a.fault < b.fault ? -1 : 1));
  const [first, second] = ranked;
  if (!first || first.tasks < FAULT_MIN_TASKS) return null;
  if (second && second.tasks === first.tasks) return null;
  return first.fault;
}

// My words from not-yet idea points, next to the C1 words for them (newest first, at most MAX_PAIRS).
// fault = only verdicts with this fault (null = any idea point).
function pickPairs(skills, recent, allAttempts, fault) {
  const pairs = [];
  for (const attempt of [...recent].reverse()) {
    if (pairs.length >= MAX_PAIRS) break;
    const c1 = attempt.result && attempt.result.c1_version;
    if (!c1 || !Array.isArray(c1.changes) || !canSeeC1(taskState(allAttempts, attempt.taskId))) continue;
    const skill = skills.find((s) => s.id === attempt.skillId);
    for (const v of ideaMisses(skill, attempt)) {
      if (fault && v.fault !== fault) continue;
      const quote = squash(v.evidence);
      if (quote === "") continue;
      const change = c1.changes.find((c) => {
        const from = squash(c.from);
        return from !== "" && typeof c.to === "string" && c.to.trim() !== "" && (from.includes(quote) || quote.includes(from));
      });
      if (!change || pairs.some((p) => squash(p.mine) === squash(change.from))) continue;
      const tidy = (words) => words.trim().replace(/^[,;:]\s*/, ""); // a change may start with a comma
      pairs.push({ mine: tidy(change.from), c1: tidy(change.to), why: typeof change.why === "string" ? change.why : "", topic: attempt.topic, skillTitle: skill.title });
      break; // one pair per try, so the pairs come from different writing
    }
  }
  return pairs;
}

// The grammar mistake that keeps coming back, or null: { pattern, title, errors }.
function grammarLine(events, lessons, now) {
  const learning = new Set(summarize(events, now).filter((row) => row.status === "Learning").map((row) => row.pattern));
  let best = null;
  for (const pattern of learning) {
    if (pattern === "other" || !lessons[pattern]) continue;
    const errors = events.filter((e) => e.pattern === pattern && e.outcome === "error" && REAL_WRITING.includes(e.source)).length;
    if (errors < GRAMMAR_MIN_ERRORS) continue;
    if (!best || errors > best.errors || (errors === best.errors && pattern < best.pattern)) best = { pattern, title: lessons[pattern].title, errors };
  }
  return best;
}

// The focus card, or null.
// curriculum = curriculum.js; attempts = getAttempts() (oldest first); reasoningEvents =
// getReasoningEvents(); ledgerEvents = getEvents(); lessons = lessons.json (LESSONS).
// Returns { habit: { kind, fault?, name, plain }, stopped, of, pairs, grammar, test }.
function focusView(curriculum, attempts, reasoningEvents, ledgerEvents, lessons, now = new Date()) {
  const tries = attempts.filter((a) => a.result && Array.isArray(a.result.verdicts) && !a.result.placement);
  const recent = tries.slice(-RECENT_TRIES);
  if (recent.length < MIN_TRIES) return null;

  const skillOf = (a) => curriculum.skills.find((s) => s.id === a.skillId);
  const stoppedTries = recent.filter((a) => ideaMisses(skillOf(a), a).length > 0);
  if (stoppedTries.length === 0) return null;

  // A fault leads only when it also stopped tries I can count; otherwise "idea points" in general.
  const fault = leadingFault(reasoningEvents, new Set(recent.map((a) => a.taskId)));
  const faultTries = fault ? stoppedTries.filter((a) => ideaMisses(skillOf(a), a).some((v) => v.fault === fault)) : [];
  let habit = IDEA_HABIT;
  let stopped = stoppedTries.length;
  if (fault && faultTries.length > 0) {
    const f = faultById(fault);
    habit = { kind: "fault", fault, name: f.name, plain: f.plain };
    stopped = faultTries.length;
  }

  let pairs = pickPairs(curriculum.skills, recent, attempts, habit.kind === "fault" ? fault : null);
  if (pairs.length === 0 && habit.kind === "fault") pairs = pickPairs(curriculum.skills, recent, attempts, null);

  return {
    habit,
    stopped,
    of: recent.length,
    pairs,
    grammar: grammarLine(ledgerEvents, lessons, now),
    test: FOCUS_TEST,
  };
}

module.exports = { focusView, leadingFault, pickPairs, grammarLine, IDEA_HABIT, FOCUS_TEST, RECENT_TRIES, MIN_TRIES, FAULT_MIN_TASKS, MAX_PAIRS, GRAMMAR_MIN_ERRORS };
