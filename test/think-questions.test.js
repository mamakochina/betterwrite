// Tests for the shared question rule (think-questions.js): pure code, no AI.
const test = require("node:test");
const assert = require("node:assert");
const { questionRule, questionProblem, tidyQuestionList, leakRuns, plainList, runs, MAX_QUESTION_WORDS, MAX_QUESTIONS } = require("../think-questions");

test("the rule text says what makes a question simple and what the answers must add up to", () => {
  const rule = questionRule({ thing: "note", goal: "answering them fixes that note" });
  assert.ok(rule.includes("At most " + MAX_QUESTION_WORDS + " words (aim for 6 to 10") && rule.includes("ONE thing per question"));
  assert.ok(rule.includes("Never a yes/no question"));
  assert.ok(rule.includes("answering them fixes that note"));
  assert.ok(rule.includes("never ask about something the note does not need"));
  assert.ok(rule.includes("each question asks for exactly one of those pieces and no other"));
  assert.ok(rule.includes("'Which player did they see?', 'At what moment?'"));
  // The same words for an item and a step.
  assert.ok(questionRule({ thing: "step", goal: "x" }).includes("something the step does not need"));
});

test("a simple open question is fine, also after one short word", () => {
  for (const question of ["Which player did they see?", "At what moment?", "In which room?", "Why does that help them improve?", "How much did it cost?"]) {
    assert.strictEqual(questionProblem(question), "", question);
  }
});

test("a question that asks for a fact the learner would have to look up is a problem (2026-10-22)", () => {
  // The real questions that got "I don't know" three times on the trees text.
  for (const question of ["Which city and how many trees were planted?", "How much better does the air quality become for people living there?", "Which city or street planted the trees?", "What year did it start?", "Which study shows this?", "What percentage of people drive?"]) {
    assert.strictEqual(questionProblem(question), "asks for a fact (a number, a real name or a date)", question);
  }
  // A typical person or moment is fine, and so is a plain "how much" about their own story.
  for (const question of ["Who is one person living on that street?", "What does she notice on her way to work?", "Where does it happen?", "How much did it cost?"]) {
    assert.strictEqual(questionProblem(question), "", question);
  }
  const rule = questionRule({ thing: "item", goal: "x" });
  assert.ok(rule.includes("Never ask for a fact the learner would have to know or look up") && rule.includes("'Which city planted the trees?'"));
});

test("too long, two in one, no question mark, yes/no and empty are problems", () => {
  assert.match(questionProblem("When the players rewatched the game, which specific player and moment did they notice?"), /more than 12 words/);
  assert.strictEqual(questionProblem("Which city? At what moment?"), "not exactly one question");
  assert.strictEqual(questionProblem("Tell me which city you mean."), "not exactly one question");
  assert.strictEqual(questionProblem("Is the example specific enough?"), "not an open question");
  assert.strictEqual(questionProblem("Do you agree?"), "not an open question");
  assert.strictEqual(questionProblem("Under which roof?"), "not an open question", "only a few short words may come before the question word");
  assert.strictEqual(questionProblem("   "), "empty");
  assert.strictEqual(questionProblem(undefined), "empty");
});

test("the leak check is optional: without a text only the form is checked", () => {
  const leak = leakRuns("A case in point is that a defender had left his opponent unmarked.", "A case in point is the team.");
  // 'had left his opponent' is only in the C1 version: a leak.
  assert.match(questionProblem("Who had left his opponent unmarked?", leak), /had left his opponent/);
  assert.strictEqual(questionProblem("Who had left his opponent unmarked?"), "");
  // 'a case in point' is in both: the learner's own words are fine.
  assert.strictEqual(questionProblem("What is a case in point here?", leak), "");
  // No text to compare with at all: nothing to leak.
  assert.strictEqual(questionProblem("What did he do?", leakRuns("", "")), "");
});

test("tidyQuestionList keeps the good ones in order, tidies spaces, cuts at the maximum and notes every drop", () => {
  const notes = [];
  const kept = tidyQuestionList(
    ["  Which friend   do you mean?", "Is it big?", "At what moment?", "Why does that matter?", "Who feels it most?"],
    { label: "issues[0].questions", notes }
  );
  assert.deepStrictEqual(kept, ["Which friend do you mean?", "At what moment?", "Why does that matter?"]);
  assert.strictEqual(MAX_QUESTIONS, 3);
  assert.strictEqual(notes.length, 2);
  assert.ok(notes[0].startsWith("issues[0].questions: dropped, not an open question"));
  assert.ok(notes[1].includes("more than 3"));
  // A smaller maximum (the plan check asks for 1-2).
  const few = [];
  assert.deepStrictEqual(tidyQuestionList(["Why?", "Which one?", "What next?"], { label: "x", notes: few, max: 2 }), ["Why?", "Which one?"]);
  assert.strictEqual(few.length, 1);
});

test("tidyQuestionList: a missing or broken list is an empty list, with no note", () => {
  for (const asked of [undefined, null, "Which city?", 7, {}]) {
    const notes = [];
    assert.deepStrictEqual(tidyQuestionList(asked, { label: "x", notes }), []);
    assert.deepStrictEqual(notes, []);
  }
});

test("plainList and runs: lower-case words with their apostrophes, and every stretch of 4 words", () => {
  assert.deepStrictEqual(plainList("It’s the NBA team, isn't it?"), ["it's", "the", "nba", "team", "isn't", "it"]);
  assert.deepStrictEqual(runs(["a", "b", "c", "d", "e"]), ["a b c d", "b c d e"]);
  assert.deepStrictEqual(runs(["a", "b", "c"]), []);
});
