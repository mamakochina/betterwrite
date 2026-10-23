// Tests for how server.js sends the page files: a broken address is "Not found" and never stops
// the server (2026-10-23: "/%E0%A4%A" made decodeURIComponent throw, and the whole server
// stopped). Real server, in-memory database, no AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { server } = require("../server");

let baseUrl;

test.before(async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});
test.after(() => {
  server.closeAllConnections();
  server.close();
});

test("a page file is sent, and always asked for fresh", async () => {
  const response = await fetch(baseUrl + "/style.css");
  assert.strictEqual(response.status, 200);
  assert.strictEqual(response.headers.get("cache-control"), "no-cache");
});

test("a broken address is Not found, and the server keeps working", async () => {
  for (const address of ["/%E0%A4%A", "/%", "/today%zz.html"]) {
    const response = await fetch(baseUrl + address);
    assert.strictEqual(response.status, 404, address);
  }
  const after = await fetch(baseUrl + "/index.html");
  assert.strictEqual(after.status, 200);
});

test("a request body of null is a bad request, not a server error", async () => {
  for (const route of ["/api/analyze", "/api/warmup/answers"]) {
    const response = await fetch(baseUrl + route, { method: "POST", body: "null" });
    assert.ok(response.status >= 400 && response.status < 500, route + " gave " + response.status);
  }
});

test("a file outside the public folder is Not found", async () => {
  const response = await fetch(baseUrl + "/%2e%2e/server.js");
  assert.strictEqual(response.status, 404);
});
