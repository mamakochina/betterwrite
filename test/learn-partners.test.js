// Tests for the "partners" of the Learn words games (learn-words.js): whole phrases that go with
// the stronger word ("a substantial increase", "mitigate the risk"). With partners, "Fill the gap"
// hides the WHOLE phrase and "Say it from memory" shows a phrase with a gap and accepts the word or
// the phrase. A word with no partners plays exactly as before (the other Learn tests cover that).
// Pure code: no database, no AI.
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const {
  partnersOf,
  gapOf,
  recallGapOf,
  answerOf,
  checkAnswer,
  exerciseFor,
  planRound,
  wordStatus,
  COUNTING_GAMES,
} = require("../learn-words");

const SUBSTANTIAL = {
  id: "up-substantial",
  weak: ["big", "large", "huge"],
  c1: "substantial",
  meaning: "large in size, amount or importance",
  example: "The company reported a substantial increase in profits.",
  weakSentence: "The company reported a big increase in profits.",
  distractors: ["reluctant", "adjacent"],
  partners: ["a substantial increase", "a substantial amount"],
};
const MITIGATE = {
  id: "up-mitigate",
  weak: ["reduce", "lessen"],
  c1: "mitigate",
  meaning: "make something less serious or less harmful",
  example: "New trees in the city can mitigate the risk of flooding.",
  weakSentence: "New trees in the city can reduce the risk of flooding.",
  distractors: ["accelerate", "postpone"],
  partners: ["mitigate the risk", "mitigate the impact"],
};
// A stronger word of two words, as the list has a few ("contribute to", "account for").
const CONTRIBUTE = {
  id: "up-contribute",
  weak: ["cause"],
  c1: "contribute to",
  meaning: "be one of the reasons for something",
  example: "Poor sleep can contribute to weight gain and stress.",
  weakSentence: "Poor sleep can cause weight gain and stress.",
  distractors: ["depend on", "object to"],
  partners: ["contribute to weight gain", "contribute to the problem"],
};
// A linking word: its partners have commas, because the example has them ("and, moreover,").
const MOREOVER = {
  id: "up-moreover",
  weak: ["also"],
  c1: "moreover",
  meaning: "and what is more",
  example: "The hotel was costly and, moreover, its rooms were small.",
  weakSentence: "The hotel was costly and, also, its rooms were small.",
  distractors: ["however", "otherwise"],
  partners: ["and, moreover,", "moreover, the"],
};
// The same word without partners: it must play exactly as before.
const PLAIN = { ...SUBSTANTIAL, partners: undefined };
delete PLAIN.partners;

const day = (n) => new Date(2026, 9, n, 10, 0).toISOString();
const right = (n, game = "gap") => ({ game, correct: true, date: day(n) });

// ---- partnersOf ----
test("no partners, an empty list or a list of the wrong kind means no partners", () => {
  assert.deepStrictEqual(partnersOf(PLAIN), []);
  assert.deepStrictEqual(partnersOf({ ...PLAIN, partners: [] }), []);
  assert.deepStrictEqual(partnersOf({ ...PLAIN, partners: "a substantial increase" }), []);
  assert.deepStrictEqual(partnersOf({ ...PLAIN, partners: null }), []);
  assert.deepStrictEqual(partnersOf({ ...PLAIN, partners: { 0: "a substantial increase" } }), []);
});

test("partners are tidied: spaces, blanks, repeats, things that are not text, and phrases without the stronger word", () => {
  const item = {
    ...SUBSTANTIAL,
    partners: ["  a  substantial   increase ", "", "   ", "A Substantial Increase", 42, null, "a big increase", "substantial amount"],
  };
  assert.deepStrictEqual(partnersOf(item), ["a substantial increase", "substantial amount"]);
  assert.deepStrictEqual(partnersOf(SUBSTANTIAL), ["a substantial increase", "a substantial amount"]);
});

test("a partner may hold the stronger word with an -s, -ed or -ing ending, also when the stronger word is two words", () => {
  const item = { ...MITIGATE, partners: ["mitigate the risk", "mitigating the effects", "mitigated by trees"] };
  assert.deepStrictEqual(partnersOf(item), item.partners);
  assert.deepStrictEqual(partnersOf({ ...CONTRIBUTE, partners: ["contributes to the problem", "contribute with care"] }), ["contributes to the problem"]);
  // a word that only starts like the stronger word is not it
  assert.deepStrictEqual(partnersOf({ ...MITIGATE, partners: ["mitigation of the risk"] }), []);
});

// ---- the gap ----
test("fill the gap with partners: the whole partner phrase of the example is hidden", () => {
  const gap = gapOf(SUBSTANTIAL);
  assert.strictEqual(gap.text, "The company reported ___ in profits.");
  assert.strictEqual(gap.words, 3);
  assert.strictEqual(gap.firstLetter, "a");
  const start = SUBSTANTIAL.example.indexOf("a substantial increase");
  assert.deepStrictEqual(gap.mark, { start, end: start + "a substantial increase".length });
  assert.strictEqual(SUBSTANTIAL.example.slice(gap.mark.start, gap.mark.end), "a substantial increase");
  assert.strictEqual(gapOf(MITIGATE).text, "New trees in the city can ___ of flooding.");
  assert.strictEqual(gapOf(MITIGATE).words, 3);
});

test("the partner that stands in the example is the one that is hidden; the first one in the list wins", () => {
  // only the second partner is in the example
  const second = gapOf({ ...SUBSTANTIAL, partners: ["a substantial amount", "a substantial increase"] });
  assert.strictEqual(second.text, "The company reported ___ in profits.");
  // both are in the example: the one listed first
  const both = { ...MITIGATE, example: "Trees mitigate the risk and mitigate the impact of heat.", partners: ["mitigate the impact", "mitigate the risk"] };
  assert.strictEqual(gapOf(both).text, "Trees mitigate the risk and ___ of heat.");
});

test("the partner is found word for word: capitals do not matter, a longer word or a comma in the middle does", () => {
  assert.strictEqual(gapOf({ ...SUBSTANTIAL, example: "A Substantial increase was reported." }).text, "___ was reported.");
  assert.strictEqual(gapOf({ ...SUBSTANTIAL, example: "A substantial\nincrease was reported." }).text, "___ was reported.", "a line break is a space");
  // not found: it falls back to hiding only the stronger word, like a word with no partners
  const fallback = { text: "The company reported a ___ increased in profits.", firstLetter: "s" };
  assert.deepStrictEqual(gapOf({ ...SUBSTANTIAL, example: "The company reported a substantial increased in profits.", partners: ["a substantial increase"] }), fallback);
  assert.deepStrictEqual(gapOf({ ...SUBSTANTIAL, example: "The company reported a substantial, increase in profits.", partners: ["a substantial increase"] }).words, undefined);
});

test("a partner starts and ends at the edge of a word", () => {
  const inside = { ...SUBSTANTIAL, example: "An insubstantial increase appeared.", partners: ["substantial increase", "a substantial amount"] };
  assert.strictEqual(gapOf(inside).words, undefined, "'substantial' is inside 'insubstantial'");
  const longer = { ...SUBSTANTIAL, example: "A substantial increases in profits.", partners: ["a substantial increase", "a substantial amount"] };
  assert.strictEqual(gapOf(longer).words, undefined, "'increase' is the start of 'increases'");
});

test("a partner with punctuation is found with the same punctuation, and typed with or without it", () => {
  assert.deepStrictEqual(partnersOf(MOREOVER), ["and, moreover,", "moreover, the"]);
  const gap = gapOf(MOREOVER);
  assert.strictEqual(gap.text, "The hotel was costly ___ its rooms were small.");
  assert.strictEqual(gap.words, 2, "punctuation is not a word");
  assert.strictEqual(MOREOVER.example.slice(gap.mark.start, gap.mark.end), "and, moreover,");
  assert.strictEqual(answerOf(MOREOVER, "gap"), "and, moreover,");
  for (const typed of ["and, moreover,", "And moreover", "and  moreover.", "AND, MOREOVER"]) assert.strictEqual(checkAnswer(MOREOVER, "gap", typed), true, JSON.stringify(typed));
  for (const typed of ["moreover", "but moreover", "moreover and", "and moreover too"]) assert.strictEqual(checkAnswer(MOREOVER, "gap", typed), false, JSON.stringify(typed));
  // a partner without the commas is not in this example (the commas are part of it), so it is not the gap
  assert.strictEqual(gapOf({ ...MOREOVER, partners: ["and moreover", "moreover, the"] }).words, undefined);
  // a sentence that starts with the partner
  const therefore = {
    ...MOREOVER,
    c1: "therefore",
    example: "The road was closed by floods. Therefore, many drivers arrived late.",
    partners: ["Therefore, many drivers", "therefore, the"],
  };
  assert.strictEqual(gapOf(therefore).text, "The road was closed by floods. ___ arrived late.");
  assert.strictEqual(gapOf(therefore).words, 3);
  assert.strictEqual(checkAnswer(therefore, "gap", "therefore many drivers"), true);
});

test("no partner in the example: the gap is the stronger word, exactly as for a word with no partners", () => {
  const unusable = { ...SUBSTANTIAL, partners: ["a substantial amount", "substantial progress"] };
  assert.deepStrictEqual(gapOf(unusable), gapOf(PLAIN));
  assert.deepStrictEqual(gapOf(unusable), { text: "The company reported a ___ increase in profits.", firstLetter: "s" });
  assert.deepStrictEqual(Object.keys(gapOf(PLAIN)), ["text", "firstLetter"], "no new keys on a word with no partners");
});

test("a stronger word of two words: the whole phrase with it is hidden", () => {
  const gap = gapOf(CONTRIBUTE);
  assert.strictEqual(gap.text, "Poor sleep can ___ and stress.");
  assert.strictEqual(gap.words, 4);
});

// ---- checking the gap ----
test("gap with partners: the whole phrase is right, whatever the capitals, spaces and end marks", () => {
  for (const typed of ["a substantial increase", "A Substantial Increase", "  a   substantial  increase  ", "a substantial increase.", "a substantial increase!"]) {
    assert.strictEqual(checkAnswer(SUBSTANTIAL, "gap", typed), true, JSON.stringify(typed));
  }
  assert.strictEqual(checkAnswer(CONTRIBUTE, "gap", "Contribute to weight gain."), true);
});

test("gap with partners: the stronger word alone, another partner, a missing word or an extra word are not right", () => {
  for (const typed of ["substantial", "increase", "a substantial amount", "substantial increase", "a substantial increase in", "the substantial increase", "a big increase", "", "   "]) {
    assert.strictEqual(checkAnswer(SUBSTANTIAL, "gap", typed), false, JSON.stringify(typed));
  }
  assert.strictEqual(checkAnswer(SUBSTANTIAL, "gap", 5), false);
  assert.strictEqual(checkAnswer(SUBSTANTIAL, "gap", undefined), false);
  assert.strictEqual(checkAnswer(CONTRIBUTE, "gap", "contribute to"), false);
});

test("gap with partners: the stronger word may have an -s, -ed or -ing ending, no other word may", () => {
  assert.strictEqual(checkAnswer(MITIGATE, "gap", "mitigate the risk"), true);
  assert.strictEqual(checkAnswer(MITIGATE, "gap", "mitigates the risk"), true);
  assert.strictEqual(checkAnswer(MITIGATE, "gap", "Mitigating the risk"), true);
  assert.strictEqual(checkAnswer(MITIGATE, "gap", "mitigated the risk"), true);
  assert.strictEqual(checkAnswer(MITIGATE, "gap", "mitigate the risks"), false, "an ending on another word is a different phrase");
  assert.strictEqual(checkAnswer(MITIGATE, "gap", "mitigate the impact"), false);
  assert.strictEqual(checkAnswer(CONTRIBUTE, "gap", "contributes to weight gain"), true);
  assert.strictEqual(checkAnswer(CONTRIBUTE, "gap", "contributing to weight gain"), true);
  assert.strictEqual(checkAnswer(CONTRIBUTE, "gap", "contribute for weight gain"), false);
});

test("gap: with no partner in the example the answer is still the stronger word", () => {
  const unusable = { ...SUBSTANTIAL, partners: ["a substantial amount"] };
  assert.strictEqual(checkAnswer(unusable, "gap", "substantial"), true);
  assert.strictEqual(checkAnswer(unusable, "gap", "a substantial amount"), false);
  assert.strictEqual(checkAnswer(PLAIN, "gap", "Substantial."), true);
  assert.strictEqual(checkAnswer(PLAIN, "gap", "a substantial increase"), false);
});

// ---- say it from memory ----
test("recall shows a partner the gap did not use, with the stronger word hidden", () => {
  assert.strictEqual(recallGapOf(SUBSTANTIAL), "a ___ amount");
  assert.strictEqual(recallGapOf(MITIGATE), "___ the impact");
  assert.strictEqual(recallGapOf(CONTRIBUTE), "___ the problem", "the stronger word is two words");
  // with one partner only, that one is shown
  assert.strictEqual(recallGapOf({ ...SUBSTANTIAL, partners: ["a substantial increase"] }), "a ___ increase");
  // an ending on the stronger word is hidden with it
  assert.strictEqual(recallGapOf({ ...MITIGATE, partners: ["mitigate the risk", "mitigating the effects"] }), "___ the effects");
  // when the example holds none of the partners, the first one is shown
  assert.strictEqual(recallGapOf({ ...SUBSTANTIAL, example: "Nothing here.", partners: ["a substantial amount", "a substantial gap"] }), "a ___ amount");
  // a stronger word that starts with "a" keeps the article as part of the word
  const deal = { ...SUBSTANTIAL, c1: "a great deal of", example: "She spent a great deal of time on it.", partners: ["a great deal of time", "a great deal of money"] };
  assert.strictEqual(recallGapOf(deal), "___ money");
});

test("recall with a partner that has punctuation: the gap keeps it, the word, or either partner, is right", () => {
  assert.strictEqual(recallGapOf(MOREOVER), "___, the", "the partner the gap did not use");
  for (const typed of ["moreover", "Moreover,", "and moreover", "moreover the", "Moreover, the."]) assert.strictEqual(checkAnswer(MOREOVER, "recall", typed), true, JSON.stringify(typed));
  for (const typed of ["however", "moreover and", "and the"]) assert.strictEqual(checkAnswer(MOREOVER, "recall", typed), false, JSON.stringify(typed));
});

test("no partners means no recall gap", () => {
  assert.strictEqual(recallGapOf(PLAIN), null);
  assert.strictEqual(recallGapOf({ ...PLAIN, partners: [] }), null);
  assert.strictEqual(recallGapOf({ ...PLAIN, partners: ["a big increase"] }), null, "a partner without the stronger word is dropped");
});

test("recall with partners: the stronger word alone or a whole partner is right", () => {
  for (const typed of ["substantial", "Substantial.", "  SUBSTANTIAL ", "a substantial increase", "A substantial amount.", "a  substantial amount"]) {
    assert.strictEqual(checkAnswer(SUBSTANTIAL, "recall", typed), true, JSON.stringify(typed));
  }
  for (const typed of ["big", "increase", "a substantial", "substantial amount", "a substantial increase in", "a big amount", "", "  "]) {
    assert.strictEqual(checkAnswer(SUBSTANTIAL, "recall", typed), false, JSON.stringify(typed));
  }
  assert.strictEqual(checkAnswer(SUBSTANTIAL, "recall", 7), false);
});

test("recall with partners: the same tolerance, an -s, -ed or -ing ending on the stronger word", () => {
  assert.strictEqual(checkAnswer(MITIGATE, "recall", "mitigates"), true);
  assert.strictEqual(checkAnswer(MITIGATE, "recall", "Mitigating"), true);
  assert.strictEqual(checkAnswer(MITIGATE, "recall", "mitigating the impact"), true);
  assert.strictEqual(checkAnswer(MITIGATE, "recall", "mitigate the impacts"), false);
  assert.strictEqual(checkAnswer(CONTRIBUTE, "recall", "contributes to"), true);
  assert.strictEqual(checkAnswer(CONTRIBUTE, "recall", "contribute to the problem"), true);
  assert.strictEqual(checkAnswer(CONTRIBUTE, "recall", "contribute"), false, "the stronger word is two words");
});

test("recall without partners is checked exactly as before: the word, no endings", () => {
  assert.strictEqual(checkAnswer(PLAIN, "recall", " Substantial. "), true);
  assert.strictEqual(checkAnswer(PLAIN, "recall", "substantials"), false);
  assert.strictEqual(checkAnswer(PLAIN, "recall", "a substantial increase"), false);
  assert.strictEqual(checkAnswer({ ...PLAIN, partners: ["a big increase"] }, "recall", "a big increase"), false, "a partner without the stronger word is dropped");
});

// ---- what the page shows as the right answer ----
test("the right answer to show: the hidden phrase for the gap, the stronger word for the rest", () => {
  assert.strictEqual(answerOf(SUBSTANTIAL, "gap"), "a substantial increase");
  assert.strictEqual(answerOf(SUBSTANTIAL, "recall"), "substantial");
  assert.strictEqual(answerOf(SUBSTANTIAL, "pick"), "substantial");
  assert.strictEqual(answerOf(SUBSTANTIAL, "own"), "substantial");
  assert.strictEqual(answerOf(PLAIN, "gap"), "substantial");
  assert.strictEqual(answerOf({ ...SUBSTANTIAL, partners: ["a substantial amount"] }, "gap"), "substantial", "no partner in the example");
});

// ---- the other games and the rules do not change ----
test("the other games do not care about partners", () => {
  const at = SUBSTANTIAL.weakSentence.indexOf("big");
  for (const item of [SUBSTANTIAL, PLAIN]) {
    assert.strictEqual(checkAnswer(item, "pick", "Substantial"), true);
    assert.strictEqual(checkAnswer(item, "pick", "a substantial increase"), false);
    assert.strictEqual(checkAnswer(item, "match", item.meaning), true);
    assert.strictEqual(checkAnswer(item, "spot", String(at)), true);
    assert.strictEqual(checkAnswer(item, "build", item.example), true);
    assert.strictEqual(checkAnswer(item, "rewrite", item.example), true);
    assert.strictEqual(checkAnswer(item, "own", "My brother earns a substantial salary in Dubai."), true);
  }
});

test("a word with partners is planned like any word, and gap and recall still count towards learned", () => {
  assert.strictEqual(exerciseFor({ item: SUBSTANTIAL, kind: "new" }), "see", "the gap works, so a new word is met and then filled in");
  assert.strictEqual(exerciseFor({ item: SUBSTANTIAL, kind: "again", correctDays: 0 }), "gap");
  assert.strictEqual(exerciseFor({ item: SUBSTANTIAL, kind: "again", correctDays: 1 }), "recall");
  const plan = planRound([SUBSTANTIAL, PLAIN].map((item, i) => ({ ...item, id: "w" + i })), {}, new Date(2026, 9, 10));
  assert.deepStrictEqual(plan.map((p) => [p.kind, p.exercise]), [["new", "see"], ["new", "see"]]);
  assert.ok(COUNTING_GAMES.includes("gap") && COUNTING_GAMES.includes("recall"));
  assert.deepStrictEqual(wordStatus([right(1, "gap"), right(2, "recall")]), { status: "learned", correctDays: 2 });
});

// ---- the real word lists ----
// Once the lists have partners (vocab/upgrades-C1.json and upgrades-B2.json), every word with partners
// must work with the code above: each partner holds the stronger word, at least one stands in the
// example word for word, and each can be typed as an answer. Words with no partners are skipped.
for (const level of ["C1", "B2"]) {
  test("the " + level + " list: every word with partners works with the games", () => {
    const items = require(path.join(__dirname, "..", "vocab", "upgrades-" + level + ".json")).items;
    for (const item of items.filter((i) => Array.isArray(i.partners) && i.partners.length > 0)) {
      const label = item.id;
      assert.strictEqual(partnersOf(item).length, item.partners.length, label + ": every partner holds the stronger word, once");
      const gap = gapOf(item);
      assert.ok(gap.words > 0 && gap.text.split("___").length === 2, label + ": a partner stands in the example word for word, and one phrase is hidden");
      assert.strictEqual(checkAnswer(item, "gap", answerOf(item, "gap")), true, label + ": the hidden phrase is accepted");
      assert.ok(String(recallGapOf(item)).includes("___"), label + ": recall has a gap");
      assert.strictEqual(checkAnswer(item, "recall", item.c1), true, label + ": the word alone is accepted");
      for (const partner of item.partners) assert.strictEqual(checkAnswer(item, "recall", partner), true, label + ": " + partner);
    }
  });
}
