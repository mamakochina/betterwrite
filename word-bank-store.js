// Saves and loads the word bank (the word_bank, phrase_uses and own_topic_words tables in db.js).
// The rules that use these rows live in word-bank.js; this file only reads and writes them.
const db = require("./db");
const { phraseKey } = require("./word-bank");

// coach = a frame I used right in "Fix it together"; stepup = words of the one-step-up version after a pass
const SOURCES = ["core", "skill", "topic", "upgrade", "learn", "coach", "stepup"];

// Saves a phrase. entry = { phrase, meaning?, example?, source, groupId?, skillId?, topic?, upgradeFrom? }.
// The same phrase (any capitals) is only saved once. Returns { entry, alreadySaved }.
function savePhrase(userId, entry, date = new Date().toISOString()) {
  if (typeof entry.phrase !== "string" || entry.phrase.trim() === "") throw new Error("The phrase is empty.");
  if (!SOURCES.includes(entry.source)) throw new Error("Unknown source: " + entry.source);
  const key = phraseKey(entry.phrase);
  const before = findPhraseRow(userId, key);
  if (before) return { entry: toEntry(before, []), alreadySaved: true };
  db.prepare(
    `INSERT INTO word_bank (user_id, phrase, phrase_key, meaning, example, source, group_id, skill_id, topic, saved_at, upgrade_from)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    userId,
    entry.phrase.trim(),
    key,
    entry.meaning || "",
    entry.example || "",
    entry.source,
    entry.groupId || null,
    entry.skillId || null,
    entry.topic || null,
    date,
    entry.upgradeFrom || ""
  );
  return { entry: toEntry(findPhraseRow(userId, key), []), alreadySaved: false };
}

function findPhraseRow(userId, key) {
  return db.prepare("SELECT * FROM word_bank WHERE user_id = ? AND phrase_key = ?").get(userId, key);
}

function toEntry(row, uses) {
  return {
    id: row.id,
    phrase: row.phrase,
    meaning: row.meaning,
    example: row.example,
    source: row.source,
    groupId: row.group_id,
    skillId: row.skill_id,
    topic: row.topic,
    savedAt: row.saved_at,
    upgradeFrom: row.upgrade_from,
    uses,
  };
}

// My whole bank, oldest saved first. Each entry has its uses, oldest first:
// [{ sessionId, source, sentence, correct, date }].
function getBank(userId) {
  const uses = db.prepare("SELECT * FROM phrase_uses WHERE user_id = ? ORDER BY date, id").all(userId);
  return db
    .prepare("SELECT * FROM word_bank WHERE user_id = ? ORDER BY saved_at, id")
    .all(userId)
    .map((row) =>
      toEntry(
        row,
        uses
          .filter((u) => u.phrase_id === row.id)
          .map((u) => ({ sessionId: u.session_id, source: u.source, sentence: u.sentence, correct: u.correct === 1, date: u.date }))
      )
    );
}

// Old saved upgrades have no upgrade_from. Fill each empty one once from the task tries whose
// word upgrade ("to") is that phrase. attempts = getAttempts(userId).
function fillUpgradeFrom(userId, attempts) {
  const empty = db.prepare("SELECT id, phrase_key FROM word_bank WHERE user_id = ? AND upgrade_from = '' AND source IN ('upgrade', 'core')").all(userId);
  const update = db.prepare("UPDATE word_bank SET upgrade_from = ? WHERE id = ?");
  for (const row of empty) {
    for (const attempt of attempts) {
      const list = attempt.result && Array.isArray(attempt.result.word_upgrade) ? attempt.result.word_upgrade : [];
      const found = list.find((u) => typeof u.to === "string" && phraseKey(u.to) === row.phrase_key && u.from);
      if (found) {
        update.run(found.from, row.id);
        break;
      }
    }
  }
}

// Saves the phrases I used in one checked try. uses = [{ phraseId, sentence, correct }].
function savePhraseUses(userId, sessionId, source, uses, date = new Date().toISOString()) {
  const insert = db.prepare(
    "INSERT INTO phrase_uses (user_id, phrase_id, session_id, source, sentence, correct, date) VALUES (?, ?, ?, ?, ?, ?, ?)"
  );
  for (const use of uses) insert.run(userId, use.phraseId, sessionId, source, use.sentence, use.correct ? 1 : 0, date);
}

// The saved words for one of my own topics ([{ phrase, meaning }]), or null.
function getOwnTopicWords(userId, topic) {
  const row = db.prepare("SELECT words FROM own_topic_words WHERE user_id = ? AND topic_key = ?").get(userId, phraseKey(topic));
  return row ? JSON.parse(row.words) : null;
}

function saveOwnTopicWords(userId, topic, words, date = new Date().toISOString()) {
  db.prepare("INSERT OR IGNORE INTO own_topic_words (user_id, topic_key, topic, words, date) VALUES (?, ?, ?, ?, ?)").run(
    userId,
    phraseKey(topic),
    topic,
    JSON.stringify(words),
    date
  );
}

// The extra sets of "More words" for a topic at a level, set 1 first: [[{ phrase, meaning }], ...].
// Only the sets in a row from set 1 count (a gap never happens, but would end the list).
function getMoreTopicWords(userId, level, topic) {
  const rows = db
    .prepare("SELECT set_no, words FROM more_topic_words WHERE user_id = ? AND level = ? AND topic_key = ? ORDER BY set_no")
    .all(userId, level, phraseKey(topic));
  const sets = [];
  for (const row of rows) {
    if (row.set_no !== sets.length + 1) break;
    sets.push(JSON.parse(row.words));
  }
  return sets;
}

// Saves one extra set. The first one saved for a set number stays (two quick presses never
// give two different sets 2).
function saveMoreTopicWords(userId, level, topic, setNo, words, date = new Date().toISOString()) {
  db.prepare("INSERT OR IGNORE INTO more_topic_words (user_id, level, topic_key, topic, set_no, words, date) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
    userId,
    level,
    phraseKey(topic),
    topic,
    setNo,
    JSON.stringify(words),
    date
  );
}

module.exports = { savePhrase, getBank, fillUpgradeFrom, savePhraseUses, getOwnTopicWords, saveOwnTopicWords, getMoreTopicWords, saveMoreTopicWords };
