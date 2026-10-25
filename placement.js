// The placement check: what one placement paragraph means for my ladder.
// Pure code: no database, no AI. The AI only says which skills the paragraph clearly shows
// (with a quote) and a starting band; this file decides what that means (golden rule 1).
//
// The rules (from CLAUDE.md):
// - Only once, at the very start: before any task was checked, and only if I have not taken
//   or skipped it yet.
// - Only skills of stages 1-3 can be shown. Stages 4-5 are never skipped by placement.
// - A skill clearly shown counts as ONE pass, never secure. So it comes back once as a review
//   on another day instead of a full lesson, and I start at the first skill not shown.
const { getLadder, fillTask } = require("./ladder");

const PLACEMENT_STAGES = [1, 2, 3]; // the stages placement can count passes for
const PLACEMENT_PREFIX = "placement-"; // the task id of a placement pass starts with this

// The skills the placement paragraph is judged on, in file order.
function placementSkills(curriculum) {
  return curriculum.skills.filter((skill) => PLACEMENT_STAGES.includes(skill.stage));
}

// True when I may take (or skip) the placement check: I have not taken or skipped it, and I
// have not started the ladder yet. placement = my saved placement row, or null; attempts = my
// tries on THIS level's skills (attemptsOfSkills()): tries of another level do not count.
function canTakePlacement(placement, attempts) {
  return !placement && attempts.length === 0;
}

// The ids of the skills the AI says the paragraph clearly shows, in file order. Only stage 1-3
// skills with a "yes" and a quote count, whatever else the answer holds.
function shownSkills(curriculum, result) {
  const judged = Array.isArray(result && result.skills) ? result.skills : [];
  return placementSkills(curriculum)
    .filter((skill) => judged.some((j) => j.id === skill.id && j.shown === "yes" && typeof j.evidence === "string" && j.evidence.trim() !== ""))
    .map((skill) => skill.id);
}

// One pass for each shown skill, as task attempts (the shape task-store.js saves).
// They all share one task id that starts with "placement-", so they never look like an open task.
function placementAttempts(curriculum, result, { taskId, topic, text, date }) {
  return shownSkills(curriculum, result).map((skillId) => {
    const judged = result.skills.find((j) => j.id === skillId);
    return {
      taskId: PLACEMENT_PREFIX + taskId,
      skillId,
      topic,
      text,
      passed: true,
      result: { placement: true, evidence: judged.evidence, reason: judged.reason },
      date,
    };
  });
}

// The placement task text with the topic I chose.
function placementTask(curriculum, topic) {
  return fillTask(curriculum.placement, topic);
}

// The whole ladder for the page to draw: each stage with its name and its skills (id and title) in file order.
// The page lights up the skills the paragraph showed and puts a pin on the one I start at. No progress in it: the
// placement only ever needs the shape of the ladder.
function ladderShape(curriculum) {
  return curriculum.stages.map((stage) => ({
    stage: stage.stage,
    name: stage.name,
    skills: curriculum.skills.filter((skill) => skill.stage === stage.stage).map((skill) => ({ id: skill.id, title: skill.title })),
  }));
}

// What the placement page shows. placement = my saved row ({ status, topic, result, date }) or
// null; attempts = my task attempts on this level's skills (the ladder decides where I start).
// Returns { level, status, topics, task, words, ladder } plus, once taken, { topic, band, bandReason, summary,
// shown: [{ id, title, evidence, reason }], notShown: [{ id, title }], start: { id, title } | null }.
// status: "open" (I may take it), "done", "skipped", or "closed" (I started the ladder without it).
function placementPage(curriculum, placement, attempts) {
  const page = {
    level: curriculum.level, // "C1" or "B2": the page says it
    topics: curriculum.placement.topics,
    task: curriculum.placement.task,
    words: curriculum.placement.words,
    ladder: ladderShape(curriculum),
  };
  if (!placement) return { ...page, status: canTakePlacement(placement, attempts) ? "open" : "closed" };
  if (placement.status !== "done") return { ...page, status: placement.status };
  // A placement is taken once per profile. One taken on another level's skills says nothing about
  // this ladder, so here it is closed (it cannot be taken again).
  const judgedHere = (placement.result.skills || []).some((j) => curriculum.skills.some((s) => s.id === j.id));
  if (!judgedHere) return { ...page, status: "closed" };

  const shown = shownSkills(curriculum, placement.result);
  const title = (id) => curriculum.skills.find((s) => s.id === id).title;
  const ladder = getLadder(curriculum.skills, attempts);
  return {
    ...page,
    status: "done",
    topic: placement.topic,
    band: placement.result.band,
    bandReason: placement.result.band_reason,
    summary: placement.result.summary,
    shown: shown.map((id) => {
      const judged = placement.result.skills.find((j) => j.id === id);
      return { id, title: title(id), evidence: judged.evidence, reason: judged.reason };
    }),
    notShown: placementSkills(curriculum).filter((s) => !shown.includes(s.id)).map((s) => ({ id: s.id, title: s.title })),
    start: ladder.current ? { id: ladder.current, title: title(ladder.current) } : null,
  };
}

module.exports = {
  ladderShape,
  placementSkills,
  canTakePlacement,
  shownSkills,
  placementAttempts,
  placementTask,
  placementPage,
  PLACEMENT_STAGES,
  PLACEMENT_PREFIX,
};
