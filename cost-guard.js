// Cost guards: the daily limit of checks, and what the AI has cost today and this month.
// Both read the ai_calls log (every AI call is saved there with its estimated cost).
// "Today" and "this month" are this computer's calendar day and month, like the ladder.
const db = require("./db");
const { AnalysisError } = require("./analyze");

// Checks per user per day: task checks, Free write analyses, rewrite feedback, the placement check
// and C1 level checks together.
// Lower it for the SaaS plans later. Failed calls count too, because they are paid for as well.
const DAILY_CHECK_LIMIT = 20;
// Off for now (my request, 2026-10-12): no daily limit while I am the only user. The code stays
// for the SaaS plans: set this to true to turn the limit back on.
const DAILY_LIMIT_ON = false;
const CHECK_PURPOSES = ["task_check", "essay_analysis", "task_rewrite", "placement_check", "level_check"];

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
// Does nothing while the limit is off (on = DAILY_LIMIT_ON; tests pass true).
function checkDailyLimit(userId, now = new Date(), on = DAILY_LIMIT_ON) {
  if (on && checksToday(userId, now) >= DAILY_CHECK_LIMIT) {
    throw new AnalysisError(
      "You have used today's " + DAILY_CHECK_LIMIT + " checks. Your writing stays here, so check it again tomorrow.",
      429
    );
  }
}

// For the Settings page: { todayUsd, monthUsd, checksToday, dailyLimit } (dailyLimit null = off).
// Every logged call counts, including test runs: this is what was spent.
function costSummary(userId, now = new Date()) {
  const total = (since) =>
    db.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS usd FROM ai_calls WHERE user_id = ? AND created_at >= ?").get(userId, since).usd;
  return {
    todayUsd: total(startOfDay(now)),
    monthUsd: total(startOfMonth(now)),
    checksToday: checksToday(userId, now),
    dailyLimit: DAILY_LIMIT_ON ? DAILY_CHECK_LIMIT : null,
  };
}

module.exports = { checksToday, checkDailyLimit, costSummary, toSqliteTime, DAILY_CHECK_LIMIT, DAILY_LIMIT_ON };
