// The profiles: AYB (user 1), a kept Guest, and friends. Each profile is one row in "users";
// all its learning data lives in the other tables under its user_id.
// Which profile a request is for comes from the cookie "bw_profile" (just the number).
// This is a stopgap for people on my own computer: there are no passwords. The paid version
// will use a managed login instead.
const { AsyncLocalStorage } = require("node:async_hooks");
const db = require("./db");

const GUEST_NAME = "Guest";
const MAX_NAME_LENGTH = 30;
const MAX_PEOPLE = 20;
const COOKIE_NAME = "bw_profile";
const FIRST_USER = 1; // AYB, and the profile used when the cookie says nothing useful

function toPerson(row) {
  return { id: row.user_id, name: row.name, isGuest: row.name === GUEST_NAME };
}

function listPeople() {
  return db.prepare("SELECT user_id, name FROM users ORDER BY user_id").all().map(toPerson);
}

// One profile, or null if there is no such one.
function getPerson(id) {
  const row = db.prepare("SELECT user_id, name FROM users WHERE user_id = ?").get(id);
  return row ? toPerson(row) : null;
}

function nameTaken(name) {
  return db.prepare("SELECT 1 FROM users WHERE lower(name) = lower(?)").get(name) !== undefined;
}

function insertPerson(name) {
  const result = db.prepare("INSERT INTO users (name) VALUES (?)").run(name);
  return getPerson(Number(result.lastInsertRowid));
}

// Makes a new profile. Throws an Error with a message that is safe to show.
function createPerson(rawName) {
  const name = String(rawName ?? "").trim().replace(/\s+/g, " ");
  if (!name) throw new Error("Type a name for the profile.");
  if (name.length > MAX_NAME_LENGTH) throw new Error("Use at most " + MAX_NAME_LENGTH + " letters for the name.");
  if (name.toLowerCase() === GUEST_NAME.toLowerCase()) throw new Error("That name is reserved for the Guest profile.");
  if (nameTaken(name)) throw new Error("There is already a profile with that name.");
  if (listPeople().length >= MAX_PEOPLE) throw new Error("There are at most " + MAX_PEOPLE + " profiles.");
  return insertPerson(name);
}

// One profile found by its name (capitals do not matter), or null.
function findPersonByName(name) {
  const row = db.prepare("SELECT user_id, name FROM users WHERE lower(name) = lower(?)").get(String(name ?? "").trim());
  return row ? toPerson(row) : null;
}

// A new profile for a person who signed in with Clerk (clerk-accounts.js): their first name, made unique
// ("Sara 2") and never "Guest". There is no MAX_PEOPLE here: anyone may create an account, and the daily
// check limit (cost-guard.js) protects the AI money instead.
function createAccountPerson(rawName) {
  const cleaned = String(rawName ?? "").trim().replace(/\s+/g, " ").slice(0, MAX_NAME_LENGTH - 3).trim();
  const base = !cleaned || cleaned.toLowerCase() === GUEST_NAME.toLowerCase() ? "Learner" : cleaned;
  let name = base;
  for (let n = 2; nameTaken(name); n++) name = base + " " + n;
  return insertPerson(name);
}

// The kept guest: found by its name, or made the first time.
function getOrCreateGuest() {
  const row = db.prepare("SELECT user_id, name FROM users WHERE lower(name) = lower(?)").get(GUEST_NAME);
  return row ? toPerson(row) : insertPerson(GUEST_NAME);
}

// The profile number in a Cookie header. An unknown or broken value means AYB.
function userIdFromCookie(header) {
  const match = String(header || "").match(new RegExp("(?:^|;\\s*)" + COOKIE_NAME + "=(\\d+)"));
  const id = match ? Number(match[1]) : NaN;
  return Number.isInteger(id) && getPerson(id) ? id : FIRST_USER;
}

// The Set-Cookie text that makes a profile the active one (kept for a year).
function profileCookie(id) {
  return COOKIE_NAME + "=" + id + "; Path=/; SameSite=Lax; Max-Age=31536000";
}

// The admin is AYB (user 1, the owner): the one profile that sees the AI cost, the Problem log and other
// owner-only data (changed 2026-10-25, at my request). With Clerk sign-in on, that is the account PROFILE_EMAILS
// links to AYB; every other account is an ordinary learner.
function isAdmin(userId = currentUserId()) {
  return userId === FIRST_USER;
}

// Remembers "this request is for user X" for everything that runs because of it, so route
// files do not have to pass the user through every function. Outside a request it is AYB.
const requestUser = new AsyncLocalStorage();

function runAs(userId, work) {
  return requestUser.run(userId, work);
}

function currentUserId() {
  return requestUser.getStore() ?? FIRST_USER;
}

module.exports = {
  GUEST_NAME, MAX_NAME_LENGTH, MAX_PEOPLE, FIRST_USER,
  listPeople, getPerson, createPerson, getOrCreateGuest, findPersonByName, createAccountPerson,
  userIdFromCookie, profileCookie, runAs, currentUserId, isAdmin,
};
