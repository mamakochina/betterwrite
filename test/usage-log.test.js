// Tests for the problem log (usage-log.js): rows are saved and listed, long text is cut,
// logging never throws, and the on/off switch only lets "report" rows through.
// In-memory database, no AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const {
  logUsage,
  listUsage,
  countUsageSince,
  logRouteError,
  setUsageLogOn,
  MAX_TEXT,
  MAX_DETAILS,
  MAX_REPORTS_PER_DAY,
  MAX_BROWSER_ERRORS_PER_DAY,
} = require("../usage-log");

db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (2)");

test.beforeEach(() => {
  db.exec("DELETE FROM usage_log");
  setUsageLogOn(true);
});

const count = () => db.prepare("SELECT COUNT(*) AS n FROM usage_log").get().n;

test("the constants are at the top of the file", () => {
  assert.strictEqual(MAX_TEXT, 2000);
  assert.strictEqual(MAX_DETAILS, 8192);
  assert.strictEqual(MAX_REPORTS_PER_DAY, 100);
  assert.strictEqual(MAX_BROWSER_ERRORS_PER_DAY, 200);
});

test("logUsage saves a row and listUsage gives it back", () => {
  logUsage(1, "quality", "tidied", { skillId: "c1-hedging", taskId: "t1", notes: ["a", "b"], purpose: "task_check" });
  const rows = listUsage(1, "2000-01-01T00:00:00.000Z");
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].userId, 1);
  assert.strictEqual(rows[0].kind, "quality");
  assert.strictEqual(rows[0].name, "tidied");
  assert.strictEqual(rows[0].skillId, "c1-hedging");
  assert.strictEqual(rows[0].taskId, "t1");
  assert.deepStrictEqual(rows[0].details, { notes: ["a", "b"], purpose: "task_check" });
  assert.ok(/^\d{4}-\d\d-\d\dT/.test(rows[0].createdAt), "created_at is an ISO date");
});

test("skill and task are optional; details can be left out", () => {
  logUsage(1, "action", "reused");
  const [row] = listUsage(1, "2000-01-01T00:00:00.000Z");
  assert.strictEqual(row.skillId, null);
  assert.strictEqual(row.taskId, null);
  assert.deepStrictEqual(row.details, {});
});

test("listUsage only gives rows since the date, oldest first, for that user", () => {
  const insert = db.prepare("INSERT INTO usage_log (user_id, created_at, kind, name, details) VALUES (?, ?, 'action', ?, '{}')");
  insert.run(1, "2026-10-01T10:00:00.000Z", "old");
  insert.run(1, "2026-10-03T10:00:00.000Z", "newer");
  insert.run(1, "2026-10-02T10:00:00.000Z", "middle");
  insert.run(2, "2026-10-03T10:00:00.000Z", "other-user");
  const rows = listUsage(1, "2026-10-02T00:00:00.000Z");
  assert.deepStrictEqual(rows.map((r) => r.name), ["middle", "newer"]);
});

test("long text is cut to MAX_TEXT, also inside lists and objects", () => {
  const long = "x".repeat(MAX_TEXT + 500);
  logUsage(1, "quality", "rejected", { raw: long, list: [long], nested: { deep: long } });
  const { details } = listUsage(1, "2000-01-01T00:00:00.000Z")[0];
  assert.ok(details.raw.length <= MAX_TEXT + 10);
  assert.ok(details.raw.length < long.length);
  assert.ok(details.list[0].length < long.length);
  assert.ok(details.nested.deep.length < long.length);
});

test("a row over MAX_DETAILS is cut but still valid JSON", () => {
  const many = Array.from({ length: 40 }, (_, i) => "line " + i + " " + "y".repeat(MAX_TEXT - 20));
  logUsage(1, "quality", "rejected", { many });
  const raw = db.prepare("SELECT details FROM usage_log").get().details;
  assert.ok(raw.length <= MAX_DETAILS + 100);
  const parsed = JSON.parse(raw);
  assert.strictEqual(parsed.cut, true);
  assert.ok(typeof parsed.text === "string" && parsed.text.length > 0);
});

test("logUsage never throws", () => {
  const circular = {};
  circular.self = circular;
  assert.doesNotThrow(() => logUsage(1, "quality", "x", { circular }));
  assert.doesNotThrow(() => logUsage(1, "quality", "x", { big: 10n }));
  assert.doesNotThrow(() => logUsage(1, "not-a-kind", "x", {}));
  assert.doesNotThrow(() => logUsage(999, "quality", "x", {})); // user 999 does not exist
  assert.doesNotThrow(() => logUsage(1, "quality", "x", null));
  assert.doesNotThrow(() => logUsage());
  assert.strictEqual(listUsage(1, "2000-01-01T00:00:00.000Z").some((r) => r.kind === "not-a-kind"), false);
});

test("logUsage never throws when the table is broken", () => {
  db.exec("ALTER TABLE usage_log RENAME TO usage_log_away");
  try {
    assert.doesNotThrow(() => logUsage(1, "quality", "x", { a: 1 }));
    assert.doesNotThrow(() => logRouteError(1, "/api/x", new Error("boom")));
  } finally {
    db.exec("ALTER TABLE usage_log_away RENAME TO usage_log");
  }
});

test("with the switch off only report rows are saved", () => {
  setUsageLogOn(false);
  logUsage(1, "check", "task", {});
  logUsage(1, "action", "hint", {});
  logUsage(1, "quality", "rejected", {});
  logUsage(1, "error", "route", {});
  assert.strictEqual(count(), 0);
  logUsage(1, "report", "wrong", { note: "this is wrong" });
  assert.strictEqual(count(), 1);
  assert.strictEqual(listUsage(1, "2000-01-01T00:00:00.000Z")[0].kind, "report");
});

test("countUsageSince counts one kind and name for one user since a date", () => {
  const insert = db.prepare("INSERT INTO usage_log (user_id, created_at, kind, name, details) VALUES (?, ?, ?, ?, '{}')");
  insert.run(1, "2026-10-02T10:00:00.000Z", "error", "browser");
  insert.run(1, "2026-10-02T11:00:00.000Z", "error", "browser");
  insert.run(1, "2026-10-01T11:00:00.000Z", "error", "browser");
  insert.run(1, "2026-10-02T11:00:00.000Z", "error", "route");
  insert.run(2, "2026-10-02T11:00:00.000Z", "error", "browser");
  assert.strictEqual(countUsageSince(1, "error", "browser", "2026-10-02T00:00:00.000Z"), 2);
});

test("logRouteError saves an error row with route, status and message", () => {
  const withStatus = Object.assign(new Error("Too many requests right now."), { status: 429 });
  logRouteError(1, "/api/today/check", withStatus);
  logRouteError(1, "/api/today/check", new SyntaxError("Unexpected token"));
  logRouteError(1, "/api/analyze", new Error("kaboom"));
  const rows = listUsage(1, "2000-01-01T00:00:00.000Z");
  assert.deepStrictEqual(rows.map((r) => [r.kind, r.name, r.details.route, r.details.status]), [
    ["error", "route", "/api/today/check", 429],
    ["error", "route", "/api/today/check", 400],
    ["error", "route", "/api/analyze", 500],
  ]);
  assert.strictEqual(rows[0].details.message, "Too many requests right now.");
  assert.strictEqual(rows[0].details.stack, undefined, "an expected error has no stack");
  assert.ok(String(rows[2].details.stack).includes("kaboom"), "an unexpected error keeps its stack");
});
