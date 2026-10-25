// The AI limits for other people, which the admin can change in Settings (admin-limits-routes.js):
// the pause switch, the most one person's AI calls may cost in a day, the most all other people together
// may cost in a month, and a different daily cap for one chosen person.
// cost-guard.js reads them before every AI call (checkPublicLimits).
// Where a value comes from, first found wins: what the admin saved (table app_settings), the Fly setting
// (AI_PAUSED, DAILY_USER_USD, PUBLIC_MONTHLY_USD), the number in config.js.
const db = require("./db");
const { DAILY_USER_USD, PUBLIC_MONTHLY_USD } = require("./config");

// The highest value the admin may save: a typo like 4000 instead of 40 is refused.
const MAX_DAILY_USD = 50;
const MAX_MONTHLY_USD = 1000;
const OWNER_USER_ID = 1;
const USER_CAP_PREFIX = "user_daily_usd:";

function saved(key) {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(key);
  return row ? row.value : null;
}

function numberFrom(savedValue, envName, fallback) {
  if (savedValue !== null && Number.isFinite(Number(savedValue))) return Number(savedValue);
  const fromEnv = process.env[envName];
  if (fromEnv && Number.isFinite(Number(fromEnv)) && Number(fromEnv) >= 0) return Number(fromEnv);
  return fallback;
}

// { paused, dailyUsd, monthlyUsd }. paused is true when the admin paused the AI or the Fly setting AI_PAUSED=1 does.
function getLimits() {
  return {
    paused: saved("ai_paused") === "1" || process.env.AI_PAUSED === "1",
    dailyUsd: numberFrom(saved("daily_user_usd"), "DAILY_USER_USD", DAILY_USER_USD),
    monthlyUsd: numberFrom(saved("public_monthly_usd"), "PUBLIC_MONTHLY_USD", PUBLIC_MONTHLY_USD),
  };
}

// The daily cap the admin chose for one person (raised or lowered), or null when they follow the general cap.
function userCap(userId) {
  const value = saved(USER_CAP_PREFIX + userId);
  return value !== null && Number.isFinite(Number(value)) ? Number(value) : null;
}

// The daily dollar cap that applies to this person today.
function dailyCapFor(userId) {
  const own = userCap(userId);
  return own !== null ? own : getLimits().dailyUsd;
}

function refuse(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function checkMoney(value, name, max) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > max) {
    throw refuse("The " + name + " cap must be a number from 0 to " + max + " dollars.");
  }
}

// Saves the values that are given (each one can come alone). Everything is checked first, so a bad value saves nothing.
function setLimits(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw refuse("Nothing to save.");
  const changes = [];
  if (input.paused !== undefined) {
    if (typeof input.paused !== "boolean") throw refuse("The pause switch must be on or off.");
    changes.push(["ai_paused", input.paused ? "1" : "0"]);
  }
  if (input.dailyUsd !== undefined) {
    checkMoney(input.dailyUsd, "daily", MAX_DAILY_USD);
    changes.push(["daily_user_usd", String(input.dailyUsd)]);
  }
  if (input.monthlyUsd !== undefined) {
    checkMoney(input.monthlyUsd, "monthly", MAX_MONTHLY_USD);
    changes.push(["public_monthly_usd", String(input.monthlyUsd)]);
  }
  if (changes.length === 0) throw refuse("Nothing to save.");
  const put = db.prepare("INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
  for (const [key, value] of changes) put.run(key, value);
  return getLimits();
}

// Gives one person their own daily cap (dailyUsd = a number), or takes it away so they follow the general cap again
// (dailyUsd = null). Only for a real person other than me.
function setUserCap(userId, dailyUsd) {
  if (!Number.isInteger(userId) || userId === OWNER_USER_ID || !db.prepare("SELECT 1 FROM users WHERE user_id = ?").get(userId)) {
    throw refuse("That person was not found.");
  }
  if (dailyUsd === null) {
    db.prepare("DELETE FROM app_settings WHERE key = ?").run(USER_CAP_PREFIX + userId);
    return;
  }
  checkMoney(dailyUsd, "daily", MAX_DAILY_USD);
  db.prepare("INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(USER_CAP_PREFIX + userId, String(dailyUsd));
}

module.exports = { getLimits, setLimits, userCap, dailyCapFor, setUserCap, MAX_DAILY_USD, MAX_MONTHLY_USD };
