// "Then and now": one old sentence of mine next to the sentence I wrote today for the same checklist item of the
// same skill, so I can see my progress in my own words. Pure code (tests in test/then-now.test.js): no database,
// no AI, no cost. The AI judged the old try "not yet" and the passing try "met" for the item; this file only
// finds the two sentences in my own texts (golden rule 1: code decides). It never shows a sentence I did not write.
//
// The rule, for the try that just passed:
// - Look at my EARLIER tries on the same skill that were not passed (any task, any day). Never a placement pass,
//   never a try that was saved for a pass the coach helped with, and never a task where the coach showed me an
//   answer (its sentence may have been copied into my text).
// - Oldest try first, ideas before wording: take the first checklist item that was "not yet" in that try and is
//   "met" in the passing try.
// - Then = the quote the old check gave for the item, widened to its whole sentence in that try's text. Now = the
//   same for the passing try. Both quotes must really be in their texts, and the two sentences must differ.
// - Nothing qualifies: no pair, and the page shows no card.
const { dayOf } = require("./ladder");
const { shortDate } = require("./todo");
const { PLACEMENT_PREFIX } = require("./placement");
const { answerPieces } = require("./public/answer-diff");

const EARLIER_TODAY = "Earlier today"; // the label of an old try from today
const IDEA_FIRST = "idea"; // an idea item is looked at before a wording item
const END_PUNCTUATION = /[.,;:!?]+$/; // the stroke on new words stops before the comma or full stop

const squash = (text) => String(text).replace(/\s+/g, " ").trim();
// The same rule as guided-fix.js: sentences end at . ! or ? (line breaks count as spaces).
const sentencesOf = (text) => squash(text).split(/(?<=[.!?])\s+/).filter(Boolean);

// The whole sentence of the text that holds the quote, or "" when the quote is not in one sentence of the text.
function sentenceWith(text, quote) {
  if (typeof text !== "string" || typeof quote !== "string" || squash(quote) === "") return "";
  const target = squash(quote);
  return sentencesOf(text).find((sentence) => sentence.includes(target)) || "";
}

// The words of a sentence, for telling two sentences apart: capitals, punctuation and spaces do not matter.
function wordsOf(sentence) {
  return squash(sentence)
    .toLowerCase()
    .replace(/’/g, "'")
    .split(" ")
    .map((token) => token.replace(/[^\p{L}\p{N}']/gu, ""))
    .filter(Boolean)
    .join(" ");
}

const isPlacement = (a) => String(a.taskId).startsWith(PLACEMENT_PREFIX) || Boolean(a.result && a.result.placement);
const isHelpedPass = (a) => Boolean(a.result && a.result.helped_pass === true);
// The coach showed an answer in this task ("Show me the answer", coach.js): the number counted on a try, or the
// older yes/no flag.
function coachShowedAnswer(attempts, taskId) {
  return attempts.some((a) => {
    const coach = a.taskId === taskId && a.result ? a.result.coach : null;
    return Boolean(coach) && (Number(coach.answers) > 0 || coach.answered === true);
  });
}
// A try whose text is only mine.
const isMyWriting = (a, attempts) => !isPlacement(a) && !isHelpedPass(a) && !coachShowedAnswer(attempts, a.taskId);

const time = (a) => Date.parse(a.date);
// Oldest first; two tries in the same moment are told apart by their row number.
const byAge = (a, b) => time(a) - time(b) || (a.id || 0) - (b.id || 0);
const isBefore = (a, b) => byAge(a, b) < 0;

// The skill's checklist items, ideas first (file order inside each group).
function itemsOf(skill) {
  const list = Array.isArray(skill.checklist) ? skill.checklist : [];
  return [...list.filter((item) => item.kind === IDEA_FIRST), ...list.filter((item) => item.kind !== IDEA_FIRST)];
}

const verdictOf = (attempt, itemId) => ((attempt.result && attempt.result.verdicts) || []).find((v) => v && v.id === itemId);

// The words of `now` that `then` does not have, as character spans of `now` (the final comma or full stop
// stays out of the span, so the stroke ends on the last word).
function changedSpans(now, then) {
  const spans = [];
  let position = 0;
  for (const piece of answerPieces(now, then)) {
    if (piece.added) {
      const text = piece.text.replace(END_PUNCTUATION, "");
      if (text !== "") spans.push({ start: position, end: position + text.length });
    }
    position += piece.text.length + 1; // the pieces are the words of `now` joined by single spaces
  }
  return spans;
}

// The pair for this item between an old try and the passing try, or null.
function pairFor(skill, item, old, passing, now) {
  const was = verdictOf(old, item.id);
  const is = verdictOf(passing, item.id);
  if (!was || was.verdict !== "not_yet" || !is || is.verdict !== "met") return null;
  const thenSentence = sentenceWith(old.text, was.evidence);
  const nowSentence = sentenceWith(passing.text, is.evidence);
  if (thenSentence === "" || nowSentence === "" || wordsOf(thenSentence) === wordsOf(nowSentence)) return null;
  const oldDay = dayOf(old.date);
  return {
    skillId: skill.id,
    item: item.id,
    itemName: item.name,
    // The two sentences are on the same topic when both tries were on the same one; the page words its closing
    // line to match.
    sameTopic: old.topic === passing.topic,
    then: { label: oldDay === dayOf(now) ? EARLIER_TODAY : shortDate(oldDay), sentence: thenSentence },
    now: { sentence: nowSentence },
    changed: changedSpans(nowSentence, thenSentence),
  };
}

// The pair for a try that just passed. skill = the curriculum skill, attempts = all my tries (task-store.js
// getAttempts()), passing = the try that passed, now = the moment it is asked (a Date).
// Returns { skillId, item, itemName, sameTopic, then: { label, sentence }, now: { sentence }, changed } or null.
function findThenNow({ skill, attempts, passing, now = new Date() }) {
  if (!skill || !passing || !passing.passed || passing.skillId !== skill.id) return null;
  if (!isMyWriting(passing, attempts)) return null;
  const earlier = attempts
    .filter((a) => a.skillId === skill.id && !a.passed && isBefore(a, passing) && isMyWriting(a, attempts))
    .sort(byAge);
  const items = itemsOf(skill);
  for (const old of earlier) {
    for (const item of items) {
      const pair = pairFor(skill, item, old, passing, now);
      if (pair) return pair;
    }
  }
  return null;
}

// The pair for the to-do's "Day done!" card: the newest skill passed today that has one. skills = the level's skills.
function thenNowForDay({ skills, attempts, now = new Date() }) {
  const today = dayOf(now);
  const passes = attempts.filter((a) => a.passed && !isPlacement(a) && dayOf(a.date) === today).sort((a, b) => byAge(b, a));
  const seen = new Set();
  for (const passing of passes) {
    if (seen.has(passing.skillId)) continue; // a skill's newest pass of the day is the one that counts
    seen.add(passing.skillId);
    const skill = skills.find((s) => s.id === passing.skillId);
    const pair = skill ? findThenNow({ skill, attempts, passing, now }) : null;
    if (pair) return pair;
  }
  return null;
}

module.exports = { findThenNow, thenNowForDay, sentenceWith, EARLIER_TODAY };
