// Tests for the practice judge (move-practice-judge.js): the free checks that never call the model, the
// rules every line and question must follow, one retry and then code wording, a failed check that is never a
// wrong answer, and the check of a Spot it item. A fake AI function only: no real model is called.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const judge = require("../move-practice-judge");
const { MOVE_INFO } = require("../move-practice");

const ITEM_TEXT = "The sentence after the example says what it shows, in words the first sentence did not have.";
const POINT = "Reading before bed helps me sleep.";
const EXAMPLE = "Last night I read a book and fell asleep fast.";

// A fake model that answers each call with the next reply in the list (an Error is thrown).
function fakeAsk(...replies) {
  const calls = [];
  const ask = async (request, userId) => {
    calls.push({ ...request, userId });
    const next = replies.length > 1 ? replies.shift() : replies[0];
    if (next instanceof Error) throw next;
    return typeof next === "function" ? next(request) : next;
  };
  ask.calls = calls;
  return ask;
}

const input = (over = {}) => ({
  move: "so_what", itemText: ITEM_TEXT, step: "finish", given: { point: POINT, example: EXAMPLE, frame: "This shows that" },
  answer: "a book calms the mind before sleep", level: "C1", askedBefore: 0, userId: 1, skillId: "c1-example-comment", ...over,
});
// The model picks a reason from the move's list ("none" = right); code decides the verdict.
const right = { fault: "none", line: "That works: you say what the book did for your mind.", question: "" };
const notYet = { fault: "repeats", line: "Not yet: it says the point again in other words.", question: "What changed for you that night?" };
const rows = (name) => db.prepare("SELECT * FROM usage_log WHERE name = ? ORDER BY id").all(name);

// ---- Free checks: no model call ----

test("a sentence that is too short, an unchanged sentence and the point again are not yet, and cost nothing", async () => {
  const ask = fakeAsk(right);
  const short = await judge.judgeAnswer(ask, input({ answer: "ok fine" }));
  assert.deepStrictEqual([short.verdict, short.line, short.called, short.counts], ["not_yet", "Write a full sentence.", false, false], "a nudge, not a try");
  assert.strictEqual(short.question, MOVE_INFO.so_what.questions[0]);

  const same = await judge.judgeAnswer(ask, input({ step: "fix", given: { sentence: "This suggests that cycling has improved his life.", example: "My cousin cycles every day." }, answer: "this suggests that cycling has improved his life", askedBefore: 1 }));
  assert.deepStrictEqual([same.verdict, same.line, same.called, same.counts], ["not_yet", "You have not changed your sentence yet.", false, false]);
  assert.strictEqual(same.question, MOVE_INFO.so_what.questions[1], "the next question after one not yet");

  const again = await judge.judgeAnswer(ask, input({ answer: "reading before bed helps me sleep very well" }));
  assert.deepStrictEqual([again.verdict, again.line, again.called, again.counts], ["not_yet", "That says the point again.", false, true], "the point again is a real not-yet answer");
  assert.strictEqual(ask.calls.length, 0, "none of the three reached the model");
});

test("Fix yours: the judge gets my example and is told to talk about it, not only the topic", async () => {
  const ask = fakeAsk(right);
  const example = "For example, when i travelled to china last year, I learned that people here use chopsticks to eat.";
  await judge.judgeAnswer(ask, input({ step: "fix", given: { sentence: "This suggests that travelling taught me about the culture.", before: example }, answer: "This shows that I should appreciate other people's customs." }));
  assert.match(ask.calls[0].user, /Their example before it: For example, when i travelled to china/);
  assert.match(ask.calls[0].system, /judge the answer against THAT example, and your line and question are about it/);
});

test("an answer of more than 60 words is refused before any call", async () => {
  const ask = fakeAsk(right);
  const words = Array.from({ length: 61 }, (_, i) => "word" + i).join(" ");
  await assert.rejects(judge.judgeAnswer(ask, input({ answer: words })), (e) => e.status === 400 && /under 60 words/.test(e.message));
  assert.strictEqual(ask.calls.length, 0);
});

// ---- The model's verdict ----

test("a right answer and a not-yet answer come back with a plain line, and a question when not yet", async () => {
  const ask = fakeAsk(right);
  const good = await judge.judgeAnswer(ask, input());
  assert.deepStrictEqual(good, { verdict: "right", line: "That works: you say what the book did for your mind.", question: "", called: true, counts: true });
  const bad = await judge.judgeAnswer(fakeAsk(notYet), input({ answer: "a book is good for sleeping and for the mind" }));
  assert.deepStrictEqual([bad.verdict, bad.question, bad.called], ["not_yet", "What changed for you that night?", true]);
});

test("what the model gets: the move's bar, the item's own words read for ONE sentence, what the learner was given, the full sentence they wrote", async () => {
  const ask = fakeAsk(right);
  await judge.judgeAnswer(ask, input());
  const [call] = ask.calls;
  assert.strictEqual(call.purpose, "practice_judge");
  assert.strictEqual(call.model, undefined, "the small model");
  assert.strictEqual(call.userId, 1);
  assert.match(call.system, /Say what your example proves/);
  assert.ok(call.system.includes(judge.MOVE_BARS.so_what));
  assert.ok(call.system.includes("The real check's own words for this point, as background: " + ITEM_TEXT));
  assert.match(call.system, /Those words were written for a whole task of several sentences\. Here the learner writes ONE sentence, so a part of them that needs more than one sentence \(like 'at least two steps', or a whole chain or paragraph\) does not apply\./);
  assert.match(call.system, /LOWEST band of C1/);
  assert.match(call.system, /<language>/);
  assert.match(call.user, /Point: Reading before bed helps me sleep\./);
  assert.match(call.user, /Example: Last night I read a book/);
  assert.match(call.user, /They finish the sentence that starts: This shows that \.\.\./);
  assert.match(call.user, /<answer>\nThis shows that a book calms the mind before sleep\n<\/answer>/, "a Finish it answer is judged with its frame");
  // A Fix yours answer is judged with the sentence it replaces and the one before it.
  const fix = fakeAsk(right);
  await judge.judgeAnswer(fix, input({ step: "fix", given: { sentence: "This suggests that cycling has improved his life.", before: "My cousin cycles every day." }, answer: "This shows that cycling made him fitter and calmer." }));
  assert.match(fix.calls[0].user, /Their example before it: My cousin cycles every day\./);
  assert.match(fix.calls[0].user, /Their sentence before the rewrite: This suggests that cycling has improved his life\./);
});

test("a grammar word too hard for the reader is swapped for plain words in the line and the question", async () => {
  const hard = { fault: "repeats", line: "Not yet: your clause says the point again.", question: "Which clause shows the change?" };
  const result = await judge.judgeAnswer(fakeAsk(hard), input({ answer: "a book is good for sleeping and for the mind" }));
  assert.strictEqual(result.line, "Not yet: your part of the sentence says the point again.");
  assert.strictEqual(result.question, "Which part of the sentence shows the change?");
  const c2 = await judge.judgeAnswer(fakeAsk(hard), input({ answer: "a book is good for sleeping and for the mind", level: "C2" }));
  assert.match(c2.line, /clause/, "a reader who aims at C2 reads the real term");
});

// ---- The rules for the line and the question ----

test("a warm line that quotes the learner and runs past 15 words (up to 22) is kept, with no second call", async () => {
  // A line from the live log of 25 Oct (21 words): it used to be rejected and asked again.
  const warm = { fault: "none", line: "The 'cut back on my spending' part is a real change that happens when rent goes up, so your step works.", question: "" };
  const ask = fakeAsk(warm, right);
  const result = await judge.judgeAnswer(ask, input());
  assert.strictEqual(ask.calls.length, 1);
  assert.strictEqual(result.line, warm.line);
  assert.match(ask.calls[0].system, new RegExp("at most " + require("../move-practice").MAX_COACH_LINE_WORDS + " words"), "the prompt still asks for a short line");
});

test("a line of more than one sentence or 22 words, or one that holds a whole sentence of the learner's, is asked again once", async () => {
  const bad = [
    { fault: "none", line: "That works. It says something new.", question: "" },
    { fault: "none", line: "That works because you say what the book did for your mind and your whole sleep that night and the next morning at school too.", question: "" },
  ];
  for (const first of bad) {
    const ask = fakeAsk(first, right);
    const result = await judge.judgeAnswer(ask, input());
    assert.strictEqual(ask.calls.length, 2);
    assert.match(ask.calls[1].user, /Your last answer was rejected \(the line:/);
    assert.strictEqual(result.line, right.line, "the second answer is used");
  }
  const holds = { fault: "none", line: "You wrote: This shows that a book calms the mind before sleep.", question: "" };
  const ask = fakeAsk(holds, right);
  const result = await judge.judgeAnswer(ask, input());
  assert.match(ask.calls[1].user, /holds a whole sentence of the learner's/);
  assert.strictEqual(result.line, right.line);
  assert.ok(rows("practice_rejected").length >= 3, "each rejected answer is a quality row in the problem log");
});

test("when the retry is bad too, code words the line and the question, so a slip of the model never stops the learner", async () => {
  const badLine = { fault: "none", line: "That works. It says something new.", question: "" };
  const ask = fakeAsk(badLine);
  const good = await judge.judgeAnswer(ask, input());
  assert.strictEqual(ask.calls.length, 2, "one retry, no more");
  assert.deepStrictEqual([good.verdict, good.line, good.question], ["right", judge.FALLBACK_LINES.so_what.right, ""]);

  const badQuestion = { fault: "repeats", line: "Not yet: it says the point again.", question: "Is it new?" };
  const first = await judge.judgeAnswer(fakeAsk(badQuestion), input({ answer: "a book is good for sleeping and for the mind", askedBefore: 0 }));
  assert.deepStrictEqual([first.line, first.question], [badQuestion.line, MOVE_INFO.so_what.questions[0]]);
  const second = await judge.judgeAnswer(fakeAsk(badQuestion), input({ answer: "a book is good for sleeping and for the mind", askedBefore: 1 }));
  assert.strictEqual(second.question, MOVE_INFO.so_what.questions[1], "the next not yet gets the next question");
  const third = await judge.judgeAnswer(fakeAsk(badQuestion), input({ answer: "a book is good for sleeping and for the mind", askedBefore: 2 }));
  assert.strictEqual(third.question, MOVE_INFO.so_what.questions[0], "and they come round again");
  const yesNo = await judge.judgeAnswer(fakeAsk({ ...badQuestion, question: "How many hours did you sleep?" }), input({ answer: "a book is good for sleeping and for the mind" }));
  assert.strictEqual(yesNo.question, MOVE_INFO.so_what.questions[0], "a question that asks for a number is replaced too");
});

test("a question that follows the rule is kept as the model wrote it", () => {
  // replyProblems() reads the verdict code worked out from the model's reason.
  const asked = { ...notYet, verdict: "not_yet" };
  assert.deepStrictEqual(judge.replyProblems(asked, [POINT]), []);
  assert.match(judge.replyProblems({ ...asked, question: "Do you sleep well?" }, [])[0], /question: not an open question/);
  assert.match(judge.replyProblems({ ...asked, question: "Why does reading before bed help me sleep?" }, [POINT])[0], /whole sentence/);
  assert.match(judge.replyProblems({ ...asked, line: "" }, [])[0], /the line: it is empty/);
  assert.deepStrictEqual(judge.replyProblems({ ...right, verdict: "right" }, []), [], "a right answer has no question to check");
});

// ---- A failed check is never a wrong answer ----

test("an answer with no usable reason is an error the learner can retry, never a not-yet", async () => {
  // No reason, an unknown one, the old shape with only a verdict, and a reason of another move's list (chain).
  for (const reply of [null, {}, { fault: "maybe", line: "x", question: "" }, { verdict: "right", line: "x", question: "" }, { fault: "no_result", line: "x", question: "" }]) {
    await assert.rejects(judge.judgeAnswer(fakeAsk(reply), input()), (e) => e.status === 502 && /Your sentence is still here/.test(e.message));
  }
  assert.ok(rows("unusable").length >= 3);
  const down = new Error("down");
  await assert.rejects(judge.judgeAnswer(fakeAsk(down), input()), (e) => e === down, "the small model's own error (status and message) goes on to the route");
});

// ---- A Spot it item the AI wrote ----

const ITEM = {
  point: "Parks help people relax.", example: "On Sundays I watch families picnic by the lake.",
  options: [
    { text: "This shows that shared spaces bring families together.", kind: "move" },
    { text: "This suggests that parks help people relax.", kind: "repeat" },
    { text: "This shows that parks are important for everyone.", kind: "general" },
  ],
};
const spotInput = (over = {}) => ({ move: "so_what", itemText: ITEM_TEXT, item: ITEM, level: "C1", userId: 1, skillId: "c1-example-comment", ...over });

test("a Spot it item is good only when the move option is right and the other two are not yet", async () => {
  const ask = fakeAsk({ options: [{ verdict: "right" }, { verdict: "not_yet" }, { verdict: "not_yet" }] });
  assert.deepStrictEqual(await judge.checkSpotItem(ask, spotInput()), { ok: true, verdicts: ["right", "not_yet", "not_yet"] });
  assert.match(ask.calls[0].user, /Option 1: This shows that shared spaces bring families together\./);
  assert.match(ask.calls[0].user, /Option 3: This shows that parks are important for everyone\./);
  assert.match(ask.calls[0].user, /Point: Parks help people relax\./);
  assert.strictEqual(ask.calls[0].purpose, "practice_judge");
  for (const verdicts of [["not_yet", "not_yet", "not_yet"], ["right", "right", "not_yet"], ["not_yet", "right", "not_yet"]]) {
    const result = await judge.checkSpotItem(fakeAsk({ options: verdicts.map((verdict) => ({ verdict })) }), spotInput());
    assert.strictEqual(result.ok, false, verdicts.join());
  }
  for (const reply of [null, {}, { options: [{ verdict: "right" }] }, { options: "x" }]) {
    assert.strictEqual((await judge.checkSpotItem(fakeAsk(reply), spotInput())).ok, false);
  }
});

test("the nine moves each have a bar and a fall-back line for right and not yet", () => {
  for (const move of require("../move-practice").PRACTICE_MOVES) {
    assert.ok(judge.MOVE_BARS[move].length > 40);
    assert.ok(judge.FALLBACK_LINES[move].right && judge.FALLBACK_LINES[move].not_yet);
    for (const line of Object.values(judge.FALLBACK_LINES[move])) assert.ok(line.split(/\s+/).length <= 15 && /[.]$/.test(line));
    assert.strictEqual(judge.fallbackQuestion(move, 0), MOVE_INFO[move].questions[0]);
    assert.strictEqual(judge.fallbackQuestion(move, 5), MOVE_INFO[move].questions[1]);
  }
});

// ---- The six moves added after the first three (23 Oct) ----

const WEIGH_ITEM_TEXT = "The paragraph ends with a clear judgement that follows from the comparison.";
const OTHER_ITEM_TEXT = "The writer answers it with a specific reason, and their own position is clear by the end.";

test("every move has its own bar, with the words of what the learner must do, and the bars differ", () => {
  const bars = new Set();
  const words = { point: /disagree/, because: /WHY the point is true/, other_side: /other side/, limit: /limit/, weigh: /matters more/, what_follows: /what follows/ };
  for (const [move, pattern] of Object.entries(words)) {
    assert.match(judge.MOVE_BARS[move], pattern, move);
    assert.match(judge.MOVE_BARS[move], /RIGHT/);
    assert.match(judge.MOVE_BARS[move], /NOT YET/);
    bars.add(judge.MOVE_BARS[move]);
  }
  assert.strictEqual(bars.size, 6);
  assert.match(judge.FALLBACK_LINES.weigh.not_yet, /choose a side/);
});

test("the judge prompt of a new move names the move, its bar and the words the learner was given", async () => {
  const ask = fakeAsk(right);
  await judge.judgeAnswer(ask, input({ move: "other_side", itemText: OTHER_ITEM_TEXT, given: { point: "Museums should be free.", example: "Some say free entry means crowded rooms.", frame: "But" }, answer: "free entry brings in people who would never visit" }));
  const { system, user } = ask.calls[0];
  assert.match(system, /The move: Answer the other side\./);
  assert.ok(system.includes(OTHER_ITEM_TEXT));
  assert.ok(system.includes(judge.MOVE_BARS.other_side));
  assert.match(user, /Your view: Museums should be free\./);
  assert.match(user, /Their view: Some say free entry means crowded rooms\./);
  assert.match(user, /They finish the sentence that starts: But \.\.\./);
  assert.ok(user.includes("<answer>\nBut free entry brings in people who would never visit\n</answer>"), "a Finish it answer is judged with its frame in front");
  assert.match(system, /LOWEST band of C1/);

  const weigh = fakeAsk(right);
  await judge.judgeAnswer(weigh, input({ move: "weigh", itemText: WEIGH_ITEM_TEXT, given: { point: "Trains are slower but cheaper.", example: "", frame: "Overall," }, answer: "cost matters more, because most people can wait" }));
  assert.match(weigh.calls[0].user, /The two sides: Trains are slower but cheaper\./);
  assert.doesNotMatch(weigh.calls[0].user, /Example:|Their view/);
});

test("the first three moves' judge prompts still say Point and Example (their wording did not change)", async () => {
  const ask = fakeAsk(right);
  await judge.judgeAnswer(ask, input());
  assert.ok(ask.calls[0].user.startsWith("<given>\nPoint: Reading before bed helps me sleep.\nExample: Last night I read a book and fell asleep fast."));
});

test("the point move gives a topic, not a sentence: an answer that holds its words is no copy, and goes to the model", async () => {
  const ask = fakeAsk(right);
  const result = await judge.judgeAnswer(ask, input({ move: "point", itemText: "The sentence makes one clear claim about the topic.", given: { point: "Zoos", example: "", frame: "I think that" }, answer: "zoos do more harm than good" }));
  assert.strictEqual(result.called, true, "not 'That says the point again.'");
  assert.strictEqual(result.verdict, "right");
  assert.match(ask.calls[0].user, /Topic: Zoos/);
  assert.ok(ask.calls[0].user.includes("<answer>\nI think that zoos do more harm than good\n</answer>"));
  // The topic word in the model's line is fine: the topic is not the learner's sentence.
  const line = fakeAsk({ fault: "only_topic", line: "Not yet: it only names zoos, so nobody could disagree.", question: "What do you really think about them?" });
  const named = await judge.judgeAnswer(line, input({ move: "point", itemText: "x", given: { point: "Zoos", example: "", frame: "I think that" }, answer: "zoos are a topic" }));
  assert.deepStrictEqual([named.verdict, named.line, named.question], ["not_yet", "Not yet: it only names zoos, so nobody could disagree.", "What do you really think about them?"]);
});

test("another move's own view said again in the answer is a free not-yet", async () => {
  const ask = fakeAsk(right);
  const result = await judge.judgeAnswer(ask, input({ move: "other_side", itemText: OTHER_ITEM_TEXT, given: { point: "Museums should be free.", example: "Some say free entry means crowded rooms.", frame: "But" }, answer: "museums should be free" }));
  assert.deepStrictEqual([result.verdict, result.line, result.called], ["not_yet", "That says the point again.", false]);
  assert.strictEqual(ask.calls.length, 0);
});

test("a new move's broken line falls back to its own words, and a broken question to its own question", async () => {
  const bad = { fault: "no_limit", line: "That is not good enough at all, so please think about the whole thing once more before you try it again tomorrow morning.", question: "Is it fine?" };
  const ask = fakeAsk(bad);
  const result = await judge.judgeAnswer(ask, input({ move: "limit", itemText: "x", given: { point: "Free buses would cut car use.", example: "", frame: "This is only true when" }, answer: "buses come often enough to wait for", askedBefore: 1 }));
  assert.strictEqual(result.line, judge.FALLBACK_LINES.limit.not_yet);
  assert.strictEqual(result.question, MOVE_INFO.limit.questions[1], "the move's own question, the second one after one not yet");
  assert.strictEqual(ask.calls.length, 2, "one retry first");
});

test("a Spot it item of a new move is checked with its own words for the given point and example", async () => {
  const item = {
    point: "Museums should be free.", example: "Some say free entry means crowded rooms.",
    options: [{ text: "But free entry brings in people who would never visit.", kind: "move" }, { text: "But museums should still be free for all.", kind: "repeat" }, { text: "But that is a silly worry.", kind: "general" }],
  };
  const ask = fakeAsk({ options: [{ verdict: "right" }, { verdict: "not_yet" }, { verdict: "not_yet" }] });
  const result = await judge.checkSpotItem(ask, spotInput({ move: "other_side", itemText: OTHER_ITEM_TEXT, item }));
  assert.strictEqual(result.ok, true);
  assert.match(ask.calls[0].system, /The move: Answer the other side\./);
  assert.match(ask.calls[0].user, /Your view: Museums should be free\./);
  assert.match(ask.calls[0].user, /Their view: Some say free entry means crowded rooms\./);
  const topic = fakeAsk({ options: [{ verdict: "not_yet" }, { verdict: "right" }, { verdict: "not_yet" }] });
  const zoo = { point: "Zoos", example: "", options: [{ text: "Zoos are in the news again.", kind: "repeat" }, { text: "Zoos do more harm than good.", kind: "move" }, { text: "Something should be done about zoos.", kind: "general" }] };
  assert.strictEqual((await judge.checkSpotItem(topic, spotInput({ move: "point", itemText: "x", item: zoo }))).ok, true);
  assert.ok(topic.calls[0].user.startsWith("<item>\nTopic: Zoos\nOption 1: Zoos are in the news again."));
});

test("a B2 learner's new move is judged at the lowest B2 band, with no C1 in the prompt", async () => {
  const ask = fakeAsk(right);
  await judge.judgeAnswer(ask, input({ move: "weigh", curriculum: B2, level: { targetLevel: "B2" }, itemText: "The last part says which side matters more and gives a short reason.", step: "write", given: { point: "Pets give love but need care.", example: "" }, answer: "love matters more because a pet is a friend", skillId: "b2-pros-cons" }));
  assert.match(ask.calls[0].system, /LOWEST band of B2/);
  assert.doesNotMatch(ask.calls[0].system, /C1/);
  assert.match(ask.calls[0].user, /The two sides: Pets give love but need care\./);
});

// ---- The bars say what a plain everyday answer looks like; a doubled linker is ignored (23 Oct, live bug) ----

test("the chain bar says an ordinary link is right with no reason, and one next step is all that is asked", () => {
  const bar = judge.MOVE_BARS.chain;
  assert.match(bar, /A step is RIGHT when it is a NEW result of the step before that really happens in life: someone does something different, or something changes\./);
  assert.match(bar, /A link an ordinary reader follows at once is RIGHT with no reason given/);
  assert.match(bar, /'the lift broke, so people took the stairs'/);
  assert.match(bar, /never ask why an everyday link happens, and never ask for a middle step that any reader fills in at once/);
  assert.match(bar, /One next step is all that is asked: never ask what happens after it, or what it means for a town, a business or society\./, "24 Oct: 'What result does that have for the town or the business?'");
  assert.match(bar, /NOT YET only when it says the step before again in other words, does not follow from it \(no reader could see how\), or names no result/);
  assert.doesNotMatch(bar, /so a reader can see how/, "the old wording made the small model ask for the reason");
});

test("every bar has a plain example, a RIGHT part and a 'NOT YET only when' part, so the model never asks for more than the move needs", () => {
  for (const move of require("../move-practice").PRACTICE_MOVES.filter((m) => !["so_what", "picture"].includes(m))) {
    const bar = judge.MOVE_BARS[move];
    assert.match(bar, /RIGHT when/, move);
    assert.match(bar, /NOT YET only when/, move);
    assert.match(bar, /\(for example '[^']+'\)/, move + ": says what an everyday answer looks like");
    assert.match(bar, /plain|everyday|ordinary|simple/i, move);
  }
  assert.match(judge.MOVE_BARS.because, /never asked to be explained further/);
  assert.match(judge.MOVE_BARS.point, /needs no reason, no hedge and no fancy words/);
  assert.match(judge.MOVE_BARS.other_side, /One honest everyday reason is enough/);
  assert.match(judge.MOVE_BARS.limit, /A short everyday condition is enough/);
  assert.match(judge.MOVE_BARS.weigh, /The reason can be simple and need not be proved/);
  assert.match(judge.MOVE_BARS.what_follows, /an everyday consequence a reader follows at once is right/);
  assert.match(judge.MOVE_BARS.what_follows, /need not follow from the last sentence alone/);
});

test("both prompts carry the bar, and the answer prompt says never to fail an answer for more than it asks and to ignore a doubled linking word", async () => {
  const ask = fakeAsk(right);
  await judge.judgeAnswer(ask, input({ move: "chain", itemText: "x", given: { point: "The lift in our building broke.", frame: "As a result," }, answer: "so people took the stairs." }));
  const { system } = ask.calls[0];
  assert.ok(system.includes(judge.MOVE_BARS.chain));
  assert.match(system, /The step's words and the short bar are all an answer must do: never fail it for something they do not ask for, like a further step after the learner's, a second reason, or a link that an ordinary reader follows at once\./);
  assert.match(system, /Ignore a doubled linking word at the start of the answer \(for example 'As a result, so \.\.\.' or 'But however \.\.\.'\): it is a small slip, not the move\./);
  const spot = fakeAsk({ options: [{ verdict: "right" }, { verdict: "not_yet" }, { verdict: "not_yet" }] });
  await judge.checkSpotItem(spot, spotInput({ move: "chain", itemText: "x", item: { point: "The gym raised its fees.", example: "", options: [{ text: "So many members quit.", kind: "move" }, { text: "So the gym costs more now.", kind: "repeat" }, { text: "So fitness changes in many ways.", kind: "general" }] } }));
  assert.ok(spot.calls[0].system.includes(judge.MOVE_BARS.chain), "the Spot it check uses the same bar");
});

test("a doubled linking word that the frame causes is taken off before the model sees the answer", async () => {
  const strip = judge.stripDoubledLinker;
  assert.strictEqual(strip("chain", "so people took the stairs."), "people took the stairs.");
  assert.strictEqual(strip("chain", "As a result, people took the stairs"), "people took the stairs");
  assert.strictEqual(strip("chain", "so, as a result, people left"), "people left", "up to two");
  assert.strictEqual(strip("chain", "people had to take the stairs."), "people had to take the stairs.", "nothing to take off");
  assert.strictEqual(strip("chain", "sorry people left"), "sorry people left", "a word that only starts with the same letters stays");
  assert.strictEqual(strip("chain", "so"), "so", "a lone linker is not an answer: it stays");
  assert.strictEqual(strip("because", "because tired drivers react slowly"), "tired drivers react slowly");
  assert.strictEqual(strip("other_side", "But a short break helps"), "a short break helps");
  assert.strictEqual(strip("limit", "when buses come often"), "buses come often");
  assert.strictEqual(strip("weigh", "Overall, time matters more"), "time matters more");
  assert.strictEqual(strip("point", "I think zoos do harm"), "zoos do harm");
  assert.strictEqual(strip("what_follows", "so towns must build homes"), "towns must build homes");
  assert.strictEqual(strip("so_what", "this shows that order saves time"), "order saves time");
  // The model gets the frame once, then the answer without the doubled word.
  const ask = fakeAsk(right);
  const result = await judge.judgeAnswer(ask, input({ move: "chain", itemText: "x", given: { point: "The lift in our building broke.", frame: "As a result," }, answer: "so people took the stairs." }));
  assert.ok(ask.calls[0].user.includes("<answer>\nAs a result, people took the stairs.\n</answer>"), ask.calls[0].user);
  assert.strictEqual(result.verdict, "right");
  // Only a Finish it answer has a frame in front: a Write it answer is left as it is.
  const write = fakeAsk(right);
  await judge.judgeAnswer(write, input({ move: "chain", itemText: "x", step: "write", given: { point: "The lift in our building broke.", example: "" }, answer: "so people took the stairs." }));
  assert.ok(write.calls[0].user.includes("<answer>\nso people took the stairs.\n</answer>"));
  // After the word is taken off the answer is counted: too short is still a free nudge.
  const short = fakeAsk(right);
  const nudge = await judge.judgeAnswer(short, input({ move: "chain", itemText: "x", given: { point: "The lift broke.", frame: "As a result," }, answer: "so yes" }));
  assert.deepStrictEqual([nudge.line, nudge.called], ["Write a full sentence.", false]);
  assert.strictEqual(short.calls.length, 0);
});

// ---- The step's own words, and a reason picked from the move's list (24 Oct, live bug) ----
// "The river flooded the main road. As a result, people stopped going to work on that day." was not yet with "What result
// does that have for the town or the business?": the judge never saw what the step asked, and the item's text is about a
// whole chain of several sentences.

const CHAIN_ITEM_TEXT = "Each step follows logically from the one before: A really makes B more likely, and nothing important is skipped between two steps.";
const RIVER = { point: "The river flooded the main road.", example: "", frame: "As a result," };

test("the judge gets the words the step showed, word for word; a chain's judge never gets its items' text about several steps", async () => {
  assert.deepStrictEqual([...judge.WHOLE_TEXT_MOVES], ["chain"]);
  for (const step of ["finish", "fix", "write"]) {
    const ask = fakeAsk(right);
    const given = step === "fix" ? { sentence: "As a result, life got worse.", before: RIVER.point } : { ...RIVER, frame: step === "finish" ? RIVER.frame : "" };
    await judge.judgeAnswer(ask, input({ move: "chain", itemText: CHAIN_ITEM_TEXT, step, given, answer: "people stopped going to work on that day." }));
    const { system } = ask.calls[0];
    assert.ok(system.includes('What this step asked the learner, word for word: "' + MOVE_INFO.chain.lines[step] + '"'), step);
    // "nothing important is skipped between two steps" made the small model ask one sentence for the obvious middle.
    assert.ok(!system.includes(CHAIN_ITEM_TEXT), step);
    assert.doesNotMatch(system, /The real check's own words|nothing important is skipped/);
    assert.ok(system.includes(judge.MOVE_BARS.chain));
  }
  // Every other move's writing steps send their own line and the item's words, after the step's words.
  const weigh = fakeAsk(right);
  await judge.judgeAnswer(weigh, input({ move: "weigh", itemText: "The writer says which side matters more, and why.", given: { point: "Trains are slower but cheaper.", example: "", frame: "Overall," }, answer: "cost matters more, because most people can wait" }));
  const { system } = weigh.calls[0];
  assert.ok(system.includes('What this step asked the learner, word for word: "' + MOVE_INFO.weigh.lines.finish + '"'));
  assert.ok(system.includes("as background: The writer says which side matters more, and why."));
  assert.ok(system.indexOf("word for word") < system.indexOf("as background"), "the step's words come first");
});

test("the model picks one reason from the move's own list, and code decides: none is right, any reason is not yet", async () => {
  const jump = fakeAsk({ fault: "does_not_follow", line: "Not yet: a flooded road cannot make the country richer.", question: "What can people not do when the road floods?" });
  const bad = await judge.judgeAnswer(jump, input({ move: "chain", itemText: CHAIN_ITEM_TEXT, given: RIVER, answer: "the country's economy grew faster than ever." }));
  assert.deepStrictEqual([bad.verdict, bad.line, bad.question], ["not_yet", "Not yet: a flooded road cannot make the country richer.", "What can people not do when the road floods?"]);
  const { system, schema } = jump.calls[0];
  assert.deepStrictEqual(schema.properties.fault.enum, ["repeats", "no_result", "does_not_follow", "none"]);
  assert.deepStrictEqual(schema.required, ["fault", "line", "question"]);
  assert.match(system, /Decide which ONE of these is true of the answer:\n- "repeats": it only says the step before again in other words/);
  assert.match(system, /- "none": none of these\. The answer names something new that the step before can lead to: someone does something different, or something changes\. That is all this step asks, so pick "none" also when the link is obvious and no reason or middle step is written/);
  assert.match(system, /- fault: the one that is true: "repeats", "no_result", "does_not_follow", "none"\./);
  const live = await judge.judgeAnswer(fakeAsk({ fault: "none", line: "You show what people did: 'stopped going to work'.", question: "What else changed?" }), input({ move: "chain", itemText: CHAIN_ITEM_TEXT, given: RIVER, answer: "people stopped going to work on that day." }));
  assert.deepStrictEqual([live.verdict, live.question], ["right", ""], "a right answer never shows a question");
  // A reason from another move's list is no answer: the learner can try again, it is never a not-yet.
  await assert.rejects(judge.judgeAnswer(fakeAsk({ fault: "too_general", line: "x", question: "" }), input({ move: "chain", itemText: "x", given: RIVER, answer: "people stopped going to work on that day." })), (e) => e.status === 502);
});

test("every move has its own list of not-yet reasons, what a right answer is and when it is still right", () => {
  for (const move of require("../move-practice").PRACTICE_MOVES) {
    const { faults, none, also } = judge.MOVE_FAULTS[move];
    const names = Object.keys(faults);
    assert.ok(names.length >= 2 && names.length <= 4, move);
    assert.ok(names.every((name) => /^[a-z_]+$/.test(name) && name !== "none"), move);
    assert.ok(Object.values(faults).every((text) => /^[a-z].*\.$/.test(text)), move + ": each reason is one plain sentence");
    assert.match(none, /^(The answer|A reader)/, move);
    assert.ok(also.length > 10 && !/\.$/.test(also), move);
    assert.deepStrictEqual(judge.judgeSchema(move).properties.fault.enum, [...names, "none"], move);
    assert.deepStrictEqual(judge.faultNames(move), [...names, "none"], move);
  }
  assert.ok("no_reason" in judge.MOVE_FAULTS.weigh.faults, "weigh: a side with no reason is not yet, so every weigh line asks for the reason");
  assert.ok("no_reason" in judge.MOVE_FAULTS.other_side.faults);
});

test("Fix yours names the sentence before by what it is: a comment's example, a chain's step, any other move's sentence", async () => {
  const fix = (move) => input({ move, itemText: "x", step: "fix", given: { sentence: "As a result, life got worse.", before: "The river flooded the main road." }, answer: "people could not get to work." });
  const chain = fakeAsk(right);
  await judge.judgeAnswer(chain, fix("chain"));
  assert.match(chain.calls[0].user, /Their step before it: The river flooded the main road\.\nTheir sentence before the rewrite: As a result, life got worse\./);
  assert.doesNotMatch(chain.calls[0].user, /Their example/, "a chain step is not an example");
  const because = fakeAsk(right);
  await judge.judgeAnswer(because, fix("because"));
  assert.match(because.calls[0].user, /Their sentence before it: The river flooded the main road\./);
  const comment = fakeAsk(right);
  await judge.judgeAnswer(comment, fix("so_what"));
  assert.match(comment.calls[0].user, /Their example before it: The river flooded the main road\./, "as before for a comment");
});

test("a Spot it check reads the item's words for ONE sentence too", async () => {
  const ask = fakeAsk({ options: [{ verdict: "right" }, { verdict: "not_yet" }, { verdict: "not_yet" }] });
  await judge.checkSpotItem(ask, spotInput({ move: "chain", itemText: CHAIN_ITEM_TEXT, item: { point: "The gym raised its fees.", example: "", options: [{ text: "So many members quit.", kind: "move" }, { text: "So the gym costs more now.", kind: "repeat" }, { text: "So fitness changes in many ways.", kind: "general" }] } }));
  assert.match(ask.calls[0].system, /Each option here is ONE sentence, so a part of them that needs more than one sentence \(like 'at least two steps'/);
  assert.match(ask.calls[0].user, /^<item>\nFirst step: The gym raised its fees\./, "the chain's given sentence is its first step");
});

// ---- The learner's own level: B2 is judged at the lowest B2 band, C1 as before ----

const { loadLevels } = require("../curriculum");
const B2 = loadLevels().B2.curriculum;
const B2_ITEM_TEXT = "A sentence after the example says what the example shows for the point, in new words.";

test("the judge's band is the learner's own level: the lowest band of B2 for a B2 learner, C1 as before", async () => {
  const c1 = fakeAsk(right);
  await judge.judgeAnswer(c1, input());
  assert.match(c1.calls[0].system, /LOWEST band of C1/);
  assert.match(c1.calls[0].system, /C1 versions, which stay natural C1 English/);

  const b2 = fakeAsk(right);
  await judge.judgeAnswer(b2, input({ curriculum: B2, level: { targetLevel: "B2" }, itemText: B2_ITEM_TEXT, skillId: "b2-example" }));
  const { system } = b2.calls[0];
  assert.match(system, /LOWEST band of B2: a plain, honest sentence that really does the move is right/);
  assert.ok(system.includes(B2_ITEM_TEXT), "the B2 item's own words: they keep the judge at the lowest B2 bar");
  assert.match(system, /Write for a reader at B1\./, "a B2 learner reads at B1 (reader-level.js)");
  assert.match(system, /B2 versions, which stay natural B2 English/);
  assert.doesNotMatch(system, /C1/, "nothing in a B2 learner's prompt names C1");
});

test("the reader level still follows the profile: a B1 target reads at A2 whichever ladder it is on", async () => {
  const ask = fakeAsk(right);
  await judge.judgeAnswer(ask, input({ curriculum: B2, level: { targetLevel: "B1" }, itemText: B2_ITEM_TEXT }));
  assert.match(ask.calls[0].system, /LOWEST band of B2/, "a B1 target gets the B2 ladder");
  assert.match(ask.calls[0].system, /Write for a reader at A2\./);
});

test("a Spot it check is at the lowest band of the learner's own level too", async () => {
  const reply = { options: [{ verdict: "right" }, { verdict: "not_yet" }, { verdict: "not_yet" }] };
  const c1 = fakeAsk(reply);
  await judge.checkSpotItem(c1, spotInput());
  assert.match(c1.calls[0].system, /at the LOWEST band of C1/);
  const b2 = fakeAsk(reply);
  await judge.checkSpotItem(b2, spotInput({ curriculum: B2, level: { targetLevel: "B2" }, itemText: B2_ITEM_TEXT, skillId: "b2-example" }));
  assert.match(b2.calls[0].system, /at the LOWEST band of B2/);
  assert.match(b2.calls[0].system, /B2 versions, which stay natural B2 English/);
  assert.doesNotMatch(b2.calls[0].system, /C1/);
});
