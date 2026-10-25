// Tests for the cost guards in cost-guard.js: the daily limit of checks and the cost totals.
// Uses a temporary in-memory database, so your real data is never touched. No AI calls.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { checksToday, checkDailyLimit, dailyLimitOn, costSummary, budgetResumes, toSqliteTime, DAILY_CHECK_LIMIT, DAILY_LIMIT_ON } = require("../cost-guard");
const LIMIT_SHOWN = DAILY_LIMIT_ON ? DAILY_CHECK_LIMIT : null;
const { MONTHLY_BUDGET_USD } = require("../config");

db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (2)"); // a second user, to check calls are not mixed

// Noon on 11 October 2026, in this computer's time zone.
const NOW = new Date(2026, 9, 11, 12, 0, 0);

// Logs one fake AI call at a given moment.
function logCall(when, purpose = "task_check", costUsd = 0.01, userId = 1) {
  db.prepare(
    "INSERT INTO ai_calls (user_id, created_at, purpose, model, input_tokens, output_tokens, cost_usd, success) VALUES (?, ?, ?, 'm', 1, 1, ?, 1)"
  ).run(userId, toSqliteTime(when), purpose, costUsd);
}

function clear() {
  db.exec("DELETE FROM ai_calls");
}

test("task checks, essay analyses and rewrite feedback count as checks; hints and test runs do not", () => {
  clear();
  logCall(new Date(2026, 9, 11, 9, 0), "task_check");
  logCall(new Date(2026, 9, 11, 10, 0), "essay_analysis");
  logCall(new Date(2026, 9, 11, 10, 15), "task_rewrite");
  logCall(new Date(2026, 9, 11, 10, 30), "task_hint");
  logCall(new Date(2026, 9, 11, 11, 0), "test_run");
  assert.strictEqual(checksToday(1, NOW), 3);
});

test("checks from yesterday (my local day) and from other users do not count", () => {
  clear();
  logCall(new Date(2026, 9, 10, 23, 59));
  logCall(new Date(2026, 9, 11, 0, 0));
  logCall(new Date(2026, 9, 11, 9, 0), "task_check", 0.01, 2);
  assert.strictEqual(checksToday(1, NOW), 1);
});

test("the daily limit (when on) refuses the next check with a calm message", () => {
  clear();
  for (let i = 1; i < DAILY_CHECK_LIMIT; i++) logCall(new Date(2026, 9, 11, 8, 0, i));
  assert.doesNotThrow(() => checkDailyLimit(1, NOW, true));
  logCall(new Date(2026, 9, 11, 9, 0));
  // Off: nothing is refused.
  assert.doesNotThrow(() => checkDailyLimit(1, NOW, false));
  assert.throws(() => checkDailyLimit(1, NOW, true), (error) => {
    assert.strictEqual(error.status, 429);
    assert.match(error.message, /today's 20 checks/);
    return true;
  });
  // Tomorrow it works again.
  assert.doesNotThrow(() => checkDailyLimit(1, new Date(2026, 9, 12, 8, 0), true));
});

test("everyone except me (AYB, user 1) always has the daily limit, since anyone may create an account", () => {
  clear();
  assert.strictEqual(dailyLimitOn(2), true);
  assert.strictEqual(dailyLimitOn(1), DAILY_LIMIT_ON);
  for (let i = 1; i < DAILY_CHECK_LIMIT; i++) logCall(new Date(2026, 9, 11, 8, 0, i), "task_check", 0.01, 2);
  assert.doesNotThrow(() => checkDailyLimit(2, NOW));
  logCall(new Date(2026, 9, 11, 9, 0), "task_check", 0.01, 2);
  assert.throws(() => checkDailyLimit(2, NOW), /today's 20 checks/);
  assert.strictEqual(costSummary(2, NOW).dailyLimit, DAILY_CHECK_LIMIT, "Settings shows the limit to the friend");
  // The same number of checks for me is fine while my own limit is off.
  for (let i = 0; i < DAILY_CHECK_LIMIT; i++) logCall(new Date(2026, 9, 11, 10, 0, i), "task_check", 0.01, 1);
  if (DAILY_LIMIT_ON) assert.throws(() => checkDailyLimit(1, NOW));
  else assert.doesNotThrow(() => checkDailyLimit(1, NOW));
});

test("cost summary: today and this month, every call counts", () => {
  clear();
  logCall(new Date(2026, 8, 30, 12, 0), "task_check", 1); // last month
  logCall(new Date(2026, 9, 1, 0, 0), "essay_analysis", 0.5); // first moment of this month
  logCall(new Date(2026, 9, 10, 12, 0), "test_run", 0.25); // earlier this month
  logCall(new Date(2026, 9, 11, 8, 0), "task_check", 0.02); // today
  logCall(new Date(2026, 9, 11, 9, 0), "task_hint", 0.005); // today
  const summary = costSummary(1, NOW);
  assert.strictEqual(summary.todayUsd.toFixed(3), "0.025");
  assert.strictEqual(summary.monthUsd.toFixed(3), "0.775");
  assert.strictEqual(summary.checksToday, 1);
  assert.strictEqual(summary.dailyLimit, LIMIT_SHOWN);
  // The budget line counts this month's calls of every user (one provider bill).
  assert.strictEqual(summary.budgetUsd, MONTHLY_BUDGET_USD);
  assert.strictEqual(summary.budgetSpentUsd.toFixed(3), "0.775");
  assert.strictEqual(summary.budgetReached, false);
});

test("cost summary: the budget is reached at the budget, and says the first day of next month", () => {
  clear();
  logCall(new Date(2026, 9, 3, 12, 0), "task_check", MONTHLY_BUDGET_USD);
  assert.strictEqual(costSummary(1, NOW, false).budgetReached, false); // budget off: never reached
  const summary = costSummary(1, NOW, true);
  assert.strictEqual(summary.budgetReached, true);
  assert.strictEqual(summary.budgetResumes, "2026-11-01");
  // In December the next month is January of the next year.
  assert.strictEqual(budgetResumes(new Date(2026, 11, 20, 12, 0)), "2027-01-01");
});

test("no calls at all: zero cost", () => {
  clear();
  assert.deepStrictEqual(costSummary(1, NOW), { todayUsd: 0, monthUsd: 0, checksToday: 0, dailyLimit: LIMIT_SHOWN, budgetOn: false, budgetUsd: MONTHLY_BUDGET_USD, budgetSpentUsd: 0, budgetReached: false, budgetResumes: "2026-11-01" });
});

// ---- Caps for other users (everyone except me, AYB): dollars per day, one shared pot per month, pause switch ----
const { checkPublicLimits } = require("../cost-guard");
const { DAILY_USER_USD, PUBLIC_MONTHLY_USD } = require("../config");

test("a friend's daily dollar cap refuses the next AI call, whatever kind of call it is", () => {
  clear();
  logCall(new Date(2026, 9, 11, 8, 0), "coach_judge", DAILY_USER_USD - 0.01, 2); // not a "check" purpose, still paid for
  assert.doesNotThrow(() => checkPublicLimits(2, NOW));
  logCall(new Date(2026, 9, 11, 9, 0), "task_hint", 0.01, 2);
  assert.throws(() => checkPublicLimits(2, NOW), (error) => {
    assert.strictEqual(error.status, 429);
    assert.match(error.message, /today's AI help/);
    return true;
  });
  // Tomorrow it works again; yesterday's spending does not count.
  assert.doesNotThrow(() => checkPublicLimits(2, new Date(2026, 9, 12, 8, 0)));
});

test("one friend's spending does not use up another friend's day", () => {
  clear();
  db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (3)");
  logCall(new Date(2026, 9, 11, 8, 0), "essay_analysis", DAILY_USER_USD, 2);
  assert.throws(() => checkPublicLimits(2, NOW));
  assert.doesNotThrow(() => checkPublicLimits(3, NOW));
});

test("the shared monthly pot counts every user except me, and never blocks me", () => {
  clear();
  db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (3)");
  logCall(new Date(2026, 9, 2, 8, 0), "task_check", 500, 1); // my own spending (and tests) never count
  assert.doesNotThrow(() => checkPublicLimits(2, NOW));
  logCall(new Date(2026, 9, 3, 8, 0), "task_check", PUBLIC_MONTHLY_USD, 3);
  assert.throws(() => checkPublicLimits(2, NOW), (error) => {
    assert.strictEqual(error.status, 429);
    assert.match(error.message, /this month/);
    assert.match(error.message, /1 Nov/);
    return true;
  });
  assert.doesNotThrow(() => checkPublicLimits(1, NOW), "I am never blocked by the shared pot");
  assert.doesNotThrow(() => checkPublicLimits(2, new Date(2026, 10, 1, 8, 0)), "a new month starts again");
});

test("the pause switch stops the AI for everyone except me", () => {
  clear();
  assert.throws(() => checkPublicLimits(2, NOW, { paused: true }), /paused/);
  assert.doesNotThrow(() => checkPublicLimits(1, NOW, { paused: true }));
  assert.doesNotThrow(() => checkPublicLimits(2, NOW, { paused: false }));
});

test("the caps can be changed with the limits argument (the real ones come from config or Fly settings)", () => {
  clear();
  logCall(new Date(2026, 9, 11, 8, 0), "task_check", 0.1, 2);
  assert.throws(() => checkPublicLimits(2, NOW, { dailyUsd: 0.05 }));
  assert.doesNotThrow(() => checkPublicLimits(2, NOW, { dailyUsd: 0.5 }));
  assert.throws(() => checkPublicLimits(2, NOW, { monthlyUsd: 0.1 }));
});
