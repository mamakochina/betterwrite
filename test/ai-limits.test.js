// Tests for the AI limits the admin can change (ai-limits.js, admin-limits-routes.js): the pause switch and the two
// dollar caps for other people. Real server, in-memory database, no AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server } = require("../server");
const { createPerson } = require("../people");
const { getLimits, setLimits } = require("../ai-limits");
const { checkPublicLimits, publicSpend, toSqliteTime } = require("../cost-guard");
const { DAILY_USER_USD, PUBLIC_MONTHLY_USD } = require("../config");

let baseUrl;
const friend = createPerson("Friend");
test.before(async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});
test.after(() => server.close());

const NOW = new Date(2026, 9, 11, 12, 0, 0);
function logCall(userId, costUsd, when = NOW) {
  db.prepare("INSERT INTO ai_calls (user_id, created_at, purpose, model, input_tokens, output_tokens, cost_usd, success) VALUES (?, ?, 'task_check', 'm', 1, 1, ?, 1)")
    .run(userId, toSqliteTime(when), costUsd);
}
function reset() {
  db.exec("DELETE FROM ai_calls; DELETE FROM app_settings");
}

async function call(profileId, method, body) {
  const response = await fetch(baseUrl + "/api/admin/limits", {
    method,
    headers: { Cookie: "bw_profile=" + profileId, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

test("nothing saved: the limits are the ones in config.js and the AI is not paused", () => {
  reset();
  assert.deepStrictEqual(getLimits(), { paused: false, dailyUsd: DAILY_USER_USD, monthlyUsd: PUBLIC_MONTHLY_USD });
});

test("saved limits replace the defaults, and each one can be saved alone", () => {
  reset();
  setLimits({ dailyUsd: 0.25 });
  assert.deepStrictEqual(getLimits(), { paused: false, dailyUsd: 0.25, monthlyUsd: PUBLIC_MONTHLY_USD });
  setLimits({ paused: true, monthlyUsd: 12.5 });
  assert.deepStrictEqual(getLimits(), { paused: true, dailyUsd: 0.25, monthlyUsd: 12.5 });
  setLimits({ paused: false });
  assert.strictEqual(getLimits().paused, false);
});

test("bad values are refused and nothing is saved", () => {
  reset();
  for (const bad of [{ dailyUsd: -1 }, { dailyUsd: "lots" }, { dailyUsd: 51 }, { monthlyUsd: 1001 }, { monthlyUsd: NaN }, { paused: "yes" }, {}, null]) {
    assert.throws(() => setLimits(bad), (error) => error.status === 400, JSON.stringify(bad));
  }
  assert.deepStrictEqual(getLimits(), { paused: false, dailyUsd: DAILY_USER_USD, monthlyUsd: PUBLIC_MONTHLY_USD });
});

test("the guard uses the saved limits: pause, daily cap and monthly pot", () => {
  reset();
  logCall(friend.id, 0.1);
  assert.doesNotThrow(() => checkPublicLimits(friend.id, NOW));
  setLimits({ dailyUsd: 0.05 });
  assert.throws(() => checkPublicLimits(friend.id, NOW), /today's AI help/);
  setLimits({ dailyUsd: 5, monthlyUsd: 0.05 });
  assert.throws(() => checkPublicLimits(friend.id, NOW), /this month/);
  setLimits({ monthlyUsd: 40, paused: true });
  assert.throws(() => checkPublicLimits(friend.id, NOW), /paused/);
  assert.doesNotThrow(() => checkPublicLimits(1, NOW), "I am never blocked");
});

test("the server setting AI_PAUSED=1 pauses the AI even when the admin has not", () => {
  reset();
  process.env.AI_PAUSED = "1";
  try {
    assert.throws(() => checkPublicLimits(friend.id, NOW), /paused/);
    assert.doesNotThrow(() => checkPublicLimits(1, NOW));
  } finally {
    delete process.env.AI_PAUSED;
  }
});

test("publicSpend counts only other people: their spending today and this month", () => {
  reset();
  logCall(1, 9);
  logCall(friend.id, 0.2);
  logCall(friend.id, 0.3, new Date(2026, 9, 2, 8, 0));
  logCall(friend.id, 7, new Date(2026, 8, 30, 8, 0)); // last month
  const spend = publicSpend(NOW);
  assert.strictEqual(spend.todayUsd.toFixed(2), "0.20");
  assert.strictEqual(spend.monthUsd.toFixed(2), "0.50");
  assert.strictEqual(spend.peopleToday, 1);
});

test("the admin reads and saves the limits through the route", async () => {
  reset();
  const first = await call(1, "GET");
  assert.strictEqual(first.status, 200);
  assert.strictEqual(first.data.paused, false);
  assert.strictEqual(first.data.dailyUsd, DAILY_USER_USD);
  assert.strictEqual(first.data.monthlyUsd, PUBLIC_MONTHLY_USD);
  for (const key of ["spentTodayUsd", "spentMonthUsd", "peopleToday", "serverPaused", "resumes"]) assert.ok(key in first.data, key);
  const saved = await call(1, "POST", { paused: true, dailyUsd: 0.3, monthlyUsd: 20 });
  assert.strictEqual(saved.status, 200);
  assert.strictEqual(saved.data.paused, true);
  assert.deepStrictEqual(getLimits(), { paused: true, dailyUsd: 0.3, monthlyUsd: 20 });
});

test("the route refuses bad values with a plain message", async () => {
  reset();
  const bad = await call(1, "POST", { dailyUsd: -3 });
  assert.strictEqual(bad.status, 400);
  assert.match(bad.data.error, /daily/i);
  assert.deepStrictEqual(getLimits(), { paused: false, dailyUsd: DAILY_USER_USD, monthlyUsd: PUBLIC_MONTHLY_USD });
});

test("anyone but the admin gets a 403 and cannot read or change the limits", async () => {
  reset();
  assert.strictEqual((await call(friend.id, "GET")).status, 403);
  assert.strictEqual((await call(friend.id, "POST", { paused: true })).status, 403);
  assert.strictEqual(getLimits().paused, false);
});

// ---- A different daily cap for one chosen person ----
const { setUserCap, userCap, dailyCapFor } = require("../ai-limits");
const { dailyLimitOn, DAILY_CHECK_LIMIT } = require("../cost-guard");

test("one person can get their own daily cap (higher or lower), and can go back to the general one", () => {
  reset();
  const other = createPerson("Other");
  assert.strictEqual(dailyCapFor(friend.id), DAILY_USER_USD);
  setUserCap(friend.id, 2);
  assert.strictEqual(userCap(friend.id), 2);
  assert.strictEqual(dailyCapFor(friend.id), 2);
  assert.strictEqual(dailyCapFor(other.id), DAILY_USER_USD, "another person is not changed");
  setUserCap(friend.id, 0.1); // lower works too
  assert.strictEqual(dailyCapFor(friend.id), 0.1);
  setUserCap(friend.id, null);
  assert.strictEqual(userCap(friend.id), null);
  assert.strictEqual(dailyCapFor(friend.id), DAILY_USER_USD);
});

test("a person's own cap is what the guard uses, even above the general cap", () => {
  reset();
  logCall(friend.id, DAILY_USER_USD + 0.1);
  assert.throws(() => checkPublicLimits(friend.id, NOW), /today's AI help/);
  setUserCap(friend.id, 3);
  assert.doesNotThrow(() => checkPublicLimits(friend.id, NOW));
  setUserCap(friend.id, 0.2);
  assert.throws(() => checkPublicLimits(friend.id, NOW), /today's AI help/);
  setUserCap(friend.id, null);
});

test("a raised cap also lifts the 20-checks limit for that person (dollars are their only limit)", () => {
  reset();
  assert.strictEqual(dailyLimitOn(friend.id), true);
  setUserCap(friend.id, 3);
  assert.strictEqual(dailyLimitOn(friend.id), false);
  setUserCap(friend.id, null);
  assert.strictEqual(dailyLimitOn(friend.id), true);
  assert.ok(DAILY_CHECK_LIMIT > 0);
});

test("the shared monthly pot and the pause switch still stop a person with a raised cap", () => {
  reset();
  setUserCap(friend.id, 50);
  setLimits({ paused: true });
  assert.throws(() => checkPublicLimits(friend.id, NOW), /paused/);
  setLimits({ paused: false, monthlyUsd: 0.05 });
  logCall(friend.id, 0.1);
  assert.throws(() => checkPublicLimits(friend.id, NOW), /this month/);
  setLimits({ monthlyUsd: PUBLIC_MONTHLY_USD });
  setUserCap(friend.id, null);
});

test("my own profile and unknown people cannot get a cap, and a bad amount is refused", () => {
  reset();
  for (const id of [1, 9999, "x", 1.5, null]) assert.throws(() => setUserCap(id, 1), (error) => error.status === 400, String(id));
  for (const bad of [-1, 51, "lots", NaN, undefined]) assert.throws(() => setUserCap(friend.id, bad), (error) => error.status === 400, String(bad));
  assert.strictEqual(userCap(friend.id), null);
});

test("the admin lists the people with their spending and caps, and sets or clears one person's cap through the route", async () => {
  reset();
  logCall(friend.id, 0.12, new Date()); // the route reads the real clock
  const before = (await call(1, "GET")).data;
  const row = before.people.find((p) => p.id === friend.id);
  assert.ok(row, "the friend is listed");
  assert.strictEqual(row.spentTodayUsd.toFixed(2), "0.12");
  assert.strictEqual(row.capUsd, DAILY_USER_USD);
  assert.strictEqual(row.customCap, false);
  assert.ok(!before.people.some((p) => p.id === 1), "I am not in the list");

  const raised = await call(1, "POST", { userId: friend.id, dailyUsd: 2.5 });
  assert.strictEqual(raised.status, 200);
  const raisedRow = raised.data.people.find((p) => p.id === friend.id);
  assert.strictEqual(raisedRow.capUsd, 2.5);
  assert.strictEqual(raisedRow.customCap, true);

  const cleared = await call(1, "POST", { userId: friend.id, dailyUsd: null });
  const clearedRow = cleared.data.people.find((p) => p.id === friend.id);
  assert.strictEqual(clearedRow.capUsd, DAILY_USER_USD);
  assert.strictEqual(clearedRow.customCap, false);
});

test("the person route refuses my own id, a stranger and a missing amount; a friend cannot use it", async () => {
  reset();
  assert.strictEqual((await call(1, "POST", { userId: 1, dailyUsd: 5 })).status, 400);
  assert.strictEqual((await call(1, "POST", { userId: 9999, dailyUsd: 5 })).status, 400);
  assert.strictEqual((await call(1, "POST", { userId: friend.id })).status, 400);
  assert.strictEqual((await call(1, "POST", { userId: friend.id, dailyUsd: 999 })).status, 400);
  assert.strictEqual((await call(friend.id, "POST", { userId: friend.id, dailyUsd: 50 })).status, 403);
  assert.strictEqual(userCap(friend.id), null);
});
