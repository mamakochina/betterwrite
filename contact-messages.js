// The Contact us form (2026-10-25): messages are saved in the app and the admin reads them on the Accounts page. No email
// service, no AI call. The form is public (a visitor does not need to sign in), so it is guarded: size limits, a hidden
// field that only a program fills in, a limit per visitor and a limit per day for everyone.
const db = require("./db");

const MAX_MESSAGE = 2000;
const MIN_MESSAGE = 5;
const MAX_NAME = 60;
const MAX_EMAIL = 120;
const PER_VISITOR = 5; // messages per visitor per hour
const PER_DAY = 100; // messages per day for everyone
const HOUR = 60 * 60 * 1000;

const recent = new Map(); // visitor key -> times of their latest messages

// Only text counts: a number, a list or an object sent by a program is treated as empty (it was saved as "[object Object]").
function clean(value, max) {
  return (typeof value === "string" ? value : "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
}

// { ok: true } (also for a program's message: it is dropped quietly) or { ok: false, status, error } with a calm reason.
function saveMessage(input, visitorKey, now = new Date()) {
  const data = input && typeof input === "object" ? input : {};
  if (clean(data.website, 100)) return { ok: true }; // the hidden field: a person never fills it in
  const message = clean(data.message, MAX_MESSAGE + 1);
  if (message.length < MIN_MESSAGE) return { ok: false, status: 400, error: "Write your message first." };
  if (message.length > MAX_MESSAGE) return { ok: false, status: 400, error: "Please use at most " + MAX_MESSAGE + " letters." };
  const email = clean(data.email, MAX_EMAIL + 1);
  if (email && (email.length > MAX_EMAIL || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) {
    return { ok: false, status: 400, error: "That email address does not look right. Leave it empty if you prefer." };
  }

  forgetOldVisitors(now);
  const times = (recent.get(visitorKey) || []).filter((time) => now.getTime() - time < HOUR);
  if (times.length >= PER_VISITOR) return { ok: false, status: 429, error: "You have sent several messages already. Please try again later." };
  const dayStart = new Date(now.getTime() - 24 * HOUR).toISOString();
  const today = db.prepare("SELECT COUNT(*) AS n FROM contact_messages WHERE created_at >= ?").get(dayStart).n;
  if (today >= PER_DAY) return { ok: false, status: 429, error: "We cannot take more messages today. Please try again tomorrow." };

  db.prepare("INSERT INTO contact_messages (created_at, name, email, message) VALUES (?, ?, ?, ?)")
    .run(now.toISOString(), clean(data.name, MAX_NAME), email, message);
  times.push(now.getTime());
  recent.set(visitorKey, times);
  return { ok: true };
}

// The newest messages first, for the admin.
function listMessages(limit = 100) {
  return db.prepare("SELECT id, created_at AS createdAt, name, email, message FROM contact_messages ORDER BY id DESC LIMIT ?").all(limit);
}

// A visitor whose messages are all more than an hour old is forgotten, so the list does not grow for as long as the
// server runs.
function forgetOldVisitors(now) {
  for (const [key, times] of recent) if (times.every((time) => now.getTime() - time >= HOUR)) recent.delete(key);
}

function forgetVisitors() {
  recent.clear();
}

module.exports = { saveMessage, listMessages, forgetVisitors, MAX_MESSAGE, PER_VISITOR, PER_DAY };
