// Tests for the task check: the prompt (task-prompt.js), the validator (task-validate.js)
// and the check itself (task-check.js). The AI is always a fake here, so they cost nothing.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { TASK_MODEL } = require("../config");
const { workOutCost } = require("../analyze");
const { loadCurriculum } = require("../curriculum");
const { buildTaskSystemPrompt, buildTaskUserMessage, buildTaskSchema } = require("../task-prompt");
const { validateTaskCheck } = require("../task-validate");
const { checkTask, buildRequest, MAX_TASK_WORDS } = require("../task-check");

const { curriculum } = loadCurriculum();
const skill = curriculum.skills.find((s) => s.id === "c1-hedging"); // checklist: claim, hedged, not-overhedged
const stage = curriculum.stages[0];
const topic = "city life and stress";
const text = "Living in a large city may, to some extent, make people more anxious than they realise.";

// A fully valid answer where everything is met. Each test copies it and changes one thing.
function goodAnswer() {
  return {
    verdicts: [
      { id: "claim", verdict: "met", evidence: "make people more anxious", reason: "It makes one clear general claim." },
      { id: "hedged", verdict: "met", evidence: "may, to some extent,", reason: "The claim is softened." },
      { id: "not-overhedged", verdict: "met", evidence: "may, to some extent,", reason: "Two hedges, and the claim still says something." },
      { id: "accuracy", verdict: "met", evidence: "Living in a large city", reason: "The grammar is controlled." },
    ],
    other_issues: [],
    mistakes: [],
    correct_uses: [],
    summary: "A clear claim, carefully softened, as a C1 writer would make it.",
  };
}

// A fake API response, shaped like the real one.
function fakeResponse(answer, extra = {}) {
  return {
    model: TASK_MODEL,
    stop_reason: "end_turn",
    usage: { input_tokens: 100, output_tokens: 200, cache_creation_input_tokens: 1000, cache_read_input_tokens: 0 },
    content: [{ type: "text", text: typeof answer === "string" ? answer : JSON.stringify(answer) }],
    ...extra,
  };
}

// A fake createMessage that returns the given response and remembers each request.
function fakeApi(response) {
  const calls = [];
  const createMessage = async (params) => {
    calls.push(params);
    return response;
  };
  createMessage.calls = calls;
  return createMessage;
}

const input = (changes = {}) => ({ curriculum, skill, topic, text, ...changes });

function aiCalls() {
  return db.prepare("SELECT * FROM ai_calls").all();
}
function clearCalls() {
  db.exec("DELETE FROM ai_calls");
}

// Passes when at least one problem contains the given text.
function assertProblem(problems, wanted) {
  assert.ok(problems.some((p) => p.includes(wanted)), `expected a problem with "${wanted}", got:\n${problems.join("\n")}`);
}

// ---- The prompt ----

test("the system prompt holds the skill's checklist and the accuracy line", () => {
  const system = buildTaskSystemPrompt(curriculum, skill, stage);
  for (const item of skill.checklist) assert.ok(system.includes(item.id + ": " + item.text));
  assert.ok(system.includes(curriculum.accuracy));
  assert.ok(system.includes(skill.title));
  assert.ok(system.includes(stage.shape));
});

test("the system prompt is the same for every try of a skill, so it can be cached", () => {
  const a = buildRequest(curriculum, skill, "Task about online shopping", "First try.");
  const b = buildRequest(curriculum, skill, "Task about reading on screens", "A different second try.");
  assert.deepStrictEqual(a.system, b.system);
  assert.deepStrictEqual(a.system[0].cache_control, { type: "ephemeral" });
  assert.ok(!a.system[0].text.includes("online shopping"));
  assert.ok(!a.system[0].text.includes("First try."));
});

test("the user message holds the task with its topic and my writing, in tags", () => {
  const message = buildTaskUserMessage("Write ONE sentence about city life.", text);
  assert.ok(message.includes("<task>\nWrite ONE sentence about city life.\n</task>"));
  assert.ok(message.includes("<writing>\n" + text + "\n</writing>"));
});

test("the schema only allows this skill's checklist ids and accuracy", () => {
  const schema = buildTaskSchema(skill);
  assert.deepStrictEqual(schema.properties.verdicts.items.properties.id.enum, ["claim", "hedged", "not-overhedged", "accuracy"]);
});

test("the request uses the task model, structured output and the filled-in task", async () => {
  const api = fakeApi(fakeResponse(goodAnswer()));
  await checkTask(input(), api);
  const request = api.calls[0];
  assert.strictEqual(request.model, TASK_MODEL);
  assert.strictEqual(request.output_config.format.type, "json_schema");
  assert.ok(request.messages[0].content.includes("careful general claim about city life and stress"));
  assert.ok(!request.messages[0].content.includes("{topic}"));
});

// ---- The validator ----

test("a valid answer has no problems", () => {
  assert.deepStrictEqual(validateTaskCheck(goodAnswer(), skill, text), []);
});

test("a missing checklist item or a missing accuracy verdict is rejected", () => {
  const noItem = goodAnswer();
  noItem.verdicts = noItem.verdicts.filter((v) => v.id !== "hedged");
  assertProblem(validateTaskCheck(noItem, skill, text), "no verdict for hedged");

  const noAccuracy = goodAnswer();
  noAccuracy.verdicts = noAccuracy.verdicts.filter((v) => v.id !== "accuracy");
  assertProblem(validateTaskCheck(noAccuracy, skill, text), "no verdict for accuracy");
});

test("an item judged twice or an unknown id is rejected", () => {
  const twice = goodAnswer();
  twice.verdicts.push({ ...twice.verdicts[0], verdict: "not_yet" });
  assertProblem(validateTaskCheck(twice, skill, text), "judged twice");

  const unknown = goodAnswer();
  unknown.verdicts[0].id = "noun-phrase"; // an item of another skill
  assertProblem(validateTaskCheck(unknown, skill, text), "unknown id");
});

test("a verdict other than met or not_yet is rejected (no scores)", () => {
  for (const verdict of ["pass", "Met", 0.8, undefined]) {
    const answer = goodAnswer();
    answer.verdicts[1].verdict = verdict;
    assertProblem(validateTaskCheck(answer, skill, text), "verdict must be");
  }
});

test("evidence that is not in my writing is rejected", () => {
  const answer = goodAnswer();
  answer.verdicts[1].evidence = "might, to some extent,"; // changed wording
  assertProblem(validateTaskCheck(answer, skill, text), "evidence is not in the writing");

  const empty = goodAnswer();
  empty.verdicts[1].evidence = " ";
  assertProblem(validateTaskCheck(empty, skill, text), "evidence is missing");
});

test("evidence that crosses a line break still matches", () => {
  const twoLines = "Living in a large city may, to some extent,\nmake people more anxious than they realise.";
  const answer = goodAnswer();
  answer.verdicts[0].evidence = "to some extent, make people";
  assert.deepStrictEqual(validateTaskCheck(answer, skill, twoLines), []);
});

test("a missing reason or summary is rejected", () => {
  const noReason = goodAnswer();
  noReason.verdicts[2].reason = "";
  assertProblem(validateTaskCheck(noReason, skill, text), "reason is missing");

  const noSummary = goodAnswer();
  delete noSummary.summary;
  assertProblem(validateTaskCheck(noSummary, skill, text), "summary is missing");
});

test("other issues: at most 2, real quotes, known tags", () => {
  const issue = { pattern: "missing_article", quote: "in a large city", explanation: "Test." };
  const two = goodAnswer();
  two.other_issues = [issue, issue];
  assert.deepStrictEqual(validateTaskCheck(two, skill, text), []);

  const three = goodAnswer();
  three.other_issues = [issue, issue, issue];
  assertProblem(validateTaskCheck(three, skill, text), "at most 2");

  const notInText = goodAnswer();
  notInText.other_issues = [{ ...issue, quote: "in large city" }];
  assertProblem(validateTaskCheck(notInText, skill, text), "quote is not in the writing");

  const badTag = goodAnswer();
  badTag.other_issues = [{ ...issue, pattern: "bad_grammar" }];
  assertProblem(validateTaskCheck(badTag, skill, text), "unknown pattern tag");
});

test("mistakes and correct uses must be real sentences with allowed tags", () => {
  const mistake = goodAnswer();
  mistake.mistakes = [{ pattern: "missing_article", sentence: "Living in large city may make people anxious." }];
  assertProblem(validateTaskCheck(mistake, skill, text), "sentence is not in the writing");

  const okUse = goodAnswer();
  okUse.correct_uses = [{ pattern: "subject_verb_agreement", sentence: text }];
  assert.deepStrictEqual(validateTaskCheck(okUse, skill, text), []);

  const noCorrectUse = goodAnswer();
  noCorrectUse.correct_uses = [{ pattern: "overused_i_think", sentence: text }]; // has no "correct use"
  assertProblem(validateTaskCheck(noCorrectUse, skill, text), "pattern is not allowed");
});

test("an answer that is not an object is rejected", () => {
  for (const answer of [null, [], "met"]) {
    assert.deepStrictEqual(validateTaskCheck(answer, skill, text), ["The answer is not a JSON object."]);
  }
});

// ---- The check ----

test("every item met: code says passed, and the call is logged with its cost", async () => {
  clearCalls();
  const outcome = await checkTask(input(), fakeApi(fakeResponse(goodAnswer())));
  assert.strictEqual(outcome.passed, true);
  assert.deepStrictEqual(outcome.result, goodAnswer());

  const [call] = aiCalls();
  assert.strictEqual(call.user_id, 1);
  assert.strictEqual(call.purpose, "task_check");
  assert.strictEqual(call.success, 1);
  assert.strictEqual(call.input_tokens, 1100); // 100 normal + 1000 written to the cache
  assert.strictEqual(call.cost_usd, outcome.costUsd);
});

test("one checklist item not yet: not a pass, even if the AI's summary sounds positive", async () => {
  const answer = goodAnswer();
  answer.verdicts[1].verdict = "not_yet";
  const outcome = await checkTask(input(), fakeApi(fakeResponse(answer)));
  assert.strictEqual(outcome.passed, false);
});

test("accuracy not yet: not a pass", async () => {
  const answer = goodAnswer();
  answer.verdicts[3].verdict = "not_yet";
  const outcome = await checkTask(input(), fakeApi(fakeResponse(answer)));
  assert.strictEqual(outcome.passed, false);
});

test("empty text never calls the AI", async () => {
  clearCalls();
  for (const empty of ["", "   \n  ", undefined]) {
    const api = fakeApi(fakeResponse(goodAnswer()));
    await assert.rejects(checkTask(input({ text: empty }), api), (error) => error.status === 400);
    assert.strictEqual(api.calls.length, 0);
  }
  assert.strictEqual(aiCalls().length, 0);
});

test("text over the safety cap never calls the AI", async () => {
  const api = fakeApi(fakeResponse(goodAnswer()));
  const long = "word ".repeat(MAX_TASK_WORDS + 1);
  await assert.rejects(checkTask(input({ text: long }), api), (error) => error.status === 400);
  assert.strictEqual(api.calls.length, 0);
});

test("an answer that fails our checks is rejected and logged as failed", async () => {
  clearCalls();
  const answer = goodAnswer();
  answer.verdicts[0].evidence = "a quote the AI made up";
  await assert.rejects(checkTask(input(), fakeApi(fakeResponse(answer))), (error) => error.status === 502);
  assert.strictEqual(aiCalls()[0].success, 0);
});

test("an answer that is not JSON is rejected and logged as failed", async () => {
  clearCalls();
  await assert.rejects(checkTask(input(), fakeApi(fakeResponse("not json"))), (error) => error.status === 502);
  assert.strictEqual(aiCalls()[0].success, 0);
});

test("a refusal or a cut-off answer is reported and logged as failed", async () => {
  clearCalls();
  await assert.rejects(checkTask(input(), fakeApi(fakeResponse(goodAnswer(), { stop_reason: "refusal" }))), (error) => error.status === 422);
  await assert.rejects(checkTask(input(), fakeApi(fakeResponse(goodAnswer(), { stop_reason: "max_tokens" }))), (error) => error.status === 502);
  assert.deepStrictEqual(aiCalls().map((c) => c.success), [0, 0]);
});

test("the word count note: null inside the stage limits, a quiet note outside (never a block)", async () => {
  const inside = await checkTask(input(), fakeApi(fakeResponse(goodAnswer())));
  assert.strictEqual(inside.wordNote, null);

  const short = "Cities may cause stress."; // 4 words, stage 1 needs 8-50
  const answer = goodAnswer();
  answer.verdicts.forEach((v) => (v.evidence = "may cause stress"));
  const outside = await checkTask(input({ text: short }), fakeApi(fakeResponse(answer)));
  assert.strictEqual(outside.passed, true);
  assert.strictEqual(outside.wordNote.count, 4);
});

test("purpose and user id are saved in the log", async () => {
  clearCalls();
  await checkTask(input({ purpose: "test_run", userId: 1 }), fakeApi(fakeResponse(goodAnswer())));
  assert.strictEqual(aiCalls()[0].purpose, "test_run");
});

test("cost counts cache writes at 1.25x and cache reads at 0.1x of the input price", () => {
  // claude-sonnet-5-5 costs $2 input and $10 output per million tokens.
  assert.strictEqual(workOutCost("claude-sonnet-5-5", 1000000, 0), 2);
  assert.strictEqual(workOutCost("claude-sonnet-5-5", 0, 0, 1000000, 0), 2.5);
  assert.ok(Math.abs(workOutCost("claude-sonnet-5-5", 0, 0, 0, 1000000) - 0.2) < 1e-9);
  assert.strictEqual(workOutCost("no-such-model", 1, 1), null);
});
