// Tests for POST /api/log/error (log-routes.js): the browser reports a script error and the
// server keeps it in the problem log, cut to size and capped per day. Real server, in-memory
// database, no AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const db = require("../db");
const { server } = require("../server");
const { listUsage, MAX_BROWSER_ERRORS_PER_DAY } = require("../usage-log");

let baseUrl;
const SINCE = "2000-01-01T00:00:00.000Z";
const rows = () => listUsage(1, SINCE).filter((r) => r.kind === "error" && r.name === "browser");

test.before(async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});
test.after(() => {
  server.closeAllConnections();
  server.close();
});
test.beforeEach(() => db.exec("DELETE FROM usage_log"));

async function report(body) {
  const response = await fetch(baseUrl + "/api/log/error", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}

test("a browser error is saved with its message, page and line", async () => {
  const { status, data } = await report({ message: "Uncaught TypeError: x is undefined", page: "/index.html", line: 42 });
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(data, { ok: true, saved: true });
  assert.deepStrictEqual(rows().map((r) => r.details), [{ message: "Uncaught TypeError: x is undefined", page: "/index.html", line: 42 }]);
});

test("the fields are cut to size and the line must be a whole number", async () => {
  await report({ message: "m".repeat(1000), page: "p".repeat(500), line: 12.7 });
  await report({ message: "no line", page: "/x", line: "abc" });
  const [long, noLine] = rows().map((r) => r.details);
  assert.strictEqual(long.message.length, 300);
  assert.strictEqual(long.page.length, 100);
  assert.strictEqual(long.line, 12);
  assert.strictEqual(noLine.line, null);
});

test("a bad request is a 400 and saves nothing", async () => {
  assert.strictEqual((await report("{not json")).status, 400);
  assert.strictEqual((await report([1, 2])).status, 400);
  assert.strictEqual((await report({ page: "/x" })).status, 400);
  assert.strictEqual((await report({ message: 5 })).status, 400);
  assert.strictEqual(rows().length, 0);
});

test("only MAX_BROWSER_ERRORS_PER_DAY browser errors are kept a day", async () => {
  const insert = db.prepare("INSERT INTO usage_log (user_id, created_at, kind, name, details) VALUES (1, ?, 'error', 'browser', '{}')");
  const now = new Date().toISOString();
  for (let i = 0; i < MAX_BROWSER_ERRORS_PER_DAY - 1; i++) insert.run(now);
  assert.deepStrictEqual((await report({ message: "the last one", page: "/a", line: 1 })).data, { ok: true, saved: true });
  assert.deepStrictEqual((await report({ message: "one too many", page: "/a", line: 1 })).data, { ok: true, saved: false });
  assert.strictEqual(rows().length, MAX_BROWSER_ERRORS_PER_DAY);
  assert.ok(!rows().some((r) => r.details.message === "one too many"));
});

test("errors from earlier days and other kinds of error do not count toward today's cap", async () => {
  const insert = db.prepare("INSERT INTO usage_log (user_id, created_at, kind, name, details) VALUES (1, ?, ?, ?, '{}')");
  for (let i = 0; i < MAX_BROWSER_ERRORS_PER_DAY; i++) insert.run("2020-01-01T10:00:00.000Z", "error", "browser");
  for (let i = 0; i < MAX_BROWSER_ERRORS_PER_DAY; i++) insert.run(new Date().toISOString(), "error", "route");
  assert.deepStrictEqual((await report({ message: "fresh", page: "/a", line: 1 })).data, { ok: true, saved: true });
});

test("every page loads error-report.js (right after profile-guard.js where there is one)", () => {
  const folder = path.join(__dirname, "..", "public");
  // Not the landing page or the Contact us page: it is for visitors who are not signed in, and with sign-in on the log only takes
  // reports from signed-in people (clerk-auth.js).
  const pages = fs.readdirSync(folder).filter((name) => name.endsWith(".html") && name !== "welcome.html" && name !== "contact.html");
  assert.ok(pages.length >= 11);
  for (const page of pages) {
    const html = fs.readFileSync(path.join(folder, page), "utf8");
    assert.ok(html.includes('<script src="error-report.js"></script>'), page + " has no error-report.js script");
    if (html.includes("profile-guard.js")) {
      assert.match(html, /<script src="profile-guard.js"><\/script>\r?\n  <script src="error-report.js"><\/script>/, page + ": error-report.js is not right after profile-guard.js");
    }
  }
});
