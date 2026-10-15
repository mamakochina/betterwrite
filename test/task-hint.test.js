// Tests for the Today page's hint ladder (task-hint.js). The AI is always a fake function here.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { getTaskHint, firstRung } = require("../task-hint");
const { LAST_RUNG } = require("../guided-fix");

const WRITING = "Online shopping destroys small shops in every town. People buy everything on their phones now.";

const item = {
  skillTitle: "Turn an action into one idea",
  point: "The subject is a noun phrase that packs an idea.",
  evidence: "Online shopping",
  reason: "The subject is a simple noun.",
  writing: WRITING,
  topic: "online shopping",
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

test("each rung asks the small model once, with the item, its evidence and the topic", async () => {
  for (let rung = 1; rung <= LAST_RUNG; rung++) {
    const reply = rung === LAST_RUNG ? "___ destroys small shops in every town." : "Look at the start of your first sentence.";
    const ai = fakeAi({ hint: reply });
    const result = await getTaskHint(ai, item, rung);
    assert.deepStrictEqual(result, { rung, hint: reply, lastRung: rung === LAST_RUNG });
    assert.strictEqual(ai.calls.length, 1);
    const { user, purpose } = ai.calls[0];
    assert.ok(user.includes("<writing>\n" + WRITING + "\n</writing>"));
    assert.ok(user.includes("<sentence>Online shopping destroys small shops in every town.</sentence>"));
    assert.ok(user.includes(item.point));
    assert.ok(user.includes('"Online shopping"'));
    assert.ok(user.includes("The learner's topic: online shopping"));
    assert.ok(purpose.startsWith("task_hint_"));
  }
});

test("a hint that gives away ANY sentence of my writing is rejected, then retried", async () => {
  // The second sentence, "fixed": it is not the sentence the evidence is in, but still mine.
  const ai = fakeAi({ hint: "Write: People buy almost everything on their phones nowadays." }, { hint: "Look at the subject." });
  const result = await getTaskHint(ai, item, 2);
  assert.strictEqual(result.hint, "Look at the subject.");
  assert.strictEqual(ai.calls.length, 2);
});

test("after two unsafe hints it gives up with a 502 instead of showing one", async () => {
  const unsafe = { hint: "Try: The rise of online shopping destroys small shops in every town." };
  await assert.rejects(getTaskHint(fakeAi(unsafe), item, 3), (error) => error.status === 502);
});

test("the frame must keep its gap", async () => {
  const ai = fakeAi({ hint: "The rise of online shopping destroys small shops." }, { hint: "The ___ of online shopping destroys small shops." });
  const result = await getTaskHint(ai, item, LAST_RUNG);
  assert.ok(result.hint.includes("___"));
  assert.strictEqual(ai.calls.length, 2);
});

test("very short sentences are not protected, so a hint may use their words", async () => {
  const short = { ...item, writing: "It is cheap. Online shopping destroys small shops in every town." };
  const ai = fakeAi({ hint: "It is cheap to read the start of the sentence again." });
  const result = await getTaskHint(ai, short, 1);
  assert.strictEqual(ai.calls.length, 1);
  assert.ok(result.hint.startsWith("It is cheap"));
});

test("a bad rung is refused without calling the AI", async () => {
  for (const rung of [0, 5, "2", undefined]) {
    const ai = fakeAi({ hint: "x" });
    await assert.rejects(getTaskHint(ai, item, rung), (error) => error.status === 400);
    assert.strictEqual(ai.calls.length, 0);
  }
});

test("the hints start at rung 2 when the reason already quotes my words", () => {
  assert.strictEqual(firstRung("Look at the verb after 'guitar'.", "I play the guitar every day."), 2);
  assert.strictEqual(firstRung("The word “guitar” needs a different verb.", "I play the guitar."), 2);
  assert.strictEqual(firstRung("The subject is a simple noun.", WRITING), 1);
  assert.strictEqual(firstRung("You don't soften it.", "I don't know."), 1, "an apostrophe is not a quote");
  assert.strictEqual(firstRung("You used 'banana' here.", WRITING), 1, "the quoted words must be in my writing");
});

test("a grammar word in a hint is swapped for plain words", async () => {
  const result = await getTaskHint(fakeAi({ hint: "Look at the clause at the start." }), item, 1);
  assert.strictEqual(result.hint, "Look at the part of the sentence at the start.");
});

test("the hint is written for my level: the prompt has its language rules, and a C1 reader keeps the terms", async () => {
  const ai = fakeAi({ hint: "Look at the clause at the start." });
  const result = await getTaskHint(ai, { ...item, level: "C2" }, 1);
  assert.ok(ai.calls[0].system.includes("reads your words at about C1"));
  assert.strictEqual(result.hint, "Look at the clause at the start.");
  const simple = fakeAi({ hint: "Look at 'Online shopping'." });
  await getTaskHint(simple, { ...item, level: "B2" }, 1);
  assert.ok(simple.calls[0].system.includes("reads your words at about B1"));
});

test("a grammar word swapped for plain words in a hint is written to the problem log", async () => {
  const { listUsage } = require("../usage-log");
  const db = require("../db");
  db.exec("DELETE FROM usage_log");
  const ai = fakeAi({ hint: "Look at the cleft in your first sentence." });
  const result = await getTaskHint(ai, { ...item, userId: 1, skillId: "c1-hedging" }, 2);
  assert.ok(!result.hint.includes("cleft"));
  const [row] = listUsage(1, "2000-01-01T00:00:00.000Z");
  assert.strictEqual(row.kind, "quality");
  assert.strictEqual(row.name, "plain_words");
  assert.strictEqual(row.skillId, "c1-hedging");
  assert.deepStrictEqual(row.details.swapped, ["cleft"]);
  assert.strictEqual(row.details.rung, 2);
});
