// The coach's words for the moments of the day (DESIGN.md, "Words: the coach's voice"). Pure code: a page
// passes the counts code already knows, and these functions pick the line, so a cheer is always true.
// The six rules: start with what works, name the move (not the person), say how close you are, big words
// only for real steps, a mistake is a step, never cheer for what did not happen.
// The texts say "C1"; the pages swap it for the learner's level (level-name.js). Also loaded by the unit
// tests (test/coach-words.test.js).

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

function numberWord(n) {
  return Number.isInteger(n) && n >= 0 && n < NUMBER_WORDS.length ? NUMBER_WORDS[n] : String(n);
}

function firstUpper(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// After a "not yet": what already meets the level, how close the pass is, and where to start.
// met / total = checklist points met and judged, needed = the entries that stop the pass, first = the
// title of the first one. "Nearly there" only when one thing is left.
function notYetLead({ met, total, needed, first }) {
  if (needed <= 1 && met > 0) return "Nearly there! " + met + " of " + total + " points already meet C1. One to fix: " + first + ".";
  if (met === 0) return "Let's build it up, one point at a time. Start with: " + first + ".";
  return met + " of " + total + " points already meet C1. " + firstUpper(numberWord(needed)) + " to fix, one at a time. Start with: " + first + ".";
}

// The small line under "Meets C1!". secure = this pass made the skill secure (or it was already, in practice).
function passLine({ secure, practice }) {
  if (secure) return practice ? "This skill is secure." : "Secure! You proved this skill on two different days.";
  return "Once more on another day and this skill is secure.";
}

// A stage or the whole ladder done by this pass (code checks that every skill in it is now secure).
function stageDoneLine(stage, name) {
  return "Stage " + stage + " done! Every skill in “" + name + "” is now secure.";
}
const LADDER_DONE_LINE = "Ladder done! Every skill on your C1 ladder is secure.";

// After the last try with no pass: the effort counts, and the next step is clear.
function lastTryLine({ met, total, tries }) {
  return firstUpper(numberWord(tries)) + " tries on one task is real practice. You met " + met + " of " + total + " points. Learn from the C1 version below, then try this skill on a new topic.";
}

// A warm-up answer. kind = "find" (an old sentence of mine) or "own" (a new sentence of my own);
// rightBefore = right answers in a row to this sentence on earlier days. Returns { lead, after }.
function warmupVerdict({ correct, kind, rightBefore }) {
  if (correct) {
    return { lead: "Right!", after: kind === "find" && rightBefore >= 1 ? firstUpper(numberWord(rightBefore + 1)) + " different days now: it's sticking." : "" };
  }
  return {
    lead: "Not yet.",
    after: kind === "find" ? "Trying first helps you remember the right words. This sentence comes back tomorrow." : "Trying first helps you remember the rule.",
  };
}

if (typeof module !== "undefined") {
  module.exports = { numberWord, notYetLead, passLine, stageDoneLine, LADDER_DONE_LINE, lastTryLine, warmupVerdict };
}
