// "Before you write" on the Free write page: everything that gets me ready to write a C1
// paragraph. Pure code: no database, no AI call in here.
// - The topic: one of the curriculum's task topics, a new one each day (or my own topic).
// - The plan: how a C1 paragraph is built, step by step, each step with a sentence frame.
//   Written by Claude, the same for every topic (it holds no ideas, only the shape).
// - Watch out for: the mistake pattern my ledger says I most need to watch (chooseFocus()).
// - checkIdeas(): checks the small model's question and ideas for a topic (free-write-ideas.js).
const { chooseFocus } = require("./blueprint");
const { PATTERNS } = require("./patterns");

const IDEA_COUNT = 3; // ideas to get me thinking
const MAX_QUESTION_WORDS = 25;
const MAX_IDEA_WORDS = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

// How a C1 paragraph is built (the shape of skill c1-developed-argument). The frames come
// from the skills' useful language, so they match what the Today page teaches.
const PLAN_STEPS = [
  { title: "Make your point", tip: "Open with one sentence that takes a clear side. Every other sentence supports it.", frame: "There are strong grounds for believing that ..." },
  { title: "Give your main reason", tip: "Say why, and show how one thing leads to another.", frame: "The most convincing reason is ..., which means that ..." },
  { title: "Make it concrete", tip: "Add one specific example, case or fact, not another general statement.", frame: "A case in point is ..." },
  { title: "Admit the other side", tip: "Name the strongest objection fairly, then answer it.", frame: "Admittedly, ... Even so, ..." },
  { title: "Round it off", tip: "End by answering the question again in new words, or say what follows from it.", frame: "Taken together, these points suggest that ..." },
];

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

// What to watch out for, from my ledger rows (summarize() in ledger.js), or null.
// { label, what, lastSlip }: lastSlip is my newest sentence with this mistake, or null.
function watchOutFor(rows) {
  const focus = chooseFocus(rows);
  if (!focus) return null;
  const pattern = PATTERNS.find((p) => p.id === focus.pattern);
  return {
    label: focus.pattern.replaceAll("_", " "),
    what: pattern ? pattern.description : "",
    lastSlip: focus.errors > 0 ? focus.examples[0] : null, // examples list errors first
  };
}

const words = (text) => text.trim().split(/\s+/).length;

// Checks the small model's ideas for a topic. Returns { ideas: { question, angles }, problems }.
// Any problem rejects the answer (the page then says to try again).
function checkIdeas(answer) {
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
  return problems.length > 0 ? { ideas: null, problems } : { ideas: { question, angles }, problems };
}

module.exports = {
  PLAN_STEPS,
  freeWriteTopics,
  topicOfTheDay,
  nextFreeWriteTopic,
  watchOutFor,
  checkIdeas,
  IDEA_COUNT,
  MAX_QUESTION_WORDS,
  MAX_IDEA_WORDS,
};
