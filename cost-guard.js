// Cost guards: the daily limit of checks, the monthly AI budget, what the AI has cost today and
// this month, and the switch that keeps every test away from the real AI.
// They read the ai_calls log (every AI call is saved there with its estimated cost).
// "Today" and "this month" are this computer's calendar day and month, like the ladder.
const db = require("./db");
const { MONTHLY_BUDGET_USD } = require("./config");
const { getLimits, dailyCapFor, userCap } = require("./ai-limits");

// AnalysisError lives in analyze.js, which needs this file too. Reading it only when it is
// needed (not at the top) stops the two files from waiting for each other at start.
function analysisError(message, status) {
  const { AnalysisError } = require("./analyze");
  return new AnalysisError(message, status);
}

// Checks per user per day: task checks, Free write analyses, rewrite feedback, the placement check
// and C1 level checks together.
// Lower it for the SaaS plans later. Failed calls count too, because they are paid for as well.
const DAILY_CHECK_LIMIT = 20;
// The limit for me (AYB, user 1) is off (my request, 2026-10-12). Set this to true to limit me too.
const DAILY_LIMIT_ON = false;
// Everyone else always has the limit (my request, 2026-10-24): anyone may create an account, and every
// check runs on my AI key.
const OWNER_USER_ID = 1;

// Does the daily limit apply to this user? Not to a person whose dollar cap the admin chose: that cap is their only limit.
function dailyLimitOn(userId) {
  return DAILY_LIMIT_ON || (userId !== OWNER_USER_ID && userCap(userId) === null);
}
// The monthly budget is off too (my request, 2026-10-13): checks are never paused for cost
// while I am the only user. The code stays: set this to true to turn it back on. A fake-AI test
// server turns it on by setting BETTERWRITE_BUDGET_USD (see monthlyBudgetOn), so the "paused" note
// can still be tested.
const MONTHLY_BUDGET_ON = false;
const CHECK_PURPOSES = ["task_check", "essay_analysis", "task_rewrite", "placement_check", "level_check", "learn_sentence", "practice_set", "practice_judge"];

// ai_calls.created_at is SQLite's datetime('now'): UTC, as "YYYY-MM-DD HH:MM:SS".
// This turns a moment into the same format, so the two can be compared as text.
function toSqliteTime(date) {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

// The first moment of my local day and month, in the ai_calls format.
function startOfDay(now) {
  return toSqliteTime(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
}
function startOfMonth(now) {
  return toSqliteTime(new Date(now.getFullYear(), now.getMonth(), 1));
}

// How many checks I have used today.
function checksToday(userId, now = new Date()) {
  const marks = CHECK_PURPOSES.map(() => "?").join(", ");
  return db
    .prepare("SELECT COUNT(*) AS n FROM ai_calls WHERE user_id = ? AND created_at >= ? AND purpose IN (" + marks + ")")
    .get(userId, startOfDay(now), ...CHECK_PURPOSES).n;
}

// Call before a check. Throws a calm message (no AI call) once today's checks are used up.
// Does nothing while the limit is off for this user (on = dailyLimitOn(userId); tests pass true or false).
// The monthly budget is checked here too (while it is on), so the routes refuse before any work.
function checkDailyLimit(userId, now = new Date(), on = dailyLimitOn(userId), budgetOn = monthlyBudgetOn()) {
  checkMonthlyBudget(analysisError, now, monthlyBudget(), budgetOn);
  if (on && checksToday(userId, now) >= DAILY_CHECK_LIMIT) {
    throw analysisError(
      "You have used today's " + DAILY_CHECK_LIMIT + " checks. Your writing stays here, so check it again tomorrow.",
      429
    );
  }
}

// Caps for everyone except me (AYB, user 1). Called by getClient() in analyze.js right before every AI call
// of every kind, so no route can forget it. Throws a calm message (no AI call) when:
// - the pause switch is on (the admin's switch in Settings, or the Fly setting AI_PAUSED=1),
// - this person's AI calls today already cost their daily cap (the general one, or the one the admin chose for them),
// - all other people's calls this month together already cost the monthly cap.
// The caps come from ai-limits.js (saved by the admin, else the Fly settings, else config.js).
// limits = { paused, dailyUsd, monthlyUsd } replaces them (tests).
function checkPublicLimits(userId, now = new Date(), limits = {}) {
  if (userId === OWNER_USER_ID) return;
  const saved = getLimits();
  const paused = limits.paused !== undefined ? limits.paused : saved.paused;
  const dailyUsd = limits.dailyUsd !== undefined ? limits.dailyUsd : dailyCapFor(userId);
  const monthlyUsd = limits.monthlyUsd !== undefined ? limits.monthlyUsd : saved.monthlyUsd;
  if (paused) throw analysisError("The AI help is paused for a short while. Your writing stays here. Please try again later.", 429);
  const spent = db
    .prepare("SELECT COALESCE(SUM(cost_usd), 0) AS usd FROM ai_calls WHERE user_id = ? AND created_at >= ?")
    .get(userId, startOfDay(now)).usd;
  if (spent >= dailyUsd) {
    throw analysisError("You have used today's AI help. Your writing stays here, so come back tomorrow.", 429);
  }
  if (publicSpend(now).monthUsd >= monthlyUsd) {
    throw analysisError("BetterWrite has used its AI help for this month. Your writing stays here. It starts again on " + resumesText(now) + ".", 429);
  }
}

// What everyone except me has spent: today, this month, and how many people used the AI today.
function publicSpend(now = new Date()) {
  const sum = (since) =>
    db.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS usd FROM ai_calls WHERE user_id != ? AND created_at >= ?").get(OWNER_USER_ID, since).usd;
  const people = db
    .prepare("SELECT COUNT(DISTINCT user_id) AS n FROM ai_calls WHERE user_id != ? AND created_at >= ?")
    .get(OWNER_USER_ID, startOfDay(now)).n;
  return { todayUsd: sum(startOfDay(now)), monthUsd: sum(startOfMonth(now)), peopleToday: people };
}

// The day the monthly cap starts again, as people read it: "1 Nov".
function resumesText(now = new Date()) {
  const [, month, day] = budgetResumes(now).split("-").map(Number);
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return day + " " + names[month - 1];
}

// Tests must never reach the real AI, even when a key is in .env. This is true under
// "node --test" (it sets NODE_TEST_CONTEXT, or --test is in the arguments) and when
// BETTERWRITE_FAKE_AI=1 (playwright.config.js sets it for the browser tests' servers).
// Then the AI client has no way to the internet (see getClient() in analyze.js).
function fakeAiOnly() {
  return process.env.BETTERWRITE_FAKE_AI === "1" || Boolean(process.env.NODE_TEST_CONTEXT) || process.execArgv.includes("--test");
}

// This month's budget in dollars: MONTHLY_BUDGET_USD in config.js. Only a test server may set
// another one (BETTERWRITE_BUDGET_USD), to show the "budget used" message without spending money.
function monthlyBudget() {
  const fromEnv = process.env.BETTERWRITE_BUDGET_USD;
  if (fakeAiOnly() && fromEnv !== undefined && fromEnv !== "" && Number.isFinite(Number(fromEnv))) return Number(fromEnv);
  return MONTHLY_BUDGET_USD;
}

// Is the monthly budget on? MONTHLY_BUDGET_ON, or a fake-AI test server that sets a budget.
function monthlyBudgetOn() {
  const fromEnv = process.env.BETTERWRITE_BUDGET_USD;
  return MONTHLY_BUDGET_ON || (fakeAiOnly() && fromEnv !== undefined && fromEnv !== "");
}

// What every AI call logged this month cost together. All users count, because the budget
// protects the one provider bill. Test runs count too: they are paid for.
function monthCostUsd(now = new Date()) {
  return db.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS usd FROM ai_calls WHERE created_at >= ?").get(startOfMonth(now)).usd;
}

function budgetMessage(budget) {
  return "This month's AI budget of $" + budget.toFixed(2) + " is used. Your writing stays here.";
}

// The first day of next month, as "YYYY-MM-DD" in my local time: the day the budget starts again.
// The pages write it as "1 Nov" (public/budget-banner.js).
function budgetResumes(now = new Date()) {
  const first = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return first.getFullYear() + "-" + String(first.getMonth() + 1).padStart(2, "0") + "-01";
}

// Call right before every AI call. Throws a calm message (no AI call) once this month's cost has
// reached the budget. makeError(message, status) builds the error type the caller's route knows.
// Does nothing while the budget is off (on = monthlyBudgetOn(); tests pass true).
function checkMonthlyBudget(makeError = analysisError, now = new Date(), budget = monthlyBudget(), on = monthlyBudgetOn()) {
  if (on && monthCostUsd(now) >= budget) throw makeError(budgetMessage(budget), 429);
}

// For the Settings page and the "checks are paused" note on the writing pages:
// { todayUsd, monthUsd, checksToday, dailyLimit, budgetOn, budgetUsd, budgetSpentUsd, budgetReached, budgetResumes }
// (budgetOn false = no monthly cap: budgetReached is always false and Settings shows the cost alone)
// (dailyLimit null = off; budgetSpentUsd is what the budget counts: all users this month;
// budgetReached = the budget is used up, checks are paused until budgetResumes).
// Every logged call counts, including test runs: this is what was spent.
function costSummary(userId, now = new Date(), budgetOn = monthlyBudgetOn()) {
  const total = (since) =>
    db.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS usd FROM ai_calls WHERE user_id = ? AND created_at >= ?").get(userId, since).usd;
  const budgetUsd = monthlyBudget();
  const budgetSpentUsd = monthCostUsd(now);
  return {
    todayUsd: total(startOfDay(now)),
    monthUsd: total(startOfMonth(now)),
    checksToday: checksToday(userId, now),
    dailyLimit: dailyLimitOn(userId) ? DAILY_CHECK_LIMIT : null,
    budgetOn,
    budgetUsd,
    budgetSpentUsd,
    budgetReached: budgetOn && budgetSpentUsd >= budgetUsd,
    budgetResumes: budgetResumes(now),
  };
}

module.exports = {
  checksToday, checkDailyLimit, checkPublicLimits, publicSpend, resumesText, dailyLimitOn, checkMonthlyBudget, monthCostUsd, monthlyBudget, monthlyBudgetOn, budgetMessage, budgetResumes, fakeAiOnly,
  costSummary, toSqliteTime, DAILY_CHECK_LIMIT, DAILY_LIMIT_ON, OWNER_USER_ID, MONTHLY_BUDGET_ON, CHECK_PURPOSES,
};
