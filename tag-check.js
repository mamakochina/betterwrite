// Used by run-test-tasks.js: checks the mistake tags of a task check against what a test answer expects.
// A test answer may have "tags": [{ "words": "bussiness", "oneOf": ["spelling"] }, { "words": "apply a phone ban", "oneOf": ["collocation_error"] }].
// "words" is a piece of the wrong words; a mistake matches when its wrong words, or its sentence, contain it.
// "oneOf": the tag must be one of these. "not": the tag must not be one of these.
// Returns "" when everything is as expected, otherwise a short reason.
function checkTags(expected, mistakes) {
  for (const want of expected || []) {
    const needle = want.words.toLowerCase();
    const found = (mistakes || []).filter((m) => (m.words || "").toLowerCase().includes(needle));
    // If no mistake points at these words, fall back to the sentence (the AI may point at more words).
    const pool = found.length > 0 ? found : (mistakes || []).filter((m) => (m.sentence || "").toLowerCase().includes(needle));
    if (pool.length === 0) return 'no mistake found for "' + want.words + '"';
    const tags = pool.map((m) => m.pattern);
    if (want.oneOf && !tags.some((t) => want.oneOf.includes(t))) return '"' + want.words + '" tagged ' + tags.join("/") + ", expected " + want.oneOf.join(" or ");
    if (want.not && tags.every((t) => want.not.includes(t))) return '"' + want.words + '" tagged ' + tags.join("/") + ", which it should not be";
  }
  return "";
}

module.exports = { checkTags };
