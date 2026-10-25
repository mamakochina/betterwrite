// Settings you may want to change. Everything else reads from here.

// The AI model used to analyze essays. To switch models, change this one line.
const MODEL = "claude-opus-5-5";

// The small, cheap model used for hints and for judging short practice answers.
const HINT_MODEL = "claude-haiku-4-5";

// The mid model that checks a task (the fast check, one call per try) and writes its C1 version
// (only on a pass, the last try or "Show me a C1 version"). Task texts are short.
const TASK_MODEL = "claude-sonnet-5-5";

// The model that writes the records of a task try for the ledger (mistakes, correct uses, phrase
// uses) in the background, so the page never waits for it. Tagging is a short judgment: the small model.
const RECORDS_MODEL = HINT_MODEL;

// The model for "Think first" (judging the logic of my notes). The small model missed repeats, so it starts as the mid model.
const THINK_MODEL = TASK_MODEL;

// How hard the task model thinks. "medium" is enough for short texts and keeps checks cheap.
const TASK_EFFORT = "medium";

// A small, cheap model for short jobs (it only words the topic in the pre-writing blueprint).
const TOPIC_MODEL = "claude-haiku-4-5";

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
  "claude-haiku-4-5": [1, 5],
  "claude-haiku-4-5-20251001": [1, 5],
  "claude-fable-5-1": [10, 50],
};

// Prompt caching: the fixed part of a prompt can be saved by the AI provider for a few
// minutes. Writing it to the cache costs a bit more than normal input, reading it back
// costs much less. These multiply the input price above.
const CACHE_WRITE_PRICE = 1.25;
const CACHE_READ_PRICE = 0.1;

// My AI provider charges about 1.55 times the list prices above (measured from its usage log
// on 12 Oct 2026). Every cost the app works out is multiplied by this.
// Change it if the provider or the provider's group changes.
const PROVIDER_PRICE_FACTOR = 1.55;

// The most the AI may cost in one calendar month, in US dollars. Every logged AI call counts,
// test runs too. Once this month's cost reaches it, the app makes no more AI calls until next month.
const MONTHLY_BUDGET_USD = 60;

// Caps for everyone except me (AYB, user 1), since anyone may sign up and every call runs on my AI key.
// DAILY_USER_USD: the most one person's AI calls may cost in one day (every kind of call counts).
// PUBLIC_MONTHLY_USD: the most all those people together may cost in one month. I am never blocked by either.
// Fly secrets DAILY_USER_USD and PUBLIC_MONTHLY_USD change them without a deploy.
const DAILY_USER_USD = 0.4;
const PUBLIC_MONTHLY_USD = 40;

// The allowed CEFR-style bands, e.g. "solid B2".
const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];
const STRENGTHS = ["low", "solid", "high"];
const BANDS = LEVELS.flatMap((level) => STRENGTHS.map((s) => s + " " + level));

module.exports = { THINK_MODEL, RECORDS_MODEL, HINT_MODEL, TOPIC_MODEL, TASK_MODEL, TASK_EFFORT, MODEL, EFFORT, CACHE_WRITE_PRICE, CACHE_READ_PRICE, PROVIDER_PRICE_FACTOR, MONTHLY_BUDGET_USD, DAILY_USER_USD, PUBLIC_MONTHLY_USD, MAX_TOKENS, MIN_WORDS, MAX_WORDS, PRICES, BANDS };
