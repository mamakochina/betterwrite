// "Your focus" on Today (COACH-MODE.md, slice 2): the one thinking habit that stops most of my
// tries, how often it stopped me, a few of my own words next to the C1 words for them, and one
// grammar mistake that keeps coming back. Pure code: no database, no AI, no cost.
//
// Rules:
// - Only my newest RECENT_TRIES task tries count (a placement pass is not a task try).
//   With fewer than MIN_TRIES of them there is no focus (null).
// - A try is "stopped by an idea point" when it is not passed and one of the skill's idea
//   items (kind "idea", isIdeaItem() in ladder.js) is "not yet". That count is the number shown
//   ("16 of your last 19 tries"): thinking faults are only tagged since 2026-10-20, too few to count.
// - The habit is named after the thinking fault (reasoning.js) found in the most different tasks,
//   when it leads clearly: in FAULT_MIN_TASKS or more tasks, and in more tasks than any other fault.
//   Otherwise the habit is the general one: a general result instead of the exact change.
//   The name is always plain everyday words (HABITS), never the fault's short name ("Jump").
// - Free write counts next to the tasks (2026-10-23): a Free write check is one more "task" for this rule, and the
//   thinking tags of its idea notes (reasoning_events with source "free_write") are faults like the task check's.
//   Only my newest RECENT_FREE_WRITES checks count. The count shown ("16 of your last 19 tries") and the pairs stay
//   about task tries (a Free write check has no C1 version to take my words from). A Free write fault is evidence
//   only: it never changes passed, secure or the ledger.
// - The pairs are my words from an idea point that was not yet, next to the C1 words for them:
//   the not-yet quote must be (part of) a change in the C1 version of the same try. Only short,
//   clean pairs (my words at most MAX_MINE_WORDS, the C1 words at most MAX_C1_WORDS: a longer C1
//   side is a whole clause, not words to learn), and only from tries whose C1 version I may see
//   (the task is passed, closed or used up; golden rule 3).
// - The grammar line: the mistake pattern with the most errors in real writing (at least
//   GRAMMAR_MIN_ERRORS) that is still Learning. "other" never counts (it has no name).
const { isIdeaItem, attemptsOfSkills } = require("./ladder");
const { faultById } = require("./reasoning");
const { summarize, REAL_WRITING } = require("./ledger");
const { taskState, canSeeC1 } = require("./today");

const RECENT_TRIES = 20; // the newest task tries the focus looks at
const MIN_TRIES = 5; // fewer tries than this: no focus yet
const RECENT_FREE_WRITES = 5; // the newest Free write checks whose thinking tags count next to the tries
const FAULT_MIN_TASKS = 3; // a fault must be found in this many different tasks to name the habit
const MAX_PAIRS = 3; // my words next to their C1 words
const MAX_MINE_WORDS = 6; // a pair's "You wrote" side: a few words, never a sentence
const MAX_C1_WORDS = 8; // a pair's C1 side: words to learn, never a whole clause
const GRAMMAR_MIN_ERRORS = 3; // errors in real writing before a grammar pattern is named

// The habit in plain B1 words: `name` is the one bold sentence, `short` its words for a phone's
// one line, `plain` the line under it. "idea" is the general habit; the others follow a fault.
const CHAIN = {
  name: "Say the exact next step, not a general result",
  short: "the exact next step",
  plain: "Your steps jump to a general result. At C1 each step says exactly what happens next.",
};
const HABITS = {
  idea: {
    name: "Say the exact change, not a general result",
    short: "the exact change",
    plain: "Your idea stays general. At C1 you say exactly what changes, for whom, and why.",
  },
  jump: CHAIN,
  repeat: CHAIN,
  wrong_direction: CHAIN,
  vague_example: {
    name: "Give an example a reader can picture",
    short: "an example to picture",
    plain: "Your example stays general. At C1 a reader can see who, where and what happened.",
  },
  restates_point: {
    name: "Say what the example proves, not the point again",
    short: "what the example proves",
    plain: "After the example you say your point again. At C1 you say what it proves, and why.",
  },
  off_point: {
    name: "Say what the example proves, not the point again",
    short: "what the example proves",
    plain: "Your comment drifts from your point. At C1 it says which part the example proves, and why.",
  },
  no_new_ending: { name: "End with something new, not your first sentence again", short: "something new at the end", plain: "Your last sentence says the start again. At C1 it says what follows from your argument." },
  no_reason: { name: "Say why your point is true", short: "the reason why", plain: "You make a point but do not say why it is true." },
  unanswered: { name: "Answer the other side, do not only name it", short: "answer the other side", plain: "You name the other side but never answer it." },
  no_limit: { name: "Say when your idea stops being true", short: "when it stops", plain: "You do not say when your idea stops being true." },
  no_comparison: { name: "Say which side matters more, and why", short: "which side matters", plain: "You give both sides but do not say which matters more." },
  topic_only: { name: "Make a point someone could disagree with", short: "a real point", plain: "You name the topic but do not say what you think about it." },
};

// The one-line test.
const FOCUS_TEST = "If the sentence would fit any topic, it is not C1 yet.";

// Small helpers: the same words, ignoring capitals and spaces; and how many words a text has.
const squash = (text) => String(text || "").toLowerCase().replace(/\s+/g, " ").trim();
const wordCount = (text) => squash(text).split(" ").filter(Boolean).length;

// The not-yet idea verdicts of one try ([] for a pass or a try without verdicts).
function ideaMisses(skill, attempt) {
  if (attempt.passed || !skill) return [];
  const verdicts = attempt.result && Array.isArray(attempt.result.verdicts) ? attempt.result.verdicts : [];
  return verdicts.filter((v) => v.verdict === "not_yet" && isIdeaItem(skill, v.id));
}

// The fault found in the most different tasks, if it leads clearly; otherwise null.
// events = reasoning_events rows ({ fault, taskId }); taskIds = the tasks of my recent tries and the checks of my
// recent Free writes (each counts once, whatever its source).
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

// The session ids of my newest RECENT_FREE_WRITES Free write checks that left thinking tags (reasoning_events with
// source "free_write", oldest first), newest first.
function recentFreeWrites(events) {
  const ids = [];
  for (let i = events.length - 1; i >= 0 && ids.length < RECENT_FREE_WRITES; i--) {
    if (events[i].source === "free_write" && !ids.includes(events[i].taskId)) ids.push(events[i].taskId);
  }
  return ids;
}

// My words from not-yet idea points, next to the C1 words for them (newest first, at most
// MAX_PAIRS, one per try, short and clean only). fault = only verdicts with this fault (null = any).
function pickPairs(skills, recent, allAttempts, fault) {
  const tidy = (words) => String(words).trim().replace(/^[,;:]\s*/, "").replace(/[,;:.]$/, ""); // a change may start or end with a comma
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
        if (from === "" || typeof c.to !== "string" || !(from.includes(quote) || quote.includes(from))) return false;
        return wordCount(tidy(c.from)) <= MAX_MINE_WORDS && wordCount(tidy(c.to)) <= MAX_C1_WORDS;
      });
      if (!change || pairs.some((p) => squash(p.mine) === squash(tidy(change.from)))) continue;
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

// The focus, or null.
// curriculum = curriculum.js; attempts = getAttempts() (oldest first); reasoningEvents =
// getReasoningEvents(); ledgerEvents = getEvents(); lessons = lessons.json (LESSONS).
// Returns { habit: { kind, fault?, name, short, plain }, stopped, of, pairs, grammar, test }.
function focusView(curriculum, allAttempts, reasoningEvents, ledgerEvents, lessons, now = new Date()) {
  const attempts = attemptsOfSkills(allAttempts, curriculum.skills); // tries of another level are ignored
  const tries = attempts.filter((a) => a.result && Array.isArray(a.result.verdicts) && !a.result.placement);
  const recent = tries.slice(-RECENT_TRIES);
  if (recent.length < MIN_TRIES) return null;

  const skillOf = (a) => curriculum.skills.find((s) => s.id === a.skillId);
  const stopped = recent.filter((a) => ideaMisses(skillOf(a), a).length > 0).length;
  if (stopped === 0) return null;

  // A leading fault only names the habit; the count stays every try an idea point stopped.
  const fault = leadingFault(reasoningEvents, new Set([...recent.map((a) => a.taskId), ...recentFreeWrites(reasoningEvents)]));
  const habit = fault && HABITS[fault] ? { kind: "fault", fault, ...HABITS[fault] } : { kind: "idea", ...HABITS.idea };
  // The texts are written for C1 ("At C1 each step says ..."); on another level they name that level.
  const level = curriculum.level || "C1";
  const forLevel = (text) => text.replace(/\bC1\b/g, level);
  habit.plain = forLevel(habit.plain);

  let pairs = pickPairs(curriculum.skills, recent, attempts, habit.kind === "fault" ? fault : null);
  if (pairs.length === 0 && habit.kind === "fault") pairs = pickPairs(curriculum.skills, recent, attempts, null);

  return { habit, stopped, of: recent.length, pairs, grammar: grammarLine(ledgerEvents, lessons, now), test: forLevel(FOCUS_TEST) };
}

module.exports = { focusView, leadingFault, recentFreeWrites, pickPairs, grammarLine, HABITS, FOCUS_TEST, RECENT_TRIES, MIN_TRIES, RECENT_FREE_WRITES, FAULT_MIN_TASKS, MAX_PAIRS, MAX_MINE_WORDS, MAX_C1_WORDS, GRAMMAR_MIN_ERRORS };
