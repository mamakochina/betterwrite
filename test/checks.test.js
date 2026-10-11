const test = require("node:test");
const assert = require("node:assert");
const { findWritingIssues, rulesToSkip } = require("../public/checks");

// Which rules fired, and the exact text they underlined.
function run(text, skip) {
  return findWritingIssues(text, skip).map((i) => i.rule + ":" + text.slice(i.start, i.end));
}
function only(rule, text, skip) {
  return run(text, skip).filter((r) => r.startsWith(rule + ":"));
}

test("discuss about: finds it, in any form", () => {
  assert.deepStrictEqual(only("discuss_about", "We discuss about it."), ["discuss_about:discuss about"]);
  assert.deepStrictEqual(only("discuss_about", "He discussed about it. Discussing  about it."), [
    "discuss_about:discussed about",
    "discuss_about:Discussing  about",
  ]);
});
test("discuss about: ignores correct use", () => {
  assert.deepStrictEqual(only("discuss_about", "We discuss the topic. Let us talk about it."), []);
  assert.deepStrictEqual(only("discuss_about", "A discussion about it."), []);
});

test("people is/was: finds both", () => {
  assert.deepStrictEqual(only("people_is", "People is happy. Many people was late."), [
    "people_is:People is",
    "people_is:people was",
  ]);
});
test("people is/was: ignores are/were and other words", () => {
  assert.deepStrictEqual(only("people_is", "People are happy. People were late. The peoples is old."), []);
  assert.deepStrictEqual(only("people_is", "A person is happy."), []);
});

test("I think: warns at 3 or more, marks all of them", () => {
  const text = "I think it is fine. I think so. Maybe I think again.";
  assert.deepStrictEqual(only("i_think", text), ["i_think:I think", "i_think:I think", "i_think:I think"]);
});
test("I think: quiet at 2, and ignores other words", () => {
  assert.deepStrictEqual(only("i_think", "I think it is fine. I think so."), []);
  assert.deepStrictEqual(only("i_think", "I thinking. I think. I thinks. They think. I think"), []);
});

test("repeated openers: 3 in a row", () => {
  const text = "The dog ran. The cat sat. The bird flew. A fish swam.";
  assert.deepStrictEqual(only("openers", text), ["openers:The", "openers:The", "openers:The"]);
});
test("repeated openers: quiet at 2, or when not in a row", () => {
  assert.deepStrictEqual(only("openers", "The dog ran. The cat sat. A bird flew."), []);
  assert.deepStrictEqual(only("openers", "The dog ran. A cat sat. The bird flew. A fish swam. The end."), []);
});
test("repeated openers: ignores case and works across new lines", () => {
  assert.strictEqual(only("openers", "so one.\nSo two.\nSO three.").length, 3);
});
test("repeated openers: a sentence that starts with a number breaks the run", () => {
  assert.deepStrictEqual(only("openers", "We ran. We sat. 5 birds flew. We swam."), []);
});

test("good/very: 3 or more of the same word", () => {
  assert.deepStrictEqual(only("good_very", "Very big. Very small. Very old."), [
    "good_very:Very",
    "good_very:Very",
    "good_very:Very",
  ]);
  assert.strictEqual(only("good_very", "good, good and good.").length, 3);
});
test("good/very: quiet below 3, and whole words only", () => {
  assert.deepStrictEqual(only("good_very", "Very good. Very good."), []);
  assert.deepStrictEqual(only("good_very", "goodness, veryfine, goodbye, every day, good-looking"), []);
});

test("clean text gives no issues", () => {
  assert.deepStrictEqual(run("Cities grow fast. Many people are moving there. We should plan well."), []);
  assert.deepStrictEqual(run(""), []);
});

test("skipRules leaves a rule out", () => {
  assert.deepStrictEqual(run("We discuss about it.", ["discuss_about"]), []);
  assert.strictEqual(run("We discuss about it. People is here.", ["discuss_about"]).length, 1);
});

test("rulesToSkip: Improving and Retired switch the rule off", () => {
  const rows = [
    { pattern: "discuss_about", status: "Improving" },
    { pattern: "subject_verb_agreement", status: "Retired" },
    { pattern: "overused_i_think", status: "Learning" },
  ];
  assert.deepStrictEqual(rulesToSkip(rows).sort(), ["discuss_about", "people_is"]);
});
test("rulesToSkip: empty ledger skips nothing, good/very is never skipped", () => {
  assert.deepStrictEqual(rulesToSkip([]), []);
  assert.deepStrictEqual(rulesToSkip([{ pattern: "other", status: "Retired" }]), []);
});
