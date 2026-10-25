// Tests for how server.js sends the page files and reads requests: a broken address is "Not found"
// and never stops the server (2026-10-23: "/%E0%A4%A" made decodeURIComponent throw, and the whole
// server stopped), and a request that arrives in pieces keeps its letters whole. Real server,
// in-memory database, no AI.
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

// A request body can arrive in pieces; a letter cut between two pieces became "��" (2026-10-23).
test("a letter cut between two pieces of a request stays whole", async () => {
  const http = require("node:http");
  const body = Buffer.from(JSON.stringify({ name: "Zoë’s friend" }), "utf8");
  const cut = body.indexOf(Buffer.from("ë")) + 1; // inside the two bytes of ë
  const answer = await new Promise((resolve, reject) => {
    const request = http.request(
      { port: server.address().port, method: "POST", path: "/api/profiles", headers: { "Content-Type": "application/json", "Content-Length": body.length } },
      (response) => {
        let data = "";
        response.setEncoding("utf8");
        response.on("data", (piece) => (data += piece));
        response.on("end", () => resolve(JSON.parse(data)));
      }
    );
    request.on("error", reject);
    request.write(body.subarray(0, cut));
    setTimeout(() => request.end(body.subarray(cut)), 30);
  });
  assert.strictEqual(answer.current.name, "Zoë’s friend");
});

test("a file outside the public folder is Not found", async () => {
  const response = await fetch(baseUrl + "/%2e%2e/server.js");
  assert.strictEqual(response.status, 404);
});

test("text files are gzipped for a browser that accepts it, and sent plain otherwise", async () => {
  const zipped = await fetch(baseUrl + "/style.css", { headers: { "Accept-Encoding": "gzip" } });
  assert.strictEqual(zipped.headers.get("content-encoding"), "gzip");
  assert.strictEqual(zipped.headers.get("vary"), "Accept-Encoding");
  const text = await zipped.text(); // fetch unzips it
  assert.match(text, /--paper:/);
  const raw = await fetch(baseUrl + "/style.css", { headers: { "Accept-Encoding": "identity" } });
  assert.strictEqual(raw.headers.get("content-encoding"), null);
  assert.strictEqual((await raw.text()).length, text.length);
  const font = await fetch(baseUrl + "/fonts/literata.woff2", { headers: { "Accept-Encoding": "gzip" } });
  assert.strictEqual(font.headers.get("content-encoding"), null, "fonts and pictures are already compressed");
});
