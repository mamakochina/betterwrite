// Tests for the word bank rules in word-bank.js. Run with: npm test
// Dates are built in local time (October 2026), because "different days" means
// different calendar days on this computer.
const test = require("node:test");
const assert = require("node:assert");
const {
  savedUpgradeHints,
  phraseKey,
  phrasePattern,
  findPhrase,
  findPhraseUses,
  phraseStatus,
  pickTryToUse,
  todayWords,
  bankPage,
  phraseSpans,
  checkTopicWords,
  OWNED_DAYS,
  MAX_TRY_TO_USE,
  WORDS_PER_TOPIC,
} = require("../word-bank");
const { loadCurriculum } = require("../curriculum");

// October <day>, at <hour> o'clock local time.
const at = (day, hour = 12) => new Date(2026, 9, day, hour).toISOString();

// ---- Phrase keys ----

test("a phrase key ignores capitals and extra spaces", () => {
  assert.strictEqual(phraseKey("  Tend   to "), "tend to");
  assert.strictEqual(phraseKey("Tend to"), phraseKey("tend to"));
});

test("a phrase key ignores the ... gaps, so a skill chip and a core phrase can be the same", () => {
  assert.strictEqual(phraseKey("the widespread use of ..."), "the widespread use of");
  assert.strictEqual(phraseKey("While it is true that ..., ..."), "while it is true that");
  assert.strictEqual(phraseKey("not only ... but also"), "not only but also");
});

// ---- Finding a phrase in my text ----

test("finds a phrase whatever its capitals, and gives the sentence it is in", () => {
  const text = "Prices rose last year. Teenagers Tend To spend more online. That is all.";
  assert.strictEqual(findPhrase("tend to", text), "Teenagers Tend To spend more online.");
});

test("simple endings do not matter: -s, -ed, -ing", () => {
  assert.ok(findPhrase("tend to", "Most people tends to agree."));
  assert.ok(findPhrase("raise concerns about", "The plan raised concerns about safety."));
  assert.ok(findPhrase("raise concerns about", "The plan is raising concerns about safety."));
  assert.ok(findPhrase("give rise to", "Cheap flights have given rise to more tourism.") === null, "given is not a simple ending");
  assert.ok(findPhrase("stem from", "These problems stemmed from poor planning."));
});

test("words must be next to each other and whole words", () => {
  assert.strictEqual(findPhrase("tend to", "They tend not to agree."), null);
  assert.strictEqual(findPhrase("arguably", "This is inarguably true."), null);
  assert.strictEqual(findPhrase("in turn", "Return it in time."), null);
});

test("a leading a, an, the or be does not have to match", () => {
  assert.ok(findPhrase("a return policy", "Our return policy is generous."));
  assert.ok(findPhrase("the daily commute", "My daily commute takes an hour."));
  assert.ok(findPhrase("be attributable to", "The delay is attributable to the storm."));
  assert.ok(findPhrase("be a step in the right direction", "This is a step in the right direction."));
});

test("hyphenated words count as one word", () => {
  assert.ok(findPhrase("brick-and-mortar shops", "Many brick-and-mortar shops have closed."));
  assert.strictEqual(findPhrase("brick-and-mortar shops", "They used brick and mortar shops."), null);
});

test("templates with ... need every part, in order, in one sentence", () => {
  assert.ok(findPhrase("not only ... but also", "It is not only cheap but also fast."));
  assert.strictEqual(findPhrase("not only ... but also", "It is cheap but also fast. Not only that."), null);
  assert.strictEqual(findPhrase("not only ... but also", "It is not only cheap. But also fast."), null);
  assert.ok(findPhrase("While it is true that ..., ...", "While it is true that cars pollute, they are useful."));
});

test("a slash gives a choice between the words on each side", () => {
  assert.ok(findPhrase("the rise / decline in ...", "The decline in sales was sharp."));
  assert.ok(findPhrase("the rise / decline in ...", "A rise in prices followed."));
  assert.ok(findPhrase("may / might / could", "It might rain."));
  assert.ok(findPhrase("widen / narrow the gap", "Schools can narrow the gap."));
  assert.strictEqual(findPhrase("widen / narrow the gap", "Schools can narrow gaps."), null);
});

test("notes in brackets and grammar notes after + are left out", () => {
  assert.ok(findPhrase("address (a problem)", "We must address this."));
  assert.ok(findPhrase("Having + past participle ..., ...", "Having finished the report, she left."));
  assert.ok(findPhrase("owing / due to + noun", "The match was cancelled owing to rain."));
  assert.ok(findPhrase("obtain / increase / children (not get / go up / kids)", "Children learn fast."));
  assert.strictEqual(findPhrase("obtain / increase / children (not get / go up / kids)", "Kids learn fast."), null);
});

test("every phrase in the curriculum and the word bank files can be found", () => {
  const { curriculum, coreWords, topicWords } = loadCurriculum();
  const phrases = [
    ...curriculum.skills.flatMap((s) => s.usefulLanguage),
    ...coreWords.items.map((i) => i.phrase),
    ...Object.values(topicWords.topics).flat().map((w) => w.phrase),
  ];
  for (const phrase of phrases) {
    const pattern = phrasePattern(phrase);
    assert.ok(pattern.length > 0 && pattern.every((part) => part.length > 0), "no words to look for in: " + phrase);
  }
});

test("the skill card phrases with a slash find natural sentences", () => {
  const { curriculum } = loadCurriculum();
  const chips = curriculum.skills.flatMap((s) => s.usefulLanguage).filter((p) => p.includes("/"));
  // One natural sentence per chip. A new chip with a slash needs a line here.
  const samples = {
    "the rise / decline in ...": "The decline in birth rates worries governments.",
    "may / might / could": "This could change soon.",
    "Built / Designed / Written ..., ...": "Designed for children, the app is simple.",
    "pose a threat / risk": "Rising seas pose a risk to coastal towns.",
    "widen / narrow the gap": "Free tutoring may narrow the gap between schools.",
    "What ... is / was ...": "What surprised me was the price.",
    "Rarely / Seldom / Never + auxiliary + subject": "Seldom have prices risen so fast.",
    "This trend / shift / development ...": "This shift has changed how we shop.",
    "owing / due to + noun": "Flights were cancelled due to fog.",
    "obtain / increase / children (not get / go up / kids)": "Many people obtain news online.",
  };
  for (const chip of chips) {
    assert.ok(samples[chip], "no sample sentence for the chip: " + chip);
    assert.ok(findPhrase(chip, samples[chip]), chip + " was not found in: " + samples[chip]);
  }
});

test("findPhraseUses lists the saved phrases found in my text, with their sentence", () => {
  const bank = [
    { id: 1, phrase: "tend to" },
    { id: 2, phrase: "arguably" },
    { id: 3, phrase: "in the long run" },
  ];
  const text = "Arguably, cities are too loud. People tend to move out in the end.";
  assert.deepStrictEqual(findPhraseUses(bank, text), [
    { id: 1, phrase: "tend to", sentence: "People tend to move out in the end." },
    { id: 2, phrase: "arguably", sentence: "Arguably, cities are too loud." },
  ]);
  assert.deepStrictEqual(findPhraseUses(bank, ""), []);
});

// ---- Status: Saved, Tried, Owned ----

const use = (sessionId, day, correct) => ({ sessionId, date: at(day), correct });

test("a phrase with no uses is Saved", () => {
  assert.strictEqual(phraseStatus([]), "saved");
});

test("one use, right or wrong, makes it Tried", () => {
  assert.strictEqual(phraseStatus([use("t1", 1, false)]), "tried");
  assert.strictEqual(phraseStatus([use("t1", 1, true)]), "tried");
});

test("correct uses in 2 sessions on 2 different days make it Owned", () => {
  assert.strictEqual(OWNED_DAYS, 2);
  assert.strictEqual(phraseStatus([use("t1", 1, true), use("t2", 3, true)]), "owned");
});

test("2 correct sessions on the same day are not enough", () => {
  assert.strictEqual(phraseStatus([use("t1", 1, true), use("t2", 1, true)]), "tried");
});

test("2 correct tries of the same task (one session) are not enough, even on 2 days", () => {
  assert.strictEqual(phraseStatus([use("t1", 1, true), use("t1", 2, true)]), "tried");
});

test("wrong uses never count toward Owned", () => {
  assert.strictEqual(phraseStatus([use("t1", 1, true), use("t2", 3, false)]), "tried");
  assert.strictEqual(phraseStatus([use("t1", 1, true), use("t2", 3, false), use("t3", 4, true)]), "owned");
});

test("days are calendar days on this computer, not 24 hours", () => {
  const late = { sessionId: "t1", date: new Date(2026, 9, 1, 23).toISOString(), correct: true };
  const early = { sessionId: "t2", date: new Date(2026, 9, 2, 1).toISOString(), correct: true };
  assert.strictEqual(phraseStatus([late, early]), "owned");
});

// ---- Try to use ----

const CORE = {
  groups: [
    { id: "hedging", skills: ["c1-hedging"] },
    { id: "cause", skills: ["c1-cause-chain"] },
  ],
};
const entry = (id, savedAt, extra = {}) => ({ id, phrase: "p" + id, meaning: "m" + id, groupId: null, skillId: null, savedAt: at(savedAt), uses: [], ...extra });

test("try to use: phrases from a group linked to today's skill, oldest saved first, at most 2", () => {
  assert.strictEqual(MAX_TRY_TO_USE, 2);
  const bank = [
    entry(1, 5, { groupId: "hedging" }),
    entry(2, 2, { groupId: "cause" }),
    entry(3, 3, { groupId: "hedging" }),
    entry(4, 1, { groupId: "hedging" }),
    entry(5, 1), // a topic word: no group
  ];
  assert.deepStrictEqual(pickTryToUse(bank, CORE, "c1-hedging").map((e) => e.id), [4, 3]);
  assert.deepStrictEqual(pickTryToUse(bank, CORE, "c1-cause-chain").map((e) => e.id), [2]);
  assert.deepStrictEqual(pickTryToUse(bank, CORE, "c1-emphasis"), []);
  // Free write has no skill: any phrase of my bank, oldest saved first.
  assert.deepStrictEqual(pickTryToUse(bank, CORE, null).map((e) => e.id), [4, 5]);
});

test("try to use: a phrase saved from today's skill card counts as linked", () => {
  const bank = [entry(1, 1, { skillId: "c1-hedging" }), entry(2, 2, { skillId: "c1-noun-phrase" })];
  assert.deepStrictEqual(pickTryToUse(bank, CORE, "c1-hedging").map((e) => e.id), [1]);
});

test("try to use: Owned phrases are left out, Tried ones stay", () => {
  const owned = [use("t1", 1, true), use("t2", 2, true)];
  const bank = [entry(1, 1, { groupId: "hedging", uses: owned }), entry(2, 2, { groupId: "hedging", uses: [use("t3", 3, false)] })];
  assert.deepStrictEqual(pickTryToUse(bank, CORE, "c1-hedging").map((e) => e.id), [2]);
});

test("try to use sends only what the page needs", () => {
  const bank = [entry(1, 1, { groupId: "hedging" })];
  assert.deepStrictEqual(pickTryToUse(bank, CORE, "c1-hedging"), [{ id: 1, phrase: "p1", meaning: "m1" }]);
});

// ---- Topic words written by the small model (for my own topics) ----

const word = (phrase, meaning = "a plain meaning") => ({ phrase, meaning });
const six = () => ["urban farming", "food miles", "a rooftop garden", "grow your own", "local produce", "green space"].map((p) => word(p));

test("topic words: 6 different phrases, each with a meaning, are fine", () => {
  assert.strictEqual(WORDS_PER_TOPIC, 6);
  assert.deepStrictEqual(checkTopicWords({ words: six() }), { words: six(), problems: [] });
});

test("topic words: extra words are cut to 6, spaces trimmed", () => {
  const words = [...six(), word("one more")];
  words[0] = word("  urban farming ", " a plain meaning ");
  const checked = checkTopicWords({ words });
  assert.deepStrictEqual(checked.problems, []);
  assert.deepStrictEqual(checked.words, six());
});

test("topic words: empty, doubled, too long or too few are problems", () => {
  const words = [word(""), word("food miles"), word("Food Miles"), word("a phrase that is far too long to be useful"), word("ok", "")];
  const checked = checkTopicWords({ words });
  assert.ok(checked.problems.length > 0);
  assert.ok(checked.problems.some((p) => p.includes("only")), checked.problems.join(" | "));
  assert.deepStrictEqual(checkTopicWords(null).problems.length > 0, true);
  assert.deepStrictEqual(checkTopicWords({ words: "no" }).problems.length > 0, true);
});

test("topic words: a phrase with one's, someone or something is dropped (my text could never match it)", () => {
  const words = [word("put someone at ease"), word("take something for granted"), word("broaden one's horizons"), ...six()];
  const checked = checkTopicWords({ words });
  assert.deepStrictEqual(checked.problems, []);
  assert.deepStrictEqual(checked.words, six());
  // "something" inside another word is fine.
  assert.deepStrictEqual(checkTopicWords({ words: [word("a someday plan"), ...six()] }).words[0].phrase, "a someday plan");
});

test("topic words for More words: a word already shown is dropped, also with another article or 'to'", () => {
  const shown = ["Urban farming", "the food miles", "to grow your own"];
  const words = [word("urban farming"), word("a food miles"), word("grow your own"), ...["curb emissions", "a green belt", "foster pride", "rewild a park", "a shared plot", "reclaim land"].map((p) => word(p))];
  const checked = checkTopicWords({ words }, { shown });
  assert.deepStrictEqual(checked.problems, []);
  assert.deepStrictEqual(checked.words.map((w) => w.phrase), ["curb emissions", "a green belt", "foster pride", "rewild a park", "a shared plot", "reclaim land"]);
  // Too few new ones left: a problem, so nothing is saved.
  const few = checkTopicWords({ words: six() }, { shown: six().map((w) => w.phrase) });
  assert.deepStrictEqual(few.words, []);
  assert.ok(few.problems.some((p) => p.includes("already shown")), few.problems.join(" | "));
});

// ---- What the pages get ----

test("todayWords: the saved phrase keys and the try-to-use phrases for the skill", () => {
  const bank = [entry(1, 1, { phrase: "Tend To", groupId: "hedging" })];
  assert.deepStrictEqual(todayWords(bank, CORE, "c1-hedging"), { saved: ["tend to"], tryToUse: [{ id: 1, phrase: "Tend To", meaning: "m1" }] });
  assert.deepStrictEqual(todayWords(bank, CORE, null).tryToUse, []);
});

test("bankPage: my phrases with status and sentences, owned at the bottom, the core list marked", () => {
  const { curriculum, coreWords } = loadCurriculum();
  const bank = [
    entry(1, 1, { phrase: "tend to", source: "core", groupId: "hedging", uses: [use("t1", 1, true), use("t2", 2, true)] }),
    entry(2, 2, { phrase: "the rise / decline in ...", source: "skill", skillId: "c1-noun-phrase" }),
    entry(3, 3, { phrase: "impulse buying", source: "topic", topic: "online shopping",
      uses: [{ ...use("t3", 3, false), sentence: "I do impulse buying." }, { ...use("t3", 3, true), sentence: "Impulse buying is common." }, { ...use("t4", 3, true), sentence: "Impulse buying is common." }] }),
    entry(4, 4, { phrase: "sprawling", source: "upgrade", upgradeFrom: "big" }),
  ];
  bank[0].uses = bank[0].uses.map((u, i) => ({ ...u, sentence: "We tend to agree " + i + "." }));
  const page = bankPage(bank, curriculum, coreWords);

  assert.deepStrictEqual(page.mine.map((e) => [e.phrase, e.status]), [
    ["sprawling", "saved"], ["impulse buying", "tried"], ["the rise / decline in ...", "saved"], ["tend to", "owned"],
  ]);
  assert.deepStrictEqual(page.mine.map((e) => e.from), ["Upgrade for “big”", "Words for online shopping", "Turn an action into one idea", "Careful claims"]);
  // Newest first, each sentence once.
  assert.deepStrictEqual(page.mine[1].uses.map((u) => [u.sentence, u.correct]), [["Impulse buying is common.", true], ["I do impulse buying.", false]]);
  // Each sentence says where the phrase is, so the page highlights only the phrase.
  assert.deepStrictEqual(page.mine[1].uses.map((u) => u.marks), [[{ start: 0, end: 14 }], [{ start: 5, end: 19 }]]);
  assert.deepStrictEqual(page.counts, { saved: 2, tried: 1, owned: 1 });
  assert.deepStrictEqual(page.mine.map((e) => e.correctDays), [0, 1, 0, 2]);

  assert.strictEqual(page.core.length, coreWords.groups.length);
  const hedging = page.core.find((g) => g.id === "hedging");
  assert.strictEqual(hedging.name, "Careful claims");
  assert.deepStrictEqual(hedging.items.filter((i) => i.saved).map((i) => i.phrase), ["tend to"]);
  assert.strictEqual(page.core.flatMap((g) => g.items).length, coreWords.items.length);
});

test("phraseSpans: where the phrase is in a sentence, one span per part, [] when it is not there", () => {
  const show = (phrase, sentence) => phraseSpans(phrase, sentence).map((m) => sentence.slice(m.start, m.end));
  assert.deepStrictEqual(show("pose a threat / risk", "Plastic waste poses a threat to marine life."), ["poses a threat"]);
  assert.deepStrictEqual(show("not only ... but also", "It is not only cheap but also fast."), ["not only", "but also"]);
  assert.deepStrictEqual(show("Although ..., ...", "Although cars are useful, they pollute."), ["Although"]);
  assert.deepStrictEqual(show("the growing reliance on ...", "The Growing reliance on apps is new."), ["Growing reliance on"]);
  assert.deepStrictEqual(show("transforms", "Nothing changes here."), []);
  assert.deepStrictEqual(show("tend to", ""), []);
});

test("savedUpgradeHints: saved word upgrades become blue-underline hints, Learn words and odd ones are left out", () => {
  const bank = [
    { phrase: "substantial", meaning: "large in amount", source: "upgrade", upgradeFrom: "a lot of" },
    { phrase: "tackle", meaning: "deal with", source: "core", upgradeFrom: "" },
    { phrase: "mitigate", meaning: "make less bad", source: "learn", upgradeFrom: "reduce" },
    { phrase: "pivotal", meaning: "very important", source: "upgrade", upgradeFrom: "very important" },
    { phrase: "foster", meaning: "help grow", source: "upgrade", upgradeFrom: "a very long weak phrase that is not one idea at all" },
    { phrase: "curb", meaning: "limit", source: "upgrade", upgradeFrom: "stop it; limit" },
    { phrase: "pursue", meaning: "work towards", source: "upgrade", upgradeFrom: "have" },
    { phrase: "attend", meaning: "be present at", source: "upgrade", upgradeFrom: "going to" },
    { phrase: "Notable", meaning: "worth noting", source: "upgrade", upgradeFrom: "big" },
    { phrase: "form", meaning: "a kind of something", source: "upgrade", upgradeFrom: "way" },
  ];
  assert.deepStrictEqual(savedUpgradeHints(bank, ["notable"]), [
    { weak: ["a lot of"], c1: "substantial", meaning: "large in amount" },
    { weak: ["very important"], c1: "pivotal", meaning: "very important" },
    { weak: ["way"], c1: "form", meaning: "a kind of something" },
  ]);
});
