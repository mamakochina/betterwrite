// Tests for then-now.js: the pair "then and now" (an old sentence of mine next to today's, on the same skill and
// the same checklist item). Pure code: no database, no AI. Run with: npm test
const test = require("node:test");
const assert = require("node:assert");
const { findThenNow, thenNowForDay, sentenceWith } = require("../then-now");

const NOW = new Date(2026, 9, 24, 9, 0, 0); // 24 Oct 2026, 09:00 local time
const at = (day, hour = 10) => new Date(2026, 9, day, hour, 0, 0).toISOString();

const SKILL = {
  id: "c1-example-comment",
  checklist: [
    { id: "natural", name: "Natural wording", kind: "language" },
    { id: "point", name: "Make a clear point first", kind: "idea" },
    { id: "specific-example", name: "Give a specific example", kind: "idea" },
    { id: "comment", name: "Say what it proves, and why", kind: "idea" },
  ],
};
const OTHER_SKILL = { id: "c1-cause-chain", checklist: [{ id: "chain", name: "Each step leads to the next", kind: "idea" }] };

let nextId = 1;
// A try. verdicts = { itemId: [verdict, evidence] }; items left out are "met" with an evidence of "" (unused).
function attempt(over = {}) {
  const { verdicts = {}, result, ...rest } = over;
  const list = Object.entries(verdicts).map(([id, [verdict, evidence]]) => ({ id, verdict, evidence }));
  return {
    id: nextId++,
    taskId: "task-1",
    skillId: SKILL.id,
    topic: "libraries",
    text: "Libraries matter. A library fills gaps.",
    passed: false,
    date: at(21),
    result: { verdicts: list, ...result },
    ...rest,
  };
}

// The pair of the owner's live try: a plain comment, then a comment with a reason.
const OLD_TEXT = "Technology matters for older people. My grandfather calls his son every week. This shows that technology has improved his life.";
const NEW_TEXT = "Technology matters for older people. My grandfather calls his son every week. This shows that the calls give him a sense of belonging, because he still feels part of the family.";
const oldTry = (over = {}) =>
  attempt({ text: OLD_TEXT, topic: "technology", verdicts: { comment: ["not_yet", "This shows that technology has improved his life."] }, ...over });
const passTry = (over = {}) =>
  attempt({
    text: NEW_TEXT,
    topic: "technology",
    passed: true,
    taskId: "task-2",
    date: at(24, 8),
    verdicts: { comment: ["met", "This shows that the calls give him a sense of belonging, because he still feels part of the family."] },
    ...over,
  });
const find = (attempts, passing, extra = {}) => findThenNow({ skill: SKILL, attempts, passing, now: NOW, ...extra });

test("the owner's pair: the old comment next to today's, with the new words marked", () => {
  const old = oldTry();
  const pass = passTry();
  const pair = find([old, pass], pass);
  assert.deepStrictEqual(pair, {
    skillId: "c1-example-comment",
    item: "comment",
    itemName: "Say what it proves, and why",
    sameTopic: true,
    then: { label: "21 Oct", sentence: "This shows that technology has improved his life." },
    now: { sentence: "This shows that the calls give him a sense of belonging, because he still feels part of the family." },
    changed: [{ start: 16, end: 98 }],
  });
  // The marked part is exactly the new words, without the full stop.
  assert.strictEqual(pair.now.sentence.slice(16, 98), "the calls give him a sense of belonging, because he still feels part of the family");
});

test("no earlier try on the skill: no pair", () => {
  const pass = passTry();
  assert.strictEqual(find([pass], pass), null);
});

test("a pass on the first try: no pair, even with other skills' not-yet tries", () => {
  const pass = passTry();
  const elsewhere = attempt({ skillId: OTHER_SKILL.id, verdicts: { chain: ["not_yet", "Libraries matter."] } });
  assert.strictEqual(find([elsewhere, pass], pass), null);
});

test("an earlier try of another skill is ignored", () => {
  const pass = passTry();
  const other = oldTry({ skillId: "c1-cause-chain" });
  assert.strictEqual(find([other, pass], pass), null);
});

test("an earlier try from today says 'Earlier today'", () => {
  const old = oldTry({ date: at(24, 7) });
  const pass = passTry();
  assert.strictEqual(find([old, pass], pass).then.label, "Earlier today");
});

test("the label is the old try's own day, in the app's short date", () => {
  const old = oldTry({ date: at(3, 23) });
  const pass = passTry();
  assert.strictEqual(find([old, pass], pass).then.label, "3 Oct");
});

test("the OLDEST earlier try that qualifies is used, not the newest", () => {
  const first = oldTry({ date: at(10) });
  const second = oldTry({
    date: at(15),
    text: "Technology matters for older people. My grandfather calls his son every week. This helps him a lot.",
    verdicts: { comment: ["not_yet", "This helps him a lot."] },
  });
  const pass = passTry();
  const pair = find([second, first, pass], pass); // the list order does not matter
  assert.strictEqual(pair.then.label, "10 Oct");
  assert.strictEqual(pair.then.sentence, "This shows that technology has improved his life.");
});

test("an old try that cannot give a pair is skipped for the next one", () => {
  // The oldest try's quote is not in its text, so it cannot be used.
  const broken = oldTry({ date: at(10), verdicts: { comment: ["not_yet", "words that are not in the text"] } });
  const good = oldTry({ date: at(15) });
  const pass = passTry();
  assert.strictEqual(find([broken, good, pass], pass).then.label, "15 Oct");
});

test("an idea item comes before a language item, even when the language item is first in the file", () => {
  const old = attempt({
    text: OLD_TEXT,
    topic: "technology",
    verdicts: { natural: ["not_yet", "Technology matters for older people."], comment: ["not_yet", "This shows that technology has improved his life."] },
  });
  const pass = passTry({ verdicts: { natural: ["met", "Technology matters for older people."], comment: ["met", "This shows that the calls give him a sense of belonging, because he still feels part of the family."] } });
  assert.strictEqual(find([old, pass], pass).item, "comment");
});

test("a language item is used when no idea item qualifies", () => {
  const old = attempt({
    text: "He go to the library. A library fills gaps.",
    verdicts: { natural: ["not_yet", "He go to the library."] },
  });
  const pass = passTry({ text: "He goes to the library. A library fills gaps.", verdicts: { natural: ["met", "He goes to the library."] } });
  const pair = find([old, pass], pass);
  assert.strictEqual(pair.item, "natural");
  assert.deepStrictEqual(pair.then, { label: "21 Oct", sentence: "He go to the library." });
  assert.strictEqual(pair.now.sentence, "He goes to the library.");
  assert.deepStrictEqual(pair.changed, [{ start: 3, end: 7 }]);
});

test("an item that was met in the old try, or is still not met, gives no pair", () => {
  const old = attempt({ text: OLD_TEXT, verdicts: { comment: ["met", "This shows that technology has improved his life."] } });
  const pass = passTry();
  assert.strictEqual(find([old, pass], pass), null);
});

test("the accuracy line and 'on topic' are not checklist items: they never make a pair", () => {
  const old = attempt({ text: OLD_TEXT, verdicts: { accuracy: ["not_yet", "My grandfather calls his son every week."], topic: ["not_yet", "Technology matters for older people."] } });
  const pass = passTry({ verdicts: { accuracy: ["met", "Technology matters for older people."], topic: ["met", "Technology matters for older people."] } });
  assert.strictEqual(find([old, pass], pass), null);
});

test("a quote that is not in the old text, or not in today's text, gives no pair", () => {
  const pass = passTry();
  const oldBad = oldTry({ verdicts: { comment: ["not_yet", "This quote is not there."] } });
  assert.strictEqual(find([oldBad, pass], pass), null);
  const passBad = passTry({ verdicts: { comment: ["met", "Nor is this one."] } });
  assert.strictEqual(find([oldTry(), passBad], passBad), null);
});

test("a quote that runs over two sentences is not in one sentence: no pair", () => {
  const old = oldTry({ verdicts: { comment: ["not_yet", "every week. This shows"] } });
  const pass = passTry();
  assert.strictEqual(find([old, pass], pass), null);
});

test("identical sentences give no pair, also when only a capital or the punctuation differs", () => {
  const same = "This shows that technology has improved his life.";
  const old = oldTry();
  const pass = passTry({ text: "Technology matters for older people. This shows that technology has improved his life.", verdicts: { comment: ["met", same] } });
  assert.strictEqual(find([old, pass], pass), null);
  const shouting = passTry({ text: "Technology matters. this shows that technology has improved his life!", verdicts: { comment: ["met", "this shows that technology has improved his life!"] } });
  assert.strictEqual(find([old, shouting], shouting), null);
});

test("the pair widens the quote to the whole sentence of each text", () => {
  const old = oldTry({ verdicts: { comment: ["not_yet", "technology has improved"] } });
  const pass = passTry({ verdicts: { comment: ["met", "a sense of belonging"] } });
  const pair = find([old, pass], pass);
  assert.strictEqual(pair.then.sentence, "This shows that technology has improved his life.");
  assert.strictEqual(pair.now.sentence, "This shows that the calls give him a sense of belonging, because he still feels part of the family.");
});

test("line breaks and double spaces count as single spaces", () => {
  const old = oldTry({ text: "Technology matters.\n\nThis  shows that technology\nhas improved his life.", verdicts: { comment: ["not_yet", "shows that technology has improved"] } });
  const pass = passTry();
  assert.strictEqual(find([old, pass], pass).then.sentence, "This shows that technology has improved his life.");
});

test("a placement pass and a pass the coach helped with are never used", () => {
  const pass = passTry();
  const placement = oldTry({ taskId: "placement-abc", passed: true, result: { placement: true } });
  assert.strictEqual(find([placement, pass], pass), null);
  const helped = oldTry({ result: { helped_pass: true } }); // saved as not passed, marked helped_pass
  assert.strictEqual(find([helped, pass], pass), null);
});

test("a pass that is not a real pass, a placement pass or a helped pass gives no pair", () => {
  const old = oldTry();
  const notPassed = passTry({ passed: false });
  assert.strictEqual(find([old, notPassed], notPassed), null);
  const placementPass = passTry({ taskId: "placement-xyz", result: { placement: true } });
  assert.strictEqual(find([old, placementPass], placementPass), null);
  const helped = passTry({ result: { helped_pass: true } });
  assert.strictEqual(find([old, helped], helped), null);
  const wrongSkill = passTry({ skillId: "c1-cause-chain" });
  assert.strictEqual(find([old, wrongSkill], wrongSkill), null);
  assert.strictEqual(find([old], null), null);
});

test("a task where the coach showed an answer is never a source: the sentence may be the coach's", () => {
  const pass = passTry();
  const answered = oldTry({ result: { coach: { answers: 1 } } });
  assert.strictEqual(find([answered, pass], pass), null);
  // The older yes/no flag counts too.
  const answeredOld = oldTry({ result: { coach: { answered: true } } });
  assert.strictEqual(find([answeredOld, pass], pass), null);
  // A try of the passing task before the answer is shown does not rescue the pass: the whole task is skipped.
  const earlyTry = oldTry({ taskId: "task-2", date: at(24, 7) });
  const answerTry = oldTry({ taskId: "task-2", date: at(24, 7, 30), result: { coach: { answers: 1 } } });
  assert.strictEqual(find([earlyTry, answerTry, pass], pass), null);
  // Coach mode without an answer shown is fine.
  const coached = oldTry({ result: { coach: { answers: 0 } } });
  assert.ok(find([coached, pass], pass));
});

test("a try made after the pass is not 'then'", () => {
  const pass = passTry({ date: at(22) });
  const later = oldTry({ date: at(23) });
  assert.strictEqual(find([pass, later], pass), null);
});

test("a try before the pass in the same minute is told apart by its row number", () => {
  const old = oldTry({ date: at(24, 8) });
  const pass = passTry({ date: at(24, 8) });
  assert.ok(old.id < pass.id);
  assert.ok(find([old, pass], pass));
  const reversed = { ...old, id: pass.id + 10 };
  assert.strictEqual(find([reversed, pass], pass), null);
});

test("sameTopic says if the two sentences are on the same topic", () => {
  const pass = passTry();
  assert.strictEqual(find([oldTry({ topic: "technology" }), pass], pass).sameTopic, true);
  assert.strictEqual(find([oldTry({ topic: "cities" }), pass], pass).sameTopic, false);
});

test("changed marks the words of 'now' that 'then' does not have, without the final punctuation", () => {
  const old = oldTry({
    text: "Cycling is good. It is better for everyone.",
    verdicts: { comment: ["not_yet", "It is better for everyone."] },
  });
  const pass = passTry({
    text: "Cycling is good. It is far better for everyone, and it costs less.",
    verdicts: { comment: ["met", "It is far better for everyone, and it costs less."] },
  });
  const pair = find([old, pass], pass);
  const marked = pair.changed.map((span) => pair.now.sentence.slice(span.start, span.end));
  assert.deepStrictEqual(marked, ["far", "and it costs less"]);
});

test("changed is empty when 'now' only drops words", () => {
  const old = oldTry({ text: "Cycling is good. It is very much better.", verdicts: { comment: ["not_yet", "It is very much better."] } });
  const pass = passTry({ text: "Cycling is good. It is better.", verdicts: { comment: ["met", "It is better."] } });
  const pair = find([old, pass], pass);
  assert.deepStrictEqual(pair.changed, []);
});

test("the sentence helper finds the whole sentence of a quote, or '' when there is none", () => {
  assert.strictEqual(sentenceWith("One. Two words here. Three.", "words"), "Two words here.");
  assert.strictEqual(sentenceWith("One. Two words here. Three.", "missing"), "");
  assert.strictEqual(sentenceWith("One. Two.", ""), "");
  assert.strictEqual(sentenceWith("One. Two.", null), "");
});

// ---- The day's pair for the to-do ----

test("the to-do pair is the newest skill passed today", () => {
  const SKILLS = [OTHER_SKILL, SKILL];
  const old = oldTry();
  const pass = passTry();
  const pair = thenNowForDay({ skills: SKILLS, attempts: [old, pass], now: NOW });
  assert.strictEqual(pair.skillId, SKILL.id);
  assert.strictEqual(pair.then.label, "21 Oct");
});

test("the to-do pair falls back to an older skill of the day when the newest has no pair", () => {
  const SKILLS = [OTHER_SKILL, SKILL];
  const old = oldTry();
  const pass = passTry({ date: at(24, 8) });
  const newer = attempt({ skillId: OTHER_SKILL.id, taskId: "task-3", passed: true, date: at(24, 8, 30), verdicts: { chain: ["met", "Libraries matter."] } });
  const pair = thenNowForDay({ skills: SKILLS, attempts: [old, pass, newer], now: NOW });
  assert.strictEqual(pair.skillId, SKILL.id);
});

test("the to-do pair needs a pass today: yesterday's pass and a day with no pass give nothing", () => {
  const old = oldTry({ date: at(20) });
  const yesterday = passTry({ date: at(23) });
  assert.strictEqual(thenNowForDay({ skills: [SKILL], attempts: [old, yesterday], now: NOW }), null);
  assert.strictEqual(thenNowForDay({ skills: [SKILL], attempts: [old], now: NOW }), null);
  assert.strictEqual(thenNowForDay({ skills: [SKILL], attempts: [], now: NOW }), null);
});

test("the to-do pair ignores a placement pass today and a skill the level does not have", () => {
  const placement = oldTry({ taskId: "placement-1", passed: true, date: at(24, 8), result: { placement: true } });
  assert.strictEqual(thenNowForDay({ skills: [SKILL], attempts: [oldTry(), placement], now: NOW }), null);
  const pass = passTry();
  assert.strictEqual(thenNowForDay({ skills: [OTHER_SKILL], attempts: [oldTry(), pass], now: NOW }), null);
});
