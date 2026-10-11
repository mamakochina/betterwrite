// Settings you may want to change. Everything else reads from here.

// The AI model used to analyze essays. To switch models, change this one line.
const MODEL = "claude-opus-5-5";

// The small, cheap model used for hints and for judging short practice answers.
const HINT_MODEL = "claude-haiku-5-5";

// A small, cheap model for short jobs (it only words the topic in the pre-writing blueprint).
const TOPIC_MODEL = "claude-haiku-5-5";

// How hard the model thinks: "low", "medium", "high", "xhigh" or "max".
// Higher = better but slower and more expensive.
const EFFORT = "medium";

// The longest answer the model may write (in tokens).
const MAX_TOKENS = 16000;

// Essay length limits (the server checks these again, the browser can be tricked).
const MIN_WORDS = 1; // any text is fine, as long as there is some
const MAX_WORDS = 1000; // only a cost and safety cap

// Price in US dollars per 1 million tokens: [input, output].
// Used to work out the cost of each AI call. Add a line if you switch models.
const PRICES = {
  "claude-opus-5-5": [4, 20],
  "claude-opus-5": [5, 25],
  "claude-opus-4-8": [5, 25],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
  "claude-fable-5-1": [10, 50],
};

// The allowed CEFR-style bands, e.g. "solid B2".
const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];
const STRENGTHS = ["low", "solid", "high"];
const BANDS = LEVELS.flatMap((level) => STRENGTHS.map((s) => s + " " + level));

module.exports = { HINT_MODEL, MODEL, EFFORT, MAX_TOKENS, MIN_WORDS, MAX_WORDS, PRICES, BANDS };
