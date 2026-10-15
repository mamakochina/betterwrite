// End-to-end test of the "Before you write" routes on Free write: real server, real database
// (in memory) and a fake small model, so it never calls the AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server, ai } = require("../server");
const { loadCurriculum } = require("../curriculum");
const { savePhrase } = require("../word-bank-store");
const { freeWriteTopics, topicOfTheDay, PLAN_STEPS } = require("../free-write-plan");

const { curriculum, coreWords } = loadCurriculum();
const topics = freeWriteTopics(curriculum);
let baseUrl;
const smallCalls = [];

test.before(async () => {
  ai.askModel = async (request) => {
    smallCalls.push(request);
    return {
      question: "Who really gains from this?",
      angles: ["Think of one person it helps.", "Think of one person it hurts.", "Picture the same place in ten years."],
      skills: curriculum.skills.map((s) => ({ id: s.id, how: "Tip for " + s.id + "." })),
    };
  };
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

test("GET /api/freewrite: today's topic and the plan; nothing to try or watch yet; no AI call", async () => {
  const { status, data } = await get("/api/freewrite");
  assert.strictEqual(status, 200);
  assert.strictEqual(data.topic, topicOfTheDay(topics));
  assert.deepStrictEqual(data.plan, PLAN_STEPS);
  assert.deepStrictEqual([data.tryToUse, data.saved, data.watchOut], [[], [], null]);
  assert.strictEqual(smallCalls.length, 0);
});

test("GET /api/freewrite: try to use from my bank, and what my ledger says to watch out for", async () => {
  const item = coreWords.items[0];
  savePhrase(1, { phrase: item.phrase, meaning: item.meaning, example: item.example, source: "core", groupId: item.group });
  db.prepare(
    "INSERT INTO events (user_id, pattern, sentence, outcome, session_id, source, date) VALUES (1, 'discuss_about', 'We discuss about it.', 'error', 's1', 'free_writing', ?)"
  ).run(new Date().toISOString());
  const { data } = await get("/api/freewrite");
  assert.deepStrictEqual(data.tryToUse.map((p) => p.phrase), [item.phrase]);
  assert.strictEqual(data.saved.length, 1);
  assert.deepStrictEqual([data.watchOut.label, data.watchOut.lastSlip], ["discuss about", "We discuss about it."]);
});

test("POST /api/freewrite/topic: the next topic, or my own topic cleaned up and limited", async () => {
  assert.deepStrictEqual((await post("/api/freewrite/topic", { current: topics[0] })).data, { topic: topics[1] });
  assert.deepStrictEqual((await post("/api/freewrite/topic", { own: "  space   tourism " })).data, { topic: "space tourism" });
  assert.strictEqual((await post("/api/freewrite/topic", { own: "" })).status, 400);
  assert.strictEqual((await post("/api/freewrite/topic", { own: "x".repeat(81) })).status, 400);
});

test("POST /api/freewrite/ideas: one small-model call per topic, then the saved ideas", async () => {
  const first = await post("/api/freewrite/ideas", { topic: topics[0] });
  assert.strictEqual(first.status, 200);
  assert.strictEqual(first.data.topic, topics[0]);
  assert.strictEqual(first.data.question, "Who really gains from this?");
  assert.strictEqual(first.data.angles.length, 3);
  // Skills from Today: on day one only skill 1, with its title and its tip for this topic.
  const skill = curriculum.skills[0];
  assert.deepStrictEqual(first.data.skills, [{ id: skill.id, title: skill.title, how: "Tip for " + skill.id + "." }]);
  assert.strictEqual(smallCalls.length, 1);
  await post("/api/freewrite/ideas", { topic: topics[0].toUpperCase() });
  assert.strictEqual(smallCalls.length, 1, "saved: no second call");
  assert.strictEqual((await post("/api/freewrite/ideas", { topic: "" })).status, 400);
  assert.strictEqual(smallCalls.length, 1);
});

test("the problem log: a topic swap and an own topic on Free write each write an action row", async () => {
  const { listUsage } = require("../usage-log");
  db.exec("DELETE FROM usage_log");
  await post("/api/freewrite/topic", { current: topics[0] });
  await post("/api/freewrite/topic", { own: "My grandmother's garden" });
  const rows = listUsage(1, "2000-01-01T00:00:00.000Z").filter((r) => r.name === "topic_changed");
  assert.deepStrictEqual(rows.map((r) => r.details), [
    { where: "free_write", how: "swap" },
    { where: "free_write", how: "own", topic: "My grandmother's garden" },
  ]);
});
