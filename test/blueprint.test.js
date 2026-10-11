// Tests for the blueprint rules (blueprint.js) and the progress numbers (progress.js).
// No database and no AI: the topic writer is a fake function.
const test = require("node:test");
const assert = require("node:assert");
const { chooseFocus, cleanTopic, buildChallenge, makeBlueprint } = require("../blueprint");
const { bandHistory, patternCounts } = require("../progress");

// A ledger row like the ones summarize() makes. Only the fields we care about need values.
function row(pattern, status, errors, lastSeen = "2026-10-01T00:00:00Z", examples = ["Bad sentence."]) {
  return { pattern, status, errors, lastSeen, examples, correct: 0, avoided: 0, opportunities: errors };
}

test("no focus when the ledger is empty", () => {
  assert.strictEqual(chooseFocus([]), null);
});

test("Retired patterns and 'other' are never the focus", () => {
  const rows = [row("tense_error", "Retired", 9), row("other", "Learning", 20)];
  assert.strictEqual(chooseFocus(rows), null);
});

test("Learning comes before Improving, even with fewer errors", () => {
  const rows = [row("tense_error", "Improving", 10), row("discuss_about", "Learning", 1)];
  assert.strictEqual(chooseFocus(rows).pattern, "discuss_about");
});

test("more errors win inside the same status", () => {
  const rows = [row("discuss_about", "Learning", 2), row("missing_article", "Learning", 5)];
  assert.strictEqual(chooseFocus(rows).pattern, "missing_article");
});

test("a more recent last-seen date breaks a tie in errors", () => {
  const rows = [
    row("discuss_about", "Learning", 3, "2026-09-01T00:00:00Z"),
    row("missing_article", "Learning", 3, "2026-10-05T00:00:00Z"),
  ];
  assert.strictEqual(chooseFocus(rows).pattern, "missing_article");
});

test("a full tie is settled alphabetically, whatever the input order", () => {
  const a = row("missing_article", "Learning", 3);
  const b = row("discuss_about", "Learning", 3);
  assert.strictEqual(chooseFocus([a, b]).pattern, "discuss_about");
  assert.strictEqual(chooseFocus([b, a]).pattern, "discuss_about");
});

test("chooseFocus does not change the rows it is given", () => {
  const rows = [row("missing_article", "Learning", 1), row("discuss_about", "Learning", 5)];
  const copy = JSON.parse(JSON.stringify(rows));
  chooseFocus(rows);
  assert.deepStrictEqual(rows, copy);
});

test("cleanTopic accepts one short line and strips quotes", () => {
  assert.strictEqual(cleanTopic('  "Describe a trip you took."  '), "Describe a trip you took.");
});

test("cleanTopic rejects empty, multi-line, long and non-text answers", () => {
  assert.strictEqual(cleanTopic(""), null);
  assert.strictEqual(cleanTopic("Line one\nLine two"), null);
  assert.strictEqual(cleanTopic("x".repeat(201)), null);
  assert.strictEqual(cleanTopic(undefined), null);
});

test("challenge asks for correct use, says avoiding does not count, and shows the last slip", () => {
  const challenge = buildChallenge(row("discuss_about", "Learning", 2, undefined, ["We discuss about it."]));
  assert.strictEqual(challenge.target, 2);
  assert.match(challenge.text, /Avoiding it does not count/);
  assert.strictEqual(challenge.lastSlip, "We discuss about it.");
});

test("Improving patterns get a harder target than Learning ones", () => {
  assert.ok(buildChallenge(row("a", "Improving", 1)).target > buildChallenge(row("a", "Learning", 1)).target);
});

test("empty ledger: generic blueprint and the AI is not called", async () => {
  let calls = 0;
  const blueprint = await makeBlueprint([], async () => { calls++; return "x"; });
  assert.strictEqual(calls, 0);
  assert.strictEqual(blueprint.focus, null);
  assert.strictEqual(blueprint.frames.length, 3);
  assert.ok(blueprint.topic && blueprint.structure.length > 0 && blueprint.challenge.text);
});

test("the AI only receives the pattern id that code chose", async () => {
  const seen = [];
  const rows = [row("discuss_about", "Learning", 2), row("missing_article", "Learning", 7)];
  const blueprint = await makeBlueprint(rows, async (...args) => { seen.push(args); return "Describe your week."; });
  assert.deepStrictEqual(seen, [["missing_article", null]]);
  assert.strictEqual(blueprint.focus.pattern, "missing_article");
  assert.strictEqual(blueprint.topic, "Describe your week.");
  assert.strictEqual(blueprint.topicSource, "ai");
});

test("Learning shows 4 frames, Improving shows 3 (the help fades)", async () => {
  const learning = await makeBlueprint([row("discuss_about", "Learning", 2)], async () => "T");
  const improving = await makeBlueprint([row("discuss_about", "Improving", 2)], async () => "T");
  assert.strictEqual(learning.frames.length, 4);
  assert.strictEqual(improving.frames.length, 3);
});

test("if the AI fails or answers badly, a built-in topic is used", async () => {
  const rows = [row("discuss_about", "Learning", 2)];
  const failed = await makeBlueprint(rows, async () => { throw new Error("network down"); });
  const bad = await makeBlueprint(rows, async () => "one\ntwo");
  for (const blueprint of [failed, bad]) {
    assert.strictEqual(blueprint.topicSource, "fallback");
    assert.ok(blueprint.topic.length > 0);
    assert.strictEqual(blueprint.focus.pattern, "discuss_about"); // the focus is still chosen by code
  }
});

test("band history is sorted oldest first and has a level number", () => {
  const history = bandHistory([
    { date: "2026-10-03T00:00:00Z", band: "high B1" },
    { date: "2026-10-01T00:00:00Z", band: "low B1" },
  ]);
  assert.deepStrictEqual(history.map((h) => h.band), ["low B1", "high B1"]);
  assert.ok(history[1].level > history[0].level);
});

test("pattern counts list the retired patterns", () => {
  const counts = patternCounts([row("a", "Retired", 0), row("b", "Learning", 1), row("c", "Improving", 1), row("d", "Learning", 1)]);
  assert.deepStrictEqual(counts, { learning: 2, improving: 1, retired: 1, retiredPatterns: ["a"] });
});
