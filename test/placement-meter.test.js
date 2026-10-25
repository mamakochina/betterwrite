// The length meter and the coach's line on the placement page (public/placement-meter.js): pure code.
const test = require("node:test");
const assert = require("node:assert");
const { placementWords, meterView, placementCoachLine, insertOpener } = require("../public/placement-meter");

const C1 = [150, 220];
const B2 = [110, 170];

test("words are counted like the page counts them", () => {
  assert.strictEqual(placementWords(""), 0);
  assert.strictEqual(placementWords("   \n "), 0);
  assert.strictEqual(placementWords("one"), 1);
  assert.strictEqual(placementWords("  one   two\nthree  "), 3);
  assert.strictEqual(placementWords(undefined), 0);
});

test("the meter: short, in the zone, long; the zone follows the level's range", () => {
  const empty = meterView(0, C1);
  assert.strictEqual(empty.state, "short");
  assert.strictEqual(empty.fill, 0);
  assert.strictEqual(empty.count, "0 words");
  assert.strictEqual(empty.aim, "150 more to reach 150");
  assert.strictEqual(meterView(1, C1).count, "1 word");
  assert.strictEqual(meterView(117, C1).aim, "33 more to reach 150");
  assert.strictEqual(meterView(149, C1).state, "short");
  assert.strictEqual(meterView(150, C1).state, "good");
  assert.strictEqual(meterView(220, C1).state, "good");
  assert.strictEqual(meterView(221, C1).state, "long");
  assert.strictEqual(meterView(181, C1).aim, "right in the zone");
  assert.strictEqual(meterView(240, C1).aim, "aim for 150 to 220");
  // The fill never goes past the bar; the zone sits inside it, with room after it
  assert.strictEqual(meterView(900, C1).fill, 100);
  assert.ok(empty.zoneLeft > 50 && empty.zoneLeft + empty.zoneWidth < 100, "the zone is inside the bar, with room after it");
  // B2: its own range
  assert.strictEqual(meterView(110, B2).state, "good");
  assert.strictEqual(meterView(109, B2).aim, "1 more to reach 110");
  assert.ok(meterView(0, B2).zoneLeft > 50 && meterView(0, B2).zoneLeft + meterView(0, B2).zoneWidth < 100);
});

test("the coach line is encouraging and true for the count, at both levels", () => {
  assert.match(placementCoachLine(0, C1), /^Start anywhere/);
  assert.match(placementCoachLine(20, C1), /^Good start/);
  assert.match(placementCoachLine(70, C1), /^Nice\. Add a reason/);
  assert.match(placementCoachLine(140, C1), /^Nearly a full paragraph/);
  assert.match(placementCoachLine(150, C1), /^That is a full paragraph/);
  assert.match(placementCoachLine(220, C1), /^That is a full paragraph/);
  assert.match(placementCoachLine(221, C1), /^A little long/);
  // The same words at the B2 range, scaled to it
  assert.match(placementCoachLine(30, B2), /^Good start/);
  assert.match(placementCoachLine(60, B2), /^Nice/);
  assert.match(placementCoachLine(105, B2), /^Nearly a full paragraph/);
  assert.match(placementCoachLine(110, B2), /^That is a full paragraph/);
  // Rule 6 of the coach's voice: never "full" before the minimum, and no big cheer (no "!") at all
  for (let n = 0; n < 150; n++) assert.doesNotMatch(placementCoachLine(n, C1), /That is a full paragraph/);
  for (let n = 0; n < 400; n++) {
    const line = placementCoachLine(n, C1);
    assert.ok(line.length > 10 && !line.includes("!"), "line for " + n);
  }
});

test("an opener goes in at the caret with one space, and only the opener's own words", () => {
  assert.deepStrictEqual(insertOpener("", "In my view, ", 0), { text: "In my view, ", caret: 12 });
  assert.deepStrictEqual(insertOpener("It is true.", "For example, ", 11), { text: "It is true. For example, ", caret: 25 });
  assert.deepStrictEqual(insertOpener("It is true. ", "For example, ", 12), { text: "It is true. For example, ", caret: 25 });
  // In the middle: the text after the caret stays
  assert.deepStrictEqual(insertOpener("AB CD", "X ", 3), { text: "AB X CD", caret: 5 });
  // No caret known (or a wrong one): the end
  assert.strictEqual(insertOpener("abc", "However, ", undefined).text, "abc However, ");
  assert.strictEqual(insertOpener("abc", "However, ", 99).text, "abc However, ");
  assert.strictEqual(insertOpener("abc", "However, ", -1).text, "abc However, ");
});

test("the coach line changes exactly at a third and two thirds of the minimum", () => {
  assert.match(placementCoachLine(49, C1), /^Good start/);
  assert.match(placementCoachLine(50, C1), /^Nice/);
  assert.match(placementCoachLine(99, C1), /^Nice/);
  assert.match(placementCoachLine(100, C1), /^Nearly a full paragraph/);
  assert.match(placementCoachLine(149, C1), /^Nearly a full paragraph/);
});

test("the green zone sits where the range is on the bar", () => {
  const view = meterView(0, C1);
  // the bar runs to 118% of the maximum: 260 words
  assert.ok(Math.abs(view.zoneLeft - (150 / 260) * 100) < 0.001);
  assert.ok(Math.abs(view.zoneWidth - (70 / 260) * 100) < 0.001);
  assert.ok(Math.abs(meterView(130, C1).fill - 50) < 0.001);
});

// The page script finds its parts by id: a renamed or removed id would break the page without an error in the tests
// of the pure code, so this reads the page and the script.
test("placement.html has every id that placement.js uses, once each", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "placement.html"), "utf8");
  const script = fs.readFileSync(path.join(__dirname, "..", "public", "placement.js"), "utf8");
  const used = new Set([...script.matchAll(/el\("([\w-]+)"\)/g)].map((match) => match[1]));
  for (const name of ["screen-welcome", "screen-choose", "screen-write", "screen-wait"]) used.add(name); // el("screen-" + id)
  assert.ok(used.size > 20, "the script uses many ids");
  for (const id of used) {
    const found = html.match(new RegExp('id="' + id + '"', "g")) || [];
    assert.strictEqual(found.length, 1, 'id "' + id + '" is in placement.html once');
  }
  // the scripts the page needs come before placement.js
  for (const name of ["check-page.js", "level-name.js", "budget-banner.js", "moments.js", "placement-meter.js"]) {
    assert.ok(html.indexOf('src="' + name + '"') !== -1 && html.indexOf('src="' + name + '"') < html.indexOf('src="placement.js"'), name + " loads before placement.js");
  }
});
