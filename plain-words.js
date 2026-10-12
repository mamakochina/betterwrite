// A last check on the words the AI writes for me to read (reasons, what to do, titles, hints).
// The prompts already ban grammar words, but one still slips through now and then ("The cleft
// ..."). Code swaps each grammar word it knows for plain words before the page shows it.
//
// A word that is also in my own writing is left alone: then the AI is quoting me, not using
// jargon (I may have written about the "subject" of a film).

// Each entry: the grammar word (singular, plural), and the plain words for each, with the
// small word "a" or "an" that goes before the plain singular. The longer terms come first,
// so "participle clause" is swapped before "clause" alone.
const PLAIN_WORDS = [
  { term: "cleft sentence", plural: "cleft sentences", plain: "'What ... is' pattern", plainPlural: "'What ... is' patterns", article: "a" },
  { term: "cleft structure", plural: "cleft structures", plain: "'What ... is' pattern", plainPlural: "'What ... is' patterns", article: "a" },
  { term: "cleft", plural: "clefts", plain: "'What ... is' pattern", plainPlural: "'What ... is' patterns", article: "a" },
  { term: "inversion", plural: "inversions", plain: "swapped word order", plainPlural: "swapped word orders", article: "a" },
  { term: "noun phrase", plural: "noun phrases", plain: "group of words built around a thing", plainPlural: "groups of words built around a thing", article: "a" },
  { term: "participle clause", plural: "participle clauses", plain: "-ing or -ed phrase", plainPlural: "-ing or -ed phrases", article: "an" },
  { term: "relative clause", plural: "relative clauses", plain: "'who / which' part", plainPlural: "'who / which' parts", article: "a" },
  { term: "participle", plural: "participles", plain: "-ing or -ed form", plainPlural: "-ing or -ed forms", article: "an" },
  { term: "clause", plural: "clauses", plain: "part of the sentence", plainPlural: "parts of the sentence", article: "a" },
  { term: "auxiliary verb", plural: "auxiliary verbs", plain: "small verb (is, do, have)", plainPlural: "small verbs (is, do, have)", article: "a" },
  { term: "auxiliary", plural: "auxiliaries", plain: "small verb (is, do, have)", plainPlural: "small verbs (is, do, have)", article: "a" },
  { term: "modal verb", plural: "modal verbs", plain: "word like 'may' or 'could'", plainPlural: "words like 'may' or 'could'", article: "a" },
  { term: "modal", plural: "modals", plain: "word like 'may' or 'could'", plainPlural: "words like 'may' or 'could'", article: "a" },
  { term: "collocation", plural: "collocations", plain: "word pair", plainPlural: "word pairs", article: "a" },
  { term: "hedging word", plural: "hedging words", plain: "softening word", plainPlural: "softening words", article: "a" },
  { term: "hedging language", plural: null, plain: "softening words", plainPlural: null, article: null },
  { term: "hedging", plural: null, plain: "softening your claim", plainPlural: null, article: null },
  { term: "concession", plural: "concessions", plain: "point for the other side", plainPlural: "points for the other side", article: "a" },
  { term: "nominalisation", plural: "nominalisations", plain: "action made into a thing", plainPlural: "actions made into things", article: "an" },
  { term: "nominalization", plural: "nominalizations", plain: "action made into a thing", plainPlural: "actions made into things", article: "an" },
  { term: "intensifier", plural: "intensifiers", plain: "word like 'very' or 'really'", plainPlural: "words like 'very' or 'really'", article: "a" },
];

function capitalise(word, like) {
  return /^[A-Z]/.test(like) ? word.charAt(0).toUpperCase() + word.slice(1) : word;
}

// Returns { text, swapped }: the text with every known grammar word in plain words, and the
// grammar words that were swapped (empty when nothing was). "writing" is my own text.
function plainWords(text, writing = "") {
  if (typeof text !== "string" || text === "") return { text, swapped: [] };
  const mine = writing.toLowerCase();
  const swapped = [];
  let out = text;
  for (const entry of PLAIN_WORDS) {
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
