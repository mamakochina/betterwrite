// End-to-end test of the placement and C1 level check routes: real server, real database (in
// memory), the real checks with a FAKE API underneath, so it never calls the AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server, ai } = require("../server");
const { checkPlacement, checkLevel } = require("../level-ai");
const { placementSkills } = require("../placement");
const { loadCurriculum } = require("../curriculum");
const { MODEL } = require("../config");
const { DAILY_CHECK_LIMIT, DAILY_LIMIT_ON } = require("../cost-guard");

const { curriculum } = loadCurriculum();
const SKILLS = curriculum.skills;
const TOPIC = curriculum.placement.topics[1];
const PARAGRAPH = "Families now spend less time together. Informations is everywhere.";
const ESSAY = "Zoos divide opinion. The case against them is strong, but not decisive.";

let baseUrl;
let apiCalls = 0;

// The fake API. Placement: the first two skills are shown (quotes copied from the writing), one
// tagged mistake. Level check: "high B2" with one quote from the essay.
function fakeCreateMessage(request) {
  apiCalls++;
  const writing = request.messages[0].content.split("<writing>\n")[1].split("\n</writing>")[0];
  const isPlacement = request.output_config.format.schema.properties.skills !== undefined;
  const answer = isPlacement
    ? {
        skills: placementSkills(curriculum).map((s, i) => ({
          id: s.id,
          shown: i < 2 ? "yes" : "no",
          evidence: i < 2 ? writing.split(".")[0] : "",
          reason: "A plain reason.",
        })),
        band: "solid B2",
        band_reason: "Clear, with slips.",
        mistakes: writing.includes("Informations") ? [{ pattern: "uncountable_noun", sentence: "Informations is everywhere." }] : [],
        summary: "A good start.",
      }
    : {
        band: "high B2",
        band_reason: "Organised but plain.",
        evidence: [{ quote: writing.split(".")[0], point: "A clear opening.", kind: "strength" }],
        missing: ["Develop each point with an example."],
        summary: "Close to C1.",
      };
  return {
    model: MODEL,
    stop_reason: "end_turn",
    usage: { input_tokens: 1000, output_tokens: 400 },
    content: [{ type: "text", text: JSON.stringify(answer) }],
  };
}

test.before(async () => {
  ai.checkPlacement = (input) => checkPlacement(input, async (request) => fakeCreateMessage(request));
  ai.checkLevel = (input) => checkLevel(input, async (request) => fakeCreateMessage(request));
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => server.close());

async function call(method, path, body) {
  const response = await fetch(baseUrl + path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}

// ---- Placement ----

test("placement starts open with its 3 topics, and skipping closes it", async () => {
  const open = await call("GET", "/api/placement");
  assert.strictEqual(open.data.status, "open");
  assert.deepStrictEqual(open.data.topics, curriculum.placement.topics);

  const skipped = await call("POST", "/api/placement/skip", {});
  assert.strictEqual(skipped.status, 200);
  assert.strictEqual(skipped.data.status, "skipped");
  assert.strictEqual((await call("POST", "/api/placement/check", { topic: TOPIC, text: PARAGRAPH })).status, 409);
  assert.strictEqual((await call("POST", "/api/placement/skip", {})).status, 409);
  assert.strictEqual(apiCalls, 0);

  // Skipped = I start at skill 1.
  assert.strictEqual((await call("GET", "/api/today")).data.skill.id, SKILLS[0].id);
  db.exec("DELETE FROM placement"); // back to a first launch for the next tests
});

test("a topic that is not one of the three is refused without an AI call", async () => {
  const { status } = await call("POST", "/api/placement/check", { topic: "My own topic", text: PARAGRAPH });
  assert.strictEqual(status, 400);
  assert.strictEqual(apiCalls, 0);
});

test("the placement check saves one pass per shown skill, and I start at the first skill not shown", async () => {
  const { status, data } = await call("POST", "/api/placement/check", { topic: TOPIC, text: PARAGRAPH });
  assert.strictEqual(status, 200);
  assert.strictEqual(apiCalls, 1);
  assert.strictEqual(data.status, "done");
  assert.strictEqual(data.band, "solid B2");
  assert.deepStrictEqual(data.shown.map((s) => s.id), [SKILLS[0].id, SKILLS[1].id]);
  assert.deepStrictEqual(data.start, { id: SKILLS[2].id, title: SKILLS[2].title });
  assert.match(data.wordNote.note, /aim for 150-220/);

  const rows = db.prepare("SELECT skill_id, passed FROM task_attempts WHERE task_id LIKE 'placement-%' ORDER BY id").all();
  assert.deepStrictEqual(rows.map((r) => [r.skill_id, r.passed]), [[SKILLS[0].id, 1], [SKILLS[1].id, 1]]);

  // Today: the first skill not shown, as a new task. The shown skills are passed, not secure.
  const today = (await call("GET", "/api/today")).data;
  assert.strictEqual(today.kind, "learn");
  assert.strictEqual(today.skill.id, SKILLS[2].id);
  assert.strictEqual(today.open, null);
  const first = today.ladder[0].skills[0];
  assert.deepStrictEqual([first.passed, first.secure], [true, false]);
});

test("the placement mistakes are saved in the ledger as free writing", () => {
  const events = db.prepare("SELECT pattern, outcome, source FROM events").all();
  assert.deepStrictEqual(events.map((e) => [e.pattern, e.outcome, e.source]), [["uncountable_noun", "error", "free_writing"]]);
});

test("placement is taken once: a second check or a skip is refused, and the page shows the result", async () => {
  assert.strictEqual((await call("POST", "/api/placement/check", { topic: TOPIC, text: PARAGRAPH + " Again." })).status, 409);
  assert.strictEqual((await call("POST", "/api/placement/skip", {})).status, 409);
  assert.strictEqual(apiCalls, 1);
  const page = (await call("GET", "/api/placement")).data;
  assert.strictEqual(page.status, "done");
  assert.strictEqual(page.topic, TOPIC);
});

// ---- C1 level check ----

test("the level check page offers the first question; the ladder is not done", async () => {
  const { data } = await call("GET", "/api/level-check");
  assert.strictEqual(data.question, curriculum.levelCheck.questions[0]);
  assert.ok(data.task.includes(data.question));
  assert.deepStrictEqual(data.words, [220, 300]);
  assert.strictEqual(data.ladderDone, false);
  assert.strictEqual(data.last, null);
});

test("an unknown question is refused without an AI call", async () => {
  const before = apiCalls;
  assert.strictEqual((await call("POST", "/api/level-check", { question: "Why?", text: ESSAY })).status, 400);
  assert.strictEqual(apiCalls, before);
});

test("a level check gives a band with evidence; it is saved and the next check gets a new question", async () => {
  const question = curriculum.levelCheck.questions[0];
  const { status, data } = await call("POST", "/api/level-check", { question, text: ESSAY });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.result.band, "high B2");
  assert.strictEqual(data.result.evidence[0].quote, "Zoos divide opinion");
  assert.match(data.wordNote.note, /aim for 220-300/);

  const page = (await call("GET", "/api/level-check")).data;
  assert.strictEqual(page.question, curriculum.levelCheck.questions[1]);
  assert.strictEqual(page.last.band, "high B2");
});

test("the same essay again shows the saved result: no AI call, nothing new saved", async () => {
  const before = apiCalls;
  const { data } = await call("POST", "/api/level-check", { question: curriculum.levelCheck.questions[1], text: ESSAY + "\n" });
  assert.strictEqual(data.reused, true);
  assert.strictEqual(data.result.band, "high B2");
  assert.strictEqual(apiCalls, before);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM level_checks").get().n, 1);
});

test("the progress page shows the placement band, then the level check band", async () => {
  const { data } = await call("GET", "/api/progress");
  assert.deepStrictEqual(data.levels.map((l) => [l.band, l.kind]), [["solid B2", "placement"], ["high B2", "level_check"]]);
});

test("the daily check limit stops a level check before the AI is called", { skip: !DAILY_LIMIT_ON && "the daily limit is off" }, async () => {
  const insert = db.prepare("INSERT INTO ai_calls (user_id, purpose, model, input_tokens, output_tokens, cost_usd, success) VALUES (1, 'task_check', 'm', 1, 1, 0, 1)");
  for (let i = 0; i < DAILY_CHECK_LIMIT; i++) insert.run();
  const before = apiCalls;
  const { status } = await call("POST", "/api/level-check", { question: curriculum.levelCheck.questions[1], text: ESSAY + " More." });
  assert.strictEqual(status, 429);
  assert.strictEqual(apiCalls, before);
});

// ---- The problem log: a check row for the placement check and the level check ----

test("the placement check and the level check each wrote a check row, and the reused essay an action row", () => {
  const { listUsage } = require("../usage-log");
  const rows = listUsage(1, "2000-01-01T00:00:00.000Z");
  const checks = rows.filter((r) => r.kind === "check");
  assert.deepStrictEqual(checks.map((r) => r.name), ["placement", "level_check"]);
  const [placement, level] = checks.map((r) => r.details);
  assert.deepStrictEqual([placement.band, placement.skillsFound, placement.mistakes, placement.words], ["solid B2", 2, 1, PARAGRAPH.split(" ").length]);
  assert.ok(Number.isInteger(placement.ms));
  assert.deepStrictEqual([level.band, level.words], ["high B2", ESSAY.split(" ").length]);
  assert.ok(!JSON.stringify(checks).includes(ESSAY), "the log keeps no essay text");
  // (The Today page's to-do logs its own action rows, "todo_...": not part of this flow.)
  assert.deepStrictEqual(rows.filter((r) => r.kind === "action" && !r.name.startsWith("todo_")).map((r) => [r.name, r.details.where]), [["reused", "level_check"]]);
});
