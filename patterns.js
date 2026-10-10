// The one list of mistake tags. The AI may only use these.
// "id" is what gets saved. "description" is shown to the AI so it tags correctly.
const PATTERNS = [
  { id: "discuss_about", description: 'Using "about" after "discuss" (for example "discuss about the topic").' },
  { id: "missing_article", description: 'A missing or wrong a/an/the before a noun.' },
  { id: "subject_verb_agreement", description: 'The verb does not match its subject (for example "people is", "he go").' },
  { id: "overused_i_think", description: 'Starting many sentences with "I think" or "I believe" (tag only when it happens repeatedly).' },
  { id: "repetitive_sentence_openers", description: "Several sentences in a row start with the same word or phrase." },
  { id: "wrong_preposition", description: 'The wrong preposition (for example "depend of", "interested on").' },
  { id: "tense_error", description: "The wrong verb tense for the time being described." },
  { id: "other", description: "A real mistake that fits none of the tags above." },
];

const PATTERN_IDS = PATTERNS.map((p) => p.id);

module.exports = { PATTERNS, PATTERN_IDS };
