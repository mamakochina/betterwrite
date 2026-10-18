// Tests for the Learn words rules (learn-words.js) and the weak word finder
// (public/upgrade-hints.js). Dates are built in local time, because "different days" means
// different calendar days on this computer.
const test = require("node:test");
const assert = require("node:assert");
const {
  LEARNED_DAYS,
  ROUND_SIZE,
  REVIEW_STEPS,
  MAX_REVIEWS_PER_ROUND,
  LEVELS,
  STAGES,
  GAME_LIST,
  GAMES,
  COUNTING_GAMES,
  wordStatus,
  journeyOf,
  learnedAt,
  dueForReview,
  planRound,
  pickRound,
  checkAnswer,
  gapOf,
  startedUpgrades,
  sameText,
} = require("../learn-words");
const { findWeakWords } = require("../public/upgrade-hints");

const day = (n) => new Date(2026, 9, n, 10, 0).toISOString();
// The default game is "gap": a game that counts towards "learned" (you type the word).
const right = (n, game = "gap") => ({ game, correct: true, date: day(n) });
const wrong = (n, game = "gap") => ({ game, correct: false, date: day(n) });

const ITEMS = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
  id: "w" + n,
  weak: ["weak" + n],
  c1: "strong" + n,
  meaning: "meaning " + n,
  example: "The strong" + n + " word is here.",
  weakSentence: "The weak" + n + " word is here.",
  distractors: ["a", "b"],
}));

test("a word with no answers is new", () => {
  assert.deepStrictEqual(wordStatus([]), { status: "new", correctDays: 0 });
  assert.strictEqual(wordStatus(undefined).status, "new");
});

test("wrong answers only make a word learning", () => {
  assert.deepStrictEqual(wordStatus([wrong(1), wrong(2)]), { status: "learning", correctDays: 0 });
});

test("right twice on the same day is not enough: learned needs different days", () => {
  assert.strictEqual(LEARNED_DAYS, 2);
  assert.deepStrictEqual(wordStatus([right(1), right(1, "recall")]), { status: "learning", correctDays: 1 });
});

test("right on 2 different days makes a word learned", () => {
  assert.deepStrictEqual(wordStatus([right(1), wrong(2), right(3, "recall")]), { status: "learned", correctDays: 2 });
});

test("right answers in games where you only choose or arrange do not make a word learned", () => {
  const choosing = ["pick", "match", "spot", "build"];
  for (const game of choosing) assert.ok(!COUNTING_GAMES.includes(game), game + " should not count");
  const answers = [right(1, "pick"), right(2, "match"), right(3, "spot"), right(4, "build")];
  assert.deepStrictEqual(wordStatus(answers), { status: "learning", correctDays: 0 });
});

test("the games that count are the ones where you type: gap, recall, rewrite, upgrade my writing, own sentence", () => {
  assert.deepStrictEqual(COUNTING_GAMES, ["gap", "recall", "rewrite", "mine", "own"]);
  assert.deepStrictEqual(wordStatus([right(1, "gap"), right(2, "rewrite")]), { status: "learned", correctDays: 2 });
});

test("a round has at most 5 words, new words in file order", () => {
  const round = pickRound(ITEMS, {}, new Date(2026, 9, 10));
  assert.strictEqual(ROUND_SIZE, 5);
  assert.deepStrictEqual(round.map((i) => i.id), ["w1", "w2", "w3", "w4", "w5"]);
});

test("words I am learning come before new words on their next day", () => {
  const answers = { w3: [right(1)], w6: [wrong(1)] };
  const round = pickRound(ITEMS, answers, new Date(2026, 9, 2));
  assert.deepStrictEqual(round.map((i) => i.id), ["w3", "w6", "w1", "w2", "w4"]);
});

test("a word answered right today waits behind the new words", () => {
  const answers = { w1: [right(2)] };
  const round = pickRound(ITEMS, answers, new Date(2026, 9, 2));
  assert.deepStrictEqual(round.map((i) => i.id), ["w2", "w3", "w4", "w5", "w6"]);
});

test("when nothing is new, learned words come back for review, the oldest answer first", () => {
  const answers = {};
  ITEMS.forEach((item, i) => (answers[item.id] = [right(1 + i), right(10 + i)]));
  const round = pickRound(ITEMS, answers, new Date(2026, 9, 25));
  assert.deepStrictEqual(round.map((i) => i.id), ["w1", "w2", "w3", "w4", "w5"]);
});

test("the server checks answers: the C1 word for pick and gap, the meaning for match", () => {
  const item = ITEMS[0];
  assert.strictEqual(checkAnswer(item, "pick", "Strong1"), true);
  assert.strictEqual(checkAnswer(item, "gap", "  strong1. "), true);
  assert.strictEqual(checkAnswer(item, "gap", "weak1"), false);
  assert.strictEqual(checkAnswer(item, "match", "meaning 1"), true);
  assert.strictEqual(checkAnswer(item, "match", "strong1"), false);
  assert.strictEqual(checkAnswer(item, "pick", 5), false);
  assert.throws(() => checkAnswer(item, "meet", "strong1"), /Unknown game/);
});

test("sameText ignores capitals, spaces and end marks", () => {
  assert.ok(sameText("Owing  To", "owing to."));
  assert.ok(!sameText("owing", "owing to"));
});

test("the gap sentence hides the C1 word, also a phrase, also at the start", () => {
  assert.deepStrictEqual(gapOf({ c1: "substantial", example: "The company reported a substantial increase." }), {
    text: "The company reported a ___ increase.",
    firstLetter: "s",
  });
  assert.strictEqual(gapOf({ c1: "owing to", example: "The match ended owing to rain." }).text, "The match ended ___ rain.");
  assert.strictEqual(gapOf({ c1: "numerous", example: "Numerous studies agree." }).text, "___ studies agree.");
});

test("every word I have started goes to the writing boxes, with its status; a new word does not", () => {
  const answers = { w1: [right(1), right(2)], w2: [right(1)], w3: [wrong(1)] };
  assert.deepStrictEqual(
    startedUpgrades(ITEMS, answers).map((u) => [u.id, u.status]),
    [["w1", "learned"], ["w2", "practising"], ["w3", "practising"]],
    "w4 to w7 were never answered: no underline"
  );
  assert.deepStrictEqual(startedUpgrades(ITEMS, answers)[0], { id: "w1", weak: ["weak1"], c1: "strong1", meaning: "meaning 1", status: "learned" });
});

test("a started word with underline false is not underlined", () => {
  const items = [{ ...ITEMS[0], underline: false }, ITEMS[1]];
  const answers = { w1: [right(1), right(2)], w2: [right(1)] };
  assert.deepStrictEqual(startedUpgrades(items, answers).map((u) => u.id), ["w2"]);
  assert.strictEqual(wordStatus(answers.w1).status, "learned");
});

// ---- findWeakWords ----
const LEARNED = [
  { weak: ["big", "large"], c1: "substantial" },
  { weak: ["look at", "looks at"], c1: "examine" },
  { weak: ["look"], c1: "glance" },
  { weak: ["large"], c1: "considerable" },
];

test("a weak word with a learned C1 word is found, with every learned suggestion", () => {
  const text = "A Big plan and a large one.";
  const found = findWeakWords(text, LEARNED);
  assert.deepStrictEqual(
    found.map((f) => [text.slice(f.start, f.end), f.suggestions]),
    [
      ["Big", ["substantial"]],
      ["large", ["substantial", "considerable"]],
    ]
  );
});

test("a phrase wins over its first word, and the space may be a line break", () => {
  const found = findWeakWords("We look at\nit. We look away.", LEARNED);
  assert.deepStrictEqual(
    found.map((f) => [f.weak, f.suggestions]),
    [
      ["look at", ["examine"]],
      ["look", ["glance"]],
    ]
  );
});

test("a weak word inside another word is not found", () => {
  assert.deepStrictEqual(findWeakWords("A bigger, hard-big and biggest idea. Biggish.", LEARNED), []);
});

test("nothing learned, or no text, finds nothing", () => {
  assert.deepStrictEqual(findWeakWords("A big plan.", []), []);
  assert.deepStrictEqual(findWeakWords("", LEARNED), []);
});

test("journeyOf: new, practising, learned, owned in one line", () => {
  assert.strictEqual(journeyOf("new", false), "new");
  assert.strictEqual(journeyOf("learning", false), "practising");
  assert.strictEqual(journeyOf("learned", false), "learned");
  assert.strictEqual(journeyOf("learned", true), "owned");
  assert.strictEqual(journeyOf("learning", true), "owned", "used in my writing on 2 days: owned, even if Learn is not done");
});

test("learnedAt: the date of the right typed answer on the second different day", () => {
  assert.strictEqual(learnedAt([]), null);
  assert.strictEqual(learnedAt([right(1), right(1)]), null, "two answers on one day: not learned");
  assert.strictEqual(learnedAt([right(1, "pick"), right(2, "pick")]), null, "choosing games do not count");
  assert.strictEqual(learnedAt([right(3), right(1), wrong(2), right(5)]), day(3), "the second day in time order, not list order");
});

test("findWeakWords: a word I am still practising is listed in `learning`, so the tip can say so", () => {
  const upgrades = [
    { weak: ["big"], c1: "substantial", status: "learned" },
    { weak: ["big"], c1: "considerable", status: "practising" },
    { weak: ["good"], c1: "beneficial", status: "practising" },
  ];
  const [big, good] = findWeakWords("A big plan is good.", upgrades);
  assert.deepStrictEqual(big.suggestions, ["substantial", "considerable"]);
  assert.deepStrictEqual(big.learning, ["considerable"]);
  assert.deepStrictEqual(good.learning, ["beneficial"]);
  assert.deepStrictEqual(findWeakWords("A big plan.", [{ weak: ["big"], c1: "substantial" }])[0].learning, []);
});
