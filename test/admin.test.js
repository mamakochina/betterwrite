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
