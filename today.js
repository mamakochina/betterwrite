// What the Today page shows: which skill, which topic, and what the browser needs to draw
// the skill card, the task and the ladder in the header. Pure code: no database, no AI.
// The rules themselves live in ladder.js; this file only puts them together for one page.
//
// Order for a session (CLAUDE.md):
// 1. A task I already started today and have not passed yet (the topic stays locked).
// 2. At most 1 due review.
// 3. The current skill (the first one I have never passed).
// 4. Nothing left: every skill is passed and no review is due today.
const { getLadder, nextTopic, fillTask, dayOf } = require("./ladder");

// The task on screen today. Returns { kind, skillId, open, ladder }:
// - kind: "learn" (a new skill), "review" (a skill I passed before) or "done" (nothing to do)
// - open: { taskId, topic, tries, text, result } for a started task, otherwise null
function planToday(skills, attempts, now = new Date()) {
  const ladder = getLadder(skills, attempts, now);
  const isReview = (skillId) => ladder.skills.some((s) => s.id === skillId && s.passed);

  // A task is open when my newest try today was not a pass and that task never passed.
  const today = dayOf(now);
  const todays = attempts.filter((a) => dayOf(a.date) === today);
  const last = todays[todays.length - 1];
  if (last && !attempts.some((a) => a.taskId === last.taskId && a.passed)) {
    const tries = attempts.filter((a) => a.taskId === last.taskId);
    return {
      kind: isReview(last.skillId) ? "review" : "learn",
      skillId: last.skillId,
      open: { taskId: last.taskId, topic: last.topic, tries: tries.length, text: last.text, result: last.result },
      ladder,
    };
  }

  if (ladder.review) return { kind: "review", skillId: ladder.review, open: null, ladder };
  if (ladder.current) return { kind: "learn", skillId: ladder.current, open: null, ladder };
  return { kind: "done", skillId: null, open: null, ladder };
}

// The skill card: everything the browser shows about a skill. The checklist texts are
// written for the AI, so only the short names go to the page.
function skillCard(skill) {
  return {
    id: skill.id,
    stage: skill.stage,
    title: skill.title,
    canDo: skill.canDo,
    tip: skill.tip,
    usefulLanguage: skill.usefulLanguage,
    model: { topic: skill.model.topic, text: skill.model.text, highlight: skill.model.highlight },
    checklist: skill.checklist.map((item) => ({ id: item.id, name: item.name })),
  };
}

// The ladder in the header: each stage with its skills (passed, secure), in file order.
function ladderView(curriculum, ladder) {
  return curriculum.stages.map((stage) => ({
    stage: stage.stage,
    name: stage.name,
    done: ladder.stages.some((s) => s.stage === stage.stage && s.done),
    skills: ladder.skills
      .filter((s) => s.stage === stage.stage)
      .map((s) => ({ id: s.id, passed: s.passed, secure: s.secure })),
  }));
}

// Everything GET /api/today sends to the browser.
function todayPage(curriculum, attempts, now = new Date()) {
  const plan = planToday(curriculum.skills, attempts, now);
  const page = {
    kind: plan.kind,
    ladder: ladderView(curriculum, plan.ladder),
    ladderDone: plan.ladder.ladderDone,
    totalSkills: curriculum.skills.length,
  };
  if (plan.kind === "done") return page;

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

module.exports = { planToday, skillCard, ladderView, todayPage };
