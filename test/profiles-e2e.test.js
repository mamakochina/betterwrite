// End-to-end test of profiles: real server, in-memory database, FAKE AI. Two profiles (AYB and
// Guest) must never see each other's data, and AI costs go to the profile that asked.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server, ai } = require("../server");
const { checkTask } = require("../task-check");
const { TASK_MODEL } = require("../config");
const { loadCurriculum } = require("../curriculum");

const { curriculum } = loadCurriculum();
const SKILL1 = curriculum.skills[0];
const GOOD = "The rapid growth of online shopping has forced many small shops to close.";

// A fake API: everything is "met", quotes copied from the writing.
function fakeCreateMessage(request) {
  const writing = request.messages[0].content.split("<writing>\n")[1].split("\n</writing>")[0];
  const ids = request.output_config.format.schema.properties.verdicts.items.properties.id.enum;
  const answer = {
    verdicts: ids.map((id) => ({ id, verdict: "met", evidence: writing.split(" ")[0], reason: "A plain reason.", how_to_fix: "", example: "" })),
    on_topic: { verdict: "met", reason: "You stay on the topic." },
    other_issues: [],
    mistakes: [],
    correct_uses: [],
    summary: "One short summary.",
    c1_version: { text: "In a coach's words: " + writing, changes: [] },
  };
  return { model: TASK_MODEL, stop_reason: "end_turn", usage: { input_tokens: 100, output_tokens: 200 }, content: [{ type: "text", text: JSON.stringify(answer) }] };
}

let baseUrl;
test.before(async () => {
  ai.checkTask = (input) => checkTask(input, async (request) => fakeCreateMessage(request));
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});
test.after(() => server.close());

// A tiny client that keeps the profile cookie, like a browser.
let cookie = "";
async function call(method, path, body) {
  const response = await fetch(baseUrl + path, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = response.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return { status: response.status, data: await response.json() };
}

const count = (table, userId) => db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`).get(userId).n;

test("with no cookie the app is AYB, as before", async () => {
  const { data } = await call("GET", "/api/profiles");
  assert.strictEqual(data.current.name, "AYB");
  assert.deepStrictEqual(data.people.map((p) => p.name), ["AYB"]);
});

test("AYB does the setup and passes a task", async () => {
  await call("PUT", "/api/profile", { targetLevel: "C1", goal: "General" });
  const checked = await call("POST", "/api/today/check", { skillId: SKILL1.id, topic: SKILL1.topics[0], text: GOOD });
  assert.strictEqual(checked.status, 200);
  assert.strictEqual(checked.data.passed, true);
  assert.strictEqual(count("task_attempts", 1), 1);
  assert.ok(count("ai_calls", 1) > 0);
});

test("the Guest profile is new and empty: it opens on setup", async () => {
  const guest = await call("POST", "/api/profiles/guest");
  assert.strictEqual(guest.data.current.name, "Guest");
  assert.strictEqual(guest.data.current.isGuest, true);
  assert.deepStrictEqual((await call("GET", "/api/profile")).data, { profile: null });
  const today = await call("GET", "/api/today");
  assert.strictEqual(today.data.skill.id, SKILL1.id, "the guest starts at skill 1");
  assert.strictEqual((await call("GET", "/api/ledger")).data.length ?? 0, 0);
});

test("a check by the guest is saved and charged to the guest, not to AYB", async () => {
  const guestId = db.prepare("SELECT user_id FROM users WHERE name = 'Guest'").get().user_id;
  // C2 has no file of its own and gets the C1 ladder; B1 would now get B2, whose skills have other ids.
  await call("PUT", "/api/profile", { targetLevel: "C2", goal: "General" });
  const aybCalls = count("ai_calls", 1);
  const checked = await call("POST", "/api/today/check", { skillId: SKILL1.id, topic: SKILL1.topics[0], text: GOOD });
  assert.strictEqual(checked.status, 200);
  assert.strictEqual(count("task_attempts", guestId), 1);
  assert.ok(count("ai_calls", guestId) > 0);
  assert.strictEqual(count("ai_calls", 1), aybCalls, "AYB paid nothing for the guest's check");
  assert.strictEqual(count("task_attempts", 1), 1);
});

test("resetting the guest does not touch AYB", async () => {
  const guestId = db.prepare("SELECT user_id FROM users WHERE name = 'Guest'").get().user_id;
  await call("POST", "/api/reset");
  assert.strictEqual(count("task_attempts", guestId), 0);
  assert.strictEqual(count("profile", guestId), 0);
  assert.strictEqual(count("task_attempts", 1), 1);
  assert.strictEqual(count("profile", 1), 1);
});

test("a friend's profile can be added, and switching back to AYB shows AYB's data", async () => {
  const sam = await call("POST", "/api/profiles", { name: "Sam" });
  assert.strictEqual(sam.data.current.name, "Sam");
  assert.deepStrictEqual((await call("GET", "/api/profile")).data, { profile: null });

  const dup = await call("POST", "/api/profiles", { name: "sam" });
  assert.strictEqual(dup.status, 400);
  assert.match(dup.data.error, /already/);

  const ayb = await call("POST", "/api/profiles/switch", { id: 1 });
  assert.strictEqual(ayb.data.current.name, "AYB");
  assert.deepStrictEqual((await call("GET", "/api/profile")).data, { profile: { targetLevel: "C1", goal: "General" } });
  assert.strictEqual((await call("GET", "/api/today")).data.kind !== undefined, true);
});

test("switching to a profile that does not exist is refused", async () => {
  const result = await call("POST", "/api/profiles/switch", { id: 9999 });
  assert.strictEqual(result.status, 404);
  const bad = await call("POST", "/api/profiles/switch", { id: "x" });
  assert.strictEqual(bad.status, 404);
});

test("a cookie for a missing profile means AYB", async () => {
  const response = await fetch(baseUrl + "/api/profiles", { headers: { Cookie: "bw_profile=424242" } });
  assert.strictEqual((await response.json()).current.name, "AYB");
});
