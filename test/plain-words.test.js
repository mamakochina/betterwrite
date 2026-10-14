// Tests for the last check on the words the AI writes for me to read (plain-words.js).
const test = require("node:test");
const assert = require("node:assert");
const { plainWords } = require("../plain-words");

test("a grammar word is swapped for plain words, keeping a capital at the start", () => {
  assert.deepStrictEqual(plainWords("The cleft makes the cost stand out."), {
    text: "The 'What ... is' pattern makes the cost stand out.",
    swapped: ["cleft"],
  });
  assert.strictEqual(plainWords("Inversion needs care.").text, "Swapped word order needs care.");
});

test("longer terms go first, and plurals get plain plurals", () => {
  assert.strictEqual(plainWords("Use a cleft sentence or inversions.").text, "Use a 'What ... is' pattern or swapped word orders.");
  assert.strictEqual(plainWords("Your participle clause is good.").text, "Your -ing or -ed phrase is good.");
  assert.strictEqual(plainWords("Both clauses are long.").text, "Both parts of the sentence are long.");
});

test("'a' or 'an' before the word is fixed for the plain words", () => {
  assert.strictEqual(plainWords("You used an inversion.").text, "You used a swapped word order.");
  assert.strictEqual(plainWords("A participle opens it.").text, "An -ing or -ed form opens it.");
});

test("a grammar word that is also in my writing is left alone: the AI is quoting me", () => {
  assert.deepStrictEqual(plainWords("You wrote 'clause' twice.", "Every clause matters."), { text: "You wrote 'clause' twice.", swapped: [] });
});

test("what is swapped follows my level: harder words for a B2 reader, none for a C1 reader", () => {
  // No level: target C1, a B2 reader (the same as before levels counted).
  assert.strictEqual(plainWords("Use a different preposition.").text, "Use a different preposition.");
  assert.strictEqual(plainWords("Your participle clause is good.", "", "C1").text, "Your -ing or -ed phrase is good.");
  // Target C2: a C1 reader gets the real terms.
  assert.deepStrictEqual(plainWords("Your participle clause is good.", "", "C2"), { text: "Your participle clause is good.", swapped: [] });
  // Target B2 or B1: "preposition" is swapped too.
  assert.strictEqual(plainWords("Prepositions are hard.", "", "B2").text, "Small words are hard.");
  assert.strictEqual(plainWords("Use a preposition here.", "", { targetLevel: "B1" }).text, "Use a small word here.");
});

test("plain text and empty text come back unchanged", () => {
  assert.deepStrictEqual(plainWords("Add a word that softens your claim."), { text: "Add a word that softens your claim.", swapped: [] });
  assert.deepStrictEqual(plainWords(""), { text: "", swapped: [] });
});
