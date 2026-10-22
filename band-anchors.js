// The band anchors and the rule for choosing a band, in one place. Three checks use them: the
// placement check and the level check (level-prompt.js) and the Free write analysis (prompt.js),
// so the three checks give the same band to the same writing.
//
// BAND_ANCHORS = what each band around the level looks like, in the app's own words (a paraphrase of
// what the Cambridge writing scales say, never their text). The checks use it as the anchor for the
// band. It replaces the task accuracy line, which is a strict pass rule for one short task, not a
// description of a level (SKILLS-CHECK.md, 3.5: with the accuracy line the bands came out about a
// full level too low).
const BAND_ANCHORS = `<bands_guide>
How the bands look. Use these as anchors; the bands run from weaker to stronger. They describe the writing of real exam candidates who passed at each level, so even a good pass still has slips in it: a missing article, a wrong preposition, a misspelt word, a comma where a full stop belongs, an odd word choice when the writer reaches for a less common word.
- B1: ideas are simple and mostly concrete, and the paragraphs can read like a list. Linking is basic (and, but, because, so) and the same words come back often. Vocabulary is everyday. Grammar is mostly simple sentences; errors are easy to notice, but the meaning is still clear.
- B2, a pass (low to solid B2): the writing is organised in clear paragraphs and gives reasons for its view. It uses a fair variety of linking words and reference words. Vocabulary is everyday, with some less common words used correctly. Grammar is simple with some complex forms (relative clauses, conditionals, passives) under good control. Errors can be noticeable, but the reader never has to guess the meaning.
- B2, strong (high B2): the whole argument is easy to follow, with a good range of linking and reference devices and a steady register. Less common words are used appropriately. Complex grammar is used with some flexibility. Errors are occasional and often appear when the writer tries something ambitious.
- C1, a pass (low to solid C1): the writing handles its genre well: a developed argument, ideas weighed against each other, a clear position. A variety of linking devices and ways of organising a paragraph. Less common vocabulary, word partnerships and some idiomatic phrases are used appropriately. A wide range of complex grammar is used with good control and flexibility. Errors are occasional and never stop the reader.
- C1, strong (high C1): precise and natural word choice, subtle organisation, complex ideas put across with full control. Mistakes are rare slips.
</bands_guide>`;

// How to choose the band: the same for every check.
const BAND_RULE = `How to choose the band, in two steps. Judge as a Cambridge examiner would: ask whether this is an adequate example of the level, not whether it is perfect.
(1) Pick the LEVEL from what the writing can do: how clearly it is organised and linked, how wide its vocabulary and grammar are, and how it handles its ideas. Compare it with the anchors in <bands_guide>. Do not pick the level from the number of slips.
(2) Then pick low, solid or high INSIDE that level. Here errors, and how fully the ideas are developed, count: many errors or thin development mean low; few errors and well developed ideas mean high.
An error that does not stop the reader understanding the meaning lowers the band by at most one step (low, solid, high) and never moves the writing to the level below on its own. Repeated small errors (spelling, articles, prepositions, verb endings, a comma where a full stop belongs) in a text with a good range of vocabulary, complex grammar and clear organisation still sit at the level. The errors that count most are missing or wrong words that make the reader guess what is meant.`;

module.exports = { BAND_ANCHORS, BAND_RULE };
