// The coach's words (public/coach-words.js): code picks the line from what it knows, so a cheer is always true.
const test = require("node:test");
const assert = require("node:assert");
const { numberWord, notYetLead, passLine, stageDoneLine, LADDER_DONE_LINE, lastTryLine, warmupVerdict, practiceVerdict, practiceLine, warmupRightLine } = require("../public/coach-words");

test("numbers become plain words up to ten", () => {
  assert.strictEqual(numberWord(1), "one");
  assert.strictEqual(numberWord(5), "five");
  assert.strictEqual(numberWord(12), "12");
});

test("not yet: 'Nearly there' only when one thing is left and something already works", () => {
  assert.strictEqual(notYetLead({ met: 4, total: 5, needed: 1, first: "Stay on your topic" }), "Nearly there! 4 of 5 points already meet C1. One to fix: Stay on your topic.");
  assert.strictEqual(notYetLead({ met: 2, total: 5, needed: 3, first: "Give a specific example" }), "2 of 5 points already meet C1. Three to fix, one at a time. Start with: Give a specific example.");
  // Nothing met yet: no "Nearly there", no "0 of 5"
  const none = notYetLead({ met: 0, total: 3, needed: 1, first: "Make a clear point first" });
  assert.strictEqual(none, "Let's build it up, one point at a time. Start with: Make a clear point first.");
  assert.ok(!/Nearly/.test(none));
});

test("a pass says how close 'secure' is, and 'Secure!' only when the pass made it so", () => {
  assert.strictEqual(passLine({ secure: false, practice: false }), "Once more on another day and this skill is secure.");
  assert.strictEqual(passLine({ secure: true, practice: false }), "Secure! You proved this skill on two different days.");
  // In practice the skill may have been secure before: no news
  assert.strictEqual(passLine({ secure: true, practice: true }), "This skill is secure.");
});

test("a stage or the ladder done", () => {
  assert.strictEqual(stageDoneLine(2, "Linked sentences"), "Stage 2 done! Every skill in “Linked sentences” is now secure.");
  assert.match(LADDER_DONE_LINE, /^Ladder done!/);
});

test("the last try praises the effort and says what comes next", () => {
  assert.strictEqual(lastTryLine({ met: 3, total: 5, tries: 5 }), "Five tries on one task is real practice. You met 3 of 5 points. Learn from the C1 version below, then try this skill on a new topic.");
});

test("warm-up: 'it's sticking' only for an old sentence that was right on an earlier day", () => {
  assert.deepStrictEqual(warmupVerdict({ correct: true, kind: "find", rightBefore: 0 }), { lead: "Right!", after: "" });
  assert.deepStrictEqual(warmupVerdict({ correct: true, kind: "find", rightBefore: 1 }), { lead: "Right!", after: "Two different days now: it's sticking." });
  assert.deepStrictEqual(warmupVerdict({ correct: true, kind: "find", rightBefore: 2 }), { lead: "Right!", after: "Three different days now: it's sticking." });
  assert.deepStrictEqual(warmupVerdict({ correct: true, kind: "own", rightBefore: 3 }), { lead: "Right!", after: "" });
  // Not yet: a mistake is a step, and the sentence comes back the next day (WRONG_WAIT_DAYS = 1)
  assert.deepStrictEqual(warmupVerdict({ correct: false, kind: "find", rightBefore: 1 }), { lead: "Not yet.", after: "Trying first helps you remember the right words. This sentence comes back tomorrow." });
  assert.strictEqual(warmupVerdict({ correct: false, kind: "own", rightBefore: 0 }).after, "Trying first helps you remember the rule.");
});

test("'comes back tomorrow' is true: a wrong warm-up answer waits one day", () => {
  const { WRONG_WAIT_DAYS } = require("../daily-warmup");
  assert.strictEqual(WRONG_WAIT_DAYS, 1);
});

test("practice: a right answer is cheered and names the move, a not-yet stays calm and keeps going", () => {
  assert.deepStrictEqual(practiceVerdict({ right: true, step: "write" }), { lead: "Right!", after: "That is the move: you did it in your own words." });
  assert.strictEqual(practiceVerdict({ right: true, step: "fix" }).lead, "Right!");
  assert.match(practiceVerdict({ right: true, step: "fix" }).after, /own sentence/);
  const notYet = practiceVerdict({ right: false, step: "finish" });
  assert.strictEqual(notYet.lead, "Not yet.");
  // Rule 6: a not-yet never cheers and never says it is nearly right (code does not know that)
  assert.doesNotMatch(notYet.after, /!|nearly|almost|great|well done/i);
});

test("practice: the judge's line loses its own verdict word, so the lead word is not said twice", () => {
  assert.strictEqual(practiceLine("Not yet: it says the point again."), "It says the point again.");
  assert.strictEqual(practiceLine("That works: it says what the example shows."), "It says what the example shows.");
  assert.strictEqual(practiceLine("Right. 'people stopped going to work' is a real change."), "'people stopped going to work' is a real change.");
  // A line that does not start with a verdict word stays as it is
  assert.strictEqual(practiceLine("The 'wake up earlier' part is a real change, so your step works."), "The 'wake up earlier' part is a real change, so your step works.");
  assert.strictEqual(practiceLine("You've said the same thing again."), "You've said the same thing again.");
  assert.strictEqual(practiceLine("Rightly said."), "Rightly said.");
  assert.strictEqual(practiceLine(""), "");
});

test("warm-up: a right answer for an old sentence says what happened, so 'Right!' is never bare", () => {
  assert.strictEqual(warmupRightLine({ kind: "find" }), "You fixed an old mistake of yours.");
  // A new sentence of my own has its own note from the judge
  assert.strictEqual(warmupRightLine({ kind: "own" }), "");
});
