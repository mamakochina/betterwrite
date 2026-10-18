// The words of the word journey (public/word-journey.js): the same plain words on every page.
const test = require("node:test");
const assert = require("node:assert");
const { journeyLabel } = require("../public/word-journey");
const { savedUpgradeHints, bankPage } = require("../word-bank");

test("journeyLabel: New, Practising (right on N of 2 days), Learned, Owned", () => {
  assert.strictEqual(journeyLabel("new", 0), "New");
  assert.strictEqual(journeyLabel("practising", 1), "Practising · right on 1 of 2 days");
  assert.strictEqual(journeyLabel("practising", 0), "Practising · right on 0 of 2 days");
  assert.strictEqual(journeyLabel("learned", 2), "Learned · you remember it");
  assert.strictEqual(journeyLabel("owned", 2), "Owned · you use it in your writing");
  assert.strictEqual(journeyLabel("learned", 2, true), "Learned");
  assert.strictEqual(journeyLabel("owned", 2, true), "Owned");
});

test("a Learn row is left to the Learn list for the blue underline; a saved upgrade carries its Learn status", () => {
  const learnRow = { id: 1, phrase: "substantial", source: "learn", upgradeFrom: "big", meaning: "large", uses: [] };
  assert.deepStrictEqual(savedUpgradeHints([learnRow]), [], "the list gives it, with its status");
  const upgradeRow = { id: 2, phrase: "considerable", source: "upgrade", upgradeFrom: "a lot of", meaning: "large", uses: [] };
  assert.deepStrictEqual(savedUpgradeHints([upgradeRow], [], () => "practising").map((h) => h.status), ["practising"]);
  assert.strictEqual(savedUpgradeHints([upgradeRow])[0].status, undefined);
});

test("bankPage: a Learn row says 'From Learn' and carries its Learn status; Owned wins", () => {
  const curriculum = { skills: [] };
  const core = { groups: [], items: [] };
  const row = (id, uses) => ({ id, phrase: "word" + id, meaning: "m", example: "", source: "learn", upgradeFrom: "weak", savedAt: "2026-10-01T10:00:00Z", uses });
  const owned = [
    { sessionId: "a", sentence: "x", correct: true, date: "2026-10-01T10:00:00Z" },
    { sessionId: "b", sentence: "y", correct: true, date: "2026-10-03T10:00:00Z" },
  ];
  const page = bankPage([row(1, []), row(2, owned), row(3, [])], curriculum, core, (entry) => (entry.id === 3 ? null : { status: "learning", correctDays: 1 }));
  const byId = (id) => page.mine.find((e) => e.id === id);
  assert.strictEqual(byId(1).from, "From Learn");
  assert.deepStrictEqual(byId(1).learn, { journey: "practising", correctDays: 1 });
  assert.strictEqual(byId(2).learn.journey, "owned");
  assert.strictEqual(byId(3).learn, null);
});
