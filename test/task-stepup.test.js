// Tests for the one-step-up version (task-stepup.js): the prompt, the schema, the checks of the AI's
// answer and the call itself. The AI is always a fake here, so they cost nothing.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { TASK_MODEL } = require("../config");
const { loadCurriculum, loadLevels } = require("../curriculum");
const { buildStepUpSystemPrompt, buildStepUpRequest, buildStepUpSchema, tidyStepUp, nextBand, writeTaskStepUp, MAX_STEPUP_CHANGES, MAX_TOUCHES } = require("../task-stepup");
const { buildC1SystemPrompt } = require("../task-prompt");
const { checksToday } = require("../cost-guard");
const { listUsage } = require("../usage-log");

const { curriculum } = loadCurriculum();
const skill = curriculum.skills.find((s) => s.id === "c1-hedging");
const stage = curriculum.stages.find((s) => s.stage === skill.stage);
const topic = "city life and stress";
const text = "Living in a large city makes people more anxious than they realise.";

// A step up that follows every rule: the same sentence count, one change, nothing invented.
function goodAnswer() {
  return {
    my_band: "low",
    band_reason: "'makes people more anxious' states the claim as a plain fact, with no softening.",
    text: "Living in a large city may make people more anxious than they realise.",
    changes: [{ from: "makes people", to: "may make people", why: "Put a softening word before the verb so the claim is not too certain." }],
  };
}

const fakeResponse = (answer) => ({
  model: TASK_MODEL,
  stop_reason: "end_turn",
  usage: { input_tokens: 100, output_tokens: 200, cache_creation_input_tokens: 1000, cache_read_input_tokens: 0 },
  content: [{ type: "text", text: typeof answer === "string" ? answer : JSON.stringify(answer) }],
});
function fakeApi(response) {
  const calls = [];
  const createMessage = async (params) => {
    calls.push(params);
    return response;
  };
  createMessage.calls = calls;
  return createMessage;
}

// The fast check of a passing try: every point met.
const passedResult = () => ({
  verdicts: [
    ...skill.checklist.map((item) => ({ id: item.id, verdict: "met", evidence: "makes people", reason: "A plain reason.", fault: "", questions: [] })),
    { id: "accuracy", verdict: "met", evidence: "Living in", reason: "No slip gets in the way.", fault: "", questions: [] },
  ],
  on_topic: { verdict: "met", reason: "You stay on the topic." },
  other_issues: [],
  summary: "A short summary.",
});
const input = (changes = {}) => ({ curriculum, skill, topic, text, result: passedResult(), ...changes });

const problemText = (notes) => notes.join("\n");

// ---- The band ----

test("one band up: low becomes solid, solid becomes high, high stays high", () => {
  assert.strictEqual(nextBand("low"), "solid");
  assert.strictEqual(nextBand("solid"), "high");
  assert.strictEqual(nextBand("high"), "high");
});

// ---- The prompt and the schema ----

test("the system prompt holds the skill's checklist, the accuracy line, the three bands and the rules of the step", () => {
  const system = buildStepUpSystemPrompt(curriculum, skill, stage, "C1");
  for (const item of skill.checklist) assert.ok(system.includes(item.id + ": " + item.text));
  assert.ok(system.includes(curriculum.accuracy));
  assert.ok(system.includes(skill.title));
  assert.ok(system.includes(stage.shape));
  // Judge the band first, then write ONE band higher; a high text only gets small touches.
  assert.ok(system.includes('"low", "solid" or "high"'));
  assert.ok(system.includes("ONE band higher"));
  assert.ok(system.includes("only makes 1 or 2 small touches") || system.includes("make only 1 or 2 small touches"));
  // The rewrite rules: my ideas, my length, easy words, nothing invented.
  assert.ok(system.includes("the same number of sentences"));
  assert.ok(system.includes("Use only words a B2 learner can learn"));
  assert.ok(system.includes("never invent a study"));
  assert.ok(system.includes("names the MOVE"));
  assert.ok(system.includes("at most " + MAX_STEPUP_CHANGES));
  // It is a different prompt from the C1 version's, which stays as it was.
  assert.notStrictEqual(system, buildC1SystemPrompt(curriculum, skill, stage, "C1"));
});

test("a B2 learner's step up is written for B2 and a B1 reader's easy words", () => {
  const b2 = loadLevels().B2.curriculum;
  const b2Skill = b2.skills[0];
  const system = buildStepUpSystemPrompt(b2, b2Skill, b2.stages.find((s) => s.stage === b2Skill.stage), "B2");
  assert.ok(system.includes("working toward B2 in writing"));
  assert.ok(system.includes("Use only words a B1 learner can learn"));
  assert.ok(system.includes("as a B2 examiner would"));
  assert.ok(!system.includes("working toward C1"));
});

test("the request: the mid model, a cached system prompt that is the same for every try, the user message with the check", () => {
  const a = buildStepUpRequest(curriculum, skill, "Task about city life", "First text.", "C1", passedResult());
  const b = buildStepUpRequest(curriculum, skill, "Task about reading", "Another text.", "C1", passedResult());
  assert.strictEqual(a.model, TASK_MODEL);
  assert.deepStrictEqual(a.system, b.system);
  assert.deepStrictEqual(a.system[0].cache_control, { type: "ephemeral" });
  assert.ok(!a.system[0].text.includes("First text."));
  const user = a.messages[0].content;
  assert.ok(user.includes("<task>\nTask about city life\n</task>"));
  assert.ok(user.includes("<writing>\nFirst text.\n</writing>"));
  assert.ok(user.includes("<check>"));
  assert.strictEqual(a.output_config.format.type, "json_schema");
});

test("the schema asks for the band, its reason, the text and the changes, and nothing else", () => {
  const schema = buildStepUpSchema();
  assert.deepStrictEqual(schema.required, ["my_band", "band_reason", "text", "changes"]);
  assert.deepStrictEqual(schema.properties.my_band.enum, ["low", "solid", "high"]);
  assert.deepStrictEqual(schema.properties.changes.items.required, ["from", "to", "why"]);
  assert.strictEqual(schema.additionalProperties, false);
});

// ---- The checks of the answer ----

test("a good answer is kept: the band it wrote is one higher, the changes are marked", () => {
  const { stepUp, notes } = tidyStepUp(goodAnswer(), text, "C1");
  assert.deepStrictEqual(notes, []);
  assert.strictEqual(stepUp.myBand, "low");
  assert.strictEqual(stepUp.band, "solid");
  assert.strictEqual(stepUp.touches, false);
  assert.strictEqual(stepUp.text, goodAnswer().text);
  assert.deepStrictEqual(stepUp.changes, goodAnswer().changes);
  assert.ok(stepUp.bandReason.includes("makes people more anxious"));
});

test("a solid text gets a high version; a high text gets small touches, at most two, and the card says so", () => {
  const solid = tidyStepUp({ ...goodAnswer(), my_band: "solid" }, text, "C1").stepUp;
  assert.strictEqual(solid.band, "high");
  assert.strictEqual(solid.touches, false);

  const many = goodAnswer();
  many.my_band = "high";
  many.text = "Living in a large city may make people far more anxious than they actually realise.";
  many.changes = [
    { from: "makes people", to: "may make people", why: "Soften the claim." },
    { from: "more anxious", to: "far more anxious", why: "Say how much." },
    { from: "than they realise", to: "than they actually realise", why: "Make the contrast stronger." },
  ];
  const { stepUp, notes } = tidyStepUp(many, text, "C1");
  assert.strictEqual(stepUp.band, "high");
  assert.strictEqual(stepUp.touches, true);
  assert.strictEqual(stepUp.changes.length, MAX_TOUCHES);
  assert.match(problemText(notes), /3 changes cut to 2/);
});

test("more than the limit of changes are cut to the first ones", () => {
  const answer = goodAnswer();
  answer.text = "Living in a big city may make people far more anxious than they actually realise.";
  const edits = [["makes people", "may make people"], ["more anxious", "far more anxious"], ["than they realise", "than they actually realise"], ["large city", "big city"], ["a large", "a big"]];
  answer.changes = edits.map(([from, to]) => ({ from, to, why: "A reason." }));
  const { stepUp, notes } = tidyStepUp(answer, text, "C1");
  assert.strictEqual(stepUp.changes.length, MAX_STEPUP_CHANGES);
  assert.deepStrictEqual(stepUp.changes.map((c) => c.from), edits.slice(0, MAX_STEPUP_CHANGES).map(([from]) => from), "the most useful ones come first, so the first are kept");
  assert.match(problemText(notes), /5 changes cut to 4/);
});

test("a change whose from is not in my text, or whose to is not in the new text, is dropped; the rest stays", () => {
  const answer = goodAnswer();
  answer.changes.push({ from: "a sentence I never wrote", to: "may make", why: "x" });
  answer.changes.push({ from: "more anxious", to: "words that are not in the new text", why: "x" });
  answer.changes.push({ from: "Living", to: "Living", why: "Nothing changes." });
  answer.changes.push({ from: "than they realise", to: "than they realise", why: "" });
  const { stepUp, notes } = tidyStepUp(answer, text, "C1");
  assert.strictEqual(stepUp.changes.length, 1);
  assert.strictEqual(stepUp.changes[0].from, "makes people");
  assert.match(problemText(notes), /from is not in the learner's text/);
  assert.match(problemText(notes), /to is not in the new text/);
  assert.match(problemText(notes), /nothing changes/);
});

test("with no usable change the version is dropped", () => {
  const answer = goodAnswer();
  answer.changes = [{ from: "never wrote this", to: "may make people", why: "x" }];
  const { stepUp, notes } = tidyStepUp(answer, text, "C1");
  assert.strictEqual(stepUp, null);
  assert.match(problemText(notes), /no usable change/);
  assert.strictEqual(tidyStepUp({ ...goodAnswer(), changes: [] }, text, "C1").stepUp, null);
});

test("a broken answer as a whole is dropped: not an object, a wrong band, an empty or unchanged text", () => {
  for (const answer of [null, "text", [], { ...goodAnswer(), my_band: "excellent" }, { ...goodAnswer(), text: "  " }, { ...goodAnswer(), changes: "none" }]) {
    assert.strictEqual(tidyStepUp(answer, text, "C1").stepUp, null);
  }
  const same = tidyStepUp({ ...goodAnswer(), text: "Living in a large city  makes people more anxious than they realise." }, text, "C1");
  assert.strictEqual(same.stepUp, null);
  assert.match(problemText(same.notes), /same as the learner's/);
});

test("it keeps my length and my number of sentences", () => {
  // A short extra sentence: the length is fine, but one sentence became two.
  const extra = tidyStepUp({ ...goodAnswer(), text: goodAnswer().text + " It is true." }, text, "C1");
  assert.strictEqual(extra.stepUp, null);
  assert.match(problemText(extra.notes), /sentences: 1 became 2/);
  // A much longer text.
  const long = tidyStepUp({ ...goodAnswer(), text: goodAnswer().text + " " + "Many people notice this only after they move to a quiet village." }, text, "C1");
  assert.strictEqual(long.stepUp, null);
  assert.match(problemText(long.notes), /length: 12 words became 25/);
  // The same sentence count but far more words.
  const wordy = tidyStepUp({ ...goodAnswer(), text: "Living in a large city may make people more anxious than they realise, and this happens in many busy places where crowds, noise and traffic fill the streets every day." }, text, "C1");
  assert.strictEqual(wordy.stepUp, null);
  assert.match(problemText(wordy.notes), /length/);
  // A few words more is fine.
  const small = tidyStepUp({ ...goodAnswer(), text: "Living in a large city may make people a little more anxious than they realise." }, text, "C1");
  assert.ok(small.stepUp);
});

test("a longer text may differ by one sentence, a short one by none", () => {
  const four = "The city is loud. Many people feel tired. Some move away. Others stay for work.";
  const answer = {
    my_band: "low",
    band_reason: "'The city is loud.' is plain.",
    text: "The city is very loud. Many people feel tired. Some move away, but others stay for work.",
    changes: [{ from: "The city is loud", to: "The city is very loud", why: "Say how much." }],
  };
  assert.ok(tidyStepUp(answer, four, "C1").stepUp, "four sentences became three: one less is fine");

  const three = "The city is loud. Many people feel tired. Some move away.";
  const merged = { ...answer, text: "The city is very loud. Many people feel tired and some move away." };
  const result = tidyStepUp(merged, three, "C1");
  assert.strictEqual(result.stepUp, null, "three sentences became two: a short text must keep its sentences");
  assert.match(problemText(result.notes), /sentences: 3 became 2/);
});

test("it never invents a number, a study, a source or the name of a place", () => {
  const withText = (newText, change) => ({ ...goodAnswer(), text: newText, changes: [change] });
  const number = tidyStepUp(withText("Living in a large city may make 40 people more anxious than they realise.", { from: "makes people", to: "may make 40 people", why: "x" }), text, "C1");
  assert.strictEqual(number.stepUp, null);
  assert.match(problemText(number.notes), /invented figure, source or name: 40/);

  const study = tidyStepUp(withText("A study shows living in a large city may make people more anxious than they realise.", { from: "makes people", to: "may make people", why: "x" }), text, "C1");
  assert.strictEqual(study.stepUp, null);
  assert.match(problemText(study.notes), /study/);

  const place = tidyStepUp(withText("Living in a large city like Tokyo may make people more anxious than they realise.", { from: "city makes", to: "city like Tokyo may make", why: "x" }), text, "C1");
  assert.strictEqual(place.stepUp, null);
  assert.match(problemText(place.notes), /Tokyo/);

  // A capital that starts a sentence, "I" and names that are already in my text are fine.
  const mine = "In Paris I think living in a large city makes people more anxious than they realise.";
  const fine = tidyStepUp({ ...goodAnswer(), text: "In Paris I think living in a large city may make people more anxious than they realise.", changes: [{ from: "makes people", to: "may make people", why: "x" }] }, mine, "C1");
  assert.ok(fine.stepUp);
});

test("a number that is already in my text is not an invention", () => {
  const mine = "Living in a large city for 10 years makes people more anxious than they realise.";
  const answer = { ...goodAnswer(), text: "Living in a large city for 10 years may make people more anxious than they realise.", changes: [{ from: "makes people", to: "may make people", why: "Soften it." }] };
  assert.ok(tidyStepUp(answer, mine, "C1").stepUp);
});

test("a number of mine at the end of a sentence is still the same number in the middle of one", () => {
  const mine = "Rents have not fallen since 2020. Many people struggle.";
  const answer = { my_band: "low", band_reason: "x", text: "Since 2020 rents have not fallen. Many people struggle.", changes: [{ from: "Rents have not fallen since 2020", to: "Since 2020 rents have not fallen", why: "Start with the time." }] };
  assert.ok(tidyStepUp(answer, mine, "C1").stepUp);
});

test("a missing reason for the band is dropped quietly, the version stays", () => {
  const { stepUp, notes } = tidyStepUp({ ...goodAnswer(), band_reason: "" }, text, "C1");
  assert.strictEqual(stepUp.bandReason, "");
  assert.match(problemText(notes), /band_reason dropped/);
});

test("a grammar word that is too hard for the learner's level is swapped for plain words in the why", () => {
  const answer = goodAnswer();
  answer.changes[0].why = "An intensifier shows how strong the idea is.";
  const { stepUp, notes } = tidyStepUp(answer, text, "C1");
  assert.ok(!/intensifier/i.test(stepUp.changes[0].why));
  assert.match(problemText(notes), /grammar words swapped/);
});

// ---- The call ----

test("the call writes the version, logs it as task_stepup and does not count as a daily check", async () => {
  db.exec("DELETE FROM ai_calls");
  const api = fakeApi(fakeResponse(goodAnswer()));
  const { stepUp, costUsd } = await writeTaskStepUp(input(), api);
  assert.strictEqual(api.calls.length, 1);
  assert.strictEqual(stepUp.band, "solid");
  assert.ok(costUsd > 0);
  const rows = db.prepare("SELECT * FROM ai_calls").all();
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].purpose, "task_stepup");
  assert.strictEqual(rows[0].success, 1);
  assert.strictEqual(rows[0].model, TASK_MODEL);
  assert.strictEqual(checksToday(1), 0, "like the C1 version, it is not one of the daily checks");
});

test("a version that is broken as a whole is an error, logged as a failed call and a problem-log row", async () => {
  db.exec("DELETE FROM ai_calls");
  const broken = { ...goodAnswer(), text: goodAnswer().text + " Another sentence nobody asked for." };
  await assert.rejects(writeTaskStepUp(input(), fakeApi(fakeResponse(broken))), (error) => error.status === 502 && /did not come out right/.test(error.message));
  const rows = db.prepare("SELECT * FROM ai_calls").all();
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].success, 0);
  assert.ok(listUsage(1, "2000-01-01T00:00:00.000Z").some((r) => r.kind === "quality" && r.name === "rejected" && r.details.purpose === "task_stepup"));
});

test("a tidied version is shown and the notes go to the problem log", async () => {
  const answer = goodAnswer();
  answer.changes.push({ from: "never wrote this", to: "may make", why: "x" });
  const { stepUp } = await writeTaskStepUp(input(), fakeApi(fakeResponse(answer)));
  assert.strictEqual(stepUp.changes.length, 1);
  assert.ok(listUsage(1, "2000-01-01T00:00:00.000Z").some((r) => r.kind === "quality" && r.name === "tidied" && r.details.purpose === "task_stepup"));
});

test("a failing model call is an error the page can show", async () => {
  const failing = async () => {
    throw new Error("boom");
  };
  await assert.rejects(writeTaskStepUp(input(), failing), (error) => error.status === 502);
});
