// The thinking questions ("Ask yourself"): short, simple questions about the learner's OWN text
// that lead to a thought it is missing, without giving that thought away. One small pure module
// (no database, no AI) so every place that asks for them follows the same rule:
// - the task check on Today (task-prompt.js, task-validate.js) and its hints (task-hint.js),
// - the Free write analysis (prompt.js, analyze.js) and "Check my plan" (plan-check.js).
// It holds the rule text the prompts use, and the checks code runs on what the AI wrote.
// A question that breaks the rule is dropped; a missing or broken list is just an empty list.

const MAX_QUESTION_WORDS = 12; // a question must be short and simple
const MAX_QUESTIONS = 3; // for one item or note; "Check my plan" asks for fewer

// A thinking question starts with one of these (an open question, never yes/no), or with a short
// word before one ("At what moment?", "In which room?").
const QUESTION_WORDS = ["what", "which", "why", "how", "who", "whom", "whose", "where", "when"];
// A question that asks for a FACT the learner would have to know or look up: a number, how much
// something changed, or the real name of a city, a study or a year (2026-10-22: "Which city and how
// many trees were planted?" got "I don't know" three times). A typical person or moment they can
// imagine is enough at C1 (the honest rule in curriculum/C1.json), so such a question is dropped.
const FACT_QUESTION = new RegExp(
  "\\bhow many\\b" +
    "|\\bhow much (more|less|better|worse|bigger|smaller|higher|lower|faster|slower|cleaner|cheaper|longer|shorter)\\b" +
    "|\\b(which|what) (exact |real )?(city|cities|country|countries|town|towns|year|years|date|number|numbers|percentage|percent|figure|figures|statistic|statistics|study|studies|survey|surveys|research|report|government|company|companies)\\b",
  "i"
);
const QUESTION_LEAD_WORDS = ["at", "in", "on", "for", "by", "with", "from", "to", "of", "about", "after", "before"];
// A question that has this many words in a row from a text it may not copy (the C1 version), and
// not from the learner's own writing, gives the answer away.
const LEAK_RUN = 4;

// The rule, as lines for a prompt. thing = what the questions are for ("item", "note" or "step"),
// goal = what happens when the learner writes the answers into the text.
function questionRule({ thing, goal }) {
  return `- At most ${MAX_QUESTION_WORDS} words (aim for 6 to 10, and count them: a question of ${MAX_QUESTION_WORDS + 1} words is dropped), ONE thing per question, everyday words, no grammar words, no long build-up. The learner can answer in a few words of their own.
- An open question that starts with What, Which, Why, How, Who, Where or When (or a short word before it, like 'At what moment?'). Never a yes/no question, and never a question that holds the answer.
- About THEIR own content (their example, their idea). Each question leads one step further toward the missing thought. Never write the thought itself.
- Never ask for a fact the learner would have to know or look up: a number, how much something changed, or the real name of a city, country, study, year or date. One typical person or moment they can imagine is enough at C1. Good: 'Who is one person living on that street?', 'What does she notice on her way to work?'. Bad: 'Which city planted the trees?', 'How many trees were planted?', 'How much better does the air get?' (a question like these is dropped).
- Together, the answers to a ${thing}'s questions must give exactly what that ${thing} needs: ${goal}. Ask for the missing pieces in the order they would be written in the text, and never ask about something the ${thing} does not need. Before you write the questions, work out which pieces this ${thing} needs that the writing lacks; each question asks for exactly one of those pieces and no other.
- Good, for the writing 'A case in point is, while NBA players rewatched their match, they noticed that one player was not in the right place.': 'Which player did they see?', 'At what moment?', 'What did they change after that?', 'Why does that help them improve?'. Too long: 'When the players rewatched the game, which specific player and moment did they notice?' (two things in one question, 14 words).`;
}

// Lower-case words of a text, without punctuation (an apostrophe stays inside a word).
function plainList(text) {
  return String(text).toLowerCase().replace(/[’‘]/g, "'").match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) || [];
}

// Every stretch of LEAK_RUN words in a row, each as one string.
function runs(words) {
  const found = [];
  for (let i = 0; i + LEAK_RUN <= words.length; i++) found.push(words.slice(i, i + LEAK_RUN).join(" "));
  return found;
}

// What the leak check compares with: the runs of the text a question may not copy (the C1
// version) and the runs of the learner's own text (those are always fine). A question that
// shares a run with the first and not with the second gives the answer away.
function leakRuns(forbiddenText, ownText) {
  return { forbidden: new Set(runs(plainList(forbiddenText || ""))), own: new Set(runs(plainList(ownText || ""))) };
}

// True when a question asks for a fact the learner would have to look up (FACT_QUESTION).
const asksForFact = (question) => FACT_QUESTION.test(String(question));

// Why a thinking question breaks the rule, or "" when it is fine. leak = leakRuns(...), optional:
// without it there is no text to compare with, so only the form is checked.
function questionProblem(question, leak = null) {
  if (typeof question !== "string" || question.trim() === "") return "empty";
  const words = question.trim().split(/\s+/);
  if (!question.trim().endsWith("?") || question.split("?").length !== 2) return "not exactly one question";
  if (words.length > MAX_QUESTION_WORDS) return "more than " + MAX_QUESTION_WORDS + " words";
  const [first, second] = plainList(question);
  if (!QUESTION_WORDS.includes(first) && !(QUESTION_LEAD_WORDS.includes(first) && QUESTION_WORDS.includes(second))) {
    return "not an open question";
  }
  if (asksForFact(question)) return "asks for a fact (a number, a real name or a date)";
  if (leak) {
    const leaked = runs(plainList(question)).find((run) => leak.forbidden.has(run) && !leak.own.has(run));
    if (leaked) return "it uses the C1 version's words '" + leaked + "'";
  }
  return "";
}

// The questions the AI wrote, tidied: at most `max`, each one following the rule (spaces tidied).
// A missing or broken list gives []. Every dropped question adds a note to `notes`, starting
// with `label` (like "verdicts[1].questions"), so the problem log can show it.
function tidyQuestionList(asked, { label, notes, max = MAX_QUESTIONS, leak = null }) {
  const kept = [];
  for (const question of Array.isArray(asked) ? asked : []) {
    const problem = questionProblem(question, leak);
    if (problem) notes.push(label + ": dropped, " + problem + ": " + JSON.stringify(question));
    else if (kept.length >= max) notes.push(label + ": dropped, more than " + max + ": " + JSON.stringify(question));
    else kept.push(question.trim().replace(/\s+/g, " "));
  }
  return kept;
}

module.exports = {
  MAX_QUESTION_WORDS,
  MAX_QUESTIONS,
  LEAK_RUN,
  questionRule,
  questionProblem,
  asksForFact,
  tidyQuestionList,
  leakRuns,
  plainList,
  runs,
};
