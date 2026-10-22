// "Before you write" on the Free write page: everything that gets me ready to write a C1 (or B2)
// paragraph. Pure code: no database, no AI call in here.
// - The topic: one of the curriculum's task topics, a new one each day (or my own topic).
// - The plan: how a C1 paragraph is built, step by step, each step with a sentence frame.
//   Written by Claude, the same for every topic (it holds no ideas, only the shape). Each level
//   has its own steps (same step ids) and aims at the length of its full paragraph, stage 4.
// - checkIdeas(): checks the small model's question, ideas and skill tips for a topic
//   (free-write-ideas.js).
// - skillsToUse(): which of my ladder skills "Skills to use on this topic" shows.
const { getLadder } = require("./ladder");
const { contentLevel } = require("./reader-level");

const IDEA_COUNT = 3; // ideas to get me thinking
const MAX_QUESTION_WORDS = 25;
const MAX_IDEA_WORDS = 20;
const MAX_TOPIC_SKILLS = 3; // skills from Today shown under "Skills to use on this topic"
const MAX_SKILL_TIP_WORDS = 25; // one tip: how to use a skill on this topic
const DAY_MS = 24 * 60 * 60 * 1000;

// How a C1 paragraph is built (the shape of skill c1-developed-argument: a clear side, two
// reasons each with support, the other side answered, a last sentence that says what follows).
// Each step says how much to write, so the steps add up to 150-220 words: a short paragraph
// with one reason and no example reads as B2, however good its sentences are. The frames come
// from the skills' useful language, so they match what the Today page teaches. "id" names the
// step for "Check my plan" (plan-check.js).
const PLAN_STEPS = [
  { id: "point", title: "Make your point", size: "1 sentence", tip: "Answer the question with one clear side. Every other sentence must support it.", frame: "There are strong grounds for believing that ..." },
  { id: "reason1", title: "Give your first reason and explain it", size: "2-3 sentences", tip: "Say why, then explain how: what happens because of it, and to whom. A reason with no explanation is only a claim.", frame: "The most convincing reason is ..., which means that ..." },
  { id: "reason2", title: "Give a second, different reason", size: "2 sentences", tip: "A new reason, not the first one in other words. Explain it too.", frame: "Equally important is ..." },
  { id: "example", title: "Make it concrete", size: "1-2 sentences", tip: "One real example: a named group, place, product or number. Not another general statement.", frame: "A case in point is ..." },
  { id: "other_side", title: "Answer the other side", size: "2 sentences", tip: "Name the strongest objection fairly, then say why your side still wins.", frame: "Admittedly, ... Even so, ..." },
  { id: "close", title: "Round it off", size: "1 sentence", tip: "Say what follows from your argument, in new words. Do not copy your first sentence.", frame: "Taken together, these points suggest that ..." },
];
// The length the plan aims at (the curriculum's full paragraph, stage 4).
const PLAN_WORDS = { min: 150, max: 220 };

// The same plan for B2 (B2-PLAN.md): the steps of a developed B2 paragraph, 110-170 words.
const B2_PLAN_STEPS = [
  { id: "point", title: "Make your point", size: "1 sentence", tip: "Answer the question with one clear side. Every other sentence must support it.", frame: "In my view, ..." },
  { id: "reason1", title: "Give your first reason and explain it", size: "2 sentences", tip: "Say why, then explain what happens because of it, and to whom. A reason with no explanation is only a claim.", frame: "The main reason is that ... This means that ..." },
  { id: "reason2", title: "Give a second, different reason", size: "2 sentences", tip: "A new reason, not the first one in other words. Explain it too.", frame: "Another reason is that ..." },
  { id: "example", title: "Give an example", size: "1 sentence", tip: "One example a reader can picture: a typical person, place or moment. Not another general statement.", frame: "For example, ..." },
  { id: "other_side", title: "Mention the other view", size: "1-2 sentences", tip: "Say what people on the other side think, then say why your view is still stronger.", frame: "Some people argue that ... However, ..." },
  { id: "close", title: "End clearly", size: "1 sentence", tip: "Come back to your point in new words. Do not copy your first sentence.", frame: "For these reasons, ..." },
];
const PLAN_STEPS_BY_LEVEL = { C1: PLAN_STEPS, B2: B2_PLAN_STEPS };

// The plan of a curriculum: { steps, words: { min, max } }. The steps come from the curriculum's
// level; the length is its stage 4 (full paragraph). Without a curriculum it is the C1 plan.
function planFor(curriculum) {
  const stage = curriculum && Array.isArray(curriculum.stages) ? curriculum.stages.find((s) => s.stage === 4) : null;
  return {
    steps: PLAN_STEPS_BY_LEVEL[contentLevel(curriculum)],
    words: stage ? { min: stage.words[0], max: stage.words[1] } : PLAN_WORDS,
  };
}

// Every task topic in the curriculum, once each, in file order.
function freeWriteTopics(curriculum) {
  return [...new Set(curriculum.skills.flatMap((skill) => skill.topics))];
}

// The topic for a day: a different one each calendar day (this computer's time zone), going
// round the whole list.
function topicOfTheDay(topics, now = new Date()) {
  const day = Math.floor((now.getTime() - now.getTimezoneOffset() * 60 * 1000) / DAY_MS);
  return topics[day % topics.length];
}

// "Different topic": the next one in the list after the one on screen (going round). A topic
// that is not in the list (my own) gives today's topic.
function nextFreeWriteTopic(topics, current, now = new Date()) {
  const at = topics.indexOf(current);
  return at === -1 ? topicOfTheDay(topics, now) : topics[(at + 1) % topics.length];
}

// The skills "Skills to use on this topic" shows: the skills I have passed and today's skill
// (the first one not passed), the newest MAX_TOPIC_SKILLS of them in ladder order. On the
// first day that is just skill 1. Returns skill ids.
function skillsToUse(skills, attempts, now = new Date()) {
  const ladder = getLadder(skills, attempts, now);
  const learned = ladder.skills.filter((s) => s.passed || s.id === ladder.current).map((s) => s.id);
  return learned.slice(-MAX_TOPIC_SKILLS);
}

const words = (text) => text.trim().split(/\s+/).length;

// The skill tips of the small model's answer: { skillId: tip } for each known skill id with a
// short, non-empty tip. A bad or missing tip is just left out (that skill is then not shown).
function checkSkillTips(list, skillIds) {
  const tips = {};
  for (const entry of Array.isArray(list) ? list : []) {
    if (!entry || !skillIds.includes(entry.id) || typeof entry.how !== "string") continue;
    const how = entry.how.trim();
    if (how !== "" && words(how) <= MAX_SKILL_TIP_WORDS && !tips[entry.id]) tips[entry.id] = how;
  }
  return tips;
}

// Checks the small model's ideas for a topic.
// Returns { ideas: { question, angles, skills }, problems }, skills = { skillId: how to use it
// on this topic }. Any problem rejects the answer (the page then says to try again). A bad
// skill tip is only left out, but when skills were asked for, at least one must be good.
function checkIdeas(answer, skillIds = []) {
  const problems = [];
  if (!answer || typeof answer !== "object") return { ideas: null, problems: ["The answer is not an object."] };
  const question = typeof answer.question === "string" ? answer.question.trim() : "";
  if (question === "" || !question.endsWith("?")) problems.push("question must be one question ending in '?'.");
  else if (words(question) > MAX_QUESTION_WORDS) problems.push("question is longer than " + MAX_QUESTION_WORDS + " words.");

  const angles = Array.isArray(answer.angles) ? answer.angles.map((a) => (typeof a === "string" ? a.trim() : "")) : [];
  if (angles.length !== IDEA_COUNT) problems.push("angles must hold exactly " + IDEA_COUNT + " ideas.");
  angles.forEach((angle, i) => {
    if (angle === "") problems.push("angles[" + i + "] is empty.");
    else if (words(angle) > MAX_IDEA_WORDS) problems.push("angles[" + i + "] is longer than " + MAX_IDEA_WORDS + " words.");
  });
  if (new Set(angles.map((a) => a.toLowerCase())).size !== angles.length) problems.push("angles repeat each other.");

  const skills = checkSkillTips(answer.skills, skillIds);
  if (skillIds.length > 0 && Object.keys(skills).length === 0) problems.push("skills holds no good tip.");
  return problems.length > 0 ? { ideas: null, problems } : { ideas: { question, angles, skills }, problems };
}

module.exports = {
  PLAN_STEPS,
  PLAN_WORDS,
  B2_PLAN_STEPS,
  planFor,
  freeWriteTopics,
  topicOfTheDay,
  nextFreeWriteTopic,
  checkIdeas,
  skillsToUse,
  IDEA_COUNT,
  MAX_TOPIC_SKILLS,
  MAX_SKILL_TIP_WORDS,
  MAX_QUESTION_WORDS,
  MAX_IDEA_WORDS,
};
