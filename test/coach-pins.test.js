// What a C1 learner sees and sends on the two pilot skills (c1-cause-chain, c1-example-comment) must stay
// byte for byte as it was before Think first and Fix it together were made level-aware (COACH-SPREAD, slice 0):
// - the Think first prompt and schema (think-check.js),
// - every request the coach sends to the small model, and every line it answers, over a scripted tour of
//   all its steps (start, answers, the "I don't know" ladder, directions, the shown answer, "I don't
//   understand", a language point, the small slips, the full check),
// - the page texts that name the level: the string literals with "C1" in public/coach.js and
//   public/think-first.js (the pages swap "C1" for "B2" through levelName(), which leaves C1 alone).
// test/fixtures/c1-coach-pins.json holds all of it as it was. To make the fixture again on purpose (a prompt
// or a line was changed for C1):
//   WRITE_PROMPT_FIXTURE=1 node --test test/coach-pins.test.js
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { loadCurriculum } = require("../curriculum");
const { runCoach, coachView, FRAMES, FRAME_LEADS, RUNG_NAMES, DIRECTIONS } = require("../coach");
const { thinkSystem, thinkSchema } = require("../think-check");
const { findSmallThings } = require("../small-things");

const FIXTURE = path.join(__dirname, "fixtures", "c1-coach-pins.json");
const ROOT = path.join(__dirname, "..");
const { curriculum } = loadCurriculum();
const C1_READER = { targetLevel: "C1" };

const COMMENT = curriculum.skills.find((s) => s.id === "c1-example-comment");
const CHAIN = curriculum.skills.find((s) => s.id === "c1-cause-chain");

const GRANDFATHER =
  "Technology has improved the quality of life for older people. For instance, my grandfather now can call his son in USA using a mobile phone, whereas before he used to go years without ever contacting his son. This suggests that technology has not only improved his life but also gave him reminiscence.";
const TREES = "Planting trees in the city enhances the urban environment. As result, the city will have a better air quality, leading to less respiratory ilnesses.";

function grandfatherResult() {
  return {
    verdicts: [
      { id: "point", verdict: "met", evidence: "Technology has improved the quality of life for older people.", reason: "A clear point.", fault: "", questions: [] },
      { id: "specific-example", verdict: "met", evidence: "call his son in USA", reason: "A reader can picture it.", fault: "", questions: [] },
      { id: "comment", verdict: "not_yet", evidence: "gave him reminiscence", reason: "'reminiscence' means thinking about old times, not what the phone did for him.", fault: "restates_point", questions: ["In plain words, what changed for your grandfather?", "How does he feel after a call?"], answer: "This suggests that technology has not only improved his life but also given him a sense of closeness to his son." },
      { id: "accuracy", verdict: "not_yet", evidence: "in USA", reason: "'in USA': this country name takes 'the'.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    summary: "Not yet.",
  };
}

function treesResult() {
  return {
    verdicts: [
      { id: "chain", verdict: "met", evidence: "leading to less respiratory ilnesses", reason: "ok", fault: "", questions: [] },
      { id: "varied", verdict: "not_yet", evidence: "leading to", reason: "Only 'leading to' links your steps.", fault: "", questions: [] },
      { id: "logical", verdict: "not_yet", evidence: "enhances the urban environment", reason: "'enhances the urban environment' does not say what trees change.", fault: "jump", questions: ["What do the trees do to the air?"] },
      { id: "strength", verdict: "met", evidence: "will have", reason: "ok", fault: "", questions: [] },
      { id: "accuracy", verdict: "not_yet", evidence: "As result", reason: "'As result' needs 'a'.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "ok" },
    other_issues: [],
    small_things: [],
    summary: "Not yet.",
  };
}

const allMet = (result) => {
  const copy = JSON.parse(JSON.stringify(result));
  delete copy.coach;
  for (const v of copy.verdicts) Object.assign(v, { verdict: "met", reason: "It does what the item needs.", fault: "", questions: [] });
  return copy;
};

// The same fake model for every scenario: it records the whole request and answers by purpose.
function recorder(log) {
  let languageJudged = 0;
  return async (request) => {
    log.push({ purpose: request.purpose, system: request.system, user: request.user, schema: request.schema, model: request.model || "" });
    switch (request.purpose) {
      case "coach_parts":
        return { parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What changed for him after the calls?", frame: "feeling", replace: "gave him reminiscence", lead: "gave him" };
      case "coach_answer":
        return { answered: "no", says: "he got a phone", question: "How does he feel after a call?", after: "" };
      case "coach_ask_yourself":
        return { hint: "What were the years without calls like for him?" };
      case "coach_direction":
        return { question: "How does he feel now after a call?" };
      case "coach_answer_shown":
        return { sentence: "This suggests that technology has not only improved his life but also given him back a sense of closeness to his son.", replaces: "This suggests that technology has not only improved his life but also gave him reminiscence.", why: "It names what changed for him: he feels close to his son again." };
      case "coach_explain":
        return { answer: "Your 'gave him reminiscence' names a memory, not a change. Think of a friend who moved away: what you feel after a call is the change." };
      case "coach_examples":
        return { examples: ["The factory closed, **so the corner cafe lost its lunch trade**.", "Rent rose, **so young families moved out**."], shape: "one change, then so + the next change" };
      case "coach_check":
        languageJudged += 1;
        return languageJudged % 2 === 1
          ? { outcome: "still_there", feedback: "'leading to' is still the only link between your steps." }
          : { outcome: "fixed", feedback: "'which leads to' is a new link between your steps." };
      default:
        throw new Error("No fake answer for " + request.purpose);
    }
  };
}

function session(skill, result, writing, topic, log, checks) {
  const queue = Array.isArray(checks) ? [...checks] : [checks];
  const fullCheck = async (text) => {
    const answer = JSON.parse(JSON.stringify(queue.length > 1 ? queue.shift() : queue[0]));
    answer.small_things = findSmallThings(text);
    return { result: answer, passed: answer.verdicts.every((v) => v.verdict === "met") && !answer.small_things.some((t) => t.blocking) };
  };
  const ctx = { skill, curriculum, result, writing, topic, level: C1_READER, userId: 1, taskId: "t-1", c1Text: "", notes: [], fullCheck, answersBefore: 0, freeAnswers: 2 };
  const out = [];
  return {
    out,
    async step(askModel, body) {
      try {
        const { store, reply } = await runCoach(askModel, ctx, body);
        ctx.result.coach = store;
        out.push({ body, reply });
      } catch (error) {
        out.push({ body, error: error.message, status: error.status || 0 });
      }
    },
    view() {
      return coachView({ skill, curriculum, result: ctx.result, writing });
    },
  };
}

// A tour of every coach step on both pilots. Everything it sends and shows is recorded.
async function tour() {
  const log = [];
  const askModel = recorder(log);
  const runs = {};

  // Example and comment: the ladder to the end, the shown answer, "I don't understand".
  const ladder = session(COMMENT, grandfatherResult(), GRANDFATHER, "technology helping older people", log, allMet(grandfatherResult()));
  for (const body of [
    { key: "c-comment", action: "start" },
    { key: "c-comment", action: "dont_know" },
    { key: "c-comment", action: "answer", answer: "he got a phone" },
    { key: "c-comment", action: "answer", answer: "he talks more" },
    { key: "c-comment", action: "dont_know" },
    { key: "c-comment", action: "direction", direction: DIRECTIONS.so_what[0].label },
    { key: "c-comment", action: "dont_know" },
    { key: "c-comment", action: "dont_know" },
    { key: "c-comment", action: "show_answer" },
    { key: "c-comment", action: "explain" },
    { key: "c-comment", action: "check_sentence", text: GRANDFATHER.replace("gave him reminiscence", "given him a sense of closeness to his son") },
  ]) await ladder.step(askModel, body);
  runs.comment = { steps: ladder.out, view: ladder.view() };

  // The same item without the curriculum's own examples: the model writes "See it done" at C1.
  const bare = JSON.parse(JSON.stringify(COMMENT));
  for (const item of bare.checklist) {
    delete item.examples;
    delete item.exampleShape;
  }
  const noExamples = session(bare, grandfatherResult(), GRANDFATHER, "technology helping older people", log, allMet(grandfatherResult()));
  await noExamples.step(askModel, { key: "c-comment", action: "start" });
  runs.commentWithoutExamples = { steps: noExamples.out, view: noExamples.view() };

  // A yes answer (the frame line and the place), then a check that is still not yet (the full check's own reason).
  const saidYes = async (request) => (request.purpose === "coach_answer" ? { answered: "yes", says: "", question: "", after: "" } : askModel(request));
  const yes = session(COMMENT, grandfatherResult(), GRANDFATHER, "technology helping older people", log, grandfatherResult());
  for (const body of [
    { key: "c-comment", action: "start" },
    { key: "c-comment", action: "dont_know" },
    { key: "c-comment", action: "answer", answer: "he feels close to his son again" },
    { key: "c-comment", action: "check_sentence", text: GRANDFATHER.replace("gave him reminiscence", "given him a sense of closeness to his son") },
  ]) await yes.step(saidYes, body);
  runs.commentYes = { steps: yes.out, view: yes.view() };

  // Cause chain: an idea point, a language point (not the last, so the language judge), then the small slips.
  const logicalMet = treesResult();
  logicalMet.verdicts.find((v) => v.id === "logical").verdict = "met";
  const chain = session(CHAIN, treesResult(), TREES, "a city planting more trees", log, [logicalMet, allMet(treesResult())]);
  const explained = TREES.replace("environment.", "environment, because trees take in dust and fumes.");
  for (const body of [
    { key: "c-logical", action: "start" },
    { key: "c-logical", action: "dont_know" },
    { key: "c-logical", action: "dont_know" },
    { key: "c-logical", action: "check_sentence", text: explained },
    { key: "c-varied", action: "explain", text: explained },
    { key: "c-varied", action: "check_sentence", text: explained.replace("ilnesses", "illnesses") },
    { key: "c-varied", action: "check_sentence", text: explained.replace("leading to", "which leads to") },
    { key: "slips", action: "check_sentence", text: explained.replace("As result", "As a result").replace("leading to", "which leads to").replace("ilnesses", "illnesses") },
  ]) await chain.step(askModel, body);
  runs.chain = { steps: chain.out, view: chain.view() };

  // "Show me the answer" with no hidden answer from the check: the task model writes it.
  const noAnswer = grandfatherResult();
  delete noAnswer.verdicts.find((v) => v.id === "comment").answer;
  const shown = session(COMMENT, noAnswer, GRANDFATHER, "technology helping older people", log, allMet(grandfatherResult()));
  for (const body of [
    { key: "c-comment", action: "start" },
    { key: "c-comment", action: "dont_know" },
    { key: "c-comment", action: "dont_know" },
    { key: "c-comment", action: "dont_know" },
    { key: "c-comment", action: "show_answer" },
  ]) await shown.step(askModel, body);
  runs.commentShown = { steps: shown.out, view: shown.view() };

  // A chat that was opened and then asked again after the C1 version rung: the 409 message.
  const reveal = session(COMMENT, grandfatherResult(), GRANDFATHER, "technology helping older people", log, allMet(grandfatherResult()));
  for (const action of ["start", "dont_know", "dont_know", "dont_know", "dont_know", "dont_know", "dont_know"]) await reveal.step(askModel, { key: "c-comment", action });
  runs.reveal = { steps: reveal.out, view: reveal.view() };

  return { requests: log, runs };
}

// The string literals that name the level on the two pages.
function levelLiterals(file) {
  const source = fs.readFileSync(path.join(ROOT, "public", file), "utf8");
  return [...source.matchAll(/"((?:[^"\\\n]|\\.)*\bC1\b(?:[^"\\\n]|\\.)*)"/g)].map((m) => m[1]);
}

async function makeAll() {
  return {
    thinkSystem: Object.fromEntries([CHAIN, COMMENT].map((skill) => [skill.id, thinkSystem(skill, C1_READER)])),
    thinkSchema: Object.fromEntries([CHAIN, COMMENT].map((skill) => [skill.id, thinkSchema(skill)])),
    tables: { FRAMES, FRAME_LEADS, RUNG_NAMES },
    coach: await tour(),
    pageLiterals: { "coach.js": levelLiterals("coach.js"), "think-first.js": levelLiterals("think-first.js") },
  };
}

test("what a C1 learner sees and sends on the two pilot skills is byte for byte as it was", async () => {
  const now = JSON.parse(JSON.stringify(await makeAll()));
  if (process.env.WRITE_PROMPT_FIXTURE) {
    fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
    fs.writeFileSync(FIXTURE, JSON.stringify(now, null, 1) + "\n");
    return;
  }
  const before = JSON.parse(fs.readFileSync(FIXTURE, "utf8"));
  for (const id of Object.keys(before.thinkSystem)) assert.strictEqual(now.thinkSystem[id], before.thinkSystem[id], "the Think first prompt of " + id + " changed for a C1 learner");
  assert.deepStrictEqual(now.thinkSchema, before.thinkSchema);
  assert.deepStrictEqual(now.tables, before.tables);
  assert.deepStrictEqual(now.pageLiterals, before.pageLiterals);
  assert.strictEqual(now.coach.requests.length, before.coach.requests.length, "the coach sends the same requests");
  now.coach.requests.forEach((request, i) => {
    const old = before.coach.requests[i];
    assert.strictEqual(request.purpose, old.purpose);
    assert.strictEqual(request.system, old.system, "request " + i + " (" + old.purpose + "): the system prompt changed for a C1 learner");
    assert.strictEqual(request.user, old.user, "request " + i + " (" + old.purpose + "): the message changed for a C1 learner");
    assert.deepStrictEqual(request.schema, old.schema);
    assert.strictEqual(request.model, old.model);
  });
  assert.deepStrictEqual(now.coach.runs, before.coach.runs, "the lines the coach shows a C1 learner changed");
});

test("the page helper leaves the C1 texts alone and names B2 for a B2 learner", () => {
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "public", "level-name.js"), "utf8") + "\nthis.levelName = levelName;", sandbox);
  for (const text of ["Show me a C1 version", "Show me a C1 version (closes this task)", "Meets C1"]) {
    assert.strictEqual(sandbox.levelName(text, "C1"), text);
    assert.strictEqual(sandbox.levelName(text, undefined), text);
    assert.strictEqual(sandbox.levelName(text, "B2"), text.replace("C1", "B2"));
  }
});
