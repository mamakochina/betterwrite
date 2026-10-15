// Tests for GET /api/usage-report (usage-report-routes.js): the Problem log page's data.
// Real server, in-memory database, no AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server } = require("../server");
const { logUsage } = require("../usage-log");
const { loadCurriculum } = require("../curriculum");

const { curriculum } = loadCurriculum();
const SKILL = curriculum.skills[0];
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});
test.after(() => {
  server.closeAllConnections();
  server.close();
});
test.beforeEach(() => db.exec("DELETE FROM usage_log"));

async function get(query) {
  const response = await fetch(baseUrl + "/api/usage-report" + query);
  const type = response.headers.get("content-type");
  return { status: response.status, response, type, body: type.includes("json") ? await response.json() : await response.text() };
}

// A row that looks older: the date is changed straight in the table.
function ageRows(isoDate) {
  db.prepare("UPDATE usage_log SET created_at = ?").run(isoDate);
}

test("sends the 6 sections as JSON, with the skill's title", async () => {
  logUsage(1, "error", "route", { route: "/api/today/check", status: 502, message: "bad json" });
  logUsage(1, "check", "task", { skillId: SKILL.id, taskId: "t1", try: 1, passed: true, notYet: [], onTopic: true, blocking: [], mistakes: [{ pattern: "article", sentence: "A apple." }], ms: 12000 });
  const { status, body } = await get("?days=30");
  assert.strictEqual(status, 200);
  assert.strictEqual(body.days, 30);
  assert.strictEqual(body.rowCount, 2);
  for (const section of ["feedback", "stuck", "mistakes", "slips", "errors", "speed"]) assert.ok(section in body, section);
  assert.strictEqual(body.stuck[0].skill, SKILL.title);
  assert.strictEqual(body.stuck[0].passedTry1, 1);
  assert.strictEqual(body.mistakes[0].pattern, "article");
  assert.strictEqual(body.errors[0].route, "/api/today/check");
  assert.strictEqual(body.speed[0].averageMs, 12000);
});

test("days chooses how far back to look; all means everything", async () => {
  logUsage(1, "error", "route", { route: "/old", status: 500, message: "old" });
  ageRows("2026-01-01T00:00:00.000Z");
  logUsage(1, "error", "route", { route: "/new", status: 500, message: "new" });
  assert.deepStrictEqual((await get("?days=7")).body.errors.map((e) => e.route), ["/new"]);
  assert.deepStrictEqual((await get("")).body.errors.map((e) => e.route), ["/new"]); // 30 days is the default
  assert.strictEqual((await get("?days=all")).body.errors.length, 2);
  assert.strictEqual((await get("?days=all")).body.days, "all");
});

test("a bad days value is a 400, and a bad request is logged as an error row", async () => {
  for (const bad of ["?days=abc", "?days=0", "?days=-3", "?days=2.5", "?days=99999"]) {
    const { status, body } = await get(bad);
    assert.strictEqual(status, 400, bad);
    assert.ok(body.error);
  }
  const logged = db.prepare("SELECT COUNT(*) AS n FROM usage_log WHERE kind = 'error' AND name = 'route'").get().n;
  assert.strictEqual(logged, 5);
});

test("format=md is a Markdown download of the same report", async () => {
  logUsage(1, "error", "route", { route: "/api/x", status: 500, message: "boom" });
  const { status, response, type, body } = await get("?days=30&format=md");
  assert.strictEqual(status, 200);
  assert.ok(type.startsWith("text/markdown"));
  assert.match(response.headers.get("content-disposition"), /^attachment; filename="usage_\d{4}-\d{2}-\d{2}\.md"$/);
  assert.ok(body.startsWith("# Problem log report"));
  assert.ok(body.includes("/api/x"));
});

test("an empty log still answers with empty sections", async () => {
  const { status, body } = await get("?days=30");
  assert.strictEqual(status, 200);
  assert.strictEqual(body.rowCount, 0);
  assert.deepStrictEqual(body.errors, []);
});

test("other methods are not this route", async () => {
  const response = await fetch(baseUrl + "/api/usage-report", { method: "POST", body: "{}" });
  assert.notStrictEqual(response.status, 200);
});
