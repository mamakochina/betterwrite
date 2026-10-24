// Tests for mergeKinder() in today.js: "I think this is right" checks the same text once more and the kinder
// verdict of the two counts (2026-10-24). Pure code, no AI, no database. Run with: npm test
const test = require("node:test");
const assert = require("node:assert");
const { mergeKinder } = require("../today");

const met = (id, extra = {}) => ({ id, verdict: "met", evidence: "e-" + id, reason: "fine: " + id, fault: "", questions: [], ...extra });
const notYet = (id, extra = {}) => ({ id, verdict: "not_yet", evidence: "e-" + id, reason: "weak: " + id, fault: "jump", questions: ["Why?"], ...extra });

function first() {
  return {
    verdicts: [met("a"), notYet("b"), notYet("accuracy")],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [{ title: "Spelling", quote: "recieve" }],
    small_things: [],
    summary: "Fix b.",
    mistakes: [{ pattern: "spelling", words: "recieve", fix: "receive" }],
  };
}

test("a point the second check met is met now, with the second check's words; the rest is untouched", () => {
  const second = { verdicts: [met("a"), met("b", { evidence: "new b", reason: "b works now" }), notYet("accuracy")], on_topic: { verdict: "met" }, summary: "Only a slip left." };
  const { result, flipped } = mergeKinder(first(), second);
  assert.deepStrictEqual(flipped, ["b"]);
  assert.deepStrictEqual(result.verdicts[1], { id: "b", verdict: "met", evidence: "new b", reason: "b works now", fault: "", questions: [] });
  assert.deepStrictEqual(result.verdicts[2], notYet("accuracy"), "both said not yet: the first stays");
  assert.deepStrictEqual(result.verdicts[0], met("a"));
  assert.strictEqual(result.summary, "Only a slip left.", "something flipped: the second check's summary fits the new verdicts");
  assert.deepStrictEqual(result.other_issues, first().other_issues, "the other issues, small things and records are the first check's");
  assert.deepStrictEqual(result.mistakes, first().mistakes);
});

test("kinder, never stricter: a point the first check met stays met whatever the second says", () => {
  const second = { verdicts: [notYet("a"), notYet("b"), notYet("accuracy")], on_topic: { verdict: "not_yet", reason: "Off." }, summary: "Worse." };
  const { result, flipped } = mergeKinder(first(), second);
  assert.deepStrictEqual(flipped, []);
  assert.deepStrictEqual(result.verdicts, first().verdicts);
  assert.deepStrictEqual(result.on_topic, first().on_topic);
  assert.strictEqual(result.summary, "Fix b.", "nothing flipped: the first summary stays");
});

test("on topic flips too, as 'topic'", () => {
  const start = { ...first(), on_topic: { verdict: "not_yet", reason: "Not about shops." } };
  const second = { verdicts: [met("a"), notYet("b"), notYet("accuracy")], on_topic: { verdict: "met", reason: "About shops now." }, summary: "s" };
  const { result, flipped } = mergeKinder(start, second);
  assert.deepStrictEqual(flipped, ["topic"]);
  assert.deepStrictEqual(result.on_topic, { verdict: "met", reason: "About shops now." });
});

test("a not-yet item whose same_as pointed at a point that is met now stands alone", () => {
  const start = { verdicts: [notYet("a"), notYet("b", { same_as: "a" })], on_topic: { verdict: "met" } };
  const second = { verdicts: [met("a"), notYet("b")], on_topic: { verdict: "met" } };
  const { result, flipped } = mergeKinder(start, second);
  assert.deepStrictEqual(flipped, ["a"]);
  assert.strictEqual("same_as" in result.verdicts[1], false);
});

test("the input is never changed; a missing or odd second check changes nothing", () => {
  const start = first();
  const before = JSON.stringify(start);
  const { result, flipped } = mergeKinder(start, null);
  assert.deepStrictEqual(flipped, []);
  assert.deepStrictEqual(result.verdicts, start.verdicts);
  assert.strictEqual(JSON.stringify(start), before);
  assert.deepStrictEqual(mergeKinder(start, { verdicts: "nope" }).flipped, []);
  assert.deepStrictEqual(mergeKinder(null, { verdicts: [met("a")] }).result.verdicts, [], "no first check: nothing to make kinder");
});
