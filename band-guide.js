// The band guide for the Free write analysis: what each band looks like, plus 4 sample
// paragraphs already marked (low B2, solid B2, high B2, low C1). The AI compares the essay with
// these fixed rules and samples instead of its own feel, so the same kind of writing gets the
// same band more often. Written by Claude. The samples are on a topic that is not a task topic.

// One line per band, from A1 to C2. The B1 to C1 lines have the most detail: that is where
// the writer is.
const BAND_DESCRIPTIONS = [
  ["A1 and A2 (all strengths)", "Short, simple sentences on everyday things. Basic linkers only (and, but, because). Frequent errors in basic grammar often make the meaning unclear."],
  ["low B1", "Simple connected text on a familiar topic. Mostly short sentences joined with and / but / because. Frequent errors in basic grammar; the reader sometimes has to guess the meaning."],
  ["solid B1", "Points come in a simple list, one after the other. Errors are common but the meaning is usually clear. Everyday words, often repeated. Opinions are given with little support."],
  ["high B1", "Some longer sentences attempted, with mixed success. Regular errors in tenses, articles and prepositions. Reasons are given but stay general. Vocabulary is limited to common words."],
  ["low B2", "A clear text that gives reasons for and against. Linkers are used but feel mechanical (Firstly, Moreover, On the other hand, In conclusion). Errors are noticeable (agreement, articles, prepositions, uncountable nouns) but rarely confuse the reader. Some repetition and some wrong word choices."],
  ["solid B2", "Develops an argument with relevant reasons and examples. Good grammar control: errors are occasional and do not cause misunderstanding. Varied sentences (relative clauses, conditionals, passives). Vocabulary is adequate but general (important, useful, a lot of). Cohesion is clear but relies on standard linkers."],
  ["high B2", "Consistent control: few errors, mostly small slips. Good range, including some less common words and word partnerships, with the odd unnatural choice. Clear structure and a balanced argument, but claims are stated plainly, with little hedging or precision; the text reads as careful rather than easy."],
  ["low C1", "Well organised beyond basic linkers: ideas are linked by referring back (this shift, that case) and by sentence structure. Precise vocabulary and natural word partnerships. Claims are hedged and conceded where needed, and the stance is clear. Complex structures (noun phrases, 'What ... is', inversion) are used well, if sometimes a little stiffly. An occasional small slip."],
  ["solid C1", "Fluent and precise throughout. Errors are rare and minor. Nuanced argument with consistent formal register; complex structures feel natural, not added for show."],
  ["high C1", "Almost no errors. Subtle, precise wording and a confident, well-controlled argument; close to C2 but without its stylistic finesse."],
  ["C2 (all strengths)", "Writes like a skilled educated writer: subtle shades of meaning, full control of style and register, no real errors."],
];

// Four sample paragraphs on the same question, so the differences between bands are easy to
// see. Each has the band it deserves and why.
const SAMPLES = [
  {
    band: "low B2",
    text: "Nowadays many people think that public libraries are not necessary anymore, because everything is on the internet. In my opinion, towns should keep their libraries, but they need to change. Firstly, not everybody have a computer or a good internet at home. For example old people or students from poor families can use the computers in the library for free, and they can also ask help to the staff. Secondly, library is a quiet place where you can study without distractions. At home there is always noise and the phone is near you. Moreover, libraries organise many activities for children, like reading clubs, and this is very important for the education of them. On the other hand, it is true that libraries cost a lot of money and less people borrow books than before. However, I think the solution is not to close them but to make them more modern. In conclusion, libraries are still useful for the society.",
    why: "Clear position with reasons on both sides, so B2. Low because the linkers are a mechanical list (Firstly, Secondly, Moreover, On the other hand, In conclusion), and errors are frequent though never confusing: 'everybody have', 'a good internet', 'ask help to', 'library is' (no article), 'the education of them', 'less people', 'the society'. Words are general (very important, useful).",
  },
  {
    band: "solid B2",
    text: "Although almost any information can now be found online, I believe towns should continue to fund their public libraries. The main reason is that libraries offer equal access. Not every family can afford a laptop or a fast connection, and for these people the library is often the only place where they can apply to jobs or complete school assignments. Another advantage is that libraries have become community centres. Many of them run language classes, homework clubs and events for elderly people who would otherwise feel isolated. Critics argue that the buildings are expensive to maintain and that fewer people borrow books than in the past. This is partly true, but it doesn't mean libraries are useless; it means their role is changing. If councils closed them, the people who depend on them most would lose an important service. Therefore, instead of cutting budgets, local governments should invest in modernising libraries so that they meet today's needs.",
    why: "A developed argument with a concession and a conditional, and good control: only small slips ('apply to jobs', the informal 'doesn't' in a formal text). Solid, not high, because the words stay general (important service, useful, advantage) and the links are standard (The main reason, Another advantage, Therefore).",
  },
  {
    band: "high B2",
    text: "While it may seem that the internet has made public libraries obsolete, closing them would be a short-sighted decision. Libraries provide something that search engines cannot: free and equal access to resources for everyone, regardless of income. For many low-income families, the local library is the only place with reliable internet, which makes it essential for tasks such as applying for jobs or filling in official forms. In addition, libraries have gradually transformed into community hubs, offering everything from coding workshops for teenagers to social groups for lonely pensioners. It is true that maintaining these buildings costs a considerable amount of money, and that book loans have declined in recent years. Nevertheless, this decline reflects a change in how libraries are used rather than a loss of their value. Councils should therefore see libraries as an investment into social cohesion, not as an unnecessary expense.",
    why: "Good range (obsolete, short-sighted, regardless of income, community hubs) and almost full control; one slip ('an investment into'). High B2, not C1, because the links are still mostly standard (In addition, Nevertheless, therefore), the claims are stated plainly with little hedging, and the argument is clear rather than precise.",
  },
  {
    band: "low C1",
    text: "The argument that the internet has made public libraries redundant rests on a rather narrow view of what libraries are for. Admittedly, lending books is no longer their central function: loans have fallen steadily for over a decade, and the cost of maintaining ageing buildings is hard to justify on that basis alone. Yet this is precisely why the debate should shift from books to access. For households without a reliable connection, the library remains the one place where a job application or a benefits claim can be completed with someone on hand for helping. Beyond this, many branches now serve as informal community centres, and their closure would hit hardest those who are least able to find an alternative. What councils need, then, is not a decision on whether to keep libraries, but a clearer sense of what they should become. Treating them as social infrastructure, rather than as warehouses for books, would make that case far easier to argue.",
    why: "C1: a precise, hedged stance (rests on a rather narrow view, Admittedly, hard to justify on that basis alone), links made by referring back (this is precisely why, Beyond this, that case), natural partnerships (hit hardest, on hand) and a 'What ... is' structure used for focus. Low C1, not solid, because of a slip ('on hand for helping') and a few dense, slightly stiff sentences.",
  },
];

const BAND_GUIDE =
  "Band guide (what each band looks like):\n" +
  BAND_DESCRIPTIONS.map(([band, text]) => "- " + band + ": " + text).join("\n") +
  "\n\nMarked samples (all answer: Should towns keep their public libraries now that so much is online?). Use them as fixed reference points:\n\n" +
  SAMPLES.map((s) => "<sample band=\"" + s.band + "\">\n" + s.text + "\n</sample>\nWhy " + s.band + ": " + s.why).join("\n\n") +
  `

How to choose the band:
1. First decide the level (A1 to C2) from what the writing does consistently across the whole text. Do not judge by its best or its worst sentence.
2. Then the strength: "low" = has just reached that level and still shows signs of the level below; "solid" = clearly fits the level's description; "high" = fits it and often shows signs of the level above, but not enough for that level.
3. Compare the essay with the marked samples and the descriptions above. Pick the band whose description and sample it is closest to.
4. Judge the writing, not its topic, length or effort. A short text shows less, so judge only what is there.`;

module.exports = { BAND_GUIDE, BAND_DESCRIPTIONS, SAMPLES };
