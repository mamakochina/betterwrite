// End-to-end test of POST /api/today/coach ("Fix it together", coach.js): real server, real database
// (in memory), the real small-model function with a FAKE client underneath, so it never calls the AI.
// A not-yet try of the grandfather text (c1-example-comment, a pilot skill) is saved straight into
// the database, like a check would.
process.env.BETTERWRITE_DB = ":memory:";
process.env.ANTHROPIC_API_KEY = "test-key-for-a-fake-client";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server } = require("../server");
const { getClient } = require("../analyze");
const { saveAttempt, saveReveal, getAttempts } = require("../task-store");
const { getBank } = require("../word-bank-store");
const { todayWords } = require("../word-bank");
const { loadCurriculum } = require("../curriculum");
const { HINT_MODEL } = require("../config");

const { curriculum } = loadCurriculum();
const SKILL_ID = "c1-example-comment";
const TOPIC = "technology helping older people";
const WRITING =
  "Technology has improved the quality of life for older people. For instance, my grandfather now can call his son in USA using a mobile phone, whereas before he used to go years without ever contacting his son. This suggests that technology has not only improved his life but also gave him reminiscence.";

function notYetResult() {
  return {
    verdicts: [
      { id: "point", verdict: "met", evidence: "Technology has improved the quality of life for older people.", reason: "A clear point.", fault: "", questions: [] },
      { id: "specific-example", verdict: "met", evidence: "call his son in USA", reason: "A reader can picture it.", fault: "", questions: [] },
      { id: "comment", verdict: "not_yet", evidence: "gave him reminiscence", reason: "'reminiscence' means thinking about old times.", fault: "restates_point", questions: ["In plain words, what changed for your grandfather?"] },
      { id: "accuracy", verdict: "not_yet", evidence: "in USA", reason: "'in USA': this country name takes 'the'.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    summary: "Not yet.",
  };
}

// The fake client: every small-model call answers from `next` (set by each test) and is logged in
// ai_calls by the real askSmallModel().
let next = {};
let baseUrl;

test.before(async () => {
  const client = getClient();
  client.messages.create = async (request) => {
    const purpose = Object.keys(next).find((p) => request.system.includes(next[p].marker)) || Object.keys(next)[0];
    return { model: HINT_MODEL, usage: { input_tokens: 50, output_tokens: 20 }, content: [{ type: "text", text: JSON.stringify(next[purpose].answer) }] };
  };
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => server.close());

async function call(method, path, body) {
  const response = await fetch(baseUrl + path, method === "GET" ? {} : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}

function newTask(taskId, { skillId = SKILL_ID, passed = false } = {}) {
  saveAttempt(1, { taskId, skillId, topic: TOPIC, text: WRITING, passed, result: notYetResult() });
}

test("GET /api/today: a pilot task left open comes back with coachMode and its dialogue", async () => {
  newTask("open-1");
  const { status, data } = await call("GET", "/api/today");
  assert.strictEqual(status, 200);
  assert.strictEqual(data.coachMode, true);
  assert.strictEqual(data.open.taskId, "open-1");
  assert.strictEqual(data.open.coach.current, 0);
  assert.strictEqual(data.open.coach.points[0].key, "c-comment");
  assert.match(data.open.coach.lead, /^Your point and your example are good\. Two things to fix/);
});

test("open a point, I don't know, then an answer: the small model fills the slots, the dialogue is saved in the try, the calls are logged", async () => {
  db.exec("DELETE FROM usage_log");
  next = { parts: { marker: "against ONE point a check found not met yet", answer: { parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What changed for him after the calls?", frame: "feeling", replace: "gave him reminiscence", lead: "gave him" } }, answer: { marker: "You asked a learner ONE question", answer: { answered: "yes", says: "", question: "" } } };
  const opened = await call("POST", "/api/today/coach", { taskId: "open-1", key: "c-comment", action: "start" });
  assert.strictEqual(opened.status, 200);
  const first = opened.data.coach.points[0].turns;
  assert.strictEqual(first.length, 1, "one coach bubble, no question in the first turn");
  assert.strictEqual(first[0].text, "Your sentence does not yet say what changed or the why. Start with what changed.");
  assert.strictEqual(first[0].ending.added, " a sense of ___");
  assert.strictEqual(opened.data.coach.points[0].state.examples.items.length, 2);
  await call("POST", "/api/today/coach", { taskId: "open-1", key: "c-comment", action: "dont_know" });
  const { status, data } = await call("POST", "/api/today/coach", { taskId: "open-1", key: "c-comment", action: "answer", answer: "He feels close to his son again." });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.answered, "yes");
  assert.strictEqual(data.coach.points[0].state.stage, "frame");
  assert.strictEqual(data.coach.points[0].state.frameKind, "feeling");
  assert.strictEqual(data.coach.points[0].turns.at(-1).text, "Yes: that is what changed. Put it in the gap.");
  // Saved: the newest try's result now holds the dialogue, and a reload shows the same point.
  const saved = getAttempts(1).find((a) => a.taskId === "open-1").result.coach;
  assert.strictEqual(saved.points["c-comment"].stage, "frame");
  const again = await call("GET", "/api/today");
  assert.strictEqual(again.data.open.coach.points[0].state.stage, "frame");
  // ai_calls has the coach purpose; usage_log has the step.
  const purposes = db.prepare("SELECT purpose FROM ai_calls ORDER BY id").all().map((r) => r.purpose);
  assert.ok(purposes.includes("coach_answer"), purposes.join(","));
  assert.ok(purposes.includes("coach_parts"), purposes.join(","));
  const row = db.prepare("SELECT * FROM usage_log WHERE kind = 'action' AND name = 'coach' ORDER BY id DESC").get();
  assert.strictEqual(row.task_id, "open-1");
  assert.match(row.details, /"step":"answer"/);
  assert.match(row.details, /"outcome":"yes"/);
});

test("\"I don't know\" logs the rung with where: coach", async () => {
  newTask("open-2");
  db.exec("DELETE FROM usage_log");
  next = { parts: { marker: "against ONE point a check found not met yet", answer: { parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What changed for him after the calls?", frame: "feeling", replace: "gave him reminiscence", lead: "gave him" } }, hint: { marker: "ONE hint", answer: { hint: "What were the years without calls like for him?" } } };
  await call("POST", "/api/today/coach", { taskId: "open-2", key: "c-comment", action: "dont_know" }); // opens, then rung 1 (the question)
  const { status, data } = await call("POST", "/api/today/coach", { taskId: "open-2", key: "c-comment", action: "dont_know" });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.coach.points[0].state.rung, 2);
  assert.strictEqual(data.coach.points[0].state.question, "What were the years without calls like for him?");
  const hint = db.prepare("SELECT * FROM usage_log WHERE name = 'hint' ORDER BY id DESC").get();
  assert.match(hint.details, /"where":"coach"/);
  assert.match(hint.details, /"rung":2/);
  const purposes = db.prepare("SELECT purpose FROM ai_calls").all().map((r) => r.purpose);
  assert.ok(purposes.includes("coach_ask_yourself"));
});

test("check this sentence never decides a pass: the try stays not passed, only the points move", async () => {
  newTask("open-3");
  next = { judge: { marker: "You judge ONE rewritten sentence", answer: { outcome: "yes", leftover: "", feedback: "'a sense of closeness' names the change." } } };
  const fixed = WRITING.replace("gave him reminiscence", "given him a sense of closeness to his son");
  const { status, data } = await call("POST", "/api/today/coach", { taskId: "open-3", key: "c-comment", action: "check_sentence", text: fixed });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.outcome, "correct");
  assert.strictEqual(data.coach.current, 1);
  assert.strictEqual(data.coach.text, fixed);
  // No answer was confirmed on this point, so no frame: nothing goes into the word bank.
  assert.strictEqual(data.savedFrame, undefined);
  const tries = getAttempts(1).filter((a) => a.taskId === "open-3");
  assert.strictEqual(tries.length, 1);
  assert.strictEqual(tries[0].passed, false);
});

test("a frame used right (the card's frame) is saved to the word bank (source coach) and offered under Try to use", async () => {
  newTask("open-4");
  next = { parts: { marker: "against ONE point a check found not met yet", answer: { parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What changed for him after the calls?", frame: "feeling", replace: "gave him reminiscence", lead: "gave him" } } };
  await call("POST", "/api/today/coach", { taskId: "open-4", key: "c-comment", action: "start" });
  next = { judge: { marker: "You judge ONE rewritten sentence", answer: { outcome: "yes", leftover: "", feedback: "That works." } } };
  const fixed = WRITING.replace("gave him reminiscence", "given him a sense of closeness to his son");
  const { data } = await call("POST", "/api/today/coach", { taskId: "open-4", key: "c-comment", action: "check_sentence", text: fixed });
  assert.strictEqual(data.savedFrame, "a sense of ...");
  assert.ok(!("frame" in data));
  const entry = getBank(1).find((e) => e.phrase === "a sense of ...");
  assert.strictEqual(entry.source, "coach");
  assert.ok(todayWords(getBank(1), { groups: [] }, curriculum.skills[0].id).tryToUse.some((t) => t.phrase === "a sense of ..."));
});

test("a passed, closed or unknown task, or a skill without coach mode, is refused", async () => {
  newTask("passed-1", { passed: true });
  assert.strictEqual((await call("POST", "/api/today/coach", { taskId: "passed-1", key: "c-comment", action: "dont_know" })).status, 409);
  newTask("revealed-1");
  saveReveal(1, "revealed-1");
  assert.strictEqual((await call("POST", "/api/today/coach", { taskId: "revealed-1", key: "c-comment", action: "dont_know" })).status, 409);
  assert.strictEqual((await call("POST", "/api/today/coach", { taskId: "nope", key: "c-comment", action: "dont_know" })).status, 400);
  newTask("skill1-1", { skillId: curriculum.skills[0].id });
  const off = await call("POST", "/api/today/coach", { taskId: "skill1-1", key: "c-comment", action: "dont_know" });
  assert.strictEqual(off.status, 409);
  assert.match(off.data.error, /not on for this skill/);
});

test("the live loop: a try saved with the old coach shape (no turns) opens on the first start, logs the reset once, and a second start costs nothing", async () => {
  const result = notYetResult();
  result.coach = {
    calls: 8,
    keepNoteShown: false,
    points: { "c-comment": { stage: "frame", rung: 2, misses: 0, pool: [], asked: ["What changed for him?"], question: "", say: "You say 'connected him with his son'...", parts: [{ name: "What changed", ok: true, has: "connected him" }], directions: null, direction: "", answer: "he feels loved", confirm: "", frameKind: "feeling", feedback: "Almost.", explained: [] } },
  };
  saveAttempt(1, { taskId: "old-shape-1", skillId: SKILL_ID, topic: TOPIC, text: WRITING, passed: false, result });
  db.exec("DELETE FROM usage_log");
  db.exec("DELETE FROM ai_calls");
  next = { parts: { marker: "against ONE point a check found not met yet", answer: { parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What changed for him after the calls?", frame: "feeling", replace: "gave him reminiscence", lead: "gave him" } } };
  const first = await call("POST", "/api/today/coach", { taskId: "old-shape-1", key: "c-comment", action: "start" });
  assert.strictEqual(first.status, 200);
  assert.strictEqual(first.data.coach.points[0].turns.length, 1);
  const saved = () => getAttempts(1).find((a) => a.taskId === "old-shape-1").result.coach;
  assert.strictEqual(saved().calls, 9);
  assert.ok(Array.isArray(saved().points["c-comment"].turns));
  const aiCalls = db.prepare("SELECT COUNT(*) AS n FROM ai_calls").get().n;
  const second = await call("POST", "/api/today/coach", { taskId: "old-shape-1", key: "c-comment", action: "start" });
  assert.strictEqual(second.status, 200);
  assert.strictEqual(second.data.started, false);
  assert.strictEqual(saved().calls, 9);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM ai_calls").get().n, aiCalls, "no AI call on a start that has nothing to do");
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM usage_log WHERE name = 'coach_state_reset'").get().n, 1);
});
