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

test("plain text and empty text come back unchanged", () => {
  assert.deepStrictEqual(plainWords("Add a word that softens your claim."), { text: "Add a word that softens your claim.", swapped: [] });
  assert.deepStrictEqual(plainWords(""), { text: "", swapped: [] });
});
