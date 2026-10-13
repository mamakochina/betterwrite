// A one-time data fix (12 Oct 2026). Costs logged in ai_calls before PROVIDER_PRICE_FACTOR
// existed were worked out from the list prices only, about a third too low. This multiplies
// each of them by the factor, once.
//
// A row in the "migrations" table remembers that it is done, so it can never run twice.
// Before the change, the whole database is copied to a backup file (once).
// db.js runs it every time the app opens the database; after the first time it does nothing.
const fs = require("node:fs");

const NAME = "ai_calls_provider_price_factor";

// Returns true when it changed the costs now, false when it had already been done.
// backupPath: where to copy the database first (null for a database in memory, as in tests).
function applyPriceFactorFix(db, factor, backupPath = null) {
  if (db.prepare("SELECT 1 FROM migrations WHERE name = ?").get(NAME)) return false;

  // VACUUM INTO writes a clean copy of the open database. A backup already there is kept.
  if (backupPath && !fs.existsSync(backupPath)) db.prepare("VACUUM INTO ?").run(backupPath);

  // Both steps happen together or not at all.
  db.exec("BEGIN");
  try {
    db.prepare("UPDATE ai_calls SET cost_usd = cost_usd * ? WHERE cost_usd IS NOT NULL").run(factor);
    db.prepare("INSERT INTO migrations (name) VALUES (?)").run(NAME);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return true;
}

module.exports = { applyPriceFactorFix, NAME };
