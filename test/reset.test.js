// Tests for "Start fresh" (reset.js and POST /api/reset): all my learning data is deleted,
// the AI cost log and other users' data are kept. In-memory database, fake AI, no API calls.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { resetUserData, TABLES } = require("../reset");
const { server } = require("../server");

db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (2)"); // a second user, whose data must stay

// One row in every table for a user, plus one AI call.
function fill(userId) {
  const d = "2026-10-11";
  db.prepare("INSERT INTO events (user_id, pattern, sentence, outcome, session_id, source, date) VALUES (?, 'articles', 's', 'error', 'x', 'task', ?)").run(userId, d);
  db.prepare("INSERT INTO warmups (id, user_id, created_at, items) VALUES (?, ?, ?, '[]')").run("w" + userId, userId, d);
  db.prepare("INSERT INTO daily_warmups (id, user_id, day, created_at, items) VALUES (?, ?, ?, ?, '[]')").run("dw" + userId, userId, d, d);
  db.prepare("INSERT INTO daily_todos (user_id, day, level, created_at, items) VALUES (?, ?, 'C1', ?, '[]')").run(userId, d, d);
  db.prepare("INSERT INTO analyses (user_id, session_id, band, date) VALUES (?, 'x', 'B2', ?)").run(userId, d);
  db.prepare("INSERT INTO profile (user_id, target_level, goal) VALUES (?, 'C1', 'General')").run(userId);
  db.prepare("INSERT INTO task_attempts (user_id, task_id, skill_id, topic, text, passed, date) VALUES (?, 't', 'k', 'p', 'x', 1, ?)").run(userId, d);
  db.prepare("INSERT INTO task_reveals (user_id, task_id, date) VALUES (?, 't', ?)").run(userId, d);
  db.prepare("INSERT INTO task_practice (user_id, task_id, date) VALUES (?, 't', ?)").run(userId, d);
  const phrase = db.prepare("INSERT INTO word_bank (user_id, phrase, phrase_key, source, saved_at) VALUES (?, 'a', 'a', 'core', ?)").run(userId, d);
  db.prepare("INSERT INTO phrase_uses (user_id, phrase_id, session_id, source, sentence, correct, date) VALUES (?, ?, 't', 'task', 's', 1, ?)").run(userId, phrase.lastInsertRowid, d);
  db.prepare("INSERT INTO skill_uses (user_id, skill_id, session_id, evidence, date) VALUES (?, 'k', 'x', 'e', ?)").run(userId, d);
  db.prepare("INSERT INTO word_answers (user_id, word_id, game, correct, date) VALUES (?, 'up-x', 'pick', 1, ?)").run(userId, d);
  db.prepare("INSERT INTO own_topic_words (user_id, topic_key, topic, words, date) VALUES (?, 'k', 'k', '[]', ?)").run(userId, d);
  db.prepare("INSERT INTO more_topic_words (user_id, level, topic_key, topic, set_no, words, date) VALUES (?, 'C1', 'k', 'k', 1, '[]', ?)").run(userId, d);
  db.prepare("INSERT INTO topic_ideas (user_id, topic_key, topic, ideas, date) VALUES (?, 'k', 'k', '{}', ?)").run(userId, d);
  db.prepare("INSERT INTO plan_checks (user_id, text, result, date) VALUES (?, 'x', '{}', ?)").run(userId, d);
  db.prepare("INSERT INTO reasoning_events (user_id, source, skill_id, item_id, move, fault, quote, task_id, date) VALUES (?, 'task', 'k', 'i', 'chain', 'jump', 'q', 't', ?)").run(userId, d);
  db.prepare("INSERT INTO think_checks (user_id, task_id, notes, result, date) VALUES (?, 'k|t', '[]', '{}', ?)").run(userId, d);
  const practiceSet = db.prepare("INSERT INTO practice_sets (user_id, move, skill_id, item_id, source, items, status, created_at) VALUES (?, 'so_what', 'k', 'i', 'fixed', '{}', 'started', ?)").run(userId, d);
  db.prepare("INSERT INTO practice_answers (user_id, set_id, step, item_index, easier, answer, verdict, line, date) VALUES (?, ?, 'spot', 0, 0, '1', 'right', 'x', ?)").run(userId, practiceSet.lastInsertRowid, d);
  db.prepare("INSERT INTO placement (user_id, status, date) VALUES (?, 'skipped', ?)").run(userId, d);
  db.prepare("INSERT INTO level_checks (user_id, question, text, result, band, date) VALUES (?, 'q', 'x', '{}', 'solid B2', ?)").run(userId, d);
  db.prepare("INSERT INTO ai_calls (user_id, purpose, model, input_tokens, output_tokens, cost_usd, success) VALUES (?, 'task_check', 'm', 1, 1, 0.01, 1)").run(userId);
  db.prepare("INSERT INTO usage_log (user_id, created_at, kind, name, details) VALUES (?, ?, 'quality', 'tidied', '{}')").run(userId, d);
}

const count = (table, userId) => db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`).get(userId).n;

test("every table with learning data is in the reset list (only users, clerk_accounts, contact_messages, ai_calls, app_settings, usage_log and migrations are kept)", () => {
  const all = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name);
  const kept = all.filter((name) => !TABLES.includes(name)).sort();
  assert.deepStrictEqual(kept, ["ai_calls", "app_settings", "clerk_accounts", "contact_messages", "migrations", "usage_log", "users"]);
});

test("a reset keeps the link between my Clerk account and my profile (it empties the profile, it does not take it away)", () => {
  db.prepare("INSERT OR IGNORE INTO clerk_accounts (clerk_user_id, user_id, email, created_at) VALUES ('user_me', 1, 'me@example.com', '2026-10-24')").run();
  resetUserData(1);
  assert.strictEqual(count("clerk_accounts", 1), 1);
});

test("a reset deletes my learning data, keeps my cost log and other users' data", () => {
  fill(1);
  fill(2);
  resetUserData(1);
  for (const table of TABLES) {
    assert.strictEqual(count(table, 1), 0, table + " for user 1");
    assert.strictEqual(count(table, 2), 1, table + " for user 2");
  }
  assert.strictEqual(count("ai_calls", 1), 1);
  assert.strictEqual(count("usage_log", 1), 1, "the problem log is kept");
});

test("POST /api/reset empties the data; the app is back at first launch", async () => {
  fill(1);
  await new Promise((resolve) => server.listen(0, resolve));
  const base = "http://localhost:" + server.address().port;
  try {
    const response = await fetch(base + "/api/reset", { method: "POST" });
    assert.strictEqual(response.status, 200);
    assert.deepStrictEqual(await (await fetch(base + "/api/profile")).json(), { profile: null });
    assert.strictEqual(count("task_attempts", 1), 0);
    fill(1);
    assert.strictEqual((await fetch(base + "/api/reset")).status, 404); // only POST resets
    assert.strictEqual(count("task_attempts", 1), 1);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
