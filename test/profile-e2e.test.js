// The real server and a real (in-memory) database with FAKE AI: the profile routes,
// and that the blueprint uses the saved profile.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { server, ai } = require("../server");

let base;
const topicCalls = [];
ai.writeTopic = async (pattern, profile) => {
  topicCalls.push([pattern, profile]);
  return "Topic for " + (profile ? profile.goal : "nobody");
};

const put = (body) => fetch(base + "/api/profile", { method: "PUT", body: JSON.stringify(body) });

test.before(async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  base = "http://localhost:" + server.address().port;
});
test.after(() => {
  server.closeAllConnections();
  server.close();
});

test("first launch: no profile; the setup and settings pages are served", async () => {
  assert.deepStrictEqual(await (await fetch(base + "/api/profile")).json(), { profile: null });
  for (const page of ["/setup.html", "/settings.html"]) {
    const response = await fetch(base + page);
    assert.strictEqual(response.status, 200);
  }
});

test("bad values get a 400 and are not saved", async () => {
  assert.strictEqual((await put({ targetLevel: "A1", goal: "General" })).status, 400);
  assert.strictEqual((await put({ targetLevel: "B2" })).status, 400);
  assert.strictEqual((await fetch(base + "/api/profile", { method: "PUT", body: "not json" })).status, 400);
  assert.deepStrictEqual(await (await fetch(base + "/api/profile")).json(), { profile: null });
});

test("saving works and later requests see it", async () => {
  const response = await put({ targetLevel: "B2", goal: "Professional" });
  assert.strictEqual(response.status, 200);
  const { profile } = await (await fetch(base + "/api/profile")).json();
  assert.deepStrictEqual(profile, { targetLevel: "B2", goal: "Professional" });
});

test("the blueprint uses the saved profile; changing it gives a new topic", async () => {
  // Put one error in the ledger so a focus pattern exists.
  const events = [
    { pattern: "discuss_about", sentence: "We discuss about it.", outcome: "error", sessionId: "s1", source: "free_writing", date: new Date().toISOString() },
  ];
  await fetch(base + "/api/import", { method: "POST", body: JSON.stringify({ app: "betterwrite", version: 1, events }) });

  const first = await (await fetch(base + "/api/blueprint")).json();
  assert.strictEqual(first.topic, "Topic for Professional");
  assert.deepStrictEqual(topicCalls[0][1], { targetLevel: "B2", goal: "Professional" });

  await (await fetch(base + "/api/blueprint")).json(); // same profile: cached, no new AI call
  assert.strictEqual(topicCalls.length, 1);

  await put({ targetLevel: "C2", goal: "Academic" });
  const second = await (await fetch(base + "/api/blueprint")).json();
  assert.strictEqual(second.topic, "Topic for Academic");
  assert.strictEqual(topicCalls.length, 2);
  assert.match(second.frames[0], /Having discussed|committee|Not until|What we must/); // harder frames for C2
});
