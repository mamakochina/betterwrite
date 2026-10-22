// Tests for the placement and level check AI calls (level-ai.js, level-prompt.js,
// level-validate.js) with a FAKE API: they never call the real AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { checkPlacement, checkLevel } = require("../level-ai");
const { buildPlacementSystemPrompt, buildPlacementSchema, buildLevelSystemPrompt } = require("../level-prompt");
const { placementSkills } = require("../placement");
const { loadCurriculum } = require("../curriculum");
const { MODEL } = require("../config");

const { curriculum } = loadCurriculum();
const TOPIC = curriculum.placement.topics[0];
const QUESTION = curriculum.levelCheck.questions[0];
const TEXT = "The growing popularity of gap years suggests that many young people want time to think. Informations is everywhere.";

// A fake API that answers with the given JSON and counts its calls.
function fakeApi(answer, extra = {}) {
  const fake = async (request) => {
    fake.calls.push(request);
    return {
      model: MODEL,
      stop_reason: "end_turn",
      usage: { input_tokens: 1000, output_tokens: 500 },
      content: [{ type: "text", text: JSON.stringify(answer) }],
      ...extra,
    };
  };
  fake.calls = [];
  return fake;
}

function placementAnswer() {
  return {
    skills: placementSkills(curriculum).map((s, i) => ({
      id: s.id,
      shown: i === 0 || i === 1 ? "yes" : "no",
      evidence: i === 0 ? "The growing popularity of gap years" : i === 1 ? "words that are not there" : "",
      reason: "A plain reason.",
    })),
    band: "solid B2",
    band_reason: "Clear, with some slips.",
    mistakes: [
      { pattern: "uncountable_noun", sentence: "Informations is everywhere." },
      { pattern: "articles", sentence: "A sentence I never wrote." },
    ],
    summary: "A good start.",
  };
}

function levelAnswer() {
  return {
    band: "high B2",
    band_reason: "Organised, but the language is plain.",
    evidence: [
      { quote: "The growing popularity of gap years", point: "A compact noun phrase.", kind: "strength" },
      { quote: "not in the essay", point: "Made up.", kind: "limit" },
      { quote: "Informations is everywhere", point: "A basic slip.", kind: "limit" },
    ],
    missing: ["Use more precise words.", "Link your paragraphs.", "Hedge your claims.", "One too many."],
    summary: "Close to C1.",
  };
}

const lastCall = () => db.prepare("SELECT purpose, model, success, cost_usd FROM ai_calls ORDER BY id DESC LIMIT 1").get();

// ---- Prompts and schema ----

test("the placement prompt lists every stage 1-3 skill with its checklist, and no stage 4-5 skill", () => {
  const prompt = buildPlacementSystemPrompt(curriculum);
  for (const skill of placementSkills(curriculum)) {
    assert.ok(prompt.includes("Skill " + skill.id), skill.id);
    assert.ok(prompt.includes(skill.checklist[0].text), skill.id);
  }
  for (const skill of curriculum.skills.filter((s) => s.stage > 3)) assert.ok(!prompt.includes("Skill " + skill.id), skill.id);
  // The starting band follows the band guide (what each band looks like) and the examiner's band rule, not the task accuracy line.
  assert.ok(prompt.includes("<bands_guide>"));
  assert.ok(prompt.includes("at most one step (low, solid, high)"));
  assert.ok(!prompt.includes(curriculum.accuracy));
});

test("the placement schema only allows the 13 placement skill ids", () => {
  const ids = buildPlacementSchema(curriculum).properties.skills.items.properties.id.enum;
  assert.deepStrictEqual(ids, placementSkills(curriculum).map((s) => s.id));
});

test("the level prompt describes the whole C1 level: the band guide and every skill's goal, but not the task accuracy line", () => {
  const prompt = buildLevelSystemPrompt(curriculum);
  for (const skill of curriculum.skills) assert.ok(prompt.includes(skill.canDo), skill.id);
  // The accuracy line is a strict pass rule for one short task; with it the bands came out about a level too low (SKILLS-CHECK.md 3.5).
  assert.ok(!prompt.includes(curriculum.accuracy));
  for (const part of ["B1:", "B2, a pass", "B2, strong", "C1, a pass", "C1, strong"]) assert.ok(prompt.includes(part), part);
  assert.ok(prompt.includes("It is not a checklist"), "the ladder is what is taught, not what every essay must show");
});

test("the level check judges as an examiner: an error that does not stop the reader lowers the band by one step at most", () => {
  const prompt = buildLevelSystemPrompt(curriculum);
  assert.ok(prompt.includes("Judge as a Cambridge examiner would"));
  assert.ok(prompt.includes("never moves the writing to the level below on its own"));
  assert.ok(prompt.includes("A stated thesis in the introduction"), "a thesis or an explicit choice is a skill, not the band");
});

// ---- Placement ----

test("checkPlacement sends the strong model the topic and my text, and logs the cost", async () => {
  const api = fakeApi(placementAnswer());
  const { result, costUsd } = await checkPlacement({ curriculum, topic: TOPIC, text: TEXT }, api);
  assert.strictEqual(api.calls.length, 1);
  assert.strictEqual(api.calls[0].model, MODEL);
  assert.ok(api.calls[0].messages[0].content.includes(TOPIC));
  assert.ok(api.calls[0].messages[0].content.includes(TEXT));
  assert.strictEqual(result.band, "solid B2");
  assert.ok(costUsd > 0);
  const logged = lastCall();
  assert.deepStrictEqual([logged.purpose, logged.model, logged.success, logged.cost_usd], ["placement_check", MODEL, 1, costUsd]);
});

test("a 'yes' whose quote is not in my text becomes 'no'; a mistake not in my text is removed", async () => {
  const { result } = await checkPlacement({ curriculum, topic: TOPIC, text: TEXT }, fakeApi(placementAnswer()));
  assert.strictEqual(result.skills[0].shown, "yes");
  assert.strictEqual(result.skills[1].shown, "no");
  assert.strictEqual(result.skills[1].evidence, "");
  assert.deepStrictEqual(result.mistakes.map((m) => m.pattern), ["uncountable_noun"]);
});

test("a placement answer with a skill missing, a skill twice or an unknown band is rejected and logged as failed", async () => {
  const missing = placementAnswer();
  missing.skills.pop();
  const twice = placementAnswer();
  twice.skills.push(twice.skills[0]);
  const badBand = { ...placementAnswer(), band: "B2" };
  for (const answer of [missing, twice, badBand]) {
    await assert.rejects(checkPlacement({ curriculum, topic: TOPIC, text: TEXT }, fakeApi(answer)), { status: 502 });
    assert.strictEqual(lastCall().success, 0);
  }
});

test("empty or far too long text never calls the AI", async () => {
  const api = fakeApi(placementAnswer());
  await assert.rejects(checkPlacement({ curriculum, topic: TOPIC, text: "  " }, api), { status: 400 });
  await assert.rejects(checkPlacement({ curriculum, topic: TOPIC, text: "word ".repeat(401) }, api), { status: 400 });
  await assert.rejects(checkLevel({ curriculum, question: QUESTION, text: "" }, api), { status: 400 });
  assert.strictEqual(api.calls.length, 0);
});

test("a short placement paragraph gets a quiet word note", async () => {
  const { wordNote } = await checkPlacement({ curriculum, topic: TOPIC, text: TEXT }, fakeApi(placementAnswer()));
  assert.match(wordNote.note, /aim for 150-220/);
});

test("a refusal is a clear message, logged as failed", async () => {
  const api = fakeApi(placementAnswer(), { stop_reason: "refusal" });
  await assert.rejects(checkPlacement({ curriculum, topic: TOPIC, text: TEXT }, api), { status: 422 });
  assert.strictEqual(lastCall().success, 0);
});

// ---- C1 level check ----

test("checkLevel keeps evidence that is in my text, and at most 3 missing items", async () => {
  const api = fakeApi(levelAnswer());
  const { result } = await checkLevel({ curriculum, question: QUESTION, text: TEXT }, api);
  assert.ok(api.calls[0].messages[0].content.includes(QUESTION));
  assert.deepStrictEqual(result.evidence.map((e) => e.quote), ["The growing popularity of gap years", "Informations is everywhere"]);
  assert.strictEqual(result.missing.length, 3);
  assert.strictEqual(lastCall().purpose, "level_check");
});

test("a band with no evidence from my text is rejected", async () => {
  const answer = levelAnswer();
  answer.evidence = [{ quote: "not in the essay", point: "Made up.", kind: "strength" }];
  await assert.rejects(checkLevel({ curriculum, question: QUESTION, text: TEXT }, fakeApi(answer)), { status: 502 });
  assert.strictEqual(lastCall().success, 0);
});

test("a level answer with an unknown band or no summary is rejected", async () => {
  for (const answer of [{ ...levelAnswer(), band: "C1" }, { ...levelAnswer(), summary: "" }]) {
    await assert.rejects(checkLevel({ curriculum, question: QUESTION, text: TEXT }, fakeApi(answer)), { status: 502 });
  }
});
