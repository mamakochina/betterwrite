// Tests for saving and loading the word bank (word-bank-store.js).
// Uses a temporary in-memory database, so your real data is never touched.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { fillUpgradeFrom, savePhrase, getBank, savePhraseUses, getOwnTopicWords, saveOwnTopicWords, getMoreTopicWords, saveMoreTopicWords } = require("../word-bank-store");

function clear() {
  db.exec("DELETE FROM phrase_uses");
  db.exec("DELETE FROM word_bank");
  db.exec("DELETE FROM own_topic_words");
}

test("a phrase is saved with user_id and comes back with its details", () => {
  clear();
  const saved = savePhrase(1, { phrase: " tend to ", meaning: "usually", example: "Cats tend to sleep.", source: "core", groupId: "hedging" }, "2026-10-11T10:00:00.000Z");
  assert.strictEqual(saved.alreadySaved, false);
  assert.strictEqual(db.prepare("SELECT user_id FROM word_bank").get().user_id, 1);
  assert.deepStrictEqual(getBank(1), [{
    id: saved.entry.id, phrase: "tend to", meaning: "usually", example: "Cats tend to sleep.", source: "core",
    groupId: "hedging", skillId: null, topic: null, savedAt: "2026-10-11T10:00:00.000Z", upgradeFrom: "", uses: [],
  }]);
});

test("the same phrase with other capitals is only saved once", () => {
  clear();
  savePhrase(1, { phrase: "Tend to", source: "skill", skillId: "c1-hedging" });
  const again = savePhrase(1, { phrase: "tend  TO", source: "core", groupId: "hedging" });
  assert.strictEqual(again.alreadySaved, true);
  assert.strictEqual(again.entry.source, "skill"); // the first save is kept
  assert.strictEqual(getBank(1).length, 1);
});

test("an empty phrase or an unknown source is refused", () => {
  clear();
  assert.throws(() => savePhrase(1, { phrase: " ", source: "core" }));
  assert.throws(() => savePhrase(1, { phrase: "tend to", source: "flashcards" }));
});

test("uses are saved per phrase and come back with their entry, oldest first", () => {
  clear();
  const a = savePhrase(1, { phrase: "tend to", source: "core" }, "2026-10-01T10:00:00.000Z").entry;
  const b = savePhrase(1, { phrase: "arguably", source: "core" }, "2026-10-02T10:00:00.000Z").entry;
  savePhraseUses(1, "task-2", "task", [{ phraseId: a.id, sentence: "People tend to agree.", correct: true }], "2026-10-05T10:00:00.000Z");
  savePhraseUses(1, "task-1", "task", [
    { phraseId: a.id, sentence: "They tend to wait.", correct: false },
    { phraseId: b.id, sentence: "Arguably, yes.", correct: true },
  ], "2026-10-04T10:00:00.000Z");
  const bank = getBank(1);
  assert.deepStrictEqual(bank.map((e) => e.phrase), ["tend to", "arguably"]);
  assert.deepStrictEqual(bank[0].uses, [
    { sessionId: "task-1", source: "task", sentence: "They tend to wait.", correct: false, date: "2026-10-04T10:00:00.000Z" },
    { sessionId: "task-2", source: "task", sentence: "People tend to agree.", correct: true, date: "2026-10-05T10:00:00.000Z" },
  ]);
  assert.strictEqual(bank[1].uses.length, 1);
});

test("each user only sees their own bank", () => {
  clear();
  db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (2)");
  savePhrase(1, { phrase: "tend to", source: "core" });
  savePhrase(2, { phrase: "arguably", source: "core" });
  assert.deepStrictEqual(getBank(1).map((e) => e.phrase), ["tend to"]);
  assert.deepStrictEqual(getBank(2).map((e) => e.phrase), ["arguably"]);
});

test("own topic words are saved once per topic (any capitals) and per user", () => {
  clear();
  const words = [{ phrase: "urban farming", meaning: "growing food in cities" }];
  assert.strictEqual(getOwnTopicWords(1, "City gardens"), null);
  saveOwnTopicWords(1, "City gardens", words);
  saveOwnTopicWords(1, "city  GARDENS", [{ phrase: "other", meaning: "other" }]); // kept: the first one
  assert.deepStrictEqual(getOwnTopicWords(1, "city gardens"), words);
  assert.strictEqual(getOwnTopicWords(2, "City gardens"), null);
});

test("More words: each set is saved once per user, level and topic (any capitals), in set order", () => {
  db.exec("DELETE FROM more_topic_words");
  db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (2)");
  const set1 = [{ phrase: "curb emissions", meaning: "make them smaller" }];
  const set2 = [{ phrase: "a green belt", meaning: "land kept free of houses" }];
  assert.deepStrictEqual(getMoreTopicWords(1, "C1", "City gardens"), []);
  saveMoreTopicWords(1, "C1", "City gardens", 1, set1);
  saveMoreTopicWords(1, "C1", "city  GARDENS", 1, [{ phrase: "other", meaning: "other" }]); // kept: the first one
  saveMoreTopicWords(1, "C1", "City gardens", 2, set2);
  assert.deepStrictEqual(getMoreTopicWords(1, "C1", "city gardens"), [set1, set2]);
  assert.deepStrictEqual(getMoreTopicWords(1, "B2", "City gardens"), [], "another level has its own sets");
  assert.deepStrictEqual(getMoreTopicWords(2, "C1", "City gardens"), [], "another user has their own sets");
  assert.strictEqual(db.prepare("SELECT user_id FROM more_topic_words LIMIT 1").get().user_id, 1);
  // A gap (set 4 without set 3) never counts: only the sets in a row from set 1.
  saveMoreTopicWords(1, "C1", "City gardens", 4, set1);
  assert.strictEqual(getMoreTopicWords(1, "C1", "City gardens").length, 2);
});

test("a saved upgrade keeps the words it replaced", () => {
  clear();
  savePhrase(1, { phrase: "sprawling", meaning: "spread out", source: "upgrade", upgradeFrom: "big" });
  assert.strictEqual(getBank(1)[0].upgradeFrom, "big");
});

test("fillUpgradeFrom fills an old empty upgrade once, and leaves other phrases alone", () => {
  clear();
  savePhrase(1, { phrase: "sprawling", source: "upgrade" });
  savePhrase(1, { phrase: "tend to", source: "core", groupId: "hedging" });
  const attempts = [{ result: { word_upgrade: [{ from: "big", to: "Sprawling", meaning: "m" }] } }, { result: null }];
  fillUpgradeFrom(1, attempts);
  assert.deepStrictEqual(getBank(1).map((e) => e.upgradeFrom), ["big", ""]);
  fillUpgradeFrom(1, [{ result: { word_upgrade: [{ from: "large", to: "sprawling", meaning: "m" }] } }]);
  assert.strictEqual(getBank(1)[0].upgradeFrom, "big", "already filled, so not changed");
});
