// Opens the SQLite database and makes sure the tables exist.
// All database setup lives in this one file.
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { PROVIDER_PRICE_FACTOR } = require("./config");
const { applyPriceFactorFix } = require("./price-factor-fix");
const { backfillChecks } = require("./usage-backfill");
const { applyRetagFix } = require("./retag-fix");

// The database file lives in the "data" folder (which Git ignores).
// A hosted copy sets DATA_DIR to its permanent disk (so the database survives updates).
const dataFolder = process.env.DATA_DIR || path.join(__dirname, "data");
fs.mkdirSync(dataFolder, { recursive: true });

// Tests set BETTERWRITE_DB=:memory: so they never touch your real data.
const dbFile = process.env.BETTERWRITE_DB || path.join(dataFolder, "betterwrite.db");
const db = new DatabaseSync(dbFile);

// Every table in this app has a user_id column.
// "users" is the table that user_id points to.
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    user_id    INTEGER PRIMARY KEY,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

// A log of every AI call: how many tokens it used and what it cost.
db.exec(`
  CREATE TABLE IF NOT EXISTS ai_calls (
    id            INTEGER PRIMARY KEY,
    user_id       INTEGER NOT NULL REFERENCES users(user_id),
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    purpose       TEXT NOT NULL,
    model         TEXT NOT NULL,
    input_tokens  INTEGER NOT NULL,
    output_tokens INTEGER NOT NULL,
    cost_usd      REAL,
    success       INTEGER NOT NULL
  )
`);

// The ledger: one row per piece of evidence (see ledger.js for what the values mean).
db.exec(`
  CREATE TABLE IF NOT EXISTS events (
    id         INTEGER PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(user_id),
    pattern    TEXT NOT NULL,
    sentence   TEXT NOT NULL,
    outcome    TEXT NOT NULL,
    session_id TEXT NOT NULL,
    source     TEXT NOT NULL,
    date       TEXT NOT NULL
  )
`);

// "words" = the exact wrong words inside the sentence of an error (empty when not known, as
// for events saved before this column existed). Added to an older database here.
if (!db.prepare("PRAGMA table_info(events)").all().some((column) => column.name === "words")) {
  db.exec("ALTER TABLE events ADD COLUMN words TEXT NOT NULL DEFAULT ''");
}
// "fix" = the right words that replace "words" (empty when not known). Added the same way.
if (!db.prepare("PRAGMA table_info(events)").all().some((column) => column.name === "fix")) {
  db.exec("ALTER TABLE events ADD COLUMN fix TEXT NOT NULL DEFAULT ''");
}

// Warm-ups: the exercises made for one warm-up. "items" is JSON text:
// [{ pattern, original, sentence }]. submitted_at stays empty until I answer.
db.exec(`
  CREATE TABLE IF NOT EXISTS warmups (
    id           TEXT PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users(user_id),
    created_at   TEXT NOT NULL,
    items        TEXT NOT NULL,
    submitted_at TEXT
  )
`);

// The daily warm-up on Today (daily-warmup-store.js): one row per user per day ("day" is the local
// calendar day, "YYYY-MM-DD", so there is at most one warm-up a day). "items" is JSON text:
// [{ n, kind: "find" | "own", pattern, eventId (the old mistake in "events" it came from), sentence,
// words, fix, others, moreSlips, showFix, and once answered: answer, correct, by, note, answeredAt }]. The
// answered items are what the spacing reads. skipped_at stays empty unless I skipped it for the day.
// shown_at = the Today page told the server it drew the card (the "warmup_shown" log row is made then).
db.exec(`
  CREATE TABLE IF NOT EXISTS daily_warmups (
    id         TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(user_id),
    day        TEXT NOT NULL,
    created_at TEXT NOT NULL,
    skipped_at TEXT,
    shown_at   TEXT,
    items      TEXT NOT NULL,
    UNIQUE (user_id, day)
  )
`);
// A database made before shown_at existed (a copy of the first version of this table) gets the column here.
if (!db.prepare("PRAGMA table_info(daily_warmups)").all().some((column) => column.name === "shown_at")) {
  db.exec("ALTER TABLE daily_warmups ADD COLUMN shown_at TEXT");
}

// One row per analysis, so the progress page can show the band over time.
// session_id is the same id the events of that analysis use.
db.exec(`
  CREATE TABLE IF NOT EXISTS analyses (
    id         INTEGER PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(user_id),
    session_id TEXT NOT NULL,
    band       TEXT NOT NULL,
    date       TEXT NOT NULL
  )
`);
// "text" and "result" of a Free write analysis = the checked writing and the whole answer
// (JSON), so the same text sent again gets the same result back without an AI call.
// Empty for analyses saved before these columns existed. Added to an older database here.
for (const column of ["text", "result"]) {
  if (!db.prepare("PRAGMA table_info(analyses)").all().some((c) => c.name === column)) {
    db.exec("ALTER TABLE analyses ADD COLUMN " + column + " TEXT NOT NULL DEFAULT ''");
  }
}

// The profile: the level I want to reach and what I write for. One row per user.
// No row yet = first launch, so the app shows the setup screen.
db.exec(`
  CREATE TABLE IF NOT EXISTS profile (
    user_id      INTEGER PRIMARY KEY REFERENCES users(user_id),
    target_level TEXT NOT NULL,
    goal         TEXT NOT NULL
  )
`);

// Task attempts: one row per check (try) of a task on the Today page (see ladder.js).
// Tries of the same task share a task_id. passed is 1 (meets C1) or 0 (not yet).
// result is the task check's answer as JSON text (filled from build step 3).
db.exec(`
  CREATE TABLE IF NOT EXISTS task_attempts (
    id       INTEGER PRIMARY KEY,
    user_id  INTEGER NOT NULL REFERENCES users(user_id),
    task_id  TEXT NOT NULL,
    skill_id TEXT NOT NULL,
    topic    TEXT NOT NULL,
    text     TEXT NOT NULL,
    passed   INTEGER NOT NULL,
    result   TEXT,
    date     TEXT NOT NULL
  )
`);

// C1 versions I asked to see ("Show me a C1 version"): one row per task. A revealed task is
// closed: no more checks, and it stays not passed.
db.exec(`
  CREATE TABLE IF NOT EXISTS task_reveals (
    id       INTEGER PRIMARY KEY,
    user_id  INTEGER NOT NULL REFERENCES users(user_id),
    task_id  TEXT NOT NULL,
    date     TEXT NOT NULL,
    UNIQUE (user_id, task_id)
  )
`);

// Practice tasks: a passed skill I picked from the ladder to practise again. One row per task.
// Their passes count like any pass, but they never take over today's task (today.js).
db.exec(`
  CREATE TABLE IF NOT EXISTS task_practice (
    id       INTEGER PRIMARY KEY,
    user_id  INTEGER NOT NULL REFERENCES users(user_id),
    task_id  TEXT NOT NULL,
    date     TEXT NOT NULL,
    UNIQUE (user_id, task_id)
  )
`);

// The word bank: phrases I saved (see word-bank.js for the status rules). One row per phrase:
// phrase_key is the phrase in lower case, so the same phrase is never saved twice.
// source says where I saved it: "core" (vocab/C1.json, with its group_id), "skill" (a skill
// card's useful language, with skill_id), "topic" (words for a topic, with topic) or
// "upgrade" (a check's word upgrade); later also "learn" (Learn words) and "coach" (a frame I used
// right in "Fix it together", coach.js).
db.exec(`
  CREATE TABLE IF NOT EXISTS word_bank (
    id         INTEGER PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(user_id),
    phrase     TEXT NOT NULL,
    phrase_key TEXT NOT NULL,
    meaning    TEXT NOT NULL DEFAULT '',
    example    TEXT NOT NULL DEFAULT '',
    source     TEXT NOT NULL,
    group_id   TEXT,
    skill_id   TEXT,
    topic      TEXT,
    saved_at   TEXT NOT NULL,
    upgrade_from TEXT NOT NULL DEFAULT '',
    UNIQUE (user_id, phrase_key)
  )
`);
// "upgrade_from" = the words a saved word upgrade replaced (empty when it is not an upgrade or
// not known). Added to an older database here.
if (!db.prepare("PRAGMA table_info(word_bank)").all().some((column) => column.name === "upgrade_from")) {
  db.exec("ALTER TABLE word_bank ADD COLUMN upgrade_from TEXT NOT NULL DEFAULT ''");
}

// Each time I used a saved phrase in my writing: one row per phrase per checked try.
// session_id is the task id (all tries of a task are one session). correct is 1 when the
// task check said I used it correctly, 0 when not.
db.exec(`
  CREATE TABLE IF NOT EXISTS phrase_uses (
    id         INTEGER PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(user_id),
    phrase_id  INTEGER NOT NULL REFERENCES word_bank(id),
    session_id TEXT NOT NULL,
    source     TEXT NOT NULL,
    sentence   TEXT NOT NULL,
    correct    INTEGER NOT NULL,
    date       TEXT NOT NULL
  )
`);

// Ladder skills I showed in a Free write text (see skill-uses.js): one row per skill per checked
// text. session_id is the Free write check, evidence the words the check quoted as proof. It is
// evidence only: it never changes what is passed or secure on the ladder.
db.exec(`
  CREATE TABLE IF NOT EXISTS skill_uses (
    id         INTEGER PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(user_id),
    skill_id   TEXT NOT NULL,
    session_id TEXT NOT NULL,
    evidence   TEXT NOT NULL,
    date       TEXT NOT NULL
  )
`);

// The Learn words games (see learn-words.js): one row per answer I gave about a word of
// vocab/upgrades-C1.json. word_id is that file's id. correct is 1 or 0. The server checked it.
db.exec(`
  CREATE TABLE IF NOT EXISTS word_answers (
    id      INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(user_id),
    word_id TEXT NOT NULL,
    game    TEXT NOT NULL,
    correct INTEGER NOT NULL,
    date    TEXT NOT NULL
  )
`);

// "Words for this topic" for topics I typed myself: the small model writes the 6 words once,
// and they are kept here and reused. words is JSON text: [{ phrase, meaning }].
db.exec(`
  CREATE TABLE IF NOT EXISTS own_topic_words (
    id        INTEGER PRIMARY KEY,
    user_id   INTEGER NOT NULL REFERENCES users(user_id),
    topic_key TEXT NOT NULL,
    topic     TEXT NOT NULL,
    words     TEXT NOT NULL,
    date      TEXT NOT NULL,
    UNIQUE (user_id, topic_key)
  )
`);

// "More words" under "Words for this topic" (more-topic-words.js): each extra set of 6 new words
// the small model wrote for a topic, per level (C1 or B2), so going back to a set costs nothing.
// set_no = 1 for the first extra set (the first 6 words are not in this table). words is JSON
// text: [{ phrase, meaning }].
db.exec(`
  CREATE TABLE IF NOT EXISTS more_topic_words (
    id        INTEGER PRIMARY KEY,
    user_id   INTEGER NOT NULL REFERENCES users(user_id),
    level     TEXT NOT NULL,
    topic_key TEXT NOT NULL,
    topic     TEXT NOT NULL,
    set_no    INTEGER NOT NULL,
    words     TEXT NOT NULL,
    date      TEXT NOT NULL,
    UNIQUE (user_id, level, topic_key, set_no)
  )
`);

// "Check my plan" on Free write (plan-check.js): my last draft checked against the paragraph
// plan, and the result, so the same text gets it back without a call. One row per user.
db.exec(`
  CREATE TABLE IF NOT EXISTS plan_checks (
    id      INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(user_id),
    text    TEXT NOT NULL,
    result  TEXT NOT NULL,
    date    TEXT NOT NULL,
    UNIQUE (user_id)
  )
`);

// "Before you write" on Free write: the small model's question and ideas for a topic, written
// once per topic and reused. ideas is JSON text: { question, angles: [3 strings] }.
db.exec(`
  CREATE TABLE IF NOT EXISTS topic_ideas (
    id        INTEGER PRIMARY KEY,
    user_id   INTEGER NOT NULL REFERENCES users(user_id),
    topic_key TEXT NOT NULL,
    topic     TEXT NOT NULL,
    ideas     TEXT NOT NULL,
    date      TEXT NOT NULL,
    UNIQUE (user_id, topic_key)
  )
`);

// The placement check (first launch, once): one row per user. status is "done" (I wrote the
// paragraph: topic, text and the AI's result as JSON are kept) or "skipped" (I started at skill 1).
// The skills it showed are saved as passes in task_attempts (placement.js).
db.exec(`
  CREATE TABLE IF NOT EXISTS placement (
    user_id INTEGER PRIMARY KEY REFERENCES users(user_id),
    status  TEXT NOT NULL,
    topic   TEXT,
    text    TEXT,
    result  TEXT,
    date    TEXT NOT NULL
  )
`);

// C1 level checks: one row per essay. band is copied out of result (JSON) for the progress page.
db.exec(`
  CREATE TABLE IF NOT EXISTS level_checks (
    id       INTEGER PRIMARY KEY,
    user_id  INTEGER NOT NULL REFERENCES users(user_id),
    question TEXT NOT NULL,
    text     TEXT NOT NULL,
    result   TEXT NOT NULL,
    band     TEXT NOT NULL,
    date     TEXT NOT NULL
  )
`);

// The problem log (see usage-log.js): what goes wrong and where I get stuck, to improve the
// prompts and the curriculum later. kind = check, action, quality, error or report.
// details is JSON text. A reset ("Start fresh") KEEPS this table, like ai_calls (see reset.js).
db.exec(`
  CREATE TABLE IF NOT EXISTS usage_log (
    id         INTEGER PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(user_id),
    created_at TEXT NOT NULL,
    kind       TEXT NOT NULL,
    name       TEXT NOT NULL,
    skill_id   TEXT,
    task_id    TEXT,
    details    TEXT NOT NULL DEFAULT '{}'
  )
`);
db.exec("CREATE INDEX IF NOT EXISTS usage_log_user_date ON usage_log (user_id, created_at)");

// User 1 is you (AYB). More people can be added (a guest, friends): see people.js.
// "OR IGNORE" means: do nothing if user 1 already exists.
db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (1)");
// "name" = what the profile is called. Added to an older database here; user 1 is AYB.
if (!db.prepare("PRAGMA table_info(users)").all().some((column) => column.name === "name")) {
  db.exec("ALTER TABLE users ADD COLUMN name TEXT NOT NULL DEFAULT ''");
}
db.exec("UPDATE users SET name = 'AYB' WHERE user_id = 1 AND name = ''");

// One-time data fixes that are done: one row each, so none can run twice.
// The app keeps no user data here (no user_id): a fix is done for the whole database.
db.exec(`
  CREATE TABLE IF NOT EXISTS migrations (
    name    TEXT PRIMARY KEY,
    done_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

// Settings the admin changes in the app (ai-limits.js): the AI pause switch, the dollar caps for other people
// and a different daily cap for one chosen person. App-wide, not per user: only the admin can change them.
db.exec(`
  CREATE TABLE IF NOT EXISTS app_settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )
`);

// Costs logged before the provider price factor are multiplied by it, once (price-factor-fix.js).
// The database is copied to data/betterwrite-before-price-factor.db first.
const inMemory = dbFile === ":memory:";
applyPriceFactorFix(db, PROVIDER_PRICE_FACTOR, inMemory ? null : path.join(path.dirname(dbFile), "betterwrite-before-price-factor.db"));

// The tries made before the problem log existed become "check" rows in it, once (usage-backfill.js).
backfillChecks(db);

// Saved mistakes get the tag their wrong and right words show (a preposition saved as an a/an/the mistake), once (retag-fix.js).
applyRetagFix(db);

// Think first on Today (think-check.js): my planning notes for a task and the small model's check of them.
// task_id is the task's id once it has a check, otherwise "<skillId>|<topic>". Several rows per task (at most 5).
db.exec(`
  CREATE TABLE IF NOT EXISTS think_checks (
    id      INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(user_id),
    task_id TEXT NOT NULL,
    notes   TEXT NOT NULL,
    result  TEXT NOT NULL,
    date    TEXT NOT NULL
  )
`);

// The reasoning ledger (reasoning-ledger.js): one row per thinking fault the task check found in a not-yet
// idea item. One session per task: the same fault on the same item of the same task is saved once.
db.exec(`
  CREATE TABLE IF NOT EXISTS reasoning_events (
    id      INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(user_id),
    source  TEXT NOT NULL,
    skill_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    move    TEXT NOT NULL,
    fault   TEXT NOT NULL,
    quote   TEXT NOT NULL,
    task_id TEXT NOT NULL,
    date    TEXT NOT NULL
  )
`);

// Practice for the thinking moves (move-practice-store.js). One row per practice set: the move, the
// checklist item it is about (skill_id + item_id), the task and coach point it came from (null when it
// started on the Practice page), whether the AI tailored it or only the fixed content was used, the items
// (JSON text), and where it stands: "started", "ended" or "ready". One row per answer in a set: the step,
// the item (its place in the set's list) and whether it was an easier item, what I answered (the option
// number for a choice, my sentence for a writing step), the verdict ("right" or "not_yet") and the line.
// The run is rebuilt from these answers (move-practice.js replay()). Practice never changes progress.
db.exec(`
  CREATE TABLE IF NOT EXISTS practice_sets (
    id          INTEGER PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(user_id),
    move        TEXT NOT NULL,
    skill_id    TEXT NOT NULL,
    item_id     TEXT NOT NULL,
    task_id     TEXT,
    point_key   TEXT,
    source      TEXT NOT NULL,
    items       TEXT NOT NULL,
    status      TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    finished_at TEXT
  )
`);
db.exec(`
  CREATE TABLE IF NOT EXISTS practice_answers (
    id         INTEGER PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(user_id),
    set_id     INTEGER NOT NULL REFERENCES practice_sets(id),
    step       TEXT NOT NULL,
    item_index INTEGER NOT NULL,
    easier     INTEGER NOT NULL,
    answer     TEXT NOT NULL,
    verdict    TEXT NOT NULL,
    line       TEXT NOT NULL,
    question   TEXT NOT NULL DEFAULT '',
    date       TEXT NOT NULL
  )
`);
// The question the judge asked after a not-yet answer (the page shows it again after a reload).
if (!db.prepare("PRAGMA table_info(practice_answers)").all().some((column) => column.name === "question")) {
  db.exec("ALTER TABLE practice_answers ADD COLUMN question TEXT NOT NULL DEFAULT ''");
}
db.exec("CREATE INDEX IF NOT EXISTS practice_answers_set ON practice_answers (set_id)");

// The daily to-do on Today (todo-store.js): one list per user, day and level, made on the first visit of the
// day and kept all day ("day" is the local calendar day, "YYYY-MM-DD"). "items" is JSON text: the lines of
// todo.js planDay() ({ key, kind, title, why, minutes, extra, link, ... }); their ticks are worked out again on
// every visit from what I really did, so they are not saved. "off" = the keys of the extras I put aside with
// "Not today" (JSON); "logged" = the keys already logged as done (each "todo_done" row is made once);
// all_done_at = when every line was done (the "todo_all_done" row is made then).
db.exec(`
  CREATE TABLE IF NOT EXISTS daily_todos (
    id          INTEGER PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(user_id),
    day         TEXT NOT NULL,
    level       TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    items       TEXT NOT NULL,
    off         TEXT NOT NULL DEFAULT '[]',
    logged      TEXT NOT NULL DEFAULT '[]',
    all_done_at TEXT,
    UNIQUE (user_id, day, level)
  )
`);

// Sign-in with Clerk (clerk-accounts.js): each Clerk account (a person who signs in) opens one profile in
// "users", so every other table keeps its user_id. clerk_user_id is Clerk's id for the account ("user_2ab...");
// email is the account's checked email when the link was made (PROFILE_EMAILS matches on it, see clerk-accounts.js).
// A profile belongs to at most one account. "Reset all my data" keeps this table: a reset empties a profile,
// it does not take the profile away from its account.
db.exec(`
  CREATE TABLE IF NOT EXISTS clerk_accounts (
    clerk_user_id TEXT PRIMARY KEY,
    user_id       INTEGER NOT NULL UNIQUE REFERENCES users(user_id),
    email         TEXT,
    created_at    TEXT NOT NULL
  )
`);

// Messages from the public Contact us form (contact-messages.js). Not learner data: kept by "Reset all my data".
db.exec(`
  CREATE TABLE IF NOT EXISTS contact_messages (
    id         INTEGER PRIMARY KEY,
    created_at TEXT NOT NULL,
    name       TEXT NOT NULL DEFAULT '',
    email      TEXT NOT NULL DEFAULT '',
    message    TEXT NOT NULL
  )
`);

// B1 and C2 are no longer target levels (2026-10-25): a profile that saved one gets the nearest level that has a
// ladder (B1 -> B2, C2 -> C1), so nobody is left on a choice the pages no longer show. Safe to run every start.
db.exec("UPDATE profile SET target_level = 'B2' WHERE target_level = 'B1'");
db.exec("UPDATE profile SET target_level = 'C1' WHERE target_level = 'C2'");

module.exports = db;
