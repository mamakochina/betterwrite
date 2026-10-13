// Tests for public/ledger-order.js: the order of the mistake patterns on My ledger and the
// "Work on this first" pattern on the Progress page. Pure code, no browser.
const test = require("node:test");
const assert = require("node:assert");
const { workOnFirst, firstToWorkOn, patternTitle } = require("../public/ledger-order");

const row = (pattern, status, errors, lastSeen = "2026-10-10T10:00:00Z") => ({ pattern, status, errors, lastSeen });

test("Learning comes before Improving, Improving before Retired", () => {
  const rows = [row("a", "Retired", 9), row("b", "Improving", 9), row("c", "Learning", 1)];
  assert.deepStrictEqual([...rows].sort(workOnFirst).map((r) => r.pattern), ["c", "b", "a"]);
});

test("same status: the most mistakes first, then the most recent", () => {
  const rows = [row("a", "Learning", 2, "2026-10-01"), row("b", "Learning", 2, "2026-10-09"), row("c", "Learning", 5, "2026-09-01")];
  assert.deepStrictEqual([...rows].sort(workOnFirst).map((r) => r.pattern), ["c", "b", "a"]);
});

test("'other' always goes last, even with more mistakes", () => {
  const rows = [row("other", "Learning", 20), row("a", "Retired", 1)];
  assert.deepStrictEqual([...rows].sort(workOnFirst).map((r) => r.pattern), ["a", "other"]);
});

test("first to work on: the top pattern, and the rows are not reordered", () => {
  const rows = [row("a", "Improving", 4), row("b", "Learning", 3)];
  assert.strictEqual(firstToWorkOn(rows).pattern, "b");
  assert.deepStrictEqual(rows.map((r) => r.pattern), ["a", "b"]);
});

test("first to work on: none when there are no rows, only 'other', or everything is retired", () => {
  assert.strictEqual(firstToWorkOn([]), null);
  assert.strictEqual(firstToWorkOn([row("other", "Learning", 3)]), null);
  assert.strictEqual(firstToWorkOn([row("a", "Retired", 3), row("other", "Learning", 3)]), null);
});

test("pattern title: the lesson title with a capital, the tag in words, or 'Other mistakes'", () => {
  const lessons = { preposition_error: { title: "fixed prepositions" } };
  assert.strictEqual(patternTitle("preposition_error", lessons), "Fixed prepositions");
  assert.strictEqual(patternTitle("word_order", lessons), "Word order");
  assert.strictEqual(patternTitle("word_order", null), "Word order");
  assert.strictEqual(patternTitle("other", lessons), "Other mistakes");
});
