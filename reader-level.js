// The English the coach writes in: it follows the target level I chose in Setup.
// Pure code (no AI, no database), so it is easy to test (test/reader-level.test.js).
//
// I read the coach's words at the level BELOW my target: someone aiming for C1 writes at about
// B2 now, so the reasons, tips and hints are written for a B2 reader. Every AI prompt that writes
// text I read gets languageRules() for my level. plain-words.js uses termsAllowed() to swap the
// grammar words that are too hard for my level, in case one slips through.
//
// What changes with the level is only HOW the coach explains. What it judges does not change:
// the curriculum (C1 or B2, see contentLevel() below), and the C1 versions (B2 versions in the B2
// curriculum) and examples stay natural English of the curriculum's level.

const DEFAULT_TARGET = "C1"; // no setup done yet: the app is built for B2 -> C1

// My target level -> the level I read at now.
const READER_LEVEL = { B1: "A2", B2: "B1", C1: "B2", C2: "C1" };

// The level the curriculum teaches ("C1" or "B2"): what the prompts judge against and name as the
// goal ("working toward B2", "a B2 examiner"). It is not my target level: a B1 learner gets the B2
// curriculum, a C2 learner the C1 one (curriculum.js contentFor). Prompts take it from the
// curriculum they judge with; without one it is C1, so the C1 prompts stay as they always were.
const DEFAULT_CONTENT_LEVEL = "C1";
const LEVEL_BELOW = { B2: "B1", C1: "B2" }; // where a learner of that curriculum starts from

// "C1" or "B2" from a curriculum ({ level }) or a level string; anything else is C1.
function contentLevel(curriculumOrLevel) {
  const level = typeof curriculumOrLevel === "string" ? curriculumOrLevel : curriculumOrLevel && curriculumOrLevel.level;
  return LEVEL_BELOW[level] ? level : DEFAULT_CONTENT_LEVEL;
}

// The level just below the curriculum's level ("B1" for B2, "B2" for C1).
function levelBelow(curriculumOrLevel) {
  return LEVEL_BELOW[contentLevel(curriculumOrLevel)];
}

// Grammar words, from easy to hard. A reader at a level may see the words of that level and
// of every level before it. Harder words must be said in plain words instead.
const TERMS = {
  B1: ["noun", "verb", "adjective", "singular", "plural", "past", "present", "comma", "full stop"],
  B2: ["adverb", "preposition", "article", "pronoun", "subject", "object", "tense", "past simple", "present perfect", "passive", "linking word", "phrasal verb", "word form", "word order"],
  C1: ["clause", "relative clause", "participle", "participle clause", "modal verb", "auxiliary verb", "inversion", "cleft sentence", "noun phrase", "collocation", "nominalisation", "hedging", "register", "concession", "intensifier"],
};
const TERM_LEVELS = ["B1", "B2", "C1"];

// How each reader level should be written for: sentence length, words, and grammar words.
const STYLE = {
  A2:
    "Write for a reader at A2. Use very short sentences and only very common words. Use no grammar words at all: " +
    "point at the learner's own words instead (\"the word after 'people'\", \"the small word before 'cars'\").",
  B1:
    "Write for a reader at B1. Use short sentences and everyday words. The only grammar words you may use are: " +
    TERMS.B1.join(", ") + ". For anything else, say what the words do (\"a small word like 'in', 'on' or 'at'\", " +
    "\"a word that makes your claim softer, like 'may'\").",
  B2:
    "Write for a reader at B2. Use clear, direct sentences. You may use the grammar words a B2 learner knows: " +
    [...TERMS.B1, ...TERMS.B2].join(", ") + ". Do not use harder terms (" + TERMS.C1.join(", ") + "): " +
    "say what they mean instead (\"a word that makes your claim softer, like 'may'\", \"words that naturally go together\").",
  C1:
    "Write for a reader at C1, like an experienced writing tutor: precise and short. Use exact grammar terms " +
    "when they make the point shorter and clearer (for example " + TERMS.C1.join(", ") + ").",
};

// The target level from a profile (or a level string), or the default when there is none.
function targetOf(profileOrLevel) {
  const level = typeof profileOrLevel === "string" ? profileOrLevel : profileOrLevel && profileOrLevel.targetLevel;
  return READER_LEVEL[level] ? level : DEFAULT_TARGET;
}

// The level I read at: "A2", "B1", "B2" or "C1".
function readerLevel(profileOrLevel) {
  return READER_LEVEL[targetOf(profileOrLevel)];
}

// The grammar words a reader may see: B1 terms from a B1 reader, B2 terms from B2, all from C1.
// An A2 reader may see none.
function termsAllowed(profileOrLevel) {
  const reader = readerLevel(profileOrLevel);
  if (reader === "A2") return [];
  return TERM_LEVELS.slice(0, TERM_LEVELS.indexOf(reader) + 1).flatMap((level) => TERMS[level]);
}

// The block every AI prompt adds for the text I read (reasons, how to fix, titles, hints, notes).
// content = the curriculum (or its level) the prompt judges with: C1 versions are "B2 versions" there.
function languageRules(profileOrLevel, content) {
  const reader = readerLevel(profileOrLevel);
  const goal = contentLevel(content);
  return (
    "<language>\n" +
    "The learner reads your words at about " + reader + ". " +
    "Write every text the learner reads (reasons, explanations, how to fix, titles, hints, notes, summaries) in English at that level. " +
    STYLE[reader] +
    " Talk to the learner as \"you\". These rules are about how you explain; they never change how strictly you judge, " +
    "and they do not apply to quotes of the learner's writing, examples, model sentences or " + goal + " versions, which stay natural " + goal + " English.\n" +
    "</language>"
  );
}

module.exports = { DEFAULT_TARGET, DEFAULT_CONTENT_LEVEL, READER_LEVEL, LEVEL_BELOW, TERMS, targetOf, readerLevel, termsAllowed, contentLevel, levelBelow, languageRules };
