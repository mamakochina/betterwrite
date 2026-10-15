process.env.BETTERWRITE_DB = ":memory:";
// Tests for the rewrite feedback (task-rewrite.js), with a fake small model: never the real AI.
const test = require("node:test");
const assert = require("node:assert");
const { getRewriteFeedback } = require("../task-rewrite");

const item = {
  skillTitle: "A clear claim",
  canDo: "I can make one clear claim.",
  original: "Online shopping is popular and people like it.",
  c1Text: "Online shopping has forced many small shops to close.",
  changes: [{ from: "is popular and people like it", to: "has forced many small shops to close", why: "A clear claim." }],
  rewrite: "Online shopping has forced many shops to close.",
};

function fake(answer) {
  const calls = [];
  const askModel = async (request) => {
    calls.push(request);
    return answer;
  };
  return { askModel, calls };
}

test("sends the first version, the C1 version, the changes and the rewrite; returns two tidy lines", async () => {
  const { askModel, calls } = fake({ good: " You make a clear claim now. ", fix: " You dropped 'many'. " });
  const feedback = await getRewriteFeedback(askModel, item);
  assert.deepStrictEqual(feedback, { good: "You make a clear claim now.", fix: "You dropped 'many'." });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].purpose, "task_rewrite");
  for (const part of [item.original, item.c1Text, item.rewrite, '1. "is popular and people like it" -> "has forced many small shops to close": A clear claim.']) {
    assert.ok(calls[0].user.includes(part), part);
  }
});

test("the feedback is written for my level (language rules in the prompt)", async () => {
  const { askModel, calls } = fake({ good: "Good.", fix: "" });
  await getRewriteFeedback(askModel, { ...item, level: "B1" });
  assert.ok(calls[0].system.includes("reads your words at about A2"));
  await getRewriteFeedback(askModel, item);
  assert.ok(calls[1].system.includes("reads your words at about B2"), "no level: target C1");
});

test("an empty 'fix' means nothing important is left", async () => {
  const { askModel } = fake({ good: "All the changes are in.", fix: "" });
  assert.deepStrictEqual(await getRewriteFeedback(askModel, item), { good: "All the changes are in.", fix: "" });
});

test("empty, unchanged or far too long rewrites are refused without an AI call", async () => {
  const { askModel, calls } = fake({ good: "x", fix: "" });
  for (const rewrite of ["", "   ", item.original, "  " + item.original.replace(" and", "\n and"), "word ".repeat(401)]) {
    await assert.rejects(getRewriteFeedback(askModel, { ...item, rewrite }), (error) => error.status === 400);
  }
  assert.strictEqual(calls.length, 0);
});

test("a broken answer is an error, not empty feedback", async () => {
  for (const answer of [null, { good: "", fix: "" }, { good: "Fine." }]) {
    const { askModel } = fake(answer);
    await assert.rejects(getRewriteFeedback(askModel, item), (error) => error.status === 502);
  }
});

test("an unusable answer is written to the problem log", async () => {
  const { listUsage } = require("../usage-log");
  const db = require("../db");
  db.exec("DELETE FROM usage_log");
  const { askModel } = fake({ good: "", fix: 5 });
  await assert.rejects(() => getRewriteFeedback(askModel, { ...item, userId: 1, skillId: "c1-claims" }), (error) => error.status === 502);
  const [row] = listUsage(1, "2000-01-01T00:00:00.000Z");
  assert.strictEqual(row.kind, "quality");
  assert.strictEqual(row.name, "unusable");
  assert.strictEqual(row.skillId, "c1-claims");
  assert.strictEqual(row.details.purpose, "task_rewrite");
});
