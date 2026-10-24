// The one list of mistake tags. The AI may only use these.
// "id" is what gets saved. "description" is shown to the AI so it tags correctly.
// "short" is a few words for the Today fast check, which only tags its 2 other issues: the full
// descriptions cost about 2,000 tokens on every check (the records call keeps them for the ledger).
// "correctUse" says what a CORRECT use looks like. Only patterns with one can be tagged
// as used correctly (a repeated opener or "other" has no clear "correct use").
// Every tag except "other" has a lesson and quiz in lessons.json (the grammar fixes).
const PATTERNS = [
  { id: "discuss_about", short: "\"discuss about\" (discuss takes no \"about\")", description: 'Using "about" after "discuss" (for example "discuss about the topic").', correctUse: '"discuss" used with a direct object and no "about" (for example "we discussed the plan").' },
  { id: "missing_article", short: "a missing or wrong a/an/the", description: 'A missing or wrong a/an/the before a noun.', correctUse: 'a/an/the used correctly in a spot where learners often drop or confuse it (for example "she is a teacher", "the government should act"). Ordinary easy cases do not count.' },
  { id: "subject_verb_agreement", short: "the verb does not match its subject", description: 'The verb does not match its subject (for example "people is", "he go").', correctUse: 'a verb that correctly matches a tricky subject (for example "people are", "everyone has", "the list of names is"). Simple "I am" or "it is" does not count.' },
  { id: "overused_i_think", short: "many sentences start with \"I think\" / \"I believe\"", description: 'Starting many sentences with "I think" or "I believe" (tag only when it happens repeatedly).' },
  { id: "repetitive_sentence_openers", short: "several sentences in a row start the same way", description: "Several sentences in a row start with the same word or phrase." },
  { id: "wrong_preposition", short: "a wrong, missing or extra preposition after a word", description: 'The wrong preposition, or a missing or extra one, after a word that needs a fixed one (for example "depend of", "interested on", "emphasize on").', correctUse: 'a preposition used correctly after a word that needs a fixed one (for example "depend on", "interested in", "good at").' },
  { id: "tense_error", short: "the wrong tense or verb form, or a missing \"be\"/\"have\"", description: 'The wrong verb tense or verb form for the time being described, including a missing "be" or "have" before -ing / -ed (for example "people moving ... is", "companies cutting space" with no "are"), or a past form after "will" (for example "will forced").', correctUse: 'a correct tense where the time needs care (for example a past event in the past simple, "since 2020" with the present perfect).' },
  { id: "comma_splice", short: "two full sentences joined only by a comma", description: 'Two full sentences joined only by a comma, or run together with no punctuation (for example "Prices rose, people bought less.").', correctUse: 'two full sentences correctly joined with a full stop, a semicolon, or a linking word (for example "Prices rose; as a result, people bought less.").' },
  { id: "word_order", short: "words in the wrong order", description: 'Words in the wrong order (for example "I don\'t know what is the answer", "always I go", "a car very expensive").', correctUse: 'correct word order in a spot learners often get wrong (for example a question inside a sentence like "I don\'t know what the answer is", or an adverb before the main verb like "people often forget").' },
  { id: "collocation_error", short: "two words English does not put together (not a preposition)", description: 'Two words that English does not put together, other than a preposition: a wrong verb, adjective or noun next to its partner (for example "do a mistake", "make research", "strong rain", "big attention", "apply a ban" for "introduce", "the cost of housing is growing" for "rising"; also a verb that cannot take that object, like "emerged a new way"). A wrong preposition is wrong_preposition.', correctUse: 'a word partnership learners often get wrong, used correctly (for example "make a mistake", "do research", "heavy rain", "pay attention").' },
  { id: "word_form", short: "the wrong form of the word, or look-alike words mixed up", description: 'The right word family but the wrong form, or two look-alike words mixed up (for example "economic" for "economical", "effect" for "affect", "mean" for "means", "the develop of", "a success person", "it is benefit").', correctUse: 'the correct form of a word whose family learners often mix up (for example "economical cars", "the development of", "a successful person", "it is beneficial").' },
  { id: "uncountable_noun", short: "an uncountable noun counted (\"informations\")", description: 'An uncountable noun used as if it could be counted (for example "informations", "advices", "an equipment", "many research").', correctUse: 'an uncountable noun used correctly (for example "much information", "a piece of advice", "some equipment", "a great deal of research").' },
  { id: "gerund_infinitive", short: "-ing where \"to\" + verb is needed, or the other way round", description: 'The wrong verb form after a verb or phrase: -ing where "to" + verb is needed, or the other way round (for example "enjoy to swim", "avoid to pay", "look forward to meet", "decide going").', correctUse: 'the correct -ing or "to" + verb form after a verb that needs one (for example "enjoy swimming", "avoid paying", "look forward to meeting", "decide to go").' },
  { id: "relative_clause_error", short: "a mistake with who / which / that / whose / where", description: 'A mistake with who / which / that / whose / where (for example "the man which", "the book that I read it", a comma before "that", "people who works").', correctUse: 'a relative clause used correctly in a spot that needs care (for example "the people who work here", "the city where I grew up", "my sister, who lives abroad, ...").' },
  { id: "pronoun_reference", short: "an unclear \"it\", \"this\", \"they\" or \"which\"", description: 'A pronoun ("it", "this", "they", "which") whose meaning is unclear or that points to the wrong thing (for example "This shows..." when "this" could mean several things).', correctUse: 'a pronoun or "this + noun" that clearly points back to one thing (for example "This decision shows...", "These costs ...").' },
  { id: "missing_subject", short: "no subject, often a missing \"it\" or \"there\"", description: 'A sentence with no subject, often a missing "it" or "there" (for example "Is important to rest.", "Has many problems in the city.").', correctUse: 'a dummy "it" or "there" used correctly where learners often leave it out (for example "It is important to rest.", "There are many problems in the city.").' },
  { id: "conditional_form", short: "wrong verb forms in an \"if\" sentence", description: 'The wrong verb forms in an "if" sentence (for example "If I will have time, I call you", "If I would know, I would tell you").', correctUse: 'a correctly formed conditional (for example "If I had more time, I would travel.", "If they had acted sooner, they would have saved money.").' },
  { id: "passive_form", short: "a wrongly formed passive", description: 'A wrongly formed passive, or a passive needed but not used (for example "the house was build", "the problem is solve", "this book wrote in 1990").', correctUse: 'a correctly formed passive (for example "the bridge was built in 1990", "decisions are made by a small group", "it has been shown").' },
  { id: "register_slip", short: "an informal word in formal writing", description: 'An informal or chatty word in writing that should be formal (for example "kids", "a lot of", "stuff", "gonna", contractions like "don\'t" in an essay). Tag only when the task or text is clearly formal.', correctUse: 'a formal choice where learners often slip into an informal one, in formal writing (for example "children" not "kids", "a great deal of" not "a lot of", "do not" not "don\'t").' },
  { id: "spelling", short: "a misspelled word or typo", description: 'A word spelled wrongly, or a typo (for example "bussiness", "journmalism", "recieve", "definately", "enviroment", "perental"). Only for a word that exists but is spelled wrong. Put only the misspelled word in "words" and its right spelling in "fix". A US/UK spelling difference (center / centre) is not a mistake.' },
  { id: "other", short: "a real mistake no tag fits", description: "A real mistake that fits none of the tags above." },
];

// One shared rule about "other", added to every prompt that tags mistakes. In the real data
// (2026-10-15) about half of the "other" tags were spelling slips (now their own tag, "spelling")
// and some were sentences with two mistakes where only one got a tag.
const TAG_RULES = `If a mistake fits two tags, use the most specific one. Use "other" only when no tag fits, so look through the whole list first: a wrong word next to its partner is collocation_error or wrong_preposition, a verb that does not match its subject is subject_verb_agreement, a missing or wrong verb form is tense_error, look-alike words are word_form, a missing a/an/the is missing_article. One sentence can hold several different mistakes: list each one separately with its own tag and its own "words". A misspelled word or typo (for example "bussiness", "journmalism") is "spelling": put only the misspelled word in "words" and the right spelling in "fix". A missing comma or a doubled linker ("While ..., but") fits no tag: use "other".`;

const PATTERN_IDS = PATTERNS.map((p) => p.id);
const CORRECT_USE_IDS = PATTERNS.filter((p) => p.correctUse).map((p) => p.id);

// ---- Does the tag fit the fix? (code, no AI) ----
// The AI sometimes tags a mistake with the wrong one of two close tags: on 2026-10-23 '20 rounds the stadium'
// was saved as missing_article with the fix '20 rounds of the stadium', which only adds a preposition. When
// the wrong words and the right words are both known, code can see which small words really changed.
const ARTICLES = ["a", "an", "the"];
const PREPOSITIONS = [
  "about", "above", "across", "after", "against", "along", "among", "around", "at", "before", "behind", "below",
  "beside", "between", "beyond", "by", "despite", "during", "for", "from", "in", "inside", "into", "near", "of",
  "off", "on", "onto", "out", "outside", "over", "past", "round", "since", "through", "throughout", "to", "toward",
  "towards", "under", "until", "up", "upon", "with", "within", "without",
];

const wordsOf = (text) => String(text || "").toLowerCase().replace(/[’‘]/g, "'").split(/[^a-z0-9']+/).filter(Boolean);

// The words that changed between the wrong words and the right words: the same words at the start and at the
// end are left out. '20 rounds the stadium' -> '20 rounds of the stadium' = { removed: [], added: ["of"] }.
function changedWords(words, fix) {
  const before = wordsOf(words);
  const after = wordsOf(fix);
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return { removed: before.slice(start, before.length - end), added: after.slice(start, after.length - end) };
}

// The tag a mistake should have, given its wrong words and right words: a missing_article whose change is only
// prepositions is a wrong_preposition, and a wrong_preposition whose change is only a, an or the is a
// missing_article. Every other tag, an unknown change, or a change of other words too keeps the tag it had.
function fitTag(pattern, words, fix) {
  if (!words || !fix) return pattern;
  const { removed, added } = changedWords(words, fix);
  const changed = [...removed, ...added];
  if (changed.length === 0) return pattern;
  if (pattern === "missing_article" && changed.every((word) => PREPOSITIONS.includes(word))) return "wrong_preposition";
  if (pattern === "wrong_preposition" && changed.every((word) => ARTICLES.includes(word))) return "missing_article";
  return pattern;
}

// False when the change surely does not hold the kind of word the tag is about: a missing_article whose change has
// no a, an or the, or a wrong_preposition whose change has no preposition. The daily warm-up says "This sentence
// has a mistake with a, an or the", which would then be untrue. True for every other tag and an unknown change.
function tagFitsChange(pattern, words, fix) {
  if (!words || !fix) return true;
  const { removed, added } = changedWords(words, fix);
  const changed = [...removed, ...added];
  if (changed.length === 0) return true;
  if (pattern === "missing_article") return changed.some((word) => ARTICLES.includes(word));
  if (pattern === "wrong_preposition") return changed.some((word) => PREPOSITIONS.includes(word));
  return true;
}

module.exports = { TAG_RULES, PATTERNS, PATTERN_IDS, CORRECT_USE_IDS, ARTICLES, PREPOSITIONS, changedWords, fitTag, tagFitsChange };
