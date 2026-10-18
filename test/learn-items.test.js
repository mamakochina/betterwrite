// Tests for learn-items.js: which Word bank phrases can be trained, and how one becomes a
// Learn item (with MY sentence as the weak sentence for a word upgrade). Pure code: no database.
const test = require("node:test");
const assert = require("node:assert");
const { isTrainable, bankItem } = require("../learn-items");
const { exerciseFor, checkAnswer } = require("../learn-words");

const LIST = ["substantial", "numerous", "owing to", "scrutinise"].map((c1) => ({ c1 }));

const upgradeRow = { id: 12, source: "upgrade", phrase: "adopting", meaning: "starting to use", example: "", upgradeFrom: "using" };
const attempts = [
  { text: "Other try.", result: { word_upgrade: [{ from: "caused", to: "brought about", meaning: "x" }] } },
  {
    text: "Many cities are Using electric buses. They save money. I think it is good.",
    result: {
      word_upgrade: [{ from: "using", to: "adopting", meaning: "starting to use" }],
      c1_version: { text: "Many cities are adopting electric buses, which saves money. This is a sound policy." },
    },
  },
];

test("only upgrades, core phrases and topic phrases can be trained", () => {
  for (const source of ["upgrade", "core", "topic"]) assert.strictEqual(isTrainable({ source, phrase: "adopting", meaning: "m" }), true, source);
  assert.strictEqual(isTrainable({ source: "skill", phrase: "adopting", meaning: "m" }), false, "skill-card chips are templates");
  assert.strictEqual(isTrainable({ source: "learn", phrase: "adopting", meaning: "m" }), false, "learn words are already list words");
  assert.strictEqual(isTrainable(null), false);
});

test("a phrase needs a meaning and must be short and typeable", () => {
  const ok = { source: "core", phrase: "on the grounds that", meaning: "because" };
  assert.strictEqual(isTrainable(ok), true);
  assert.strictEqual(isTrainable({ ...ok, meaning: "" }), false);
  assert.strictEqual(isTrainable({ ...ok, phrase: "  " }), false);
  for (const phrase of ["not only ... but also", "not only … but", "widen / narrow the gap", "address (a problem)", "Having + past participle", "a phrase of six words in total"]) {
    assert.strictEqual(isTrainable({ ...ok, phrase }), false, phrase);
  }
  assert.strictEqual(isTrainable({ ...ok, phrase: "one two three four five" }), true, "five words is the limit");
});

test("a word upgrade gets my own sentence as the weak sentence and the C1 version's sentence as the example", () => {
  const item = bankItem(upgradeRow, attempts, LIST);
  assert.strictEqual(item.id, "bank-12");
  assert.strictEqual(item.source, "upgrade");
  assert.strictEqual(item.c1, "adopting");
  assert.strictEqual(item.meaning, "starting to use");
  assert.deepStrictEqual(item.weak, ["using"]);
  assert.strictEqual(item.weakSentence, "Many cities are Using electric buses.");
  assert.strictEqual(item.example, "Many cities are adopting electric buses, which saves money.");
  assert.strictEqual(item.underline, false);
  // the exercises make sense with these texts
  assert.strictEqual(exerciseFor({ item, kind: "new" }), "see");
  assert.strictEqual(exerciseFor({ item, kind: "review" }), "rewrite");
  assert.strictEqual(checkAnswer(item, "rewrite", "Many cities are adopting electric buses."), true);
  assert.strictEqual(checkAnswer(item, "rewrite", "Many cities are using electric buses."), false);
});

test("when the try or the C1 version cannot be found, the sentences are empty (no crash)", () => {
  const noTry = bankItem(upgradeRow, [], LIST);
  assert.deepStrictEqual([noTry.weakSentence, noTry.example], ["", ""]);
  const noC1 = bankItem(upgradeRow, [{ text: "We are using it.", result: { word_upgrade: [{ from: "using", to: "adopting" }], c1_version: null } }], LIST);
  assert.deepStrictEqual([noC1.weakSentence, noC1.example], ["We are using it.", ""]);
  const noResult = bankItem(upgradeRow, [{ text: "x", result: null }], LIST);
  assert.strictEqual(noResult.weakSentence, "");
  assert.strictEqual(exerciseFor({ item: noTry, kind: "review" }), "own");
  assert.strictEqual(exerciseFor({ item: noTry, kind: "new" }), "recall");
});

test("the weak word must be a whole word in my sentence", () => {
  const item = bankItem(upgradeRow, [{ text: "The housing is old. We are using it.", result: { word_upgrade: [{ from: "using", to: "adopting" }] } }], LIST);
  assert.strictEqual(item.weakSentence, "We are using it.", "housing contains 'using' but is not the word");
});

test("a core or topic phrase keeps its own meaning and example, with no weak word", () => {
  const core = bankItem({ id: 3, source: "core", phrase: "on the grounds that", meaning: "because", example: "He left on the grounds that it was late.", upgradeFrom: "" }, attempts, LIST);
  assert.deepStrictEqual([core.weak, core.weakSentence, core.example], [[], "", "He left on the grounds that it was late."]);
  const topic = bankItem({ id: 4, source: "topic", phrase: "foster a sense of belonging", meaning: "help people feel part of a group", example: "" }, attempts, LIST);
  assert.deepStrictEqual([topic.weak, topic.weakSentence, topic.example], [[], "", ""]);
  assert.strictEqual(exerciseFor({ item: topic, kind: "new" }), "recall");
});

test("a core phrase saved as an upgrade also gets my own weak sentence", () => {
  const row = { id: 5, source: "core", phrase: "brought about", meaning: "caused", example: "The storm brought about delays.", upgradeFrom: "caused" };
  const item = bankItem(row, [{ text: "The rain caused big delays.", result: { word_upgrade: [{ from: "caused", to: "brought about" }] } }], LIST);
  assert.strictEqual(item.weakSentence, "The rain caused big delays.");
  assert.strictEqual(item.example, "The storm brought about delays.", "the core list's own example is kept");
});

test("distractors are two C1 words of the list, never the phrase itself, the same every time", () => {
  const item = bankItem(upgradeRow, attempts, LIST);
  assert.strictEqual(item.distractors.length, 2);
  assert.ok(item.distractors.every((c1) => LIST.some((l) => l.c1 === c1) && c1 !== "adopting"));
  assert.notStrictEqual(item.distractors[0], item.distractors[1]);
  assert.deepStrictEqual(bankItem(upgradeRow, attempts, LIST).distractors, item.distractors);
  const same = bankItem({ ...upgradeRow, phrase: "Numerous" }, attempts, LIST);
  assert.ok(!same.distractors.some((c1) => c1.toLowerCase() === "numerous"));
  assert.deepStrictEqual(bankItem(upgradeRow, attempts, []).distractors, []);
});

// ---- ownSentenceFor: a real sentence of mine that holds the weak word ----
const { ownSentenceFor, ownSentenceOf } = require("../learn-items");
const BIG = { id: "up-big", c1: "substantial", weak: ["big", "large"] };

test("ownSentenceFor gives the newest sentence of mine that holds a weak word", () => {
  const texts = [
    "Nothing here. We built a big new library in my town last year.", // newest
    "My uncle has a large collection of old coins at home.",
  ];
  assert.strictEqual(ownSentenceFor(BIG, texts), "We built a big new library in my town last year.");
  assert.strictEqual(ownSentenceFor(BIG, [texts[1], texts[0]]), "My uncle has a large collection of old coins at home.", "the order of the texts decides");
});

test("ownSentenceFor needs 6 to 40 words, a whole weak word, and not the C1 word", () => {
  assert.strictEqual(ownSentenceFor(BIG, ["A big plan today."]), "", "too short");
  const long = "We talked about a big plan " + "and more ".repeat(20) + "today.";
  assert.strictEqual(ownSentenceFor(BIG, [long]), "", "too long");
  assert.strictEqual(ownSentenceFor(BIG, ["The bigger plan was good for all of us here."]), "", "bigger is not big");
  assert.strictEqual(ownSentenceFor(BIG, ["We made a big and substantial plan for the town."]), "", "already uses the C1 word");
  assert.strictEqual(ownSentenceFor(BIG, ["We built a big new library in my town last year."]).length > 0, true, "six words is enough");
  assert.strictEqual(ownSentenceFor(BIG, ["A big plan for my town today."]), "A big plan for my town today.");
});

test("ownSentenceFor gives an empty string when nothing matches or there is no writing", () => {
  assert.strictEqual(ownSentenceFor(BIG, ["We walked to the park and had lunch there."]), "");
  assert.strictEqual(ownSentenceFor(BIG, []), "");
  assert.strictEqual(ownSentenceFor(BIG, undefined), "");
  assert.strictEqual(ownSentenceFor({ id: "x", c1: "adopting", weak: [] }, ["We are using the new system at school now."]), "");
});

test("a word upgrade from a check already has my sentence; other words search my writing", () => {
  const item = bankItem(upgradeRow, attempts, LIST);
  assert.strictEqual(ownSentenceOf(item, []), "Many cities are Using electric buses.");
  assert.strictEqual(ownSentenceOf(BIG, ["We built a big new library in my town last year."]), "We built a big new library in my town last year.");
});
