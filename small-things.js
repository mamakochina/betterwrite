// "Small things": simple mistakes that code can find for free, so the AI never has to.
// Pure code: no database, no AI. Used by the task check (task-check.js).
//
// - The writing does not start with a capital letter: blocks the pass.
// - The writing does not end with . ! or ?: blocks the pass.
// - Two or more spaces in a row: only a quiet note, never a block.
// - Two words stuck together with no space ("fresherbecause"): only a quiet note, never a block.
//   Dictionary-free: a lowercase word that ends in a long function word that no real English word
//   ends in (because, although, therefore, however, whereas, which, should, would, could).
//
// normaliseSpacing() tidies the spacing of my text before it is checked (COACHING-CHECK F5), so the
// AI never reads two texts that differ only in spaces and a verdict cannot flip because of them.

// Quote marks and brackets that may come before the first word or after the last one.
const OPENERS = "\"'“‘([";
const CLOSERS = "\"'”’)]";

// The text with its spacing tidied: runs of spaces and tabs become one space, no space before , . ; : ! ?
// and none at the start or end of a line. Line breaks stay (a new paragraph is fine). Not text: returned as it is.
function normaliseSpacing(text) {
  if (typeof text !== "string") return text;
  return text
    .replace(/[^\S\r\n]+/g, " ")
    .replace(/ +([,.;:!?])/g, "$1")
    .replace(/(^|\n) +/g, "$1")
    .replace(/ +(\r?\n)/g, "$1")
    .trim();
}

// Long function words that no real English word ends in, so a longer word that ends in one of them
// is two words stuck together ("fresherbecause"). Short ones (and, the, where, while, through) are
// left out: "understand", "meanwhile" and "breakthrough" are real words.
const GLUE_ENDINGS = ["because", "although", "therefore", "however", "whereas", "which", "should", "would", "could"];
const GLUED = new RegExp("\\b([A-Za-z][a-z]{2,})(" + GLUE_ENDINGS.join("|") + ")\\b", "g");

// Returns a list of { id, blocking, title, howToFix }, in the order they appear in the text.
// An empty list means nothing to say.
function findSmallThings(text) {
  const things = [];
  const trimmed = typeof text === "string" ? text.trim() : "";
  if (trimmed === "") return things;

  // Skip opening quote marks or brackets, then look at the first character.
  let start = 0;
  while (start < trimmed.length && OPENERS.includes(trimmed[start])) start++;
  const first = trimmed[start] || "";
  if (first !== first.toUpperCase()) {
    things.push({
      id: "capital",
      blocking: true,
      title: "Capital letter at the start",
      howToFix: "Start your first word with a capital letter.",
    });
  }

  // Skip closing quote marks or brackets, then look at the last character.
  let end = trimmed.length - 1;
  while (end > 0 && CLOSERS.includes(trimmed[end])) end--;
  if (!".!?".includes(trimmed[end])) {
    things.push({
      id: "final_punctuation",
      blocking: true,
      title: "Full stop at the end",
      howToFix: "End your writing with a full stop, a question mark or an exclamation mark.",
    });
  }

  // Spaces only (not line breaks): a new paragraph is fine.
  // The fix names the word before the first double space, so it is easy to find.
  const double = /[^\S\r\n]{2,}/.exec(trimmed);
  if (double) {
    const before = trimmed.slice(0, double.index).match(/(\S+)$/);
    const word = before ? before[1].replace(/[.,;:!?"'“”‘’()[\]]+$/, "") : "";
    things.push({
      id: "double_space",
      blocking: false,
      title: "Double space",
      howToFix: word ? "Remove the double space after “" + word + "”." : "Use one space between words.",
    });
  }

  const glued = GLUED.exec(trimmed);
  GLUED.lastIndex = 0;
  if (glued) {
    things.push({
      id: "glued_words",
      blocking: false,
      title: "Missing space",
      howToFix: "Put a space between “" + glued[1] + "” and “" + glued[2] + "”: “" + glued[1] + " " + glued[2] + "”.",
    });
  }

  return things;
}

// True when one of the small things blocks the pass.
function hasBlockingSmallThing(things) {
  return Array.isArray(things) && things.some((t) => t.blocking);
}

module.exports = { findSmallThings, hasBlockingSmallThing, normaliseSpacing };
