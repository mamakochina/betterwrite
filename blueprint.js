// The pre-writing blueprint. Pure code: no database, no AI call in here.
// CODE picks the focus pattern from the ledger. The AI is only asked to word the
// topic (see blueprint-ai.js), and if it fails we use a topic written below.
// A blueprint gives structure and language frames only, never ideas or arguments.

// Patterns we never pick as a focus ("other" is not one skill you can practice).
const NOT_PRACTICABLE = ["other"];

// Learning patterns come before Improving ones.
const STATUS_ORDER = ["Learning", "Improving"];

// How many language frames to show. Fewer as the pattern improves (the scaffolding fades).
const FRAMES_BY_STATUS = { Learning: 4, Improving: 3 };
const FRAMES_NO_FOCUS = 3;

// How many correct uses the personal challenge asks for.
const CHALLENGE_TARGET = { Learning: 2, Improving: 3 };

// A topic must be a single short line.
const MAX_TOPIC_LENGTH = 200;

// The simple structure. It is the same for everyone: it holds no ideas.
const STRUCTURE = [
  "Opening: say what you are going to write about.",
  "Middle: give two or three points, each with a short example from your own life.",
  "Ending: finish with one sentence that closes the topic.",
];

// Language frames per pattern. They show the correct form with blanks to fill in.
const FRAMES = {
  discuss_about: [
    "We need to discuss ___ before we decide ___.",
    "In the meeting, we discussed ___ and agreed that ___.",
    "I would like to discuss ___ with you.",
    "Let us discuss ___ in more detail.",
  ],
  missing_article: [
    "There is a ___ in the ___, and the ___ is very ___.",
    "I bought an ___ because the ___ was too ___.",
    "She is a ___ who works at the ___.",
    "The ___ I saw was an ___ one.",
  ],
  subject_verb_agreement: [
    "Many people ___, but one person ___.",
    "The number of ___ is growing.",
    "Everyone in ___ has ___.",
    "The news about ___ was ___.",
  ],
  overused_i_think: [
    "From my experience, ___.",
    "It seems to me that ___.",
    "One reason is that ___.",
    "Although ___, ___.",
  ],
  repetitive_sentence_openers: [
    "At first, ___.",
    "After that, ___.",
    "Because of this, ___.",
    "In the end, ___.",
  ],
  wrong_preposition: [
    "I am interested in ___.",
    "It depends on ___.",
    "She is good at ___.",
    "We agreed with ___ about ___.",
  ],
  tense_error: [
    "Yesterday I ___ (past).",
    "Since ___, I have ___ (present perfect).",
    "When I arrived, they were already ___.",
    "By next year, I will have ___.",
  ],
};

// Harder frames for a C1 or C2 target (longer, more complex sentences).
const ADVANCED_FRAMES = {
  discuss_about: [
    "Having discussed ___ at length, we concluded that ___.",
    "The committee will discuss ___ before deciding whether ___.",
    "Not until we had discussed ___ did we realise ___.",
    "What we must discuss, above all, is ___.",
  ],
  missing_article: [
    "It was ___ unprecedented decision, and the consequences of ___ were far-reaching.",
    "She is ___ authority on ___, yet ___ public rarely hears her.",
    "___ evidence suggests that ___ rise in ___ is unlikely to continue.",
    "To ___ extent can ___ government be held responsible for ___?",
  ],
  subject_verb_agreement: [
    "Neither the manager nor the employees ___ willing to ___.",
    "A large number of ___ have ___, whereas the number of ___ remains ___.",
    "The findings, together with the data from ___, ___ that ___.",
    "Each of the proposals ___, although some of them ___.",
  ],
  overused_i_think: [
    "On balance, the evidence points to ___.",
    "It could be argued that ___, though ___.",
    "What strikes me most is that ___.",
    "Admittedly, ___; nevertheless, ___.",
  ],
  repetitive_sentence_openers: [
    "Having ___, I ___.",
    "Rarely does ___ without ___.",
    "Whereas ___, ___.",
    "Despite ___, the result was ___.",
  ],
  wrong_preposition: [
    "She is known for her commitment to ___, and she insists on ___.",
    "The report is concerned with ___ rather than with ___.",
    "He was accused of ___, but he objected to ___.",
    "The decision resulted in ___ and contributed to ___.",
  ],
  tense_error: [
    "By the time I ___, they had already ___ (past perfect).",
    "If I had known ___, I would have ___ (third conditional).",
    "Had it not been for ___, we would ___.",
    "I have been ___ since ___, and I will have ___ by ___.",
  ],
};

const GENERIC_FRAMES = [
  "One example of this is ___.",
  "Because ___, I decided to ___.",
  "Although ___, ___.",
];

// Topics used when no focus exists or the AI could not word one.
const FALLBACK_TOPICS = {
  discuss_about: "Describe a decision that you made together with other people.",
  missing_article: "Describe a place you visited recently and what you saw there.",
  subject_verb_agreement: "Describe a group of people you know and how they spend their time.",
  overused_i_think: "Write about something in your daily life that you have changed your mind about.",
  repetitive_sentence_openers: "Tell the story of a day that did not go as planned.",
  wrong_preposition: "Write about a hobby or interest and how it fits into your week.",
  tense_error: "Tell what you did last weekend and what you plan to do next weekend.",
};
const GENERIC_TOPIC = "Write about a day this week that you want to remember.";

// "subject_verb_agreement" -> "subject verb agreement"
function patternLabel(id) {
  return id.replaceAll("_", " ");
}

// Picks the focus pattern from the ledger rows (the output of summarize() in ledger.js).
// Rules, in order:
//   1. Retired patterns and "other" are skipped.
//   2. Learning comes before Improving.
//   3. More errors come first.
//   4. A more recent "last seen" comes first.
//   5. Alphabetical, so the answer is always the same for the same ledger.
// Returns the ledger row, or null if nothing needs practice.
function chooseFocus(rows) {
  const candidates = rows.filter(
    (row) => STATUS_ORDER.includes(row.status) && !NOT_PRACTICABLE.includes(row.pattern)
  );
  candidates.sort(
    (a, b) =>
      STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) ||
      b.errors - a.errors ||
      new Date(b.lastSeen) - new Date(a.lastSeen) ||
      a.pattern.localeCompare(b.pattern)
  );
  return candidates[0] || null;
}

// Cleans the AI's topic. Returns the topic, or null if it is not acceptable.
function cleanTopic(text) {
  if (typeof text !== "string") return null;
  let topic = text.trim();
  topic = topic.replace(/^["“”']+|["“”']+$/g, "").trim(); // remove quotes around it
  if (topic === "" || topic.includes("\n") || topic.length > MAX_TOPIC_LENGTH) return null;
  return topic;
}

// The challenge is built from the ledger only. It asks for correct use;
// avoiding the pattern does not count (golden rule 6).
function buildChallenge(focus) {
  if (!focus) {
    return {
      text: "Try one sentence structure you do not usually use, and make it correct.",
      target: 1,
      lastSlip: null,
    };
  }
  const target = CHALLENGE_TARGET[focus.status];
  return {
    text:
      "Use \"" + patternLabel(focus.pattern) + "\" correctly at least " + target +
      " times in this piece. Avoiding it does not count.",
    target,
    lastSlip: focus.errors > 0 ? focus.examples[0] : null, // examples list errors first
  };
}

// The frames for a pattern, at the difficulty of the target level.
function framesFor(patternId, profile) {
  const advanced = profile && (profile.targetLevel === "C1" || profile.targetLevel === "C2");
  return (advanced && ADVANCED_FRAMES[patternId]) || FRAMES[patternId] || GENERIC_FRAMES;
}

// Vocabulary for the blueprint. Plain lists chosen by code from the target level and the goal:
// no AI. They are words and linking phrases, never ideas or arguments.
const LEVEL_VOCAB = {
  B1: ["however", "for example", "as a result", "in my opinion", "on the other hand", "in addition"],
  B2: ["nevertheless", "as far as I am concerned", "a major advantage", "contribute to", "in contrast", "to a large extent"],
  C1: ["notwithstanding", "it is widely acknowledged that", "undermine", "a compelling case", "by and large", "to a certain degree"],
  C2: ["inasmuch as", "ostensibly", "exacerbate", "a nuanced view", "by the same token", "hinge on"],
};

const GOAL_VOCAB = {
  General: ["to be honest", "as a matter of fact", "these days"],
  Academic: ["furthermore", "it can be argued that", "evidence suggests"],
  Professional: ["I am writing to", "please find attached", "at your earliest convenience"],
  "IELTS/TOEFL": ["it is often claimed that", "the main reason is", "in conclusion"],
};

// The vocabulary for this profile: the level list first, then the goal list. Empty with no profile.
function vocabFor(profile) {
  if (!profile) return [];
  return [...(LEVEL_VOCAB[profile.targetLevel] || []), ...(GOAL_VOCAB[profile.goal] || [])];
}

// Builds the whole blueprint. writeTopic(patternId) may return a topic, or null / throw.
// Returns the blueprint and where the topic came from: "ai" or "fallback".
// "profile" is { targetLevel, goal } or null. It changes how hard the frames are
// (C1/C2 get the harder set) and is passed to writeTopic so the topic fits the goal.
async function makeBlueprint(rows, writeTopic, profile = null) {
  const focus = chooseFocus(rows);

  if (!focus) {
    return {
      focus: null,
      topic: GENERIC_TOPIC,
      topicSource: "fallback",
      structure: STRUCTURE,
      frames: GENERIC_FRAMES.slice(0, FRAMES_NO_FOCUS),
      vocab: vocabFor(profile),
      challenge: buildChallenge(null),
    };
  }

  let topic = null;
  try {
    topic = cleanTopic(await writeTopic(focus.pattern, profile));
  } catch (error) {
    console.error("Could not get a topic from the AI:", error.message);
  }

  const frames = framesFor(focus.pattern, profile);
  return {
    focus: { pattern: focus.pattern, label: patternLabel(focus.pattern), status: focus.status, errors: focus.errors },
    topic: topic || FALLBACK_TOPICS[focus.pattern] || GENERIC_TOPIC,
    topicSource: topic ? "ai" : "fallback",
    structure: STRUCTURE,
    frames: frames.slice(0, FRAMES_BY_STATUS[focus.status]),
    vocab: vocabFor(profile),
    challenge: buildChallenge(focus),
  };
}

module.exports = { chooseFocus, cleanTopic, buildChallenge, makeBlueprint, framesFor, vocabFor, LEVEL_VOCAB, GOAL_VOCAB, FRAMES, ADVANCED_FRAMES, FALLBACK_TOPICS };
