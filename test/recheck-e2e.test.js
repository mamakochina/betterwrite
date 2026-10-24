// End-to-end test of POST /api/today/recheck ("I think this is right", 2026-10-24): the newest try of a task is
// checked once more on the very same text and the kinder verdict counts; no try is used. Real server, real
// (in-memory) database, real task check with a FAKE API underneath: the fake remembers how often it saw a text,
// so the SECOND check of the same text can answer differently from the first (the model's own noise).
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server, ai } = require("../server");
const { checkTask, writeTaskC1, checkTaskRecords } = require("../task-check");
const { settleBackground } = require("../today-routes");
const { saveAttempt, getAttempts } = require("../task-store");
const { TASK_MODEL } = require("../config");
const { loadCurriculum } = require("../curriculum");

const { curriculum } = loadCurriculum();
const SKILL1 = curriculum.skills[0]; // stage 1: a slip alone never blocks, so the first item decides the pass here
const TOPIC = SKILL1.topics[0];
let baseUrl;
let fastCalls = 0;
const seen = new Map(); // text -> how many fast checks it had
// How the fake judges a text: "FLIP" = the first item is not yet on the first check and met on the second;
// "STAY" = not yet every time; "WORSE" = met first, not yet second (the second check must never make it worse).
function fakeCreateMessage(request) {
  const writing = request.messages[0].content.split("<writing>\n")[1].split("\n</writing>")[0];
  const schema = request.output_config.format.schema;
  let answer;
  if (schema.properties.verdicts) {
    fastCalls++;
    const n = (seen.get(writing) || 0) + 1;
    seen.set(writing, n);
    const firstMet = writing.includes("FLIP") ? n >= 2 : writing.includes("WORSE") ? n === 1 : !writing.includes("STAY");
    answer = {
      verdicts: schema.properties.verdicts.items.properties.id.enum.map((id, i) => ({
        id,
        verdict: i === 0 && !firstMet ? "not_yet" : "met",
        evidence: writing.split(" ")[0],
        reason: n >= 2 ? "The second look: " + id : "A plain reason: " + id,
        fault: "",
        questions: [],
      })),
      on_topic: { verdict: "met", reason: "You stay on the topic." },
      other_issues: [],
      summary: n >= 2 ? "Second summary." : "First summary.",
    };
  } else if (schema.properties.mistakes) {
    answer = { mistakes: [], correct_uses: [], phrase_uses: [], word_upgrade: [] };
  } else {
    answer = { text: "Better: " + writing, changes: [] };
  }
  return { model: TASK_MODEL, stop_reason: "end_turn", usage: { input_tokens: 100, output_tokens: 200 }, content: [{ type: "text", text: JSON.stringify(answer) }] };
}

test.before(async () => {
  ai.checkTask = (input) => checkTask(input, async (request) => fakeCreateMessage(request));
  ai.writeTaskC1 = (input) => writeTaskC1(input, async (request) => fakeCreateMessage(request));
  ai.checkTaskRecords = (input) => checkTaskRecords(input, async (request) => fakeCreateMessage(request));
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
const checkText = (text, extra = {}) => post("/api/today/check", { skillId: SKILL1.id, topic: TOPIC, text, ...extra });
const rows = (kind, name) => db.prepare("SELECT task_id, details FROM usage_log WHERE kind = ? AND name = ?").all(kind, name).map((r) => ({ taskId: r.task_id, ...JSON.parse(r.details) }));

test("a bad or unknown task is refused before any AI call", async () => {
  assert.strictEqual((await post("/api/today/recheck", {})).status, 400);
  assert.strictEqual((await post("/api/today/recheck", { taskId: "no-such-task" })).status, 400);
  assert.strictEqual(fastCalls, 0);
});

test("the second check agrees: still not yet, no try used, and it can be asked only once per try", async () => {
  const first = await checkText("Online shopping STAY is popular in many towns.");
  assert.strictEqual(first.status, 200);
  assert.strictEqual(first.data.passed, false);
  assert.strictEqual(first.data.tries, 1);
  const before = fastCalls;
  const again = await post("/api/today/recheck", { taskId: first.data.taskId });
  assert.strictEqual(again.status, 200);
  assert.strictEqual(fastCalls, before + 1, "one more full check");
  assert.strictEqual(again.data.passed, false);
  assert.strictEqual(again.data.tries, 1, "no try used");
  assert.strictEqual(again.data.triesLeft, first.data.triesLeft);
  assert.deepStrictEqual(again.data.recheck, { flipped: [], agreed: true });
  assert.deepStrictEqual(again.data.result.recheck.flipped, []);
  assert.strictEqual(again.data.result.summary, "First summary.", "nothing flipped: the first words stay");
  // Once per try.
  const third = await post("/api/today/recheck", { taskId: first.data.taskId });
  assert.strictEqual(third.status, 409);
  assert.match(third.data.error, /already checked twice/);
  assert.strictEqual(fastCalls, before + 1);
  // The problem log: one recheck action, no flip rows; the second check is a check in the cost log.
  assert.deepStrictEqual(rows("action", "recheck").map((d) => [d.taskId, d.agreed, d.passed]), [[first.data.taskId, true, false]]);
  assert.strictEqual(rows("quality", "verdict_flip").length, 0);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM ai_calls WHERE purpose = 'task_recheck'").get().n, 1);
  // A new try on a changed text may ask again.
  const second = await checkText("Online shopping STAY is popular in many towns and cities.", { taskId: first.data.taskId });
  assert.strictEqual(second.data.tries, 2);
  assert.strictEqual((await post("/api/today/recheck", { taskId: first.data.taskId })).status, 200);
});

test("the second check is kinder: the point is met, the pass is code's, the try is saved as passed and the C1 version is written ahead", async () => {
  db.exec("DELETE FROM usage_log");
  const first = await checkText("Online shopping FLIP has forced many small shops to close.");
  assert.strictEqual(first.data.passed, false);
  const again = await post("/api/today/recheck", { taskId: first.data.taskId });
  await settleBackground();
  assert.strictEqual(again.status, 200);
  assert.strictEqual(again.data.passed, true);
  assert.strictEqual(again.data.tries, 1);
  assert.deepStrictEqual(again.data.recheck, { flipped: [SKILL1.checklist[0].id], agreed: false });
  assert.strictEqual(again.data.result.verdicts[0].verdict, "met");
  assert.strictEqual(again.data.result.verdicts[0].reason, "The second look: " + SKILL1.checklist[0].id, "the second check's words for the flipped point");
  assert.strictEqual(again.data.result.summary, "Second summary.");
  const saved = getAttempts(1).filter((a) => a.taskId === first.data.taskId);
  assert.strictEqual(saved.length, 1, "no new try");
  assert.strictEqual(saved[0].passed, true);
  assert.ok(saved[0].result.c1_version, "a pass: the C1 version is written ahead (the page asks for it, as after any pass)");
  assert.deepStrictEqual(saved[0].result.recheck.flipped, [SKILL1.checklist[0].id]);
  assert.deepStrictEqual(rows("quality", "verdict_flip").map((d) => [d.itemId, d.from, d.to, d.where]), [[SKILL1.checklist[0].id, "not_yet", "met", "recheck"]]);
  assert.deepStrictEqual(rows("action", "recheck").map((d) => d.passed), [true]);
  // The task is passed now: no third look, and the ladder moved on (today's skill is the next one).
  assert.strictEqual((await post("/api/today/recheck", { taskId: first.data.taskId })).status, 409);
  const today = await (await fetch(baseUrl + "/api/today")).json();
  assert.strictEqual(today.skill.id, curriculum.skills[1].id);
});

test("kinder, never stricter: a point the first check met stays met when the second check says not yet", async () => {
  // Today's skill is skill 2 now; the fake judges every skill the same way.
  const skill = curriculum.skills[1];
  const first = await post("/api/today/check", { skillId: skill.id, topic: skill.topics[0], text: "Online shopping WORSE grows. It changes towns." });
  assert.strictEqual(first.status, 200);
  const passedFirst = first.data.passed;
  // Not passed? Then this text got a not-yet elsewhere; the point is still that item 0 stays met.
  if (passedFirst) {
    assert.strictEqual((await post("/api/today/recheck", { taskId: first.data.taskId })).status, 409, "a passed task has nothing to look at again");
    return;
  }
  const again = await post("/api/today/recheck", { taskId: first.data.taskId });
  assert.strictEqual(again.status, 200);
  assert.strictEqual(again.data.result.verdicts[0].verdict, "met");
});

test("the coach's own full check of the same text follows the kinder verdicts, so the chat and the check never disagree", async () => {
  // A saved try of a coach-mode skill, with the coach's full check of this very text saved in its store.
  const skill = curriculum.skills.find((s) => s.id === "c1-example-comment");
  const text = "Technology FLIP helps older people. My grandfather calls his son every week now. This shows that a call can end years of silence.";
  const verdicts = [...skill.checklist.map((i) => i.id), "accuracy"].map((id, i) => ({ id, verdict: i === 0 ? "not_yet" : "met", evidence: "Technology", reason: "r", fault: "", questions: [] }));
  const result = { verdicts, on_topic: { verdict: "met", reason: "On topic." }, other_issues: [], small_things: [], summary: "s" };
  result.coach = { calls: 1, text, points: {}, extra: [], checked: { text, notes: [], result: JSON.parse(JSON.stringify(result)), passed: false } };
  seen.set(text, 1); // the fake has "seen" it once: the next check of it is the kinder second look
  saveAttempt(1, { taskId: "coach-task", skillId: skill.id, topic: skill.topics[0], text, passed: false, result });
  const again = await post("/api/today/recheck", { taskId: "coach-task" });
  assert.strictEqual(again.status, 200);
  assert.strictEqual(again.data.passed, true);
  const saved = getAttempts(1).find((a) => a.taskId === "coach-task");
  assert.strictEqual(saved.result.coach.checked.result.verdicts[0].verdict, "met");
  assert.strictEqual(saved.result.coach.checked.passed, true);
});
