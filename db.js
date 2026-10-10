// Opens the SQLite database and makes sure the tables exist.
// All database setup lives in this one file.
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

// The database file lives in the "data" folder (which Git ignores).
const dataFolder = path.join(__dirname, "data");
fs.mkdirSync(dataFolder, { recursive: true });

const db = new DatabaseSync(path.join(dataFolder, "betterwrite.db"));

// Every table in this app has a user_id column.
// "users" is the table that user_id points to.
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    user_id    INTEGER PRIMARY KEY,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

// For now there is only one user: you (user_id = 1).
// "OR IGNORE" means: do nothing if user 1 already exists.
db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (1)");

module.exports = db;
