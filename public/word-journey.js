// One journey for every word, in the same plain words on every page (Learn, Word bank, Progress):
//   New -> Practising (right on 1 of 2 days) -> Learned (you remember it) -> Owned (you use it
//   in your writing).
// The server decides where a word is (learn-routes.js sends `journey` and `correctDays`);
// this file only gives the words and the small tag. Everything is added as plain text.

const JOURNEY_DAYS = 2; // right answers on this many days make a word learned (the rule is on the server)

// The tag text. short = the tight version for lists ("Learned" instead of "Learned · you remember it").
function journeyLabel(journey, correctDays, short) {
  if (journey === "owned") return short ? "Owned" : "Owned · you use it in your writing";
  if (journey === "learned") return short ? "Learned" : "Learned · you remember it";
  if (journey === "practising") return "Practising · right on " + (correctDays || 0) + " of " + JOURNEY_DAYS + " days";
  return "New";
}

// One small status tag (a span). Colour by class: new grey, practising violet, learned green, owned green with a check.
function journeyTag(journey, correctDays, short) {
  const tag = document.createElement("span");
  tag.className = "jtag " + (journey || "new");
  tag.textContent = journeyLabel(journey, correctDays, short);
  return tag;
}

if (typeof module !== "undefined") {
  module.exports = { journeyLabel, JOURNEY_DAYS };
}
