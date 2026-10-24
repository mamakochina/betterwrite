// Tests for daily-warmup.js: which of my old sentences come back in today's warm-up, and when.
// Pure code, so no database and no AI. Run with: npm test
const test = require("node:test");
const assert = require("node:assert");
const LESSONS = require("../lessons.json");
const {
  WARMUP_ITEMS,
  FIRST_WAIT_DAYS,
  WRONG_WAIT_DAYS,
  RIGHT_WAIT_DAYS,
  addDays,
  warmupSources,
  nextDue,
  pickItems,
  expectedSentence,
  fixedSentence,
  sameAnswer,
} = require("../daily-warmup");

const NOW = new Date(2026, 9, 20, 9, 0); // 20 October 2026, 09:00 local time
const at = (d, hour = 10) => new Date(2026, 9, d, hour, 0).toISOString();
const dayText = (d) => "2026-10-" + String(d).padStart(2, "0");

let counter = 0;
// An error in real writing, with its database id. Each one is its own session (and its own sentence
// unless one is given), on October day `d`.
function error(pattern, d, extra = {}) {
  counter++;
  return {
    id: counter,
    pattern,
    sentence: "She wrote the old sentence number " + counter + " today.",
    outcome: "error",
    source: "task",
    date: at(d),
    sessionId: "s" + counter,
    words: "",
    fix: "",
    ...extra,
  };
}
// n errors of one pattern, one a day from day 1.
const errors = (pattern, n, extra = {}) => Array.from({ length: n }, (_, i) => error(pattern, i + 1, extra));
// One answered warm-up item in the history: the answer to one of my old mistakes (an event), on day d.
const answer = (event, d, correct, extra = {}) => ({
  day: dayText(d),
  kind: "find",
  pattern: event.pattern,
  sentence: event.sentence,
  eventId: event.id,
  answeredAt: at(d, 8),
  correct,
  ...extra,
});
const pick = (events, history = [], now = NOW) => pickItems({ events, lessons: LESSONS, history, now });
const ids = (items) => items.map((item) => item.eventId);

test("the numbers: 3 sentences a day, back after 1 day when new or wrong, then 3, 7 and 21 days when right", () => {
  assert.strictEqual(WARMUP_ITEMS, 3);
  assert.strictEqual(FIRST_WAIT_DAYS, 1);
  assert.strictEqual(WRONG_WAIT_DAYS, 1);
  assert.deepStrictEqual(RIGHT_WAIT_DAYS, [3, 7, 21]);
});

// ---- Calendar days ----

test("addDays counts calendar days: month ends, year ends and clock changes do not matter", () => {
  assert.strictEqual(addDays("2026-10-31", 1), "2026-11-01");
  assert.strictEqual(addDays("2026-12-30", 3), "2027-01-02");
  assert.strictEqual(addDays("2026-02-27", 3), "2026-03-02");
  assert.strictEqual(addDays("2026-03-28", 1), "2026-03-29"); // the clocks change in Europe
  assert.strictEqual(addDays("2026-10-24", 2), "2026-10-26"); // and back
  assert.strictEqual(addDays("2026-10-20", 21), "2026-11-10");
});

// ---- When one sentence comes back ----

const source = { id: 1, date: at(10) };

test("a new slip first comes back the day after the mistake", () => {
  assert.deepStrictEqual(nextDue(source, []), { dueDay: "2026-10-11", stopped: false, streak: 0 });
});

test("a wrong answer comes back after 1 day", () => {
  assert.strictEqual(nextDue(source, [{ answeredAt: at(12), correct: false }]).dueDay, "2026-10-13");
});

test("right answers come back after 3 days, then 7, then 21, and then stop", () => {
  const first = nextDue(source, [{ answeredAt: at(12), correct: true }]);
  assert.deepStrictEqual(first, { dueDay: "2026-10-15", stopped: false, streak: 1 });

  const second = nextDue(source, [
    { answeredAt: at(12), correct: true },
    { answeredAt: at(15), correct: true },
  ]);
  assert.deepStrictEqual(second, { dueDay: "2026-10-22", stopped: false, streak: 2 });

  const third = nextDue(source, [
    { answeredAt: at(12), correct: true },
    { answeredAt: at(15), correct: true },
    { answeredAt: at(22), correct: true },
  ]);
  assert.deepStrictEqual(third, { dueDay: "2026-11-12", stopped: false, streak: 3 });

  const fourth = nextDue(source, [
    { answeredAt: at(12), correct: true },
    { answeredAt: at(15), correct: true },
    { answeredAt: at(22), correct: true },
    { answeredAt: new Date(2026, 10, 12, 8, 0).toISOString(), correct: true },
  ]);
  assert.deepStrictEqual(fourth, { dueDay: null, stopped: true, streak: 4 });
});

test("a wrong answer starts the climb again: 1 day, then 3 days after the next right answer", () => {
  const history = [
    { answeredAt: at(12), correct: true },
    { answeredAt: at(15), correct: true },
    { answeredAt: at(22), correct: false },
  ];
  assert.deepStrictEqual(nextDue(source, history), { dueDay: "2026-10-23", stopped: false, streak: 0 });
  history.push({ answeredAt: at(23), correct: true });
  assert.deepStrictEqual(nextDue(source, history), { dueDay: "2026-10-26", stopped: false, streak: 1 });
});

test("the answers can be given in any order; the day of the answer counts, not the hour", () => {
  const history = [
    { answeredAt: at(15, 23), correct: true },
    { answeredAt: at(12, 0), correct: true },
  ];
  assert.deepStrictEqual(nextDue(source, history), { dueDay: "2026-10-22", stopped: false, streak: 2 });
});

// ---- Which sentences can come back ----

test("only my errors in real writing are sources: not practice, not correct uses, not avoided", () => {
  const events = [
    error("missing_article", 1),
    error("missing_article", 2, { source: "free_writing" }),
    error("missing_article", 3, { source: "practice" }),
    error("missing_article", 4, { outcome: "correct" }),
    error("missing_article", 5, { outcome: "avoided" }),
  ];
  assert.deepStrictEqual(warmupSources(events).map((s) => s.id), [events[0].id, events[1].id]);
});

test("the same sentence saved twice is one source: the first id and day, the newest wrong and right words", () => {
  const first = error("wrong_preposition", 2, { sentence: "I depend of my family.", words: "", fix: "" });
  const second = error("wrong_preposition", 5, { sentence: "I depend of my family.", words: "depend of", fix: "depend on" });
  const third = error("wrong_preposition", 6, { sentence: "I depend of my family.", words: "of", fix: "" });
  const [only, ...rest] = warmupSources([first, second, third]);
  assert.strictEqual(rest.length, 0);
  assert.deepStrictEqual(
    { id: only.id, date: only.date, words: only.words, fix: only.fix },
    { id: first.id, date: first.date, words: "depend of", fix: "depend on" }
  );
});

test("the other mistakes tagged on the same sentence, under any pattern, are kept with their right words (others)", () => {
  const sentence = "He go to the shop and buy informations about prices.";
  const agreement = error("subject_verb_agreement", 3, { sentence, words: "He go", fix: "He goes" });
  const uncountable = error("uncountable_noun", 4, { sentence, words: "informations", fix: "information" });
  const sources = warmupSources([agreement, uncountable]);
  const of = (pattern) => sources.find((s) => s.pattern === pattern);
  assert.deepStrictEqual(of("subject_verb_agreement").others, [{ words: "informations", fix: "information" }]);
  assert.deepStrictEqual(of("uncountable_noun").others, [{ words: "He go", fix: "He goes" }]);
  assert.deepStrictEqual([of("subject_verb_agreement").moreSlips, of("uncountable_noun").moreSlips], [false, false]);

  // Two mistakes of the same tag on one sentence are two mistakes too (other wrong and right words).
  const two = [
    error("missing_article", 2, { sentence: "She bought car and rode bike.", words: "car", fix: "a car" }),
    error("missing_article", 3, { sentence: "She bought car and rode bike.", words: "bike", fix: "a bike" }),
  ];
  const [only] = warmupSources(two);
  assert.deepStrictEqual([only.words, only.fix], ["bike", "a bike"]); // the newest event that saved both
  assert.deepStrictEqual(only.others, [{ words: "car", fix: "a car" }]);
});

test("another tagged mistake whose right words were not saved is moreSlips; the same mistake saved again is not", () => {
  const sentence = "He go to the shop and buy informations about prices.";
  const agreement = error("subject_verb_agreement", 3, { sentence, words: "He go", fix: "He goes" });
  const sourceOf = (events) => warmupSources(events).find((s) => s.pattern === "subject_verb_agreement");

  // Another tag, nothing saved for it.
  const untouched = sourceOf([agreement, error("word_order", 4, { sentence })]);
  assert.deepStrictEqual([untouched.others, untouched.moreSlips], [[], true]);
  // Other wrong words saved, but no right words.
  assert.strictEqual(sourceOf([agreement, error("word_order", 4, { sentence, words: "buy informations", fix: "" })]).moreSlips, true);

  // The same mistake saved again: the same wrong words under another tag, or an older event of this tag
  // from before the words were saved. Not another mistake.
  const again = error("word_form", 4, { sentence, words: "He go", fix: "" });
  const old = error("subject_verb_agreement", 1, { sentence });
  const alone = sourceOf([agreement, again, old]);
  assert.deepStrictEqual([alone.others, alone.moreSlips], [[], false]);
});

test("a sentence needs 3 to 40 words to be worth typing again", () => {
  const words = (n) => Array.from({ length: n }, (_, i) => "word" + i).join(" ") + ".";
  const events = [
    error("missing_article", 1, { sentence: words(2) }),
    error("missing_article", 1, { sentence: words(3) }),
    error("missing_article", 1, { sentence: words(40) }),
    error("missing_article", 1, { sentence: words(41) }),
  ];
  assert.deepStrictEqual(warmupSources(events).map((s) => s.sentence), [words(3), words(40)]);
});

// ---- Picking today's items ----

test("nothing in the ledger, or nothing due yet: no warm-up", () => {
  assert.deepStrictEqual(pick([]), []);
  assert.deepStrictEqual(pick([error("missing_article", 20)]), []); // a mistake from today is not due
});

test("a mistake from yesterday is due today", () => {
  const events = [error("missing_article", 19)];
  const items = pick(events);
  assert.strictEqual(items.length, 1);
  assert.deepStrictEqual(
    { n: items[0].n, kind: items[0].kind, pattern: items[0].pattern, eventId: items[0].eventId, sentence: items[0].sentence },
    { n: 1, kind: "find", pattern: "missing_article", eventId: events[0].id, sentence: events[0].sentence }
  );
});

test("rightBefore: my right answers in a row to a sentence on earlier days (the page says 'it's sticking')", () => {
  const sentence = error("missing_article", 10);
  // New today: none. Right on day 16 (due again 3 days later, on day 19): one.
  assert.strictEqual(pick([sentence])[0].rightBefore, 0);
  assert.strictEqual(pick([sentence], [answer(sentence, 16, true)])[0].rightBefore, 1);
  // A wrong answer last time starts the count again (due the next day).
  assert.strictEqual(pick([sentence], [answer(sentence, 16, true), answer(sentence, 19, false)])[0].rightBefore, 0);
});

test("the focus pattern is the one with the most errors; up to 3 sentences, newest mistake first", () => {
  const events = [...errors("wrong_preposition", 2), ...errors("missing_article", 5)];
  const items = pick(events);
  assert.strictEqual(items.length, WARMUP_ITEMS);
  assert.ok(items.every((item) => item.pattern === "missing_article"));
  const articles = events.filter((e) => e.pattern === "missing_article");
  assert.deepStrictEqual(ids(items), [articles[4].id, articles[3].id, articles[2].id]); // newest mistake first
  assert.deepStrictEqual(items.map((item) => item.n), [1, 2, 3]);
});

test("fewer than 3 sentences due in the focus pattern: filled from the next pattern in the same order", () => {
  const events = [...errors("missing_article", 2), ...errors("wrong_preposition", 1), ...errors("tense_error", 1)];
  // Order by errors: articles (2), then the two single errors, most recent first, then alphabetical.
  const items = pick(events);
  assert.deepStrictEqual(items.map((item) => item.pattern), ["missing_article", "missing_article", "tense_error"]);
});

test("sentences that are not due are left out and the next pattern fills the day", () => {
  const events = [...errors("missing_article", 3), ...errors("wrong_preposition", 2)];
  // The article sentences were answered right yesterday, so they come back in 3 days.
  const history = events.filter((e) => e.pattern === "missing_article").map((e) => answer(e, 19, true));
  const items = pick(events, history);
  assert.deepStrictEqual(items.map((item) => item.pattern), ["wrong_preposition", "wrong_preposition"]);
});

test("a sentence that comes back is before a new one, and the most overdue comes first", () => {
  const events = errors("missing_article", 4);
  const [a, b, c, d] = events;
  // Two earlier warm-up days (the 10th and the 16th), so no "write a new sentence" item takes a place.
  const history = [
    answer(a, 10, false), // wrong on the 10th: due the 11th (9 days late)
    answer(b, 16, false), // wrong on the 16th: due the 17th
    answer(c, 16, true), // right on the 16th: due the 19th
  ];
  // d was never answered: it comes after the three that come back.
  assert.deepStrictEqual(ids(pick(events, history)), [a.id, b.id, c.id]);
  // With only a answered, the new sentences follow it, the newest mistake first (the third place may
  // go to a "write a new sentence" item, because that was the pattern's 2nd warm-up).
  assert.deepStrictEqual(ids(pick(events, [history[0]])).slice(0, 2), [a.id, d.id]);
});

test("a sentence that is finished (4 right answers in a row) never comes back", () => {
  const events = errors("missing_article", 1);
  const history = [3, 6, 13, 17].map((d) => answer(events[0], d, true));
  assert.deepStrictEqual(pick(events, history, new Date(2026, 11, 31)), []);
});

test("never the same sentence twice: two tags on one sentence, or the same sentence in different words and punctuation", () => {
  const events = [
    error("missing_article", 5, { sentence: "She bought car yesterday." }),
    error("spelling", 5, { sentence: "She bought car yesterday." }),
    error("missing_article", 6, { sentence: "she  bought car yesterday" }),
    error("missing_article", 7, { sentence: "He saw dog in the park." }),
  ];
  const items = pick(events);
  assert.strictEqual(new Set(items.map((item) => item.sentence.toLowerCase().replace(/\s+/g, " ").replace(/[.!?]$/, ""))).size, items.length);
  assert.strictEqual(items.length, 2);
});

test("an item carries what is known about the rest of its sentence (others, moreSlips)", () => {
  const sentence = "He go to the shop and buy informations about prices.";
  const events = [
    error("subject_verb_agreement", 5, { sentence, words: "He go", fix: "He goes" }),
    error("uncountable_noun", 6, { sentence, words: "informations", fix: "information" }),
  ];
  const items = pick(events);
  // The sentence comes once: under the tag that comes first (the newer mistake), with the other fix.
  assert.strictEqual(items.length, 1);
  assert.deepStrictEqual(
    { pattern: items[0].pattern, words: items[0].words, fix: items[0].fix, others: items[0].others, moreSlips: items[0].moreSlips },
    { pattern: "uncountable_noun", words: "informations", fix: "information", others: [{ words: "He go", fix: "He goes" }], moreSlips: false }
  );
  // Another tagged mistake with no right words saved.
  const items2 = pick([events[0], error("word_order", 4, { sentence })]); // the older tag: this one comes first
  assert.deepStrictEqual([items2[0].pattern, items2[0].others, items2[0].moreSlips], ["subject_verb_agreement", [], true]);
});

test("a sentence has one schedule, whatever tag it was found under", () => {
  const sentence = "She bought car and depend of her family.";
  const asArticle = error("missing_article", 3, { sentence });
  const asPreposition = error("wrong_preposition", 3, { sentence });
  // Prepositions rank first (4 mistakes against 1), so under that tag the sentence would be new and due.
  const events = [asArticle, asPreposition, ...errors("wrong_preposition", 3)];

  // Answered right yesterday under the other tag: it comes back in 3 days, under any tag.
  const wait = pick(events, [answer(asArticle, 19, true)]);
  assert.ok(wait.every((item) => item.sentence !== sentence));
  // And when it is due, it comes first (a sentence that comes back goes before new ones).
  const due = pick(events, [answer(asArticle, 16, true)]);
  assert.strictEqual(due[0].sentence, sentence);
});

test("other, a pattern without a lesson and a Retired pattern are never used; Learning and Improving are", () => {
  assert.deepStrictEqual(pick(errors("other", 3)), []);
  assert.deepStrictEqual(pick(errors("not_a_pattern", 3)), []);

  // Improving: 3 errors, then 3 right uses in 3 texts.
  const improving = [...errors("passive_form", 3)];
  for (const d of [4, 5, 6]) improving.push(error("passive_form", d, { outcome: "correct", source: "free_writing" }));
  assert.strictEqual(pick(improving).length, 3);

  // Retired: 5 right uses in 5 texts, one in Free write, and no mistake for 14 days.
  const retired = [...errors("passive_form", 3)];
  for (const d of [9, 10, 11, 12, 13]) retired.push(error("passive_form", d, { outcome: "correct", source: "free_writing" }));
  assert.deepStrictEqual(pick(retired), []);
});

test("a rote pattern shows the wrong and right words the first time only", () => {
  const events = [
    error("wrong_preposition", 5, { sentence: "I depend of my family.", words: "depend of", fix: "depend on" }),
    error("wrong_preposition", 6, { sentence: "She is good in tennis.", words: "", fix: "" }), // old event: nothing saved
    error("missing_article", 7, { sentence: "He saw dog in the park.", words: "dog", fix: "a dog" }), // a rule, not a rote form
  ];
  const first = pick(events);
  const preposition = first.find((item) => item.eventId === events[0].id);
  assert.deepStrictEqual({ showFix: preposition.showFix, words: preposition.words, fix: preposition.fix }, { showFix: true, words: "depend of", fix: "depend on" });
  assert.strictEqual(first.find((item) => item.eventId === events[1].id).showFix, false); // nothing to show
  assert.strictEqual(first.find((item) => item.eventId === events[2].id).showFix, false); // not a rote pattern

  // The second time it is not shown (recall).
  const history = [answer(events[0], 10, false)];
  const second = pick(events, history);
  assert.strictEqual(second.find((item) => item.eventId === events[0].id).showFix, false);
  // A first appearance that was never answered does not count as seen.
  assert.strictEqual(pick(events, [{ ...history[0], answeredAt: null }]).find((item) => item.eventId === events[0].id).showFix, true);
});

test("the 'write a new sentence' item comes on a pattern's 2nd, 4th, 6th ... warm-up, and takes the third place", () => {
  const events = errors("missing_article", 5);
  const earlier = (days) => days.map((d) => ({ day: dayText(d), kind: "find", pattern: "missing_article", eventId: 9999, answeredAt: at(d, 8), correct: true }));

  assert.ok(pick(events).every((item) => item.kind === "find")); // its 1st warm-up
  const second = pick(events, earlier([12]));
  assert.deepStrictEqual(second.map((item) => item.kind), ["find", "find", "own"]);
  assert.deepStrictEqual(second[2], { n: 3, kind: "own", pattern: "missing_article" });
  assert.ok(pick(events, earlier([12, 14])).every((item) => item.kind === "find")); // its 3rd
  assert.strictEqual(pick(events, earlier([12, 14, 16]))[2].kind, "own"); // its 4th
  // Answers on the same day count once.
  assert.ok(pick(events, [...earlier([12]), ...earlier([12])]).some((item) => item.kind === "own"));
});

test("the 'write a new sentence' item is added when fewer than 3 old sentences are due, never alone", () => {
  const one = errors("missing_article", 1);
  const history = [{ day: dayText(12), kind: "find", pattern: "missing_article", eventId: 9999, answeredAt: at(12, 8), correct: true }];
  assert.deepStrictEqual(pick(one, history).map((item) => item.kind), ["find", "own"]);
  assert.deepStrictEqual(pick([], history), []);
  // Nothing due: no warm-up at all, even though the pattern has had one.
  assert.deepStrictEqual(pick([error("missing_article", 20)], history), []);
});

test("the 'write a new sentence' item is about a pattern of today's items, and counts that pattern's own warm-ups", () => {
  const events = [...errors("missing_article", 2), ...errors("wrong_preposition", 1)];
  // Prepositions had one warm-up (an own sentence, the answer of a kind that has no old sentence), articles none:
  // the item is about the preposition rule and takes the third place.
  const history = [{ day: dayText(12), kind: "own", pattern: "wrong_preposition", eventId: null, answeredAt: at(12, 8), correct: false }];
  const items = pick(events, history);
  assert.deepStrictEqual(items.map((item) => item.kind + ":" + item.pattern), ["find:missing_article", "find:missing_article", "own:wrong_preposition"]);
  // A pattern that is not among today's items gets no own sentence, however often it was practised.
  const away = [{ day: dayText(12), kind: "find", pattern: "tense_error", eventId: 9999, answeredAt: at(12, 8), correct: true }];
  assert.ok(pick(events, away).every((item) => item.kind === "find"));
});

// ---- Checking the answer ----

test("expectedSentence puts the right words in place of the wrong words, or says it cannot", () => {
  const item = { sentence: "I depend of my family and of my friends.", words: "depend of", fix: "depend on" };
  assert.strictEqual(expectedSentence(item), "I depend on my family and of my friends.");
  assert.strictEqual(expectedSentence({ ...item, fix: "" }), null);
  assert.strictEqual(expectedSentence({ ...item, words: "" }), null);
  assert.strictEqual(expectedSentence({ ...item, words: "interested" }), null); // not in the sentence
  // "$&" in the right words is just text.
  assert.strictEqual(expectedSentence({ sentence: "It costs 5 dollar.", words: "dollar", fix: "$& dollars" }), "It costs 5 $& dollars.");
});

test("fixedSentence applies this item's fix and the saved fixes of the other mistakes, and says where the right words are", () => {
  const item = {
    sentence: "He go to the shop and buy informations about prices.",
    words: "He go",
    fix: "He goes",
    others: [{ words: "informations", fix: "information" }],
  };
  const fixed = fixedSentence(item);
  assert.strictEqual(fixed.text, "He goes to the shop and buy information about prices.");
  assert.deepStrictEqual(fixed.marks.map((mark) => fixed.text.slice(mark.start, mark.end)), ["He goes", "information"]);
  assert.strictEqual(fixed.complete, true);
  // The sentence with only this item's fix is still what expectedSentence gives.
  assert.strictEqual(expectedSentence(item), "He goes to the shop and buy informations about prices.");
  // With no other fix it is that same sentence, with one mark.
  const alone = { sentence: "I depend of my family.", words: "depend of", fix: "depend on" };
  assert.deepStrictEqual(fixedSentence(alone), { text: "I depend on my family.", marks: [{ start: 2, end: 11 }], complete: true });
  // This item's own fix has to be known.
  assert.strictEqual(fixedSentence({ ...alone, fix: "" }), null);
  assert.strictEqual(fixedSentence({ ...alone, words: "interested" }), null);
});

test("fixedSentence puts the fixes in by where their words are in the old sentence, whatever the order they come in", () => {
  const item = { sentence: "She bought car and rode bike.", words: "bike", fix: "a bike", others: [{ words: "car", fix: "a car" }] };
  const fixed = fixedSentence(item);
  assert.strictEqual(fixed.text, "She bought a car and rode a bike.");
  assert.deepStrictEqual(fixed.marks, [{ start: 11, end: 16 }, { start: 26, end: 32 }]);
});

test("a fix of another mistake that cannot be put in is left out, and the right version says it is not complete", () => {
  const sentence = "He go to the shop and buy informations.";
  // These words overlap this item's own words.
  const overlap = { sentence, words: "He go", fix: "He goes", others: [{ words: "go to", fix: "goes to" }] };
  assert.deepStrictEqual(fixedSentence(overlap), { text: "He goes to the shop and buy informations.", marks: [{ start: 0, end: 7 }], complete: false });
  // These words are not in the sentence.
  const missing = { sentence, words: "He go", fix: "He goes", others: [{ words: "peoples", fix: "people" }] };
  assert.deepStrictEqual(fixedSentence(missing), { text: "He goes to the shop and buy informations.", marks: [{ start: 0, end: 7 }], complete: false });
});

test("sameAnswer ignores capitals, spaces, curly quotes and the final full stop", () => {
  assert.strictEqual(sameAnswer("I depend  on my FAMILY", "I depend on my family."), true);
  assert.strictEqual(sameAnswer("  It’s fine!  ", "It's fine."), true);
  assert.strictEqual(sameAnswer("I depend of my family.", "I depend on my family."), false);
  assert.strictEqual(sameAnswer("I depend on my family", "I depend on my family and friends"), false);
});
