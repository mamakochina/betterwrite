// Tests for the "small things" check (small-things.js): pure code, no AI.
const test = require("node:test");
const assert = require("node:assert");
const { findSmallThings, hasBlockingSmallThing } = require("../small-things");

const ids = (text) => findSmallThings(text).map((t) => t.id);

test("clean writing has no small things", () => {
  assert.deepStrictEqual(ids("Working from home may, in some cases, reduce stress."), []);
  assert.deepStrictEqual(ids("Is remote work here to stay?"), []);
  assert.deepStrictEqual(ids("  Leading and trailing spaces are fine.  \n"), []);
});

test("a lowercase start blocks the pass", () => {
  const things = findSmallThings("the rise of the internet has changed work.");
  assert.deepStrictEqual(things.map((t) => [t.id, t.blocking]), [["capital", true]]);
  assert.ok(hasBlockingSmallThing(things));
});

test("a missing full stop, question mark or exclamation mark blocks the pass", () => {
  assert.deepStrictEqual(ids("Remote work has changed how companies treat employees"), ["final_punctuation"]);
  assert.deepStrictEqual(ids("Remote work has changed everything,"), ["final_punctuation"]);
  assert.ok(hasBlockingSmallThing(findSmallThings("No full stop here")));
});

test("quote marks and brackets around the text are skipped", () => {
  assert.deepStrictEqual(ids("“Remote work is here to stay,” one manager said."), []);
  assert.deepStrictEqual(ids("He called it “the new normal.”"), []);
  assert.deepStrictEqual(ids("(Most staff agreed.)"), []);
  assert.deepStrictEqual(ids("“remote work is here to stay.”"), ["capital"]);
});

test("a start with a number is fine", () => {
  assert.deepStrictEqual(ids("2020 changed how many people work."), []);
});

test("double spaces are only a quiet note, never a block", () => {
  const things = findSmallThings("The rise of  the internet has changed work.");
  assert.deepStrictEqual(things.map((t) => [t.id, t.blocking]), [["double_space", false]]);
  assert.strictEqual(hasBlockingSmallThing(things), false);
});

test("the double-space fix names the word before it", () => {
  const [thing] = findSmallThings("The rise of  the internet has changed work.");
  assert.strictEqual(thing.howToFix, "Remove the double space after “of”.");
  // Punctuation after the word is left out of the name.
  const [comma] = findSmallThings("At home,  people work longer hours.");
  assert.strictEqual(comma.howToFix, "Remove the double space after “home”.");
});

test("line breaks between paragraphs are not double spaces", () => {
  assert.deepStrictEqual(ids("First paragraph.\n\nSecond paragraph."), []);
  assert.deepStrictEqual(ids("First paragraph.\r\n\r\nSecond paragraph."), []);
});

test("the sentence from real use gets all three, in order", () => {
  const text = "the rise of  the internet has caused a major shift in how companies treat employees";
  assert.deepStrictEqual(ids(text), ["capital", "final_punctuation", "double_space"]);
  for (const thing of findSmallThings(text)) {
    assert.ok(thing.title && thing.howToFix, "each small thing has a title and a fix");
  }
});

test("empty or missing text has no small things", () => {
  assert.deepStrictEqual(ids(""), []);
  assert.deepStrictEqual(ids("   "), []);
  assert.deepStrictEqual(ids(undefined), []);
  assert.strictEqual(hasBlockingSmallThing(undefined), false);
});
