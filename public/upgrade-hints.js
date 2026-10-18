// Finds weak words in my writing that I already know a stronger C1 word for.
// Plain rules, no AI. Runs in the browser (Free write and Today) and in the tests (node).
// upgrades = the words I have started in Learn: [{ weak: ["big", "large"], c1: "substantial", meaning, status }],
// status "practising" = still being learned; anything else = learned (or a saved upgrade).
// Returns spans to underline in blue, in text order: [{ start, end, weak, suggestions, learning }],
// suggestions = the C1 words for that weak word (no doubles); learning = those of them that I am
// still practising (the tip says "you are learning" for them and "you learned" for the rest).

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findWeakWords(text, upgrades) {
  const byForm = new Map(); // weak form (lower case) -> the C1 words
  const practising = new Map(); // weak form (lower case) -> the C1 words I am still practising
  for (const upgrade of upgrades || []) {
    for (const form of upgrade.weak || []) {
      const key = form.toLowerCase().replace(/\s+/g, " ");
      if (!byForm.has(key)) byForm.set(key, []);
      if (!byForm.get(key).includes(upgrade.c1)) byForm.get(key).push(upgrade.c1);
      if (upgrade.status === "practising") {
        if (!practising.has(key)) practising.set(key, []);
        if (!practising.get(key).includes(upgrade.c1)) practising.get(key).push(upgrade.c1);
      }
    }
  }
  if (byForm.size === 0 || !text) return [];
  // The longest forms first, so "look at" wins over "look". A weak word is a whole word:
  // "hard" is not found in "hard-working" or "hardly".
  const forms = [...byForm.keys()].sort((a, b) => b.length - a.length).map((f) => escapeRegex(f).replace(/ /g, "\\s+"));
  const regex = new RegExp("(?<![A-Za-z'’-])(?:" + forms.join("|") + ")(?![A-Za-z'’]|-[A-Za-z])", "gi");
  return [...text.matchAll(regex)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
    weak: m[0],
    suggestions: byForm.get(m[0].toLowerCase().replace(/\s+/g, " ")),
    learning: practising.get(m[0].toLowerCase().replace(/\s+/g, " ")) || [],
  }));
}

// A weak word right at the end of the text, with the caret just after it, may still be growing
// ("big" on its way to "bigger"), so it waits for the next space or mark. Everything else is
// underlined at once.
function finishedWords(spans, text, caret) {
  return spans.filter((span) => !(span.end === text.length && span.end === caret));
}

if (typeof module !== "undefined") {
  module.exports = { findWeakWords, finishedWords };
}
