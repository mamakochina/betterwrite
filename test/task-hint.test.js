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
    const names = ["Locate", "Name it", "Another topic", "Partial frame"];
    assert.deepStrictEqual(result, { rung, hint: reply, lastRung: rung === LAST_RUNG, name: names[rung - 1] });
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

// ---- The thinking ladder of an idea item ----

const ideaItem = {
  skillTitle: "Give an example, then comment on it",
  point: "A sentence after the example says what it proves and why.",
  evidence: "This illustrates how failures can be a tool to be better.",
  reason: "A reader still wonders why a failure becomes a tool.",
  writing: "Failure teaches us a lot. NBA players rewatched their match and saw one player out of place. This illustrates how failures can be a tool to be better.",
  topic: "learning from failure",
  idea: true,
  questions: ["Which player did they see?", "At what moment?"],
};

test("an idea item has its own four rungs, names and prompts", async () => {
  const names = ["Ask yourself", "Name the missing step", "See the move", "Fill the frame"];
  const tasks = ["HINT 1, ASK YOURSELF", "HINT 2, NAME THE MISSING STEP", "HINT 3, SEE THE MOVE", "HINT 4, FILL THE FRAME"];
  for (let rung = 1; rung <= LAST_RUNG; rung++) {
    const reply = rung === 1 ? "What did they change after that?" : rung === LAST_RUNG ? "This shows that ___, because ___." : "A reader still wants to know why.";
    const ai = fakeAi({ hint: reply });
    const result = await getTaskHint(ai, ideaItem, rung);
    assert.deepStrictEqual(result, { rung, hint: reply, lastRung: rung === LAST_RUNG, name: names[rung - 1] });
    const { user, purpose } = ai.calls[0];
    assert.ok(user.includes(tasks[rung - 1]));
    assert.ok(user.includes("This point is about an IDEA"));
    assert.ok(user.includes("Questions already asked (do not ask these again):\n- Which player did they see?\n- At what moment?"));
    assert.ok(purpose.startsWith("task_hint_idea_"));
  }
});

test("a language item gets no idea text, and an idea item with no questions asked lists none", async () => {
  const language = fakeAi({ hint: "Look at the subject." });
  await getTaskHint(language, { ...ideaItem, idea: false }, 1);
  assert.ok(language.calls[0].user.includes("HINT 1, LOCATE"));
  assert.ok(!language.calls[0].user.includes("IDEA") && !language.calls[0].user.includes("Questions already asked"));
  const none = fakeAi({ hint: "Why does that help them?" });
  await getTaskHint(none, { ...ideaItem, questions: undefined }, 1);
  assert.ok(none.calls[0].user.includes("HINT 1, ASK YOURSELF") && !none.calls[0].user.includes("Questions already asked"));
});

test("the first hint of an idea item must be one simple new question, or it is asked again", async () => {
  const bad = [
    "Think about the example you chose.", // not a question
    "When the players rewatched the game, which specific player and moment did they notice?", // too long
    "Is the example specific enough?", // yes/no
    "Which player did they see?", // the check already asked it
  ];
  for (const hint of bad) {
    const ai = fakeAi({ hint }, { hint: "Why does that help them improve?" });
    const result = await getTaskHint(ai, ideaItem, 1);
    assert.strictEqual(result.hint, "Why does that help them improve?", hint);
    assert.strictEqual(ai.calls.length, 2, hint);
  }
  // Two bad ones in a row: it gives up instead of showing a long question.
  await assert.rejects(getTaskHint(fakeAi({ hint: "Think about it." }), ideaItem, 1), (error) => error.status === 502);
});

test("the other rungs of an idea item are not forced to be a question, but stay safe", async () => {
  const result = await getTaskHint(fakeAi({ hint: "After the example, a reader wants to know why it matters." }), ideaItem, 2);
  assert.strictEqual(result.name, "Name the missing step");
  // Still no sentence of my writing before the frame, and the frame keeps its gap.
  const sentence = "NBA players rewatched their match and saw one player out of place.";
  const ai = fakeAi({ hint: "Write: " + sentence }, { hint: "A reader wants to know why." });
  assert.strictEqual((await getTaskHint(ai, ideaItem, 3)).hint, "A reader wants to know why.");
  const frame = fakeAi({ hint: "This shows that failures help." }, { hint: "This shows that ___, because ___." });
  assert.strictEqual((await getTaskHint(frame, ideaItem, LAST_RUNG)).hint, "This shows that ___, because ___.");
});

test("an idea item never skips the first rung, even when its reason quotes my words", () => {
  const writing = "Failure teaches us a lot.";
  assert.strictEqual(firstRung("Look at 'Failure teaches'.", writing), 2);
  assert.strictEqual(firstRung("Look at 'Failure teaches'.", writing, true), 1);
});

// ---- The first question never ends in an error on Today (questionFallback) ----

const { fallbackQuestion, MOVE_QUESTIONS, DEFAULT_QUESTION } = require("../task-hint");
const { questionProblem } = require("../think-questions");
const { listUsage } = require("../usage-log");

// The model wrote questions of 13-16 words twice (the live smoke test of 22 Oct).
const LONG = [{ hint: "When the players rewatched the match, which player did they notice and at what exact moment?" }, { hint: "After they rewatched the whole match together, which player did they see out of place and why?" }];

test("questionFallback: when both questions break the rule, the check's own question is shown, and it is logged", async () => {
  const before = listUsage(1, "2000-01-01T00:00:00.000Z").filter((r) => r.name === "hint_fallback").length;
  const ai = fakeAi(...LONG);
  const result = await getTaskHint(ai, { ...ideaItem, questionFallback: true, move: "picture", userId: 1, skillId: "c1-example-comment" }, 1);
  assert.deepStrictEqual(result, { rung: 1, hint: "Which player did they see?", lastRung: false, name: "Ask yourself", fallback: true });
  assert.strictEqual(ai.calls.length, 2, "the existing retry still happens first");
  const rows = listUsage(1, "2000-01-01T00:00:00.000Z").filter((r) => r.kind === "quality" && r.name === "hint_fallback");
  assert.strictEqual(rows.length, before + 1);
  assert.strictEqual(rows[rows.length - 1].details.source, "check");
  assert.strictEqual(rows[rows.length - 1].skillId, "c1-example-comment");
});

test("questionFallback: with no question from the check, a plain question by the item's move; with no move, a general one", async () => {
  const noQuestions = { ...ideaItem, questions: [], questionFallback: true };
  const byMove = await getTaskHint(fakeAi(...LONG), { ...noQuestions, move: "picture" }, 1);
  assert.strictEqual(byMove.hint, MOVE_QUESTIONS.picture);
  assert.strictEqual(byMove.fallback, true);
  const general = await getTaskHint(fakeAi(...LONG), { ...noQuestions, questions: undefined }, 1);
  assert.strictEqual(general.hint, DEFAULT_QUESTION);
  // A question of the check that itself breaks the rule is skipped.
  const skipped = fallbackQuestion({ questions: ["Is it good?", "  Who   did   they   see?  "], move: "chain" });
  assert.deepStrictEqual(skipped, { question: "Who did they see?", source: "check" });
});

test("questionFallback: every fallback question follows the question rule", () => {
  for (const [move, question] of Object.entries(MOVE_QUESTIONS)) assert.strictEqual(questionProblem(question), "", move);
  assert.strictEqual(questionProblem(DEFAULT_QUESTION), "");
});

test("questionFallback: the model service being down gives the question too; a wrong request, another rung and a language item still fail", async () => {
  const { GuidedFixError } = require("../guided-fix");
  const down = async () => { throw new GuidedFixError("The AI service had a problem. Wait a moment and try again.", 502); };
  const opts = { ...ideaItem, questionFallback: true, move: "picture" };
  assert.strictEqual((await getTaskHint(down, opts, 1)).fallback, true);
  const wrong = async () => { throw new GuidedFixError("Too many requests right now.", 429); };
  await assert.rejects(getTaskHint(wrong, opts, 1), (error) => error.status === 429);
  // Only the first hint of an idea item has a fallback.
  await assert.rejects(getTaskHint(down, opts, 2), (error) => error.status === 502);
  await assert.rejects(getTaskHint(down, { ...opts, idea: false }, 1), (error) => error.status === 502);
});

test("questionFallback: without the flag (the Fix it together chat) the error stays, so coach.js uses its own fallback", async () => {
  await assert.rejects(getTaskHint(fakeAi(...LONG), { ...ideaItem, move: "picture" }, 1), (error) => error.status === 502);
});
