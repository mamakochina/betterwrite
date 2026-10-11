// End-to-end test of the Today page routes: real server, real database (in memory), the real
// task check with a FAKE API underneath, so it never calls the AI.
// Flow: load today -> change topic -> check (not yet) -> check again (meets C1) -> next skill.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server, ai } = require("../server");
const { checkTask } = require("../task-check");
const { TASK_MODEL } = require("../config");
const { DAILY_CHECK_LIMIT } = require("../cost-guard");
const { loadCurriculum } = require("../curriculum");

const { curriculum } = loadCurriculum();
const [SKILL1, SKILL2] = curriculum.skills;
const GOOD = "The rapid growth of online shopping has forced many small shops to close.";
const WEAK = "Online shopping is popular and people like it.";

let baseUrl;
let apiCalls = 0;

// The fake API: every item is "met" for GOOD, the first checklist item is "not yet" otherwise.
// Evidence quotes are copied from the writing, so the real validator accepts them.
function fakeCreateMessage(request) {
  apiCalls++;
  const writing = request.messages[0].content.split("<writing>\n")[1].split("\n</writing>")[0];
  const firstWord = writing.split(" ")[0];
  const ids = request.output_config.format.schema.properties.verdicts.items.properties.id.enum;
  const answer = {
    verdicts: ids.map((id, i) => ({
      id,
      verdict: writing === GOOD || i > 0 ? "met" : "not_yet",
      evidence: firstWord,
      reason: "A plain reason.",
    })),
    other_issues: [],
    // A "discuss about" text gets one tagged mistake, so the ledger saving can be tested.
    mistakes: writing.includes("discuss about") ? [{ pattern: "discuss_about", sentence: writing }] : [],
    correct_uses: [],
    summary: "One short summary.",
  };
  return {
    model: TASK_MODEL,
    stop_reason: "end_turn",
    usage: { input_tokens: 100, output_tokens: 200 },
    content: [{ type: "text", text: JSON.stringify(answer) }],
  };
}

test.before(async () => {
  ai.checkTask = (input) => checkTask(input, async (request) => fakeCreateMessage(request));
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => server.close());

async function get(path) {
  const response = await fetch(baseUrl + path);
  return { status: response.status, data: await response.json() };
}

async function post(path, body) {
  const response = await fetch(baseUrl + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

test("the home page is the Today page", async () => {
  const page = await (await fetch(baseUrl + "/")).text();
  assert.ok(page.includes("today.js"));
  const font = await fetch(baseUrl + "/fonts/literata.woff2");
  assert.strictEqual(font.status, 200);
  assert.strictEqual(font.headers.get("content-type"), "font/woff2");
});

test("first day: skill 1 with its first topic, no AI call", async () => {
  const { status, data } = await get("/api/today");
  assert.strictEqual(status, 200);
  assert.strictEqual(data.kind, "learn");
  assert.strictEqual(data.skill.id, SKILL1.id);
  assert.strictEqual(data.topic, SKILL1.topics[0]);
  assert.strictEqual(data.open, null);
  assert.strictEqual(apiCalls, 0);
});

test("Different topic gives the next topic, and own topics are cleaned up and limited", async () => {
  const next = await post("/api/today/topic", { skillId: SKILL1.id, current: SKILL1.topics[0] });
  assert.strictEqual(next.data.topic, SKILL1.topics[1]);
  assert.ok(next.data.taskText.includes(SKILL1.topics[1]));

  const own = await post("/api/today/topic", { skillId: SKILL1.id, own: "  my   city's buses " });
  assert.strictEqual(own.data.topic, "my city's buses");

  const tooLong = await post("/api/today/topic", { skillId: SKILL1.id, own: "x".repeat(81) });
  assert.strictEqual(tooLong.status, 400);
  assert.match(tooLong.data.error, /under 80 characters/);

  const unknown = await post("/api/today/topic", { skillId: "nope" });
  assert.strictEqual(unknown.status, 400);
});

test("empty text is refused without calling the AI", async () => {
  const { status, data } = await post("/api/today/check", { skillId: SKILL1.id, topic: SKILL1.topics[0], text: "   " });
  assert.strictEqual(status, 400);
  assert.strictEqual(data.error, "Write something first.");
  assert.strictEqual(apiCalls, 0);
});

test("a skill that is not today's task cannot be checked", async () => {
  const { status } = await post("/api/today/check", { skillId: SKILL2.id, topic: SKILL2.topics[0], text: GOOD });
  assert.strictEqual(status, 409);
  assert.strictEqual(apiCalls, 0);
});

let taskId;

test("first try: not yet, saved, and the task stays open with its topic after a reload", async () => {
  const { status, data } = await post("/api/today/check", { skillId: SKILL1.id, topic: "my city's buses", text: WEAK });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.passed, false);
  assert.strictEqual(data.tries, 1);
  assert.strictEqual(data.passDays, 0);
  assert.strictEqual(data.result.verdicts[0].verdict, "not_yet");
  assert.ok(data.taskId);
  taskId = data.taskId;

  const reload = await get("/api/today");
  assert.strictEqual(reload.data.topic, "my city's buses");
  assert.strictEqual(reload.data.open.taskId, taskId);
  assert.strictEqual(reload.data.open.text, WEAK);
  assert.strictEqual(reload.data.open.result.verdicts[0].verdict, "not_yet");
});

test("the same text again: the saved result comes back, with no AI call and no try used", async () => {
  const callsBefore = apiCalls;
  const { status, data } = await post("/api/today/check", { taskId, skillId: SKILL1.id, topic: "my city's buses", text: "  " + WEAK + "\n" });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.reused, true);
  assert.deepStrictEqual([data.tries, data.triesLeft, data.passed], [1, 2, false]);
  assert.strictEqual(data.result.verdicts[0].verdict, "not_yet");
  assert.strictEqual(apiCalls, callsBefore);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM task_attempts").get().n, 1);
});

test("the daily limit: no AI call once today's checks are used, for tasks and Free write", async () => {
  const insert = db.prepare("INSERT INTO ai_calls (user_id, purpose, model, input_tokens, output_tokens, cost_usd, success) VALUES (1, 'task_check', 'fake', 1, 1, 0, 1)");
  for (let i = 0; i < DAILY_CHECK_LIMIT; i++) insert.run();
  const callsBefore = apiCalls;
  let essays = 0;
  const savedAnalyze = ai.analyze;
  ai.analyze = async () => { essays++; return { analysis: {}, costUsd: 0 }; };

  const task = await post("/api/today/check", { taskId, skillId: SKILL1.id, topic: "my city's buses", text: GOOD });
  const essay = await post("/api/analyze", { text: GOOD });
  ai.analyze = savedAnalyze;
  db.exec("DELETE FROM ai_calls WHERE model = 'fake'");

  assert.strictEqual(task.status, 429);
  assert.match(task.data.error, /today's 20 checks/);
  assert.strictEqual(essay.status, 429);
  assert.deepStrictEqual([apiCalls, essays], [callsBefore, 0]);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM task_attempts").get().n, 1);
});

test("a retry cannot change the topic", async () => {
  const { status, data } = await post("/api/today/check", { taskId, skillId: SKILL1.id, topic: SKILL1.topics[2], text: GOOD });
  assert.strictEqual(status, 400);
  assert.match(data.error, /cannot change/);
});

test("second try: meets C1 (decided by code), and the next skill opens", async () => {
  const { data } = await post("/api/today/check", { taskId, skillId: SKILL1.id, topic: "my city's buses", text: GOOD });
  assert.strictEqual(data.passed, true);
  assert.strictEqual(data.tries, 2);
  assert.strictEqual(data.passDays, 1);
  assert.strictEqual(data.secure, false);

  const rows = db.prepare("SELECT task_id, passed FROM task_attempts ORDER BY id").all();
  assert.deepStrictEqual(rows.map((r) => [r.task_id, r.passed]), [[taskId, 0], [taskId, 1]]);

  const again = await post("/api/today/check", { taskId, skillId: SKILL1.id, topic: "my city's buses", text: GOOD });
  assert.strictEqual(again.status, 409);

  const next = await get("/api/today");
  assert.strictEqual(next.data.skill.id, SKILL2.id);
  assert.strictEqual(next.data.position, 2);
  assert.strictEqual(next.data.ladder[0].skills[0].passed, true);
});

test("a failed AI call saves nothing", async () => {
  const before = db.prepare("SELECT COUNT(*) AS n FROM task_attempts").get().n;
  const saved = ai.checkTask;
  const broken = { model: TASK_MODEL, stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "text", text: "not json" }] };
  ai.checkTask = (input) => checkTask(input, async () => broken);
  const { status, data } = await post("/api/today/check", { skillId: SKILL2.id, topic: SKILL2.topics[0], text: GOOD });
  ai.checkTask = saved;
  assert.strictEqual(status, 502);
  assert.match(data.error, /not valid JSON/);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM task_attempts").get().n, before);
});

// ---- Hints and the 3-try limit (build step 5) ----

test("hints, then 3 tries: the third not yet closes the task, a 4th try is refused, the skill rests", async () => {
  const hintCalls = [];
  ai.askModel = async (request) => {
    hintCalls.push(request);
    return { hint: "Look at the start of your sentence." };
  };
  const firstItem = SKILL2.checklist[0];
  const body = { skillId: SKILL2.id, topic: SKILL2.topics[0], text: WEAK };

  // Try 1: not yet. The hints are about the first not-yet item (the fake fails the first one).
  const one = await post("/api/today/check", body);
  assert.strictEqual(one.status, 200);
  assert.deepStrictEqual([one.data.tries, one.data.triesLeft, one.data.hintItem], [1, 2, firstItem.id]);
  const id = one.data.taskId;

  const hint = await post("/api/today/hint", { taskId: id, rung: 1 });
  assert.strictEqual(hint.status, 200);
  assert.deepStrictEqual(hint.data, { rung: 1, hint: "Look at the start of your sentence.", lastRung: false, itemId: firstItem.id });
  assert.ok(hintCalls[0].user.includes(firstItem.text), "the hint prompt holds the checklist text written for the AI");
  assert.ok(hintCalls[0].user.includes(WEAK));

  assert.strictEqual((await post("/api/today/hint", { taskId: id, rung: 9 })).status, 400);
  assert.strictEqual((await post("/api/today/hint", { taskId: "nope", rung: 1 })).status, 400);

  // A reload keeps the hint item and the tries left.
  const reload = await get("/api/today");
  assert.deepStrictEqual([reload.data.open.triesLeft, reload.data.open.hintItem, reload.data.maxTries], [2, firstItem.id, 3]);

  // Tries 2 and 3 (new texts, each with a tagged mistake): still not yet. After the third
  // there are no tries and no hints left.
  const two = await post("/api/today/check", { ...body, taskId: id, text: "We discuss about online shopping." });
  const three = await post("/api/today/check", { ...body, taskId: id, text: "We discuss about online shopping a lot." });
  assert.strictEqual(two.data.tries, 2);
  assert.deepStrictEqual([three.data.tries, three.data.triesLeft, three.data.hintItem, three.data.passed], [3, 0, null, false]);

  // Their mistakes went to the ledger as task events, both in the session of this task.
  const events = db.prepare("SELECT pattern, sentence, outcome, session_id, source FROM events ORDER BY id").all();
  assert.deepStrictEqual(events.map((e) => [e.pattern, e.outcome, e.session_id, e.source]), [
    ["discuss_about", "error", id, "task"],
    ["discuss_about", "error", id, "task"],
  ]);
  const ledger = await get("/api/ledger");
  assert.strictEqual(ledger.data[0].errors, 2);
  assert.strictEqual((await post("/api/today/hint", { taskId: id, rung: 2 })).status, 409);

  // A 4th try is refused before the AI is called.
  const callsBefore = apiCalls;
  const four = await post("/api/today/check", { ...body, taskId: id, text: "A fourth text." });
  assert.strictEqual(four.status, 409);
  assert.match(four.data.error, /used your 3 tries/);
  assert.strictEqual(apiCalls, callsBefore);

  // The page moves on: the current skill rests until tomorrow, and the task stays not passed.
  const after = await get("/api/today");
  assert.strictEqual(after.data.kind, "done");
  assert.deepStrictEqual(after.data.resting, { id: SKILL2.id, title: SKILL2.title });
  assert.strictEqual(after.data.ladder[0].skills[1].passed, false);
});

test("GET /api/costs: today's and this month's cost, and today's checks", async () => {
  const { status, data } = await get("/api/costs");
  assert.strictEqual(status, 200);
  const checks = db.prepare("SELECT COUNT(*) AS n FROM ai_calls WHERE purpose = 'task_check'").get().n;
  assert.strictEqual(data.checksToday, checks);
  assert.strictEqual(data.dailyLimit, DAILY_CHECK_LIMIT);
  assert.ok(data.todayUsd > 0);
  assert.ok(data.monthUsd >= data.todayUsd);
});
