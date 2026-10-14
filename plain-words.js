// A last check on the words the AI writes for me to read (reasons, what to do, titles, hints).
// The prompts already say which grammar words fit my level (reader-level.js), but a harder one
// still slips through now and then ("The cleft ..."). Code swaps each grammar word that is too
// hard for my level for plain words before the page shows it. A reader at C1 (target C2) gets
// the real terms, so nothing is swapped for them.
//
// A word that is also in my own writing is left alone: then the AI is quoting me, not using
// jargon (I may have written about the "subject" of a film).
const { readerLevel } = require("./reader-level");

// The reader levels in order. An entry's "from" is the first reader level that may see the word.
const READER_ORDER = ["A2", "B1", "B2", "C1"];

// Each entry: the grammar word (singular, plural), and the plain words for each, with the
// small word "a" or "an" that goes before the plain singular, and "from": the first reader level
// that may see the grammar word (the harder words from C1, "preposition" from B2). The longer
// terms come first, so "participle clause" is swapped before "clause" alone.
const HARD = "C1";
const PLAIN_WORDS = [
  { term: "cleft sentence", plural: "cleft sentences", plain: "'What ... is' pattern", plainPlural: "'What ... is' patterns", article: "a", from: HARD },
  { term: "cleft structure", plural: "cleft structures", plain: "'What ... is' pattern", plainPlural: "'What ... is' patterns", article: "a", from: HARD },
  { term: "cleft", plural: "clefts", plain: "'What ... is' pattern", plainPlural: "'What ... is' patterns", article: "a", from: HARD },
  { term: "inversion", plural: "inversions", plain: "swapped word order", plainPlural: "swapped word orders", article: "a", from: HARD },
  { term: "noun phrase", plural: "noun phrases", plain: "group of words built around a thing", plainPlural: "groups of words built around a thing", article: "a", from: HARD },
  { term: "participle clause", plural: "participle clauses", plain: "-ing or -ed phrase", plainPlural: "-ing or -ed phrases", article: "an", from: HARD },
  { term: "relative clause", plural: "relative clauses", plain: "'who / which' part", plainPlural: "'who / which' parts", article: "a", from: HARD },
  { term: "participle", plural: "participles", plain: "-ing or -ed form", plainPlural: "-ing or -ed forms", article: "an", from: HARD },
  { term: "clause", plural: "clauses", plain: "part of the sentence", plainPlural: "parts of the sentence", article: "a", from: HARD },
  { term: "auxiliary verb", plural: "auxiliary verbs", plain: "small verb (is, do, have)", plainPlural: "small verbs (is, do, have)", article: "a", from: HARD },
  { term: "auxiliary", plural: "auxiliaries", plain: "small verb (is, do, have)", plainPlural: "small verbs (is, do, have)", article: "a", from: HARD },
  { term: "modal verb", plural: "modal verbs", plain: "word like 'may' or 'could'", plainPlural: "words like 'may' or 'could'", article: "a", from: HARD },
  { term: "modal", plural: "modals", plain: "word like 'may' or 'could'", plainPlural: "words like 'may' or 'could'", article: "a", from: HARD },
  { term: "collocation", plural: "collocations", plain: "word pair", plainPlural: "word pairs", article: "a", from: HARD },
  { term: "hedging word", plural: "hedging words", plain: "softening word", plainPlural: "softening words", article: "a", from: HARD },
  { term: "hedging language", plural: null, plain: "softening words", plainPlural: null, article: null, from: HARD },
  { term: "hedging", plural: null, plain: "softening your claim", plainPlural: null, article: null, from: HARD },
  { term: "concession", plural: "concessions", plain: "point for the other side", plainPlural: "points for the other side", article: "a", from: HARD },
  { term: "nominalisation", plural: "nominalisations", plain: "action made into a thing", plainPlural: "actions made into things", article: "an", from: HARD },
  { term: "nominalization", plural: "nominalizations", plain: "action made into a thing", plainPlural: "actions made into things", article: "an", from: HARD },
  { term: "intensifier", plural: "intensifiers", plain: "word like 'very' or 'really'", plainPlural: "words like 'very' or 'really'", article: "a", from: HARD },
  { term: "preposition", plural: "prepositions", plain: "small word", plainPlural: "small words", article: "a", from: "B2" },
];

function capitalise(word, like) {
  return /^[A-Z]/.test(like) ? word.charAt(0).toUpperCase() + word.slice(1) : word;
}

// Returns { text, swapped }: the text with every grammar word that is too hard for my level in
// plain words, and the grammar words that were swapped (empty when nothing was). "writing" is
// my own text; "level" is my target level (or my profile), C1 when not given.
function plainWords(text, writing = "", level) {
  if (typeof text !== "string" || text === "") return { text, swapped: [] };
  const mine = writing.toLowerCase();
  const reader = READER_ORDER.indexOf(readerLevel(level));
  const swapped = [];
  let out = text;
  for (const entry of PLAIN_WORDS) {
    if (reader >= READER_ORDER.indexOf(entry.from)) continue; // my level may see this word
    const forms = [[entry.plural, entry.plainPlural, null], [entry.term, entry.plain, entry.article]];
    for (const [form, plain, article] of forms) {
      if (!form || new RegExp("\\b" + form + "\\b", "i").test(mine)) continue;
      // An optional "a" / "an" before the word, so it can be fixed for the plain words
      // (only for words that take one: "hedging" has none, so its "a" is left alone).
      const pattern = new RegExp("\\b" + (article ? "(?:(an?) )?" : "()") + form + "\\b", "gi");
      out = out.replace(pattern, (match, smallWord) => {
        swapped.push(form);
        if (smallWord && article) return capitalise(article, smallWord) + " " + plain;
        return capitalise(plain, match);
      });
    }
  }
  return { text: out, swapped };
}

module.exports = { plainWords, PLAIN_WORDS };
