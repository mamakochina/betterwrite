// Tests for the guided fix (guided-fix.js). The AI is always a fake function here.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { containsFullSentence, findSentence, getHint, judgeAttempt, LAST_RUNG } = require("../guided-fix");

const issue = {
  pattern: "discuss_about",
  quote: "discuss about",
  sentence: "Yesterday we discuss about the new budget for our team.",
  explanation: "Extra word after the verb.",
};

// A fake AI that returns the given replies one after another.
function fakeAi(...replies) {
  const calls = [];
  const askModel = async (request) => {
    calls.push(request);
    return replies[Math.min(calls.length, replies.length) - 1];
  };
  askModel.calls = calls;
  return askModel;
}

test("containsFullSentence catches the original and the corrected sentence", () => {
  assert.ok(containsFullSentence("Try: Yesterday we discussed the new budget for our team.", issue.sentence));
  assert.ok(containsFullSentence(issue.sentence, issue.sentence));
});

test("containsFullSentence allows normal hints", () => {
  assert.ok(!containsFullSentence("Look at the verb right after the word we.", issue.sentence));
  assert.ok(!containsFullSentence('Some verbs, like "discuss", need no word after them. Example: She mentioned the plan.', issue.sentence));
  assert.ok(!containsFullSentence("anything", ""));
});

test("findSentence returns the whole sentence that holds the quote", () => {
  const essay = "I like cats.  Yesterday we discuss about the new budget for our team. It was long.";
  assert.strictEqual(findSentence(essay, "discuss about"), "Yesterday we discuss about the new budget for our team.");
  assert.strictEqual(findSentence(essay, "not here"), "");
});

test("each rung asks the AI once and returns one hint", async () => {
  for (let rung = 1; rung <= LAST_RUNG; rung++) {
    const reply = rung === LAST_RUNG ? "Yesterday we ___ the new plan." : "Check the verb.";
    const ai = fakeAi({ hint: reply });
    const result = await getHint(ai, issue, rung);
    assert.strictEqual(result.rung, rung);
    assert.strictEqual(result.hint, reply);
    assert.strictEqual(result.lastRung, rung === LAST_RUNG);
    assert.strictEqual(ai.calls.length, 1);
  }
});

test("a reply with the corrected sentence is rejected before the last rung, then retried", async () => {
  const ai = fakeAi(
    { hint: "Write: Yesterday we discussed the new budget for our team." },
    { hint: "Look at the verb after we." }
  );
  const result = await getHint(ai, issue, 2);
  assert.strictEqual(result.hint, "Look at the verb after we.");
  assert.strictEqual(ai.calls.length, 2);
});

test("if the AI keeps giving the answer away, no hint is returned", async () => {
  const ai = fakeAi({ hint: "Yesterday we discussed the new budget for our team." });
  await assert.rejects(() => getHint(ai, issue, 1), (error) => error.status === 502);
  assert.strictEqual(ai.calls.length, 2);
});

test("the last rung must be a frame with a gap", async () => {
  const ai = fakeAi({ hint: "Think about the verb." });
  await assert.rejects(() => getHint(ai, issue, LAST_RUNG), (error) => error.status === 502);
});

test("a bad rung number is a 400 error and never calls the AI", async () => {
  const ai = fakeAi({ hint: "x" });
  for (const rung of [0, 5, 1.5, "2", undefined]) {
    await assert.rejects(() => getHint(ai, issue, rung), (error) => error.status === 400);
  }
  assert.strictEqual(ai.calls.length, 0);
});

test("the hint prompt holds the sentence but never asks for a correction", async () => {
  const ai = fakeAi({ hint: "Check the verb." });
  await getHint(ai, issue, 1);
  assert.ok(ai.calls[0].user.includes(issue.sentence));
  assert.ok(/NEVER write a corrected/.test(ai.calls[0].system));
});

test("judgeAttempt returns the AI's label", async () => {
  const result = await judgeAttempt(fakeAi({ outcome: "correct", feedback: "Good." }), {
    pattern: "discuss_about", sentence: issue.sentence, attempt: "Yesterday we discussed the budget.",
  });
  assert.deepStrictEqual(result, { outcome: "correct", feedback: "Good." });
});

test("judgeAttempt hides feedback that gives the sentence away", async () => {
  const result = await judgeAttempt(
    fakeAi({ outcome: "error", feedback: "Write: Yesterday we discussed the new budget for our team." }),
    { pattern: "discuss_about", sentence: issue.sentence, attempt: "Yesterday we discuss about budget." }
  );
  assert.strictEqual(result.outcome, "error");
  assert.ok(!result.feedback.includes("budget"));
});

test("judgeAttempt rejects empty, too long, and malformed answers", async () => {
  const base = { pattern: "discuss_about", sentence: issue.sentence };
  await assert.rejects(() => judgeAttempt(fakeAi({}), { ...base, attempt: "  " }), (e) => e.status === 400);
  await assert.rejects(() => judgeAttempt(fakeAi({}), { ...base, attempt: "x".repeat(501) }), (e) => e.status === 400);
  await assert.rejects(() => judgeAttempt(fakeAi({ outcome: "maybe", feedback: "?" }), { ...base, attempt: "ok" }), (e) => e.status === 502);
});

test("a rejected hint and an unusable judge answer are written to the problem log", async () => {
  const { listUsage } = require("../usage-log");
  const db = require("../db");
  db.exec("DELETE FROM usage_log");
  const ai = fakeAi({ hint: "Yesterday we discussed the new budget for our team." });
  await assert.rejects(() => getHint(ai, issue, 1), (error) => error.status === 502);
  await assert.rejects(() => judgeAttempt(fakeAi({ outcome: "maybe" }), { pattern: "discuss_about", sentence: issue.sentence, attempt: "We talked." }), (error) => error.status === 502);
  const rows = listUsage(1, "2000-01-01T00:00:00.000Z");
  assert.deepStrictEqual(rows.map((r) => r.name), ["hint_rejected", "hint_rejected", "unusable"]);
  assert.strictEqual(rows[0].details.rung, 1);
  assert.strictEqual(rows[0].details.attempt, 1);
  assert.strictEqual(rows[1].details.attempt, 2);
  assert.ok(rows[0].details.problems.length > 0);
  assert.strictEqual(rows[2].details.purpose, "judge_attempt");
});

// ---- Better hints, the right sentence, ask the coach ----
const { getAnswer, askCoach, MAX_COACH_QUESTIONS, COACH_HOLD_BACK } = require("../guided-fix");

test("each new hint sees the hints already given", async () => {
  const ai = fakeAi({ hint: "Some verbs need no small word after them." });
  await getHint(ai, { ...issue, earlier: ["Look at 'discuss about'."] }, 2);
  assert.ok(ai.calls[0].user.includes("Hints already given"));
  assert.ok(ai.calls[0].user.includes("Hint 1: Look at 'discuss about'."));
  const first = fakeAi({ hint: "Look at the verb." });
  await getHint(first, issue, 1);
  assert.ok(!first.calls[0].user.includes("Hints already given"));
});

test("getAnswer returns the fixed sentence and why", async () => {
  const ai = fakeAi({ fixed_sentence: "Yesterday we discussed the new budget for our team.", why: "'discuss' needs no 'about'." });
  const result = await getAnswer(ai, issue);
  assert.deepStrictEqual(result, { fixed_sentence: "Yesterday we discussed the new budget for our team.", why: "'discuss' needs no 'about'." });
  assert.strictEqual(ai.calls[0].purpose, "fix_answer");
});

test("getAnswer passes the right words from the check when known", async () => {
  const ai = fakeAi({ fixed_sentence: "Yesterday we discussed the new budget for our team.", why: "No 'about'." });
  await getAnswer(ai, { ...issue, rightWords: { words: "discuss about", fix: "discussed" } });
  assert.ok(ai.calls[0].user.includes("'discuss about' should be 'discussed'"));
});

test("getAnswer rejects an unchanged or brand-new sentence, then gives up", async () => {
  const same = fakeAi({ fixed_sentence: issue.sentence, why: "Fine." }, { fixed_sentence: "Yesterday we discussed the new budget for our team.", why: "No 'about'." });
  assert.strictEqual((await getAnswer(same, issue)).fixed_sentence, "Yesterday we discussed the new budget for our team.");
  assert.strictEqual(same.calls.length, 2);
  const other = fakeAi({ fixed_sentence: "Cats sleep a lot during the long and sunny afternoons in summer.", why: "x" });
  await assert.rejects(() => getAnswer(other, issue), (e) => e.status === 502);
});

test("askCoach answers one question about the mistake", async () => {
  const ai = fakeAi({ answer: "'discuss' already means 'talk about', so it needs no second small word." });
  const result = await askCoach(ai, { issue, question: "Why is 'about' wrong?" });
  assert.ok(result.answer.startsWith("'discuss'"));
  assert.ok(ai.calls[0].user.includes("<question>Why is 'about' wrong?</question>"));
  assert.ok(ai.calls[0].user.includes("NOT seen the right sentence"));
});

test("askCoach holds the sentence back before it was shown, not after", async () => {
  const giveAway = { answer: "Write: Yesterday we discussed the new budget for our team." };
  const before = await askCoach(fakeAi(giveAway), { issue, question: "What is the answer?" });
  assert.strictEqual(before.answer, COACH_HOLD_BACK);
  const after = await askCoach(fakeAi(giveAway), { issue, question: "Why?", revealed: true });
  assert.strictEqual(after.answer, giveAway.answer);
});

test("askCoach refuses empty, long and too many questions without calling the AI", async () => {
  const ai = fakeAi({ answer: "x" });
  await assert.rejects(() => askCoach(ai, { issue, question: " " }), (e) => e.status === 400);
  await assert.rejects(() => askCoach(ai, { issue, question: "x".repeat(301) }), (e) => e.status === 400);
  const earlier = Array.from({ length: MAX_COACH_QUESTIONS }, () => ({ question: "q", answer: "a" }));
  await assert.rejects(() => askCoach(ai, { issue, question: "One more?", earlier }), (e) => e.status === 429);
  assert.strictEqual(ai.calls.length, 0);
});

test("the judge is told which words and which note the attempt must fix", async () => {
  const ai = fakeAi({ outcome: "error", feedback: "'about' is still there." });
  await judgeAttempt(ai, { pattern: "other", sentence: issue.sentence, attempt: "We talked.", quote: "discuss about", explanation: "Extra word after the verb." });
  assert.ok(ai.calls[0].user.includes("Mistaken part: discuss about"));
  assert.ok(ai.calls[0].user.includes("The note the learner was given: Extra word after the verb."));
  assert.ok(/Other changes, however good, do not count/.test(ai.calls[0].system));
});
