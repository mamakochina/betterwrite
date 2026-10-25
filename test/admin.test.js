// Tests for the admin rule (people.js isAdmin): AYB (user 1) is the owner and the only profile that sees the AI cost
// (in dollars) and the Problem log; every other profile gets no dollars from /api/costs and a 403 from /api/usage-report.
// Real server, in-memory database, no AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { server } = require("../server");
const { createPerson, isAdmin } = require("../people");

let baseUrl;
const friend = createPerson("Friend");
test.before(async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});
test.after(() => server.close());

const as = async (profileId, path) => {
  const response = await fetch(baseUrl + path, { headers: { Cookie: "bw_profile=" + profileId } });
  const text = await response.text();
  return { status: response.status, data: text.startsWith("{") ? JSON.parse(text) : text };
};

test("only user 1 (AYB) is the admin", () => {
  assert.strictEqual(isAdmin(1), true);
  assert.strictEqual(isAdmin(friend.id), false);
  assert.strictEqual(isAdmin(2), false);
});

test("the profile answer says who is the admin", async () => {
  assert.strictEqual((await as(1, "/api/profiles")).data.admin, true);
  assert.strictEqual((await as(friend.id, "/api/profiles")).data.admin, false);
});

test("the admin sees the AI cost in dollars; another profile only gets what the pages need", async () => {
  const mine = (await as(1, "/api/costs")).data;
  for (const key of ["todayUsd", "monthUsd", "budgetUsd", "budgetSpentUsd", "checksToday"]) assert.ok(key in mine, key);
  const theirs = (await as(friend.id, "/api/costs")).data;
  assert.deepStrictEqual(Object.keys(theirs).sort(), ["budgetOn", "budgetReached", "budgetResumes", "checksToday", "dailyLimit"]);
  assert.strictEqual(theirs.dailyLimit, 20, "a friend still sees their own daily limit");
});

test("the Problem log is for the admin only", async () => {
  assert.strictEqual((await as(1, "/api/usage-report?days=7")).status, 200);
  const refused = await as(friend.id, "/api/usage-report?days=7");
  assert.strictEqual(refused.status, 403);
  assert.deepStrictEqual(refused.data, { error: "The problem log is for the owner only." });
  assert.strictEqual((await as(friend.id, "/api/usage-report?days=7&format=md")).status, 403);
});

test("the list of accounts is for the admin only", async () => {
  assert.strictEqual((await as(1, "/api/admin/users")).status, 200);
  const refused = await as(friend.id, "/api/admin/users");
  assert.strictEqual(refused.status, 403);
  assert.deepStrictEqual(refused.data, { error: "The list of accounts is for the owner only." });
});

test("the list has counts and dates, never anyone's writing", async () => {
  const db = require("../db");
  db.prepare("INSERT INTO profile (user_id, target_level, goal) VALUES (?, 'B2', 'General')").run(friend.id);
  db.prepare("INSERT INTO clerk_accounts (clerk_user_id, user_id, email, created_at) VALUES ('user_x', ?, 'friend@example.com', '2026-10-20T10:00:00.000Z')").run(friend.id);
  const secret = "My secret private sentence about my day.";
  db.prepare("INSERT INTO task_attempts (user_id, task_id, skill_id, topic, text, passed, result, date) VALUES (?, 't1', 'b2-x', 'Topic', ?, 1, '{}', '2026-10-24T09:00:00.000Z')").run(friend.id, secret);
  db.prepare("INSERT INTO task_attempts (user_id, task_id, skill_id, topic, text, passed, result, date) VALUES (?, 't2', 'b2-x', 'Topic', ?, 1, '{}', '2026-10-25T09:00:00.000Z')").run(friend.id, secret);
  const { data } = await as(1, "/api/admin/users");
  const row = data.accounts.find((a) => a.id === friend.id);
  assert.deepStrictEqual(
    { name: row.name, email: row.email, level: row.level, tries: row.tries, skillsPassed: row.skillsPassed, lastActive: row.lastActive, joined: row.joined },
    { name: "Friend", email: "friend@example.com", level: "B2", tries: 2, skillsPassed: 1, lastActive: "2026-10-25T09:00:00.000Z", joined: "2026-10-20T10:00:00.000Z" },
  );
  assert.ok(!JSON.stringify(data).includes(secret), "no writing in the answer");
  assert.strictEqual(data.summary.accounts, data.accounts.length);
});

test("a profile that never did anything has no last activity and comes last", async () => {
  const quiet = createPerson("Quiet");
  const { data } = await as(1, "/api/admin/users");
  assert.strictEqual(data.accounts.find((a) => a.id === quiet.id).lastActive, null);
  assert.strictEqual(data.accounts[data.accounts.length - 1].lastActive, null);
});

test("the Contact us form saves a message from a visitor who is not signed in, and only the admin can read it", async () => {
  const { forgetVisitors } = require("../contact-messages");
  forgetVisitors();
  const send = (body) => fetch(baseUrl + "/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  assert.strictEqual((await send({ name: "Lina", email: "lina@example.com", message: "Hello, I found a bug on Today." })).status, 200);
  assert.strictEqual((await send({ message: "hi" })).status, 400, "too short");
  assert.strictEqual((await send({ message: "A good message", email: "not an email" })).status, 400, "a bad email");
  assert.strictEqual((await send({ message: "x".repeat(2001) })).status, 400, "too long");
  assert.strictEqual((await send({ message: { text: "Hello there, a message" } })).status, 400, "a message that is not text is no message");
  assert.strictEqual((await send({ message: "I am a robot, buy things", website: "http://spam.example" })).status, 200, "a program is thanked and ignored");
  const mine = (await as(1, "/api/admin/messages")).data.messages;
  assert.strictEqual(mine.length, 1);
  assert.deepStrictEqual({ name: mine[0].name, email: mine[0].email, message: mine[0].message }, { name: "Lina", email: "lina@example.com", message: "Hello, I found a bug on Today." });
  const refused = await as(friend.id, "/api/admin/messages");
  assert.strictEqual(refused.status, 403);
  assert.ok(!JSON.stringify(refused.data).includes("bug"));
});

test("one visitor can send only a few messages an hour", async () => {
  const { forgetVisitors, PER_VISITOR } = require("../contact-messages");
  forgetVisitors();
  const send = () => fetch(baseUrl + "/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "A real message here." }) });
  for (let i = 0; i < PER_VISITOR; i++) assert.strictEqual((await send()).status, 200);
  assert.strictEqual((await send()).status, 429);
  forgetVisitors();
});
