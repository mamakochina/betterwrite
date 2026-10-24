// End-to-end test of POST /api/today/upgrade: the word upgrade of a try comes from the records call, which runs in
// the background after the check answer was sent, so the route waits for it (like /api/today/c1 waits for the C1
// version). Real server, real (in-memory) database, FAKE AI: the fast check never has a word upgrade, the records do.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server, ai, allLevels } = require("../server");
const { checkTask, writeTaskC1, checkTaskRecords } = require("../task-check");
const { AnalysisError } = require("../analyze");
const { settleBackground } = require("../today-routes");
const { TASK_MODEL } = require("../config");

const [SKILL1] = allLevels.C1.curriculum.skills;
const NUMEROUS = allLevels.C1.upgradeWords.items.find((i) => i.c1 === "numerous");
assert.ok(NUMEROUS, "the test needs the C1 list word 'numerous'");
// The real Learn list gives "numerous" its partners. These tests check the upgrade itself, so they start
// without them (the partners test below sets its own and takes them away again); the list is put back at the end.
const REAL_PARTNERS = NUMEROUS.partners;
delete NUMEROUS.partners;
require("node:test").after(() => {
  if (REAL_PARTNERS) NUMEROUS.partners = REAL_PARTNERS;
});
const PLAIN = { from: "many", to: "numerous", meaning: "a large number of" };

let baseUrl;
let fastCalls = 0;
let recordsCalls = 0;
let recordsGate = null; // a promise the records call waits for, when set
let recordsFail = false; // the records call fails, when set

// The fake API, by the schema it is asked for: the fast check (everything met; the first point is not yet for a
// text that says NOTYET), the records (a word upgrade when the text has "many"), or the version of the writing.
function fakeCreateMessage(request) {
  const writing = request.messages[0].content.split("<writing>\n")[1].split("\n</writing>")[0];
  const schema = request.output_config.format.schema;
  let answer;
  if (schema.properties.verdicts) {
    fastCalls++;
    answer = {
      verdicts: schema.properties.verdicts.items.properties.id.enum.map((id, i) => ({
        id,
        verdict: writing.includes("NOTYET") && i === 0 ? "not_yet" : "met",
        evidence: writing.split(" ")[0],
        reason: "A plain reason.",
        fault: "",
        questions: [],
      })),
      on_topic: { verdict: "met", reason: "You stay on the topic." },
      other_issues: [],
      summary: "One short summary.",
    };
  } else if (schema.properties.mistakes) {
    recordsCalls++;
    // A text with "a results" gets two tagged mistakes, one with the right words and one without.
    const mistakes = writing.includes("a results")
      ? [
          { pattern: "missing_article", sentence: writing, words: "a results", fix: "a result" },
          { pattern: "spelling", sentence: writing, words: "ilnesses", fix: "" },
          { pattern: "other", sentence: writing, words: "in USA", fix: "in USA" },
        ]
      : [];
    answer = { mistakes, correct_uses: [], phrase_uses: [], word_upgrade: writing.includes("many") ? [PLAIN] : [] };
  } else {
    answer = { text: "In better words: " + writing, changes: [] };
  }
  return { model: TASK_MODEL, stop_reason: "end_turn", usage: { input_tokens: 100, output_tokens: 200 }, content: [{ type: "text", text: JSON.stringify(answer) }] };
}

test.before(async () => {
  ai.checkTask = (input) => checkTask(input, async (request) => fakeCreateMessage(request));
  ai.writeTaskC1 = (input) => writeTaskC1(input, async (request) => fakeCreateMessage(request));
  ai.checkTaskRecords = async (input) => {
    if (recordsGate) await recordsGate;
    return checkTaskRecords(input, async (request) => {
      if (recordsFail) throw new AnalysisError("The records call failed.", 502);
      return fakeCreateMessage(request);
    });
  };
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => {
  server.closeAllConnections();
  server.close();
});

async function post(path, body) {
  const response = await fetch(baseUrl + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const TOPIC = SKILL1.topics[0];
// A new task is only possible for today's skill, and a pass makes the next skill today's: the test that passes is last.
const checkText = (text, extra = {}) => post("/api/today/check", { skillId: SKILL1.id, topic: TOPIC, text, ...extra });

test("the answer of a fresh check has no word upgrade; the route gives it once the records are saved", async () => {
  const check = await checkText("NOTYET: small shops close in many towns every year.");
  assert.strictEqual(check.status, 200);
  assert.ok(!("word_upgrade" in check.data.result));
  const before = [fastCalls, recordsCalls];

  const answer = await post("/api/today/upgrade", { taskId: check.data.taskId });
  assert.strictEqual(answer.status, 200);
  assert.deepStrictEqual(answer.data, { taskId: check.data.taskId, word_upgrade: PLAIN, slips: [] });
  assert.deepStrictEqual([fastCalls, recordsCalls], before, "the route makes no AI call");
  await settleBackground();

  // Asked again (or after a reload), it is the saved upgrade, still with no new call.
  assert.deepStrictEqual((await post("/api/today/upgrade", { taskId: check.data.taskId })).data.word_upgrade, PLAIN);
  assert.deepStrictEqual([fastCalls, recordsCalls], before);
});

test("the right words for the slips come with the same answer: only pairs that change something, once each", async () => {
  const check = await checkText("NOTYET: online shopping grows fast. As a results, shops in USA close and ilnesses rise.");
  assert.strictEqual(check.status, 200);
  const answer = await post("/api/today/upgrade", { taskId: check.data.taskId });
  assert.deepStrictEqual(answer.data.slips, [{ words: "a results", fix: "a result" }], "no fix, or the same words, is not a pair");
  // After a reload the saved result carries the records, so the page can read them without the route.
  const today = await (await fetch(baseUrl + "/api/today")).json();
  assert.strictEqual(today.open.taskId, check.data.taskId);
  assert.deepStrictEqual(today.open.result.mistakes.map((m) => m.words), ["a results", "ilnesses", "in USA"]);
});

test("the route waits for the records of the try, and answers when they are saved", async () => {
  let release;
  recordsGate = new Promise((resolve) => (release = resolve));
  const check = await checkText("NOTYET: many people read on screens now.");
  assert.strictEqual(check.status, 200);

  let answered = false;
  const asking = post("/api/today/upgrade", { taskId: check.data.taskId }).then((reply) => {
    answered = true;
    return reply;
  });
  await wait(150);
  assert.strictEqual(answered, false, "the records are not saved yet, so the route is still waiting");
  assert.ok(!JSON.parse(db.prepare("SELECT result FROM task_attempts WHERE task_id = ?").get(check.data.taskId).result).word_upgrade);

  release();
  recordsGate = null;
  const reply = await asking;
  assert.deepStrictEqual(reply.data, { taskId: check.data.taskId, word_upgrade: PLAIN, slips: [] });
  await settleBackground();
});

test("no upgrade, an unknown task and a failed records call all answer null, never an error", async () => {
  // The records have no upgrade for this text.
  const none = await checkText("NOTYET: small shops close in some towns every year.");
  assert.deepStrictEqual((await post("/api/today/upgrade", { taskId: none.data.taskId })).data, { taskId: none.data.taskId, word_upgrade: null, slips: [] });

  // A task the server does not know.
  const unknown = await post("/api/today/upgrade", { taskId: "no-such-task" });
  assert.strictEqual(unknown.status, 200);
  assert.deepStrictEqual(unknown.data, { taskId: "no-such-task", word_upgrade: null, slips: [] });

  // The records call fails (logged, never shown): the check still worked, and the route says null.
  recordsFail = true;
  const failed = await checkText("NOTYET: many small shops close every year.", { taskId: none.data.taskId });
  assert.strictEqual(failed.status, 200);
  const reply = await post("/api/today/upgrade", { taskId: none.data.taskId });
  assert.strictEqual(reply.status, 200);
  assert.deepStrictEqual(reply.data, { taskId: none.data.taskId, word_upgrade: null, slips: [] });
  await settleBackground();
  recordsFail = false;
});

test("a request without a task id is a bad request", async () => {
  for (const body of [{}, { taskId: 5 }, { taskId: null }]) {
    const reply = await post("/api/today/upgrade", body);
    assert.strictEqual(reply.status, 400, JSON.stringify(body));
  }
});

test("the newest try of the task decides: an older upgrade is not sent for a newer try", async () => {
  const first = await checkText("NOTYET: many shops close in small towns.");
  assert.deepStrictEqual((await post("/api/today/upgrade", { taskId: first.data.taskId })).data.word_upgrade, PLAIN);
  await settleBackground();
  const second = await checkText("NOTYET: shops close in small towns because people buy online.", { taskId: first.data.taskId });
  assert.strictEqual(second.data.taskId, first.data.taskId);
  assert.deepStrictEqual((await post("/api/today/upgrade", { taskId: first.data.taskId })).data.word_upgrade, null);
  await settleBackground();
});

test("the upgrade comes with the partners of its word, when the Learn list has them", async () => {
  NUMEROUS.partners = ["on numerous occasions", "numerous studies"];
  try {
    const check = await checkText("NOTYET: many people shop online because it is quick.");
    assert.deepStrictEqual((await post("/api/today/upgrade", { taskId: check.data.taskId })).data.word_upgrade, { ...PLAIN, partners: ["on numerous occasions", "numerous studies"] });
    await settleBackground();
    // The saved try has no partners: the list can grow later.
    const saved = JSON.parse(db.prepare("SELECT result FROM task_attempts WHERE task_id = ?").get(check.data.taskId).result);
    assert.deepStrictEqual(saved.word_upgrade, [PLAIN]);
  } finally {
    delete NUMEROUS.partners;
  }
});

// Last: a pass makes the next skill today's skill, so no new task for skill 1 can follow it.
test("after a pass, the word upgrade is there too", async () => {
  const check = await checkText("Small shops close in many towns every year.");
  assert.strictEqual(check.status, 200);
  assert.strictEqual(check.data.passed, true);
  assert.deepStrictEqual((await post("/api/today/upgrade", { taskId: check.data.taskId })).data.word_upgrade, PLAIN);
  await settleBackground();
});
