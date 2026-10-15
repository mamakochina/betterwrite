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
