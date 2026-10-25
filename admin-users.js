// The admin's list of accounts (users.html, 2026-10-25): who uses the app, their level and when they were last active.
// Counts and dates only. It never reads anyone's writing (no text, no sentences, no ledger, no AI answers), and it makes no
// AI call. Only the admin (AYB, people.js isAdmin) may ask for it: admin-users-routes.js.
const db = require("./db");

// SQLite's own dates ("2026-10-25 08:30:00", UTC: users and ai_calls) and the app's ISO dates both become ISO text.
function toIso(value) {
  const text = String(value || "");
  return /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(text) ? text.replace(" ", "T") + "Z" : text;
}

function laterOf(a, b) {
  if (!b) return a;
  if (!a) return b;
  return Date.parse(b) > Date.parse(a) ? b : a;
}

// Newest date per user in one table: Map user_id -> ISO text.
function newestBy(table, column) {
  const map = new Map();
  for (const row of db.prepare("SELECT user_id, MAX(" + column + ") AS newest FROM " + table + " GROUP BY user_id").all()) {
    if (row.newest) map.set(row.user_id, toIso(row.newest));
  }
  return map;
}

function countsBy(sql) {
  return new Map(db.prepare(sql).all().map((row) => [row.user_id, row.n]));
}

// One row per profile, the most recently active first (people who never did anything last).
function listAccounts(now = new Date()) {
  const users = db.prepare(`
    SELECT u.user_id, u.name, u.created_at AS user_created, c.email, c.created_at AS account_created, p.target_level
    FROM users u
    LEFT JOIN clerk_accounts c ON c.user_id = u.user_id
    LEFT JOIN profile p ON p.user_id = u.user_id
  `).all();

  const tries = countsBy("SELECT user_id, COUNT(*) AS n FROM task_attempts GROUP BY user_id");
  const passed = countsBy("SELECT user_id, COUNT(DISTINCT skill_id) AS n FROM task_attempts WHERE passed = 1 GROUP BY user_id");
  const freeWrites = countsBy("SELECT user_id, COUNT(*) AS n FROM analyses GROUP BY user_id");
  const checks = countsBy("SELECT user_id, COUNT(*) AS n FROM ai_calls WHERE success = 1 GROUP BY user_id");
  const newest = [newestBy("task_attempts", "date"), newestBy("analyses", "date"), newestBy("events", "date"),
    newestBy("word_answers", "date"), newestBy("ai_calls", "created_at")];

  const accounts = users.map((user) => {
    let lastActive = null;
    for (const map of newest) lastActive = laterOf(lastActive, map.get(user.user_id));
    return {
      id: user.user_id,
      name: user.name,
      email: user.email || null,
      signedUp: Boolean(user.email) || Boolean(user.account_created),
      joined: user.account_created || toIso(user.user_created) || null,
      level: user.target_level || null,
      lastActive,
      tries: tries.get(user.user_id) || 0,
      skillsPassed: passed.get(user.user_id) || 0,
      freeWrites: freeWrites.get(user.user_id) || 0,
      aiChecks: checks.get(user.user_id) || 0,
    };
  });
  accounts.sort((a, b) => (b.lastActive ? Date.parse(b.lastActive) : -Infinity) - (a.lastActive ? Date.parse(a.lastActive) : -Infinity));

  const week = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  const summary = {
    accounts: accounts.length,
    activeThisWeek: accounts.filter((a) => a.lastActive && Date.parse(a.lastActive) >= week).length,
    joinedThisWeek: accounts.filter((a) => a.joined && Date.parse(a.joined) >= week && a.id !== 1).length,
  };
  return { summary, accounts };
}

module.exports = { listAccounts, toIso };
