// End-to-end test of the one-step-up version (POST /api/today/stepup): real server, real database (in
// memory), the real task check and step-up call with a FAKE API underneath, so it never calls the AI.
// What it proves: nothing is written before a pass (golden rule 3), the version is written once and
// saved with the try (opening it again is free), it is logged in ai_calls, and it never changes
// progress, the ledger or the word bank on its own.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server, ai } = require("../server");
const { checkTask, writeTaskC1, checkTaskRecords } = require("../task-check");
const { writeTaskStepUp } = require("../task-stepup");
const { settleBackground } = require("../today-routes");
const { publicResult } = require("../today");
const { getAttempts, saveAttempt } = require("../task-store");
const { TASK_MODEL } = require("../config");
const { loadCurriculum } = require("../curriculum");

const { curriculum } = loadCurriculum();
const [SKILL1] = curriculum.skills;
const GOOD = "The rapid growth of online shopping has forced many small shops to close.";
const WEAK = "Online shopping is popular and people like it.";
const STEP_UP_TEXT = GOOD.replace("many small shops", "many small local shops");

let baseUrl;
let stepUpCalls = 0;
let stepUpAnswer = null; // a test can make the fake step-up answer something else

// The fake API, by the schema it is asked for: the fast check (every item "met" for GOOD, the first
// item "not yet" otherwise), the records, the step-up version, or the C1 version.
function fakeCreateMessage(request) {
  const writing = request.messages[0].content.split("<writing>\n")[1].split("\n</writing>")[0];
  const firstWord = writing.split(" ")[0];
  const schema = request.output_config.format.schema;
  let answer;
  if (schema.properties.verdicts) {
    const ids = schema.properties.verdicts.items.properties.id.enum;
    answer = {
      verdicts: ids.map((id, i) => {
        const met = writing === GOOD || i > 0;
        return { id, verdict: met ? "met" : "not_yet", evidence: firstWord, reason: "A plain reason.", fault: "", answer: "", questions: met ? [] : ["Which shops do you mean?"] };
      }),
      on_topic: { verdict: "met", reason: "You stay on the topic." },
      other_issues: [],
      summary: "One short summary.",
    };
  } else if (schema.properties.mistakes) {
    answer = { mistakes: [], correct_uses: [], phrase_uses: [], word_upgrade: [] };
  } else if (schema.properties.my_band) {
    stepUpCalls++;
    answer = stepUpAnswer || {
      my_band: "low",
      band_reason: "'many small shops' does not say which shops.",
      text: writing.replace("many small shops", "many small local shops"),
      changes: [{ from: "many small shops", to: "many small local shops", why: "Add a word that says which shops are meant." }],
    };
  } else {
    answer = { text: "In a coach's words: " + writing, changes: [] };
  }
  return {
    model: TASK_MODEL,
    stop_reason: "end_turn",
    usage: { input_tokens: 100, output_tokens: 200 },
    content: [{ type: "text", text: JSON.stringify(answer) }],
  };
}

test.before(async () => {
  ai.checkTask = (input) => checkTask(input, async (request) => fakeCreateMessage(request));
  ai.writeTaskC1 = (input) => writeTaskC1(input, async (request) => fakeCreateMessage(request));
  ai.writeTaskStepUp = (input) => writeTaskStepUp(input, async (request) => fakeCreateMessage(request));
  ai.checkTaskRecords = (input) => checkTaskRecords(input, async (request) => fakeCreateMessage(request));
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => server.close());

async function get(path) {
  const response = await fetch(baseUrl + path);
  return { status: response.status, data: await response.json() };
}

async function post(path, body) {
  const response = await fetch(baseUrl + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}

const stepUpRows = () => db.prepare("SELECT * FROM ai_calls WHERE purpose = 'task_stepup'").all();
const counts = () => ["task_attempts", "events", "word_bank", "phrase_uses"].map((t) => db.prepare("SELECT COUNT(*) AS n FROM " + t).get().n);

// A task of the skill that is today's task, checked with the given text.
async function check(text, extra = {}) {
  const page = (await get("/api/today")).data;
  const skill = page.skill.id;
  return (await post("/api/today/check", { skillId: skill, topic: page.topic, text, ...extra })).data;
}

test("it needs a task that exists", async () => {
  assert.strictEqual((await post("/api/today/stepup", {})).status, 400);
  const unknown = await post("/api/today/stepup", { taskId: "never-checked" });
  assert.strictEqual(unknown.status, 400);
  assert.match(unknown.data.error, /Unknown task/);
  assert.strictEqual(stepUpCalls, 0);
});

test("after a not yet there is nothing: refused, no AI call (golden rule 3)", async () => {
  const first = await check(WEAK);
  assert.strictEqual(first.passed, false);
  const refused = await post("/api/today/stepup", { taskId: first.taskId });
  assert.strictEqual(refused.status, 409);
  assert.match(refused.data.error, /only after you pass/);
  assert.strictEqual(stepUpCalls, 0);
  assert.strictEqual(stepUpRows().length, 0);

  // "Show me a C1 version" closes the task, not passed: still nothing.
  assert.strictEqual((await post("/api/today/reveal", { taskId: first.taskId })).status, 200);
  assert.strictEqual((await post("/api/today/stepup", { taskId: first.taskId })).status, 409);
  assert.strictEqual(stepUpCalls, 0);
});

test("after my last try the task is closed and not passed: refused too", async () => {
  const page = (await get("/api/today")).data;
  let taskId;
  const texts = ["music", "films", "books", "games", "sports"].map((x) => "Many people enjoy " + x + " every week.");
  for (const text of texts) {
    const answer = (await post("/api/today/check", { skillId: page.skill.id, topic: page.topic, text, ...(taskId ? { taskId } : {}) })).data;
    taskId = answer.taskId;
    assert.strictEqual(answer.passed, false);
  }
  const closed = await post("/api/today/stepup", { taskId });
  assert.strictEqual(closed.status, 409);
  assert.strictEqual(stepUpCalls, 0);
});

test("a pass the coach helped too much with is saved as not passed, so it has no step up either", async () => {
  const result = { verdicts: [{ id: "x", verdict: "met", evidence: "Many", reason: "A reason.", fault: "", questions: [] }], on_topic: { verdict: "met", reason: "On topic." }, other_issues: [], helped_pass: true };
  saveAttempt(1, { taskId: "helped-task", skillId: SKILL1.id, topic: SKILL1.topics[0], text: GOOD, passed: false, result });
  const refused = await post("/api/today/stepup", { taskId: "helped-task" });
  assert.strictEqual(refused.status, 409);
  assert.strictEqual(stepUpCalls, 0);
});

let passedTask;
test("after a pass the version is written once, saved with the try and logged", async () => {
  const before = counts();
  const passed = await check(GOOD);
  assert.strictEqual(passed.passed, true);
  passedTask = passed.taskId;
  await settleBackground();
  // The pass itself holds no step up: it is only written when the page asks for it.
  assert.strictEqual(stepUpCalls, 0);
  assert.strictEqual(passed.result.step_up, undefined);

  const first = await post("/api/today/stepup", { taskId: passedTask });
  assert.strictEqual(first.status, 200);
  assert.strictEqual(first.data.taskId, passedTask);
  const stepUp = first.data.stepUp;
  assert.strictEqual(stepUp.myBand, "low");
  assert.strictEqual(stepUp.band, "solid");
  assert.strictEqual(stepUp.touches, false);
  assert.strictEqual(stepUp.text, STEP_UP_TEXT);
  assert.deepStrictEqual(stepUp.changes.map((c) => [c.from, c.to]), [["many small shops", "many small local shops"]]);
  assert.strictEqual(stepUpCalls, 1);

  // Saved with the passing try; the ledger, the word bank and the number of tries did not change by it.
  const saved = getAttempts(1).filter((a) => a.taskId === passedTask).pop();
  assert.deepStrictEqual(saved.result.step_up, stepUp);
  assert.strictEqual(saved.passed, true);
  assert.deepStrictEqual(counts().map((n, i) => n - before[i]), [1, 0, 0, 0], "one new try (the pass), nothing else");

  // Logged in ai_calls with its own purpose.
  const rows = stepUpRows();
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].success, 1);

  // Opening it again is free: the saved version comes back, no second AI call.
  const again = await post("/api/today/stepup", { taskId: passedTask });
  assert.deepStrictEqual(again.data.stepUp, stepUp);
  assert.strictEqual(stepUpCalls, 1);
  assert.strictEqual(stepUpRows().length, 1);
});

test("two quick opens of the tab make one AI call", async () => {
  const passed = await check(GOOD);
  assert.strictEqual(passed.passed, true);
  await settleBackground();
  const calls = stepUpCalls;
  const [a, b] = await Promise.all([post("/api/today/stepup", { taskId: passed.taskId }), post("/api/today/stepup", { taskId: passed.taskId })]);
  assert.strictEqual(a.status, 200);
  assert.deepStrictEqual(a.data, b.data);
  assert.strictEqual(stepUpCalls, calls + 1);
});

test("a broken version is an error and nothing is saved; I can ask again", async () => {
  const passed = await check(GOOD);
  await settleBackground();
  const calls = stepUpCalls;
  stepUpAnswer = { my_band: "low", band_reason: "x", text: GOOD + " A new sentence nobody asked for.", changes: [{ from: "many small shops", to: "many small shops", why: "x" }] };
  const broken = await post("/api/today/stepup", { taskId: passed.taskId });
  stepUpAnswer = null;
  assert.strictEqual(broken.status, 502);
  assert.match(broken.data.error, /did not come out right/);
  const saved = getAttempts(1).filter((a) => a.taskId === passed.taskId).pop();
  assert.strictEqual(saved.result.step_up, undefined);
  const failed = stepUpRows().filter((r) => r.success === 0);
  assert.strictEqual(failed.length, 1);

  const retry = await post("/api/today/stepup", { taskId: passed.taskId });
  assert.strictEqual(retry.status, 200);
  assert.strictEqual(stepUpCalls, calls + 2);
});

test("a text that is already high gets small touches and the answer says so", async () => {
  const passed = await check(GOOD);
  await settleBackground();
  stepUpAnswer = {
    my_band: "high",
    band_reason: "'rapid growth' and 'forced many small shops to close' are precise.",
    text: GOOD.replace("forced", "compelled"),
    changes: [{ from: "forced", to: "compelled", why: "Use a more formal verb." }],
  };
  const { data } = await post("/api/today/stepup", { taskId: passed.taskId });
  stepUpAnswer = null;
  assert.strictEqual(data.stepUp.band, "high");
  assert.strictEqual(data.stepUp.touches, true);
});

test("the page never gets a step up while the C1 version is held back", () => {
  const result = { verdicts: [], c1_version: { text: "x", changes: [] }, step_up: { text: "y", changes: [] } };
  const held = publicResult(result, { passed: false, revealed: false, usedUp: false });
  assert.strictEqual(held.c1_version, undefined);
  assert.strictEqual(held.step_up, undefined);
  const shown = publicResult(result, { passed: true, revealed: false, usedUp: false });
  assert.ok(shown.c1_version);
  assert.ok(shown.step_up);
});

test("Rewrite it yourself on the step up is judged against it, and only on a try that passed", async () => {
  const asked = [];
  ai.askModel = async (request) => {
    asked.push(request);
    return { good: " You name the shops. ", fix: "" };
  };
  const written = "The rapid growth of online shopping has forced many small local shops to close down.";
  const feedback = await post("/api/today/rewrite", { taskId: passedTask, text: written, version: "stepup" });
  assert.strictEqual(feedback.status, 200);
  assert.deepStrictEqual(feedback.data, { good: "You name the shops.", fix: "" });
  assert.ok(asked[0].user.includes(STEP_UP_TEXT), "the feedback is about the step up text");
  assert.ok(asked[0].user.includes("many small local shops"), "and its changes");
  assert.ok(!asked[0].user.includes("In a coach's words"), "not the C1 version");

  // Without the version name it is still the C1 version's rewrite, as before.
  const c1 = await post("/api/today/rewrite", { taskId: passedTask, text: written });
  assert.strictEqual(c1.status, 200);
  assert.ok(asked[1].user.includes("In a coach's words"));

  // A try that has no step up (not passed) refuses it.
  const weak = await check(WEAK);
  const refused = await post("/api/today/rewrite", { taskId: weak.taskId, text: "Another text altogether.", version: "stepup" });
  assert.strictEqual(refused.status, 409);
  assert.match(refused.data.error, /next-step version/);
  assert.strictEqual(asked.length, 2);
});

test("words of the step up can be saved to the word bank: only a 'to' of a version written for a pass", async () => {
  const before = counts();
  const phrase = "many small local shops";
  const saved = await post("/api/words/save", { source: "stepup", taskId: passedTask, phrase });
  assert.strictEqual(saved.status, 200);
  assert.strictEqual(saved.data.phrase, phrase);
  assert.strictEqual(saved.data.alreadySaved, false);
  assert.deepStrictEqual(counts().map((n, i) => n - before[i]), [0, 0, 1, 0]);
  assert.strictEqual((await post("/api/words/save", { source: "stepup", taskId: passedTask, phrase })).data.alreadySaved, true);

  // Anything else is refused: words that are not a change of the version, an unknown task, a not-passed task.
  for (const body of [
    { source: "stepup", taskId: passedTask, phrase: "forced many small shops" },
    { source: "stepup", taskId: "never-checked", phrase },
    { source: "stepup", phrase },
  ]) {
    assert.strictEqual((await post("/api/words/save", body)).status, 400);
  }
  const weak = getAttempts(1).find((a) => !a.passed && a.result && Array.isArray(a.result.verdicts));
  assert.strictEqual((await post("/api/words/save", { source: "stepup", taskId: weak.taskId, phrase })).status, 400);

  // The word bank page says where it came from and shows the sentence of the step up as its example.
  const page = (await get("/api/words")).data;
  const entry = page.mine.find((e) => e.phrase === phrase);
  assert.strictEqual(entry.from, "From your step-up version");
  assert.strictEqual(entry.example, STEP_UP_TEXT);
  assert.strictEqual(entry.status, "saved");
});
