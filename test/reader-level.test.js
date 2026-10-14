// Tests for the English the coach writes in (reader-level.js): it follows my target level.
const test = require("node:test");
const assert = require("node:assert");
const { readerLevel, termsAllowed, languageRules, targetOf, TERMS } = require("../reader-level");

test("I read one level below my target", () => {
  assert.strictEqual(readerLevel("B1"), "A2");
  assert.strictEqual(readerLevel("B2"), "B1");
  assert.strictEqual(readerLevel("C1"), "B2");
  assert.strictEqual(readerLevel("C2"), "C1");
});

test("a profile works like a level, and no profile (or an unknown level) means target C1", () => {
  assert.strictEqual(readerLevel({ targetLevel: "C2", goal: "General" }), "C1");
  assert.strictEqual(readerLevel(null), "B2");
  assert.strictEqual(readerLevel(undefined), "B2");
  assert.strictEqual(readerLevel("Z9"), "B2");
  assert.strictEqual(targetOf({ targetLevel: "B1" }), "B1");
});

test("harder grammar words open up as the level goes up", () => {
  assert.deepStrictEqual(termsAllowed("B1"), []);
  assert.deepStrictEqual(termsAllowed("B2"), TERMS.B1);
  assert.ok(termsAllowed("C1").includes("preposition"));
  assert.ok(!termsAllowed("C1").includes("clause"));
  assert.ok(termsAllowed("C2").includes("clause"));
  assert.ok(termsAllowed("C2").includes("noun"));
});

test("the language rules name the reader level and its style, in one tagged block", () => {
  const rules = languageRules("C1");
  assert.ok(rules.startsWith("<language>\n") && rules.endsWith("\n</language>"));
  assert.ok(rules.includes("at about B2"));
  assert.ok(rules.includes("preposition"), "a B2 reader may see 'preposition'");
  assert.ok(rules.includes("Do not use harder terms"));
  assert.ok(languageRules("C2").includes("Use exact grammar terms"));
  assert.ok(languageRules("B2").includes("The only grammar words you may use are"));
  assert.ok(languageRules("B1").includes("Use no grammar words at all"));
});

test("the rules never change how strictly the AI judges, and keep examples and C1 versions in C1 English", () => {
  for (const level of ["B1", "B2", "C1", "C2"]) {
    const rules = languageRules(level);
    assert.ok(rules.includes("never change how strictly you judge"));
    assert.ok(rules.includes("examples, model sentences or C1 versions, which stay natural C1 English"));
    assert.ok(!rules.includes("target level is"), "the block says how to write, not what to judge");
  }
});
