// Tests for "More words" (more-topic-words.js): which set comes next, the prompt, and the sets
// saved per user, level and topic. In-memory database and a FAKE small model: no API calls.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { moreWordsForTopic, setToGive, moreWordsSystem, moreWordsUser, MAX_MORE_SETS, MORE_WORDS_ASKED } = require("../more-topic-words");
const { TOPIC_MODEL } = require("../config");

db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (2)");

const word = (phrase) => ({ phrase, meaning: "the meaning of " + phrase });
const FIRST = ["green space", "food miles", "a rooftop garden", "local produce", "urban farming", "seasonal crops"].map(word);
const TOPIC_WORDS = { topics: { "City gardens": FIRST } }; // like vocab/topics-C1.json
const B2 = { level: "B2" };
const C1 = { level: "C1" };

// A fake small model: each call answers 8 new words (set n: "new word n.1" ... "n.8"), and keeps what it was asked.
function fakeModel() {
  const calls = [];
  const ask = async (request, userId) => {
    calls.push({ request, userId });
    const n = calls.length;
    return { words: Array.from({ length: MORE_WORDS_ASKED }, (_, i) => word(`new word ${n} ${"abcdefgh"[i]}`)) };
  };
  return { ask, calls };
}

function clear() {
  db.exec("DELETE FROM more_topic_words");
  db.exec("DELETE FROM own_topic_words");
  db.exec("DELETE FROM usage_log");
}

test("which set comes next: one after the sets made, never a gap, never more than the last", () => {
  assert.strictEqual(MAX_MORE_SETS, 4);
  assert.strictEqual(setToGive(0, 0), 0);
  assert.strictEqual(setToGive(1, 0), 1);
  assert.strictEqual(setToGive(3, 0), 1, "no set 3 before sets 1 and 2");
  assert.strictEqual(setToGive(2, 3), 2, "a set made before");
  assert.strictEqual(setToGive(9, 4), 4);
  assert.strictEqual(setToGive(-2, 1), 0);
});

test("the prompt: the first words' rules for 8 words, and never a word already shown; the level's own words", () => {
  const c1 = moreWordsSystem({ targetLevel: "C1" }, C1);
  assert.ok(c1.includes("Exactly 8 items"));
  assert.ok(c1.includes("<already_shown>") && c1.includes("never one of those"));
  assert.ok(c1.includes("from B2 to C1") && c1.includes("ARGUE"));
  assert.ok(c1.includes('Never write "one\'s", "someone" or "something" inside a phrase.'));
  const b2 = moreWordsSystem({ targetLevel: "B2" }, B2);
  assert.ok(b2.includes("from B1 to B2") && b2.includes("useful B2 words"));
  assert.ok(!b2.includes("C1"), "a B2 learner's prompt never names C1");
  assert.strictEqual(moreWordsUser("City gardens", ["a", "b"]), "<topic>City gardens</topic>\n<already_shown>\n- a\n- b\n</already_shown>");
});

test("More words: set 1 is one small-model call that lists the first 6 words; set 2 lists 12; a set made before is free", async () => {
  clear();
  const model = fakeModel();
  const one = await moreWordsForTopic(TOPIC_WORDS, "City gardens", 1, model.ask, 1, C1);
  assert.strictEqual(one.set, 1);
  assert.strictEqual(one.last, false);
  assert.deepStrictEqual(one.words.map((w) => w.phrase), ["a", "b", "c", "d", "e", "f"].map((l) => "new word 1 " + l), "the first 6 good ones of 8");
  assert.strictEqual(model.calls.length, 1);
  const { request } = model.calls[0];
  assert.strictEqual(request.purpose, "topic_words_more");
  assert.strictEqual(request.model, TOPIC_MODEL);
  assert.ok(FIRST.every((w) => request.user.includes("- " + w.phrase)));

  const two = await moreWordsForTopic(TOPIC_WORDS, "city GARDENS", 2, model.ask, 1, C1);
  assert.strictEqual(two.set, 2);
  assert.strictEqual(model.calls.length, 2);
  assert.ok(one.words.every((w) => model.calls[1].request.user.includes("- " + w.phrase)), "set 2's prompt lists set 1 too");
  assert.strictEqual(model.calls[1].request.user.split("\n- ").length - 1, 12);

  const back = await moreWordsForTopic(TOPIC_WORDS, "City gardens", 1, model.ask, 1, C1);
  assert.deepStrictEqual(back, one);
  const start = await moreWordsForTopic(TOPIC_WORDS, "City gardens", 0, model.ask, 1, C1);
  assert.deepStrictEqual(start, { set: 0, last: false, words: FIRST });
  assert.strictEqual(model.calls.length, 2, "no call for a set made before or for the first words");
});

test("More words: the last set says so; asking past it gives the last set again", async () => {
  clear();
  const model = fakeModel();
  for (let n = 1; n <= MAX_MORE_SETS; n++) {
    const got = await moreWordsForTopic(TOPIC_WORDS, "City gardens", n, model.ask, 1, C1);
    assert.strictEqual(got.set, n);
    assert.strictEqual(got.last, n === MAX_MORE_SETS);
  }
  assert.strictEqual(model.calls.length, MAX_MORE_SETS);
  const past = await moreWordsForTopic(TOPIC_WORDS, "City gardens", MAX_MORE_SETS + 1, model.ask, 1, C1);
  assert.strictEqual(past.set, MAX_MORE_SETS);
  assert.strictEqual(model.calls.length, MAX_MORE_SETS);
});

test("More words: sets are kept per user and per level", async () => {
  clear();
  const model = fakeModel();
  await moreWordsForTopic(TOPIC_WORDS, "City gardens", 1, model.ask, 1, C1);
  await moreWordsForTopic(TOPIC_WORDS, "City gardens", 1, model.ask, 2, C1);
  await moreWordsForTopic(TOPIC_WORDS, "City gardens", 1, model.ask, 1, B2);
  assert.strictEqual(model.calls.length, 3);
  assert.strictEqual(model.calls[1].userId, 2);
  assert.ok(model.calls[2].request.system.includes("useful B2 words"));
});

test("More words: a repeat of a word shown before is dropped; too few new words saves nothing and is logged", async () => {
  clear();
  const repeats = async () => ({ words: [word("Green space"), word("the food miles"), ...["w1", "w2", "w3", "w4", "w5", "w6"].map(word)] });
  const got = await moreWordsForTopic(TOPIC_WORDS, "City gardens", 1, repeats, 1, C1);
  assert.deepStrictEqual(got.words.map((w) => w.phrase), ["w1", "w2", "w3", "w4", "w5", "w6"]);

  const onlyRepeats = async () => ({ words: [...FIRST, ...got.words, word("one new")] });
  await assert.rejects(moreWordsForTopic(TOPIC_WORDS, "City gardens", 2, onlyRepeats, 1, C1), (error) => error.status === 502);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM more_topic_words").get().n, 1, "the failed set 2 is not saved");
  const row = db.prepare("SELECT details FROM usage_log WHERE kind = 'quality' AND name = 'rejected'").get();
  assert.ok(row && JSON.parse(row.details).purpose === "topic_words_more");
});

test("More words for my own topic: the first 6 come from its saved words, then new sets as usual", async () => {
  clear();
  const model = fakeModel();
  db.prepare("INSERT INTO own_topic_words (user_id, topic_key, topic, words, date) VALUES (1, 'night trains', 'night trains', ?, '2026-10-23')").run(JSON.stringify(FIRST));
  const start = await moreWordsForTopic(TOPIC_WORDS, "night trains", 0, model.ask, 1, C1);
  assert.deepStrictEqual(start.words, FIRST);
  const one = await moreWordsForTopic(TOPIC_WORDS, "night trains", 1, model.ask, 1, C1);
  assert.strictEqual(one.set, 1);
  assert.strictEqual(model.calls.length, 1);
  assert.ok(model.calls[0].request.user.startsWith("<topic>night trains</topic>"));
});
