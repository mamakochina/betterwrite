// The Free write history: my past checks with their text and notes, and the same text never
// checked twice. Real server and database (in memory), fake AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server, ai } = require("../server");

let baseUrl;
let analyzeCalls = 0;

const result = (band) => ({
  band,
  band_evidence: "Some evidence.",
  target_feedback: "",
  strengths: ["'clearly' links the ideas."],
  issues: [{ pattern: "discuss_about", quote: "discuss about", explanation: "No 'about' after 'discuss'." }],
  mistakes: [],
  correct_uses: [],
});

test.before(async () => {
  ai.analyze = async () => {
    analyzeCalls++;
    return { analysis: result(analyzeCalls === 1 ? "solid B2" : "low C1"), costUsd: 0 };
  };
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => server.close());

async function get(path) {
  const response = await fetch(baseUrl + path);
  return { status: response.status, data: await response.json() };
}

async function analyze(text) {
  const response = await fetch(baseUrl + "/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
  return response.json();
}

const FIRST = "We discuss about the plan every week, and it helps us a lot with the work we do together.";
const SECOND = "Short videos have changed how people read, and the change is not only a bad one.";

test("the history lists my past checks, newest first, and opens one", async () => {
  assert.strictEqual((await get("/api/freewrite/history")).data.checks.length, 0);
  await analyze(FIRST);
  await analyze(SECOND);
  // An old check saved before the text was kept is not listed.
  db.prepare("INSERT INTO analyses (user_id, session_id, band, date) VALUES (1, 'old', 'high B1', '2026-10-01T10:00:00.000Z')").run();

  const { data } = await get("/api/freewrite/history");
  assert.deepStrictEqual(data.checks.map((c) => c.band), ["low C1", "solid B2"]);
  const [newest, older] = data.checks;
  assert.strictEqual(newest.words, SECOND.split(" ").length);
  assert.strictEqual(newest.preview, SECOND.split(" ").slice(0, 12).join(" ") + " …");
  assert.strictEqual(older.notes, 1);

  const opened = await get("/api/freewrite/history/" + older.id);
  assert.strictEqual(opened.status, 200);
  assert.strictEqual(opened.data.text, FIRST);
  assert.strictEqual(opened.data.result.band, "solid B2");
  assert.strictEqual(opened.data.result.issues[0].quote, "discuss about");
});

test("an older text checked again unchanged gets its saved result, no AI call", async () => {
  const before = analyzeCalls;
  const again = await analyze(FIRST + "\n");
  assert.strictEqual(again.reused, true);
  assert.strictEqual(again.band, "solid B2");
  assert.strictEqual(analyzeCalls, before);
});

test("a missing or bad id is a calm 404", async () => {
  assert.strictEqual((await get("/api/freewrite/history/99999")).status, 404);
  assert.strictEqual((await get("/api/freewrite/history/0")).status, 404);
  const oldId = db.prepare("SELECT id FROM analyses WHERE session_id = 'old'").get().id;
  assert.strictEqual((await get("/api/freewrite/history/" + oldId)).status, 404);
});
