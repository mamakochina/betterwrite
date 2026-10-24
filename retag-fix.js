// A one-time data fix (24 Oct 2026). Mistakes saved before code checked the tag against the fix (fitTag() in
// patterns.js) may have the wrong one of two close tags: '20 rounds the stadium' -> '20 rounds of the stadium'
// was saved as missing_article although only a preposition changes. This gives every saved mistake whose wrong
// and right words are both known the tag fitTag() says, once.
//
// A row in the "migrations" table remembers that it is done, so it can never run twice.
// db.js runs it every time the app opens the database; after the first time it does nothing.
const { fitTag } = require("./patterns");

const NAME = "events_tag_fits_fix";

// Returns the number of mistakes whose tag changed now, or -1 when it had already been done.
function applyRetagFix(db) {
  if (db.prepare("SELECT 1 FROM migrations WHERE name = ?").get(NAME)) return -1;
  const rows = db.prepare("SELECT id, pattern, words, fix FROM events WHERE outcome = 'error' AND words != '' AND fix != ''").all();
  const update = db.prepare("UPDATE events SET pattern = ? WHERE id = ?");
  let changed = 0;
  // Both steps happen together or not at all.
  db.exec("BEGIN");
  try {
    for (const row of rows) {
      const pattern = fitTag(row.pattern, row.words, row.fix);
      if (pattern === row.pattern) continue;
      update.run(pattern, row.id);
      changed++;
    }
    db.prepare("INSERT INTO migrations (name) VALUES (?)").run(NAME);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return changed;
}

module.exports = { applyRetagFix, NAME };
