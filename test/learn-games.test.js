// Tests for the order, levels and rules of the nine Learn words games (learn-words.js): which
// games count towards "learned", how each game's answer is checked, and how learned words come
// back for a review. Pure code: no database, no AI. Dates are built in local time, because
// "different days" means different calendar days on this computer.
const test = require("node:test");
const assert = require("node:assert");
const {
  REVIEW_STEPS,
  exerciseFor,
  MAX_REVIEWS_PER_ROUND,
  LEVELS,
  STAGES,
  GAME_LIST,
  GAMES,
  COUNTING_GAMES,
  wordStatus,
  dueForReview,
  planRound,
  checkAnswer,
  gapOf,
} = require("../learn-words");

const day = (n) => new Date(2026, 9, n, 10, 0).toISOString();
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

// ---- the games: order, level, what counts ----
test("the games are in order, easiest first, in three steps", () => {
  assert.strictEqual(GAME_LIST.length, 10);
  assert.deepStrictEqual(GAME_LIST.map((g) => g.id), ["meet", "pick", "match", "spot", "build", "gap", "recall", "rewrite", "mine", "own"]);
  assert.deepStrictEqual(LEVELS, ["Easy", "Medium", "Hard", "Very hard"]);
  const levels = GAME_LIST.map((g) => g.level);
  assert.deepStrictEqual(levels, [...levels].sort((a, b) => a - b), "a later game is never easier than an earlier one");
  for (const game of GAME_LIST) {
    assert.ok(Number.isInteger(game.level) && game.level >= 1 && game.level <= LEVELS.length, game.id + " has a level");
    assert.ok(STAGES.some((s) => s.id === game.stage), game.id + " is in a known step");
  }
  // The steps follow each other: all "know" games, then "remember", then "use".
  const stageOrder = GAME_LIST.map((g) => STAGES.findIndex((s) => s.id === g.stage));
  assert.deepStrictEqual(stageOrder, [...stageOrder].sort((a, b) => a - b));
});

test("only games that send answers can be answered; only games where I type count", () => {
  assert.ok(!GAMES.includes("meet"));
  assert.strictEqual(GAMES.length, 9);
  assert.deepStrictEqual(COUNTING_GAMES, ["gap", "recall", "rewrite", "mine", "own"]);
  for (const id of COUNTING_GAMES) assert.ok(GAMES.includes(id));
  // Nothing in the first step (choose or arrange) counts.
  for (const game of GAME_LIST.filter((g) => g.stage === "know")) assert.strictEqual(game.counts, false);
});

test("right answers in games where you only choose or arrange do not make a word learned", () => {
  const answers = [right(1, "pick"), right(2, "match"), right(3, "spot"), right(4, "build")];
  assert.deepStrictEqual(wordStatus(answers), { status: "learning", correctDays: 0 });
  assert.deepStrictEqual(wordStatus([right(1, "gap"), right(2, "rewrite")]), { status: "learned", correctDays: 2 });
});

// ---- checking each game ----
const REAL = {
  id: "up-substantial",
  weak: ["big", "large", "huge"],
  c1: "substantial",
  meaning: "large in size, amount or importance",
  example: "The company reported a substantial increase in profits.",
  weakSentence: "The company reported a big increase in profits.",
  distractors: ["reluctant", "adjacent"],
};

test("recall is answered with the C1 word", () => {
  assert.strictEqual(checkAnswer(REAL, "recall", " Substantial "), true);
  assert.strictEqual(checkAnswer(REAL, "recall", "big"), false);
});

test("spot: the tapped word must be inside the weak word", () => {
  const at = REAL.weakSentence.indexOf("big");
  assert.strictEqual(checkAnswer(REAL, "spot", String(at)), true);
  assert.strictEqual(checkAnswer(REAL, "spot", String(at + 2)), true, "any letter of the weak word is inside it");
  assert.strictEqual(checkAnswer(REAL, "spot", String(REAL.weakSentence.indexOf("increase"))), false);
  assert.strictEqual(checkAnswer(REAL, "spot", "big"), false, "the answer is a place, not a word");
  assert.strictEqual(checkAnswer(REAL, "spot", "-3"), false);
});

test("spot: a weak phrase is found whole", () => {
  const item = { ...REAL, weak: ["look at"], c1: "examine", weakSentence: "We must look at the evidence." };
  assert.strictEqual(checkAnswer(item, "spot", String(item.weakSentence.indexOf("look"))), true);
  assert.strictEqual(checkAnswer(item, "spot", String(item.weakSentence.indexOf("at"))), true);
  assert.strictEqual(checkAnswer(item, "spot", String(item.weakSentence.indexOf("evidence"))), false);
});

test("build: the words must come in the order of the example", () => {
  assert.strictEqual(checkAnswer(REAL, "build", "The company reported a substantial increase in profits."), true);
  assert.strictEqual(checkAnswer(REAL, "build", "the company reported a substantial increase in profits"), true);
  assert.strictEqual(checkAnswer(REAL, "build", "The company reported a increase substantial in profits."), false);
});

test("build: another good order is right when the C1 word keeps its neighbours", () => {
  const item = { ...REAL, c1: "demonstrate", example: "The results demonstrate that the new method works well." };
  assert.strictEqual(checkAnswer(item, "build", "the new results demonstrate that the method works well"), true);
  assert.strictEqual(checkAnswer(item, "build", "The results demonstrate that the new method works well."), true);
  // the C1 word has other neighbours, or the words are not the same
  assert.strictEqual(checkAnswer(item, "build", "that the results demonstrate the new method works well"), false);
  assert.strictEqual(checkAnswer(item, "build", "The results demonstrate that the method works well."), false);
});

test("rewrite: the whole sentence with the C1 word and without the weak word", () => {
  assert.strictEqual(checkAnswer(REAL, "rewrite", "The company reported a substantial increase in profits."), true);
  assert.strictEqual(checkAnswer(REAL, "rewrite", "This year the firm announced a substantial rise in its profits."), true, "my own words are fine");
  assert.strictEqual(checkAnswer(REAL, "rewrite", "The company reported a big increase in profits."), false, "the weak word is still there");
  assert.strictEqual(checkAnswer(REAL, "rewrite", "The company reported a substantial big increase in profits."), false);
  assert.strictEqual(checkAnswer(REAL, "rewrite", "Substantial."), false, "too short to be the sentence");
  assert.strictEqual(checkAnswer(REAL, "rewrite", "The firm reported a considerable increase in profits."), false, "the C1 word is missing");
});

test("rewrite: -s, -ed and -ing endings of the C1 word are fine", () => {
  const item = {
    ...REAL,
    weak: ["show"],
    c1: "demonstrate",
    weakSentence: "The results show a clear trend in sales.",
    example: "The results demonstrate a clear trend in sales.",
  };
  assert.strictEqual(checkAnswer(item, "rewrite", "The latest report demonstrates a clear trend in sales."), true);
  assert.strictEqual(checkAnswer(item, "rewrite", "The latest report shows a clear trend in sales."), false);
});

test("own sentence, the free first check: has the C1 word, is one real sentence, is not the example", () => {
  assert.strictEqual(checkAnswer(REAL, "own", "My brother earns a substantial salary in Dubai."), true);
  assert.strictEqual(checkAnswer(REAL, "own", "A substantial salary."), false, "fewer than 6 words");
  assert.strictEqual(checkAnswer(REAL, "own", "My brother earns a big salary in Dubai."), false, "no C1 word");
  assert.strictEqual(checkAnswer(REAL, "own", REAL.example), false, "the example is not my own sentence");
  assert.strictEqual(checkAnswer(REAL, "own", 42), false);
  assert.strictEqual(checkAnswer(REAL, "own", "My brother earns a substantial salary. ".repeat(15)), false, "more than 60 words is not one sentence");
});

// ---- coming back: reviews ----
const LEARNED_ANSWERS = (first, second) => [right(first), right(second, "recall")];

test("the wait for a review grows each time: 3, then 7, then 21 days after the last typed answer", () => {
  assert.deepStrictEqual(REVIEW_STEPS, [3, 7, 21]);
  const twoDays = LEARNED_ANSWERS(1, 2); // just learned, last answer on the 2nd
  assert.strictEqual(dueForReview(twoDays, new Date(2026, 9, 4)), false, "2 days later");
  assert.strictEqual(dueForReview(twoDays, new Date(2026, 9, 5)), true, "3 days later");
  const threeDays = [...twoDays, right(5, "rewrite")]; // right on a 3rd day
  assert.strictEqual(dueForReview(threeDays, new Date(2026, 9, 11)), false, "6 days later");
  assert.strictEqual(dueForReview(threeDays, new Date(2026, 9, 12)), true, "7 days later");
  const fourDays = [...threeDays, right(12, "own")];
  assert.strictEqual(dueForReview(fourDays, new Date(2026, 9, 31)), false, "19 days later");
  assert.strictEqual(dueForReview(fourDays, new Date(2026, 10, 2)), true, "21 days later");
  const fiveDays = [...fourDays, right(33, "gap")];
  assert.strictEqual(dueForReview(fiveDays, new Date(2026, 10, 22)), false, "the last step stays at 21 days: 20 days later");
  assert.strictEqual(dueForReview(fiveDays, new Date(2026, 10, 23)), true, "21 days later");
});

test("a learned word I got wrong comes back the next day", () => {
  const answers = [...LEARNED_ANSWERS(1, 2), wrong(5, "recall")];
  assert.strictEqual(dueForReview(answers, new Date(2026, 9, 5, 22)), false, "the same day");
  assert.strictEqual(dueForReview(answers, new Date(2026, 9, 6)), true, "the next day");
});

test("a word that is not learned is never due; a wrong choosing game does not matter", () => {
  assert.strictEqual(dueForReview([right(1)], new Date(2026, 9, 25)), false);
  assert.strictEqual(dueForReview([], new Date(2026, 9, 25)), false);
  const answers = [...LEARNED_ANSWERS(1, 2), wrong(3, "pick")];
  assert.strictEqual(dueForReview(answers, new Date(2026, 9, 4)), false, "a wrong pick is not a typed answer");
});

test("a round says why each word is there: again, review or new", () => {
  const answers = { w2: [right(1)], w3: LEARNED_ANSWERS(1, 2) };
  const plan = planRound(ITEMS, answers, new Date(2026, 9, 12));
  assert.deepStrictEqual(
    plan.map((p) => [p.item.id, p.kind]),
    [
      ["w2", "again"],
      ["w3", "review"],
      ["w1", "new"],
      ["w4", "new"],
      ["w5", "new"],
    ]
  );
});

test("at most 2 due reviews go in a round, so new words keep coming", () => {
  assert.strictEqual(MAX_REVIEWS_PER_ROUND, 2);
  const answers = {};
  ITEMS.slice(0, 4).forEach((item, i) => (answers[item.id] = LEARNED_ANSWERS(1 + i, 2 + i)));
  const plan = planRound(ITEMS, answers, new Date(2026, 9, 20));
  assert.deepStrictEqual(
    plan.map((p) => [p.item.id, p.kind]),
    [
      ["w1", "review"],
      ["w2", "review"],
      ["w5", "new"],
      ["w6", "new"],
      ["w7", "new"],
    ]
  );
});

test("a word I only practised by choosing comes back as 'again' until I type it right", () => {
  const answers = { w1: [right(2, "pick"), right(2, "match")] };
  const plan = planRound(ITEMS, answers, new Date(2026, 9, 2));
  assert.deepStrictEqual([plan[0].item, plan[0].kind], [ITEMS[0], "again"]);
});

// ---- the coach picks the exercise ----
const WITH_WEAK = ITEMS[0]; // example holds the C1 word, weakSentence holds the weak word
const NO_TEXT = { id: "bank-1", c1: "adopting", meaning: "starting to use", weak: ["using"], weakSentence: "", example: "", distractors: [] };

test("exerciseFor: a new word with a usable example is met, then filled in; without one it is recalled", () => {
  assert.strictEqual(exerciseFor({ item: WITH_WEAK, kind: "new" }), "see");
  assert.strictEqual(exerciseFor({ item: NO_TEXT, kind: "new" }), "recall");
  // an example that does not hold the C1 word cannot make a gap
  assert.strictEqual(exerciseFor({ item: { ...WITH_WEAK, example: "Nothing useful here." }, kind: "new" }), "recall");
});

test("exerciseFor: a word I am learning is a gap until I typed it right once, then recall", () => {
  assert.strictEqual(exerciseFor({ item: WITH_WEAK, kind: "again", correctDays: 0 }), "gap");
  assert.strictEqual(exerciseFor({ item: WITH_WEAK, kind: "again", correctDays: 1 }), "recall");
  assert.strictEqual(exerciseFor({ item: NO_TEXT, kind: "again", correctDays: 0 }), "recall", "no example, no gap");
});

test("exerciseFor: a review rewrites my sentence when there is one, otherwise I write my own", () => {
  assert.strictEqual(exerciseFor({ item: WITH_WEAK, kind: "review", correctDays: 2 }), "rewrite");
  assert.strictEqual(exerciseFor({ item: NO_TEXT, kind: "review", correctDays: 2 }), "own");
  // a weak sentence without any of the weak words cannot be rewritten
  assert.strictEqual(exerciseFor({ item: { ...WITH_WEAK, weakSentence: "Nothing to change here." }, kind: "review" }), "own");
});

test("planRound gives every word its exercise", () => {
  const answers = { w2: [right(1)], w3: LEARNED_ANSWERS(1, 2), w4: [right(1), wrong(1, "gap")] };
  const plan = planRound(ITEMS, answers, new Date(2026, 9, 12));
  assert.deepStrictEqual(
    plan.map((p) => [p.item.id, p.kind, p.exercise]),
    [
      ["w2", "again", "recall"],
      ["w4", "again", "recall"],
      ["w3", "review", "rewrite"],
      ["w1", "new", "see"],
      ["w5", "new", "see"],
    ]
  );
  const fresh = planRound(ITEMS, { w1: [wrong(2)] }, new Date(2026, 9, 2));
  assert.deepStrictEqual([fresh[0].kind, fresh[0].exercise], ["again", "gap"], "never typed right: still the easy gap");
});

test("my own Word bank words come before the list words when both are new; reviews and 'again' still lead", () => {
  const bank = [1, 2].map((n) => ({ ...NO_TEXT, id: "bank-" + n, c1: "mine" + n }));
  const answers = { w2: [right(1)], w3: LEARNED_ANSWERS(1, 2) };
  const plan = planRound([...bank, ...ITEMS], answers, new Date(2026, 9, 12));
  assert.deepStrictEqual(
    plan.map((p) => [p.item.id, p.kind]),
    [
      ["w2", "again"],
      ["w3", "review"],
      ["bank-1", "new"],
      ["bank-2", "new"],
      ["w1", "new"],
    ]
  );
});

test("a Word bank word with no example or weak sentence is answered safely", () => {
  assert.strictEqual(checkAnswer(NO_TEXT, "recall", "Adopting"), true);
  assert.strictEqual(checkAnswer(NO_TEXT, "gap", "adopting"), true);
  assert.strictEqual(checkAnswer(NO_TEXT, "rewrite", "We are adopting a new plan today."), false, "no sentence to rewrite");
  assert.strictEqual(checkAnswer(NO_TEXT, "build", ""), false);
  assert.strictEqual(checkAnswer(NO_TEXT, "spot", "0"), false);
  assert.strictEqual(checkAnswer(NO_TEXT, "own", "My city is adopting a new bus plan this year."), true);
  assert.strictEqual(gapOf(NO_TEXT).text, "");
  const mine = { ...NO_TEXT, weakSentence: "We are using a new plan for the bus.", example: "We are adopting a new plan for the bus." };
  assert.strictEqual(checkAnswer(mine, "rewrite", "We are adopting a new plan for the bus."), true);
  assert.strictEqual(checkAnswer(mine, "rewrite", "We are using a new plan for the bus."), false);
});

// ---- "Upgrade your own writing" (mine) ----
test("exerciseFor: a list word due for review rewrites a sentence I really wrote when there is one", () => {
  const own = { ...WITH_WEAK, ownSentence: "I told the weak1 story to my friends yesterday." };
  assert.strictEqual(exerciseFor({ item: own, kind: "review" }), "mine");
  assert.strictEqual(exerciseFor({ item: WITH_WEAK, kind: "review" }), "rewrite", "no sentence of mine: as before");
  assert.strictEqual(exerciseFor({ item: own, kind: "new" }), "see", "only reviews use it");
  // a Word bank upgrade keeps "rewrite": its weak sentence already is my own
  assert.strictEqual(exerciseFor({ item: { ...own, id: "bank-4" }, kind: "review" }), "rewrite");
});

test("mine: the sentence of mine is rewritten with the C1 word and without the weak word", () => {
  const item = { ...WITH_WEAK, ownSentence: "I told the weak1 story to my friends yesterday." };
  assert.strictEqual(checkAnswer(item, "mine", "I told the strong1 story to my friends yesterday."), true);
  assert.strictEqual(checkAnswer(item, "mine", "I told the weak1 story to my friends yesterday."), false, "weak word left in");
  assert.strictEqual(checkAnswer(item, "mine", "I told the story."), false, "much shorter");
  assert.strictEqual(checkAnswer(WITH_WEAK, "mine", "The strong1 word is here."), false, "no sentence of mine: never right");
  assert.ok(GAME_LIST.find((g) => g.id === "mine").counts);
  assert.strictEqual(wordStatus([right(1, "mine"), right(2, "mine")]).status, "learned");
});

test("new words from my Word bank keep 2 places, even when words I am learning fill the round", () => {
  const mine = [1, 2, 3].map((n) => ({ ...ITEMS[0], id: "bank-" + n, c1: "mine" + n }));
  const answers = {};
  ITEMS.forEach((item) => (answers[item.id] = [{ game: "pick", correct: true, date: day(1) }]));
  const plan = planRound([...mine, ...ITEMS], answers, new Date(2026, 9, 12));
  assert.deepStrictEqual(
    plan.map((p) => [p.item.id, p.kind]),
    [
      ["w1", "again"],
      ["w2", "again"],
      ["w3", "again"],
      ["bank-1", "new"],
      ["bank-2", "new"],
    ]
  );
});

test("my Word bank words come before new list words when there is room", () => {
  const mine = [{ ...ITEMS[0], id: "bank-9", c1: "mine9" }];
  const plan = planRound([...mine, ...ITEMS], { w2: [right(1)] }, new Date(2026, 9, 12));
  assert.deepStrictEqual(plan.map((p) => p.item.id), ["w2", "bank-9", "w1", "w3", "w4"]);
});

test("every round teaches something new: 2 new list words even when 5 words are still being learned", () => {
  const answers = {};
  ITEMS.slice(0, 5).forEach((item) => (answers[item.id] = [{ game: "pick", correct: true, date: day(1) }]));
  const plan = planRound(ITEMS, answers, new Date(2026, 9, 12));
  assert.deepStrictEqual(
    plan.map((p) => [p.item.id, p.kind]),
    [
      ["w1", "again"],
      ["w2", "again"],
      ["w3", "again"],
      ["w6", "new"],
      ["w7", "new"],
    ]
  );
});
