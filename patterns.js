// The one list of mistake tags. The AI may only use these.
// "id" is what gets saved. "description" is shown to the AI so it tags correctly.
// "correctUse" says what a CORRECT use looks like. Only patterns with one can be tagged
// as used correctly (a repeated opener or "other" has no clear "correct use").
const PATTERNS = [
  { id: "discuss_about", description: 'Using "about" after "discuss" (for example "discuss about the topic").', correctUse: '"discuss" used with a direct object and no "about" (for example "we discussed the plan").' },
  { id: "missing_article", description: 'A missing or wrong a/an/the before a noun.', correctUse: 'a/an/the used correctly in a spot where learners often drop or confuse it (for example "she is a teacher", "the government should act"). Ordinary easy cases do not count.' },
  { id: "subject_verb_agreement", description: 'The verb does not match its subject (for example "people is", "he go").', correctUse: 'a verb that correctly matches a tricky subject (for example "people are", "everyone has", "the list of names is"). Simple "I am" or "it is" does not count.' },
  { id: "overused_i_think", description: 'Starting many sentences with "I think" or "I believe" (tag only when it happens repeatedly).' },
  { id: "repetitive_sentence_openers", description: "Several sentences in a row start with the same word or phrase." },
  { id: "wrong_preposition", description: 'The wrong preposition (for example "depend of", "interested on").', correctUse: 'a preposition used correctly after a word that needs a fixed one (for example "depend on", "interested in", "good at").' },
  { id: "tense_error", description: "The wrong verb tense for the time being described.", correctUse: 'a correct tense where the time needs care (for example a past event in the past simple, "since 2020" with the present perfect).' },
  { id: "other", description: "A real mistake that fits none of the tags above." },
];

const PATTERN_IDS = PATTERNS.map((p) => p.id);
const CORRECT_USE_IDS = PATTERNS.filter((p) => p.correctUse).map((p) => p.id);

module.exports = { PATTERNS, PATTERN_IDS, CORRECT_USE_IDS };
