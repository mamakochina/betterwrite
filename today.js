// What the Today page shows: which skill, which topic, and what the browser needs to draw
// the skill card, the task and the ladder in the header. Pure code: no database, no AI.
// The rules themselves live in ladder.js; this file only puts them together for one page.
//
// Order for a session (CLAUDE.md):
// 1. A task I already started today and have not passed yet (the topic stays locked).
//    If I asked to see the C1 version of that task, it is closed: the same skill comes
//    back at once as a new task, on a new topic.
// 2. At most 1 due review.
// 3. The current skill (the first one I have never passed).
// 4. Nothing left: every skill is passed and no review is due today, or the current
//    skill used up its tries today (it rests until tomorrow).
//
// Practice: I can also pick a skill I have passed from the ladder and practise it again.
// It is a normal task (same tries, hints and C1 version), and a pass counts like any pass,
// so it still needs passes on 2 different days to make the skill secure. Practice tasks
// never take over the plan above: today's task comes back as I left it.
//
// A task has at most 5 tries. After the last "not yet" the task stays not passed, I see the
// C1 version and the model, and the same skill comes back at once on a new topic (like
// "Show me a C1 version").
const { getLadder, attemptsOfSkills, nextTopic, fillTask, dayOf, ACCURACY_ID } = require("./ladder");
const { thinkView } = require("./reasoning");

const MAX_TRIES_PER_TASK = 5; // checks per task; also a cost guard
// "Show me the answer" (coach.js): a pass still counts after the answer for at most this many points
// of a task; one more answer and the pass does not count toward moving up (my rule, 2026-10-22).
const FREE_ANSWERS_PER_TASK = 2;

// Coach mode, "Fix it together" (COACH-MODE.md, slice 1): after a "not yet" the coach goes through
// the points one at a time instead of showing the whole fix list. A switch, and the skills it is on
// for: the two pilot skills first, then stages 2 to 5 of both ladders (COACH-SPREAD, slices 1 to 4); "all" puts it on every skill.
// Stage 1 stays on the normal feedback. Think first (a skill with `think` in its curriculum file) is separate: only
// the skills with think rows have it, and a skill that is mostly about wording has Fix it together without it.
const COACH_MODE_ON = true;
const COACH_SKILLS = [
  "c1-cause-chain", "c1-example-comment",
  "c1-summary-nouns", "c1-contrast-linkers", "c1-punctuation",
  "b2-add-contrast", "b2-example", "b2-cause-result", "b2-refer-back",
  // Stage 3, short paragraph (slice 2).
  "c1-controlling-idea", "c1-counterargument", "c1-problem-solution", "c1-abstract-idea",
  "b2-main-idea", "b2-pros-cons", "b2-problem-solution",
  // Stage 4, full paragraph (slice 3).
  "c1-developed-argument", "c1-formal-register", "c1-weigh-and-judge",
  "b2-argue-opinion", "b2-other-view", "b2-formal-style",
  // Stage 5, short essay (slice 4).
  "c1-essay-introduction", "c1-essay-paragraphing", "c1-essay-conclusion",
  "b2-essay-intro", "b2-essay-body", "b2-essay-conclusion",
];
// Open choices, with the simple default: the coach says "I" ("I only ask"); the frame shows on the
// card from the first turn, with "See it done" (false: only after a good answer); the dialogue says
// "Point 1 of 3".
const COACH_SAYS_I = true;
const FRAME_BEFORE_ANSWER = true;
const SHOW_POINT_COUNT = true;

// True when "Fix it together" is on for this skill.
function coachModeFor(skillId) {
  return COACH_MODE_ON && (COACH_SKILLS === "all" || COACH_SKILLS.includes(skillId));
}

// One task's state: { tries, passed, revealed, triesLeft, usedUp }.
// revealed = I asked to see the C1 version: the task is closed and stays not passed.
// usedUp = every try used and none passed: the task is over, and stays not passed.
function taskState(attempts, taskId) {
  const mine = attempts.filter((a) => a.taskId === taskId);
  const passed = mine.some((a) => a.passed);
  const revealed = !passed && mine.some((a) => a.revealed);
  const triesLeft = passed || revealed ? 0 : Math.max(0, MAX_TRIES_PER_TASK - mine.length);
  return { tries: mine.length, passed, revealed, triesLeft, usedUp: !passed && !revealed && triesLeft === 0 };
}

// The C1 version of my writing may only be seen after a pass, after my last try, or when I
// asked for it (golden rule 3). Until then the server keeps it.
function canSeeC1(state) {
  return state.passed || state.revealed || state.usedUp;
}

// A check's result as the browser may see it: without the C1 version while it is held back.
// Old results without the newer fields are sent as they are.
// The hidden answers of the idea items (the sentences the questions are made from, task-prompt.js)
// are held back the same way: the coach shows one only on "Show me the answer".
function publicResult(fullResult, state) {
  const result = withoutNotes(fullResult);
  if (!result || canSeeC1(state)) return result;
  const copy = { ...result };
  if (Array.isArray(result.verdicts)) copy.verdicts = withoutAnswers(result.verdicts);
  delete copy.c1_version;
  delete copy.step_up; // the one-step-up version exists only after a pass, but it is held back the same way
  if (result.coach && result.coach.checked && result.coach.checked.result) {
    copy.coach = { ...result.coach, checked: { ...result.coach.checked, result: { ...result.coach.checked.result, verdicts: withoutAnswers(result.coach.checked.result.verdicts) } } };
  }
  return copy;
}

// Notes the server keeps with a try for its own use (the highest hint rung asked for each item, and the items
// the practice offer was logged for: move-practice-offer.js). The page has no use for them.
const SERVER_NOTES = ["hint_rungs", "practice_offered"];
function withoutNotes(result) {
  if (!result || typeof result !== "object" || !SERVER_NOTES.some((name) => name in result)) return result;
  const copy = { ...result };
  for (const name of SERVER_NOTES) delete copy[name];
  return copy;
}

const withoutAnswers = (verdicts) =>
  (Array.isArray(verdicts) ? verdicts : []).map((v) => {
    if (!v || !("answer" in v)) return v;
    const { answer, ...rest } = v;
    return rest;
  });

// True when a check's result holds a C1 version (it may still be held back).
function hasC1(result) {
  return Boolean(result && result.c1_version && result.c1_version.text);
}

// The item the hints are about: the first "not yet" in the skill's order (checklist
// items first, then the accuracy line). Returns its id, or null when everything is met.
function firstUnmet(skill, verdicts) {
  if (!Array.isArray(verdicts)) return null;
  const order = [...skill.checklist.map((item) => item.id), ACCURACY_ID];
  return order.find((id) => !verdicts.some((v) => v.id === id && v.verdict === "met")) || null;
}

// The right words for the slips of a try, from the records call's mistakes (`words` = my wrong words,
// `fix` = the right words that replace them; ledger-store.js keeps the same pair for My ledger):
// [{ words, fix }], once per wrong words, only pairs that really change something. Shown under the
// accuracy line and the other issues (2026-10-24: a slip is not the skill, so its riddle is replaced
// by the right word; the skill's own points still never get the words, golden rule 3).
function rightWordsOf(result) {
  const mistakes = result && Array.isArray(result.mistakes) ? result.mistakes : [];
  const out = [];
  for (const m of mistakes) {
    const words = m && typeof m.words === "string" ? m.words.trim() : "";
    const fix = m && typeof m.fix === "string" ? m.fix.trim() : "";
    if (words === "" || fix === "" || words.toLowerCase() === fix.toLowerCase()) continue;
    if (out.some((e) => e.words.toLowerCase() === words.toLowerCase())) continue;
    out.push({ words, fix });
  }
  return out;
}

// "I think this is right" (2026-10-24): the same text is checked once more and the kinder verdict of the two
// counts, so the model's own noise (the audit found the same text judged pass and not yet on one day) costs me
// a button, not a try. first = the try's result, second = the new check's result (both tidied). Returns
// { result, flipped }: result is the first result with every point the second check met now met (its
// evidence and reason), "on topic" the same way, and the second check's summary when something flipped;
// flipped = the ids that moved ("topic" for on topic). A point met in the first check is never made not yet:
// kinder, never stricter. A not-yet item whose same_as pointed at a point that is met now stands alone.
// The pass is worked out afterwards by isTaskPass() (code decides, never the AI). Nothing else changes.
function mergeKinder(first, second) {
  const result = JSON.parse(JSON.stringify(first || {}));
  const flipped = [];
  const after = second && Array.isArray(second.verdicts) ? second.verdicts : [];
  result.verdicts = (Array.isArray(result.verdicts) ? result.verdicts : []).map((v) => {
    const s = after.find((x) => x.id === v.id);
    if (v.verdict === "met" || !s || s.verdict !== "met") return v;
    flipped.push(v.id);
    return { ...s, verdict: "met", fault: "", questions: [] };
  });
  const metNow = new Set(result.verdicts.filter((v) => v.verdict === "met").map((v) => v.id));
  for (const v of result.verdicts) if (v.same_as && metNow.has(v.same_as)) delete v.same_as;
  if (result.on_topic && result.on_topic.verdict !== "met" && second && second.on_topic && second.on_topic.verdict === "met") {
    result.on_topic = { ...second.on_topic };
    flipped.push("topic");
  }
  if (flipped.length > 0 && second && typeof second.summary === "string" && second.summary !== "") result.summary = second.summary;
  return { result, flipped };
}

// True when I may practise this skill again: it is a skill I have passed (secure or not).
function canPractise(skills, attempts, skillId) {
  return getLadder(skills, attempts).skills.some((s) => s.id === skillId && s.passed);
}

// The open task of one try today: everything the page needs to show it as I left it.
function openTask(skills, attempts, last, state) {
  const skill = skills.find((s) => s.id === last.skillId);
  return {
    taskId: last.taskId,
    topic: last.topic,
    tries: state.tries,
    triesLeft: state.triesLeft,
    text: last.text,
    result: publicResult(last.result, state),
    c1Available: !state.passed, // "Show me a C1 version" can always write one
    hintItem: last.result ? firstUnmet(skill, last.result.verdicts) : null,
  };
}

// A practice task for a skill I picked (canPractise() must be true; the routes check it).
// My newest try today for that skill comes back if it still has tries left; otherwise a new task.
function planPractice(skills, attempts, skillId, ladder, today) {
  const mine = attempts.filter((a) => a.skillId === skillId && dayOf(a.date) === today);
  const last = mine[mine.length - 1];
  const state = last ? taskState(attempts, last.taskId) : null;
  const open = state && state.triesLeft > 0 ? openTask(skills, attempts, last, state) : null;
  return { kind: "practice", skillId, open, resting: null, ladder };
}

// The task on screen today. Returns { kind, skillId, open, resting, ladder }:
// - kind: "learn" (a new skill), "review" (a skill I passed before), "practice" (a passed
//   skill I picked from the ladder: practiceId) or "done" (nothing to do)
// - open: { taskId, topic, tries, triesLeft, text, result, c1Available, hintItem } for a started
//   task, otherwise null. result has no C1 version yet (see publicResult); c1Available says
//   whether "Show me a C1 version" can show one.
// - resting: the current skill's id when it used up its tries today, otherwise null
function planToday(skills, allAttempts, now = new Date(), practiceId = null) {
  const attempts = attemptsOfSkills(allAttempts, skills); // tries of another level are ignored
  const ladder = getLadder(skills, attempts, now);
  const isReview = (skillId) => ladder.skills.some((s) => s.id === skillId && s.passed);
  const today = dayOf(now);
  if (practiceId) return planPractice(skills, attempts, practiceId, ladder, today);

  // A task is open when my newest try today was not a pass and it still has tries left.
  // Practice tasks are left out here: they only come back when I pick that skill again.
  const todays = attempts.filter((a) => dayOf(a.date) === today && !a.practice);
  const last = todays[todays.length - 1];
  if (last) {
    const state = taskState(attempts, last.taskId);
    if (state.triesLeft > 0) {
      return { kind: isReview(last.skillId) ? "review" : "learn", skillId: last.skillId, open: openTask(skills, attempts, last, state), resting: null, ladder };
    }
    // I asked to see the C1 version of my last task, or used every try: the same skill
    // again, on a new topic.
    if (state.revealed || state.usedUp) {
      return { kind: isReview(last.skillId) ? "review" : "learn", skillId: last.skillId, open: null, resting: null, ladder };
    }
  }

  if (ladder.review) return { kind: "review", skillId: ladder.review, open: null, resting: null, ladder };

  // The current skill rests for the day once one of its tasks used up every try.
  const resting = todays.some((a) => a.skillId === ladder.current && taskState(attempts, a.taskId).usedUp);
  if (ladder.current && !resting) return { kind: "learn", skillId: ladder.current, open: null, resting: null, ladder };
  return { kind: "done", skillId: null, open: null, resting: resting ? ladder.current : null, ladder };
}

// The checklist items that are about WORDS the learner may not know (COACHING-CHECK S4): when one is not
// yet, the page offers up to 3 words for the topic ("Words that could do this job"). No AI.
const VOCAB_ITEM_IDS = ["precise-words", "less-common-words", "no-vague", "exact-words", "precise", "collocation", "natural", "partner"];

// The skill card: everything the browser shows about a skill. The checklist texts are
// written for the AI, so only the short names go to the page (and, for a vocabulary item, vocab: true).
function skillCard(skill) {
  return {
    id: skill.id,
    stage: skill.stage,
    title: skill.title,
    canDo: skill.canDo,
    tip: skill.tip,
    whenToUse: skill.whenToUse,
    usefulLanguage: skill.usefulLanguage,
    model: { topic: skill.model.topic, text: skill.model.text, highlight: skill.model.highlight },
    checklist: skill.checklist.map((item) => ({ id: item.id, name: item.name, ...(VOCAB_ITEM_IDS.includes(item.id) ? { vocab: true } : {}) })),
    // Think first (pilot skills only): the rows, the model's thinking notes, the self-tests and the
    // linking words per arrow. null for every other skill, which keeps today's page as it is.
    think: thinkView(skill),
  };
}

// The ladder in the header: each stage with its skills (title, passed, secure), in file order.
// The titles name the passed skills I can pick to practise again. freeWriting = in how many of my
// Free write texts the check found the skill used correctly (0 = never); evidence only, it does
// not change passed or secure. freeUses = getSkillUseCounts() ({ skillId: { texts, days, last } }).
function ladderView(curriculum, ladder, freeUses = {}) {
  return curriculum.stages.map((stage) => ({
    stage: stage.stage,
    name: stage.name,
    done: ladder.stages.some((s) => s.stage === stage.stage && s.done),
    skills: ladder.skills
      .filter((s) => s.stage === stage.stage)
      .map((s) => ({
        id: s.id,
        title: curriculum.skills.find((k) => k.id === s.id).title,
        passed: s.passed,
        secure: s.secure,
        freeWriting: freeUses[s.id] ? freeUses[s.id].texts : 0,
      })),
  }));
}

// My correct writing under each skill I have passed: every passed try, newest first, as
// { skillId: [{ date, topic, text, placement, c1 }] } (c1 = that try's C1 version, or null). A placement pass only has the sentence the
// check quoted as proof (the rest of the paragraph was not about this skill), so that is shown.
function historyView(attempts) {
  const history = {};
  for (const a of attempts) {
    if (!a.passed) continue;
    const placement = Boolean(a.result && a.result.placement);
    const text = placement ? (a.result.evidence || "").trim() : a.text;
    if (text === "") continue;
    // The C1 version of a try I passed was already shown to me on the pass, so it is safe to send.
    // A placement pass has none (its text is only the quoted sentence).
    const c1 = !placement && hasC1(a.result) ? a.result.c1_version : null;
    (history[a.skillId] = history[a.skillId] || []).push({ date: a.date, topic: a.topic, text, placement, c1 });
  }
  for (const list of Object.values(history)) list.reverse();
  return history;
}

// Where I am on the ladder: the current skill (the first never passed, from ladder.js), its
// place and its stage. Used by the "Where you are" strip on the Progress page, because the
// skill on screen on Today may be a review. null when every skill is passed.
function currentView(curriculum, currentId) {
  const skill = curriculum.skills.find((s) => s.id === currentId);
  if (!skill) return null;
  const stage = curriculum.stages.find((s) => s.stage === skill.stage);
  return { id: skill.id, title: skill.title, position: curriculum.skills.indexOf(skill) + 1, stage: { stage: stage.stage, name: stage.name } };
}

// Everything GET /api/today sends to the browser. practiceId = a passed skill I picked from
// the ladder (or null for today's task).
function todayPage(curriculum, allAttempts, now = new Date(), practiceId = null, freeUses = {}) {
  const attempts = attemptsOfSkills(allAttempts, curriculum.skills); // tries of another level are ignored
  const plan = planToday(curriculum.skills, attempts, now, practiceId);
  const page = {
    level: curriculum.level, // "C1" or "B2": the pages say it ("Meets B2", "Show me a B2 version")
    kind: plan.kind,
    ladder: ladderView(curriculum, plan.ladder, freeUses),
    ladderDone: plan.ladder.ladderDone,
    totalSkills: curriculum.skills.length,
    maxTries: MAX_TRIES_PER_TASK,
    coachMode: Boolean(plan.skillId) && coachModeFor(plan.skillId),
    current: currentView(curriculum, plan.ladder.current),
    history: historyView(attempts),
  };
  if (plan.kind === "done") {
    const resting = curriculum.skills.find((s) => s.id === plan.resting);
    return resting ? { ...page, resting: { id: resting.id, title: resting.title } } : page;
  }

  const skill = curriculum.skills.find((s) => s.id === plan.skillId);
  const topic = plan.open ? plan.open.topic : nextTopic(skill, attempts);
  const state = plan.ladder.skills.find((s) => s.id === skill.id);
  return {
    ...page,
    skill: skillCard(skill),
    position: curriculum.skills.indexOf(skill) + 1,
    stage: curriculum.stages.find((s) => s.stage === skill.stage),
    passDays: state.passDays,
    topic,
    taskText: fillTask(skill, topic),
    open: plan.open,
  };
}

module.exports = {
  planToday,
  skillCard,
  ladderView,
  historyView,
  todayPage,
  taskState,
  canPractise,
  firstUnmet,
  rightWordsOf,
  mergeKinder,
  canSeeC1,
  publicResult,
  hasC1,
  coachModeFor,
  VOCAB_ITEM_IDS,
  MAX_TRIES_PER_TASK,
  FREE_ANSWERS_PER_TASK,
  COACH_MODE_ON,
  COACH_SKILLS,
  COACH_SAYS_I,
  FRAME_BEFORE_ANSWER,
  SHOW_POINT_COUNT,
};
