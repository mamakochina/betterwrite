// The length meter and the coach's line on the placement page (placement.js). Pure code: it only reads a word count
// and the level's word range, so a cheer is never about something that did not happen. Also loaded by the unit tests
// (test/placement-meter.test.js).
//
// range = [min, max] (C1 150 to 220, B2 110 to 170). The bar runs a little past max so there is room to see "too long".

// Words in a text.
function placementWords(text) {
  const trimmed = String(text || "").trim();
  return trimmed === "" ? 0 : trimmed.split(/\s+/).length;
}

// What the meter draws for n words: fill width and the green zone, as percentages of the bar, and the state.
function meterView(n, [min, max]) {
  const scale = Math.round(max * 1.18);
  const state = n < min ? "short" : n <= max ? "good" : "long";
  return {
    state,
    fill: Math.min(n / scale, 1) * 100,
    zoneLeft: (min / scale) * 100,
    zoneWidth: ((max - min) / scale) * 100,
    count: n + (n === 1 ? " word" : " words"),
    aim: state === "short" ? min - n + " more to reach " + min : state === "good" ? "right in the zone" : "aim for " + min + " to " + max,
  };
}

// The one coach line under the paper. Encouraging, plain, and true for the count: it never says "full" before the
// minimum, and it never blocks (a short paragraph can still be checked).
function placementCoachLine(n, [min, max]) {
  if (n === 0) return "Start anywhere. Your first sentence can be rough: you can change it later.";
  if (n < min / 3) return "Good start. Keep going: say what you think, and why.";
  if (n < (min * 2) / 3) return "Nice. Add a reason, or an example someone could picture.";
  if (n < min) return "Nearly a full paragraph. One more idea, then you can check.";
  if (n <= max) return "That is a full paragraph. Read it once, then check it.";
  return "A little long. That is fine, or cut the sentence you like least.";
}

// Inserts a sentence opener at the caret (or at the end when there is none): a space first when the letter before is
// not a space. Returns { text, caret }. The openers are only linking words, never my ideas (golden rule 3).
function insertOpener(text, opener, caret) {
  const at = Number.isInteger(caret) && caret >= 0 && caret <= text.length ? caret : text.length;
  const before = text.slice(0, at);
  const space = before !== "" && !/\s$/.test(before) ? " " : "";
  const inserted = space + opener;
  return { text: before + inserted + text.slice(at), caret: at + inserted.length };
}

if (typeof module !== "undefined") {
  module.exports = { placementWords, meterView, placementCoachLine, insertOpener };
}
