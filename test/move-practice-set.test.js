// Tests for the practice set builder (move-practice-set.js): which tasks are open, my own weak
// sentences, every rule code applies to what the AI writes, the fixed fall-back, and that a built set
// drives the run in move-practice.js. A fake AI function only: no real model is called.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { loadCurriculum } = require("../curriculum");
const { TASK_MODEL } = require("../config");
const mp = require("../move-practice");
const ps = require("../move-practice-set");

const { curriculum } = loadCurriculum();
const CONTENT = mp.loadMovePractice(curriculum);
const ITEM = { skillId: "c1-example-comment", itemId: "comment" };
const NOW = new Date(2026, 9, 23, 12, 0, 0);
const TODAY = new Date(2026, 9, 23, 9, 0, 0).toISOString();
const YESTERDAY = new Date(2026, 9, 22, 9, 0, 0).toISOString();

const OPEN_TEXT =
  "Technology has improved the quality of life for older people. For instance, my grandfather now can call his son in USA using a mobile phone. This suggests that technology has not only improved his life but also gave him reminiscence.";
const HIDDEN = "Calling his son every week gave him a sense of belonging in a new country.";
const CLOSED_TEXT = "Cycling to work is good for health. My cousin cycles every day and is never ill. This suggests that cycling has improved his life.";

const verdicts = (evidence, extra = {}) => [
  { id: "point", verdict: "met", evidence: "Cycling to work is good for health.", reason: "Clear.", fault: "", questions: [] },
  { id: "comment", verdict: "not_yet", evidence, reason: "It says the point again.", fault: "restates_point", questions: ["What changed for your cousin?"], ...extra },
  { id: "accuracy", verdict: "met", evidence: "", reason: "Fine.", fault: "", questions: [] },
];

let counter = 0;
function attempt(over = {}) {
  counter += 1;
  return { id: counter, taskId: "t-" + counter, skillId: ITEM.skillId, topic: "some topic", text: CLOSED_TEXT, passed: false, result: { verdicts: verdicts("has improved his life") }, date: YESTERDAY, revealed: true, practice: false, ...over };
}
// The closed task (yesterday, C1 version seen) and the open task (today, tries left).
const CLOSED = () => attempt({ taskId: "t-closed", topic: "a bike ride", text: CLOSED_TEXT, revealed: true, date: YESTERDAY });
const OPEN = () =>
  attempt({
    taskId: "t-open", topic: "technology helping older people", text: OPEN_TEXT, revealed: false, date: TODAY,
    result: { verdicts: verdicts("gave him reminiscence", { answer: HIDDEN, questions: ["What changed for your grandfather?"] }), c1_version: { text: "He now calls his son often, which gave him a sense of belonging.", changes: [] } },
  });

// ---- A good answer of the model, which every rule accepts ----

const SPOT_A = {
  point: "Parks help people relax.",
  example: "On Sundays I watch families picnic by the lake.",
  options: [
    { text: "This shows that shared spaces bring families together.", kind: "move" },
    { text: "This suggests that parks help people relax.", kind: "repeat" },
    { text: "This shows that parks are important for everyone.", kind: "general" },
  ],
};
const SPOT_B = {
  point: "Cooking at home saves money.",
  example: "Last week my lunches cost almost nothing.",
  options: [
    { text: "This suggests that home cooking is cheap.", kind: "repeat" },
    { text: "This shows that planning meals cuts waste.", kind: "move" },
    { text: "This shows that food is very important.", kind: "general" },
  ],
};
const GOOD = () => ({
  see: [
    { text: "My neighbour feeds our cat when we are away. **This shows small favours build trust.**" },
    { text: "She learned to swim at forty. **This shows it is never too late.**" },
  ],
  pair: { you: "This suggests that cycling has improved his life.", change: "This suggests that cycling has **made him fitter and calmer.**", note: "Say the exact change, not ‘improved’." },
  spot: [SPOT_A, SPOT_B],
  finish: [
    { point: "Early mornings are quiet.", example: "At six I hear only birds." },
    { point: "A short walk clears my head.", example: "After lunch I walked round the block and felt calmer." },
  ],
  write: [
    { point: "A garden makes a street friendlier.", example: "Our neighbours now meet there every Saturday." },
    { point: "Cold showers wake me up.", example: "I step in and feel alert in a minute." },
  ],
});

// The fake small model. Answers the set call with `set`, and a Spot it check with the kinds the set says
// (right for the "move" option, not yet for the others), unless `spotVerdict` says something else.
function fakeAsk({ set = GOOD(), failSet = false, spotVerdict = null, failSpot = false } = {}) {
  const calls = [];
  const kinds = new Map();
  for (const spot of set && Array.isArray(set.spot) ? set.spot : []) for (const o of spot.options || []) kinds.set(o.text, o.kind);
  const ask = async (request, userId) => {
    calls.push({ ...request, userId });
    if (request.purpose === "practice_set") {
      if (failSet) throw new Error("The AI service had a problem.");
      return set;
    }
    if (request.purpose === "practice_judge") {
      if (failSpot) throw new Error("down");
      const options = [...request.user.matchAll(/^Option \d+: (.*)$/gm)].map((m) => m[1]);
      return { options: options.map((text, i) => ({ verdict: spotVerdict ? spotVerdict(i, text) : kinds.get(text) === "move" ? "right" : "not_yet" })) };
    }
    throw new Error("Unexpected purpose " + request.purpose);
  };
  ask.calls = calls;
  return ask;
}

const build = (ask, over = {}) =>
  ps.buildSet(ask, { move: "so_what", curriculum, content: CONTENT, attempts: [CLOSED(), OPEN()], item: ITEM, openTaskId: "t-open", level: "C1", userId: 1, now: NOW, random: () => 0, ...over });

const rows = (name) => db.prepare("SELECT * FROM usage_log WHERE name = ? ORDER BY id").all(name);

// ---- Which tasks are open ----

test("a task is open when its newest try was today and it has tries left; every other task is closed", () => {
  const today = attempt({ taskId: "a", date: TODAY, revealed: false });
  const passed = attempt({ taskId: "b", date: TODAY, passed: true, revealed: false });
  const revealed = attempt({ taskId: "c", date: TODAY, revealed: true });
  const old = attempt({ taskId: "d", date: YESTERDAY, revealed: false });
  const usedUp = ["e", "e", "e", "e", "e"].map((taskId) => attempt({ taskId, date: TODAY, revealed: false }));
  const open = ps.openTaskIds([today, passed, revealed, old, ...usedUp], NOW);
  assert.deepStrictEqual([...open], ["a"]);
  assert.deepStrictEqual([...ps.openTaskIds([old], NOW, ["x", null])].sort(), ["x"], "a task the caller knows is open counts too");
});

// ---- My own weak sentences ----

test("my own weak sentences: the sentence the check quoted, the one before it, one per task, newest first", () => {
  const open = ps.openTaskIds([CLOSED(), OPEN()], NOW);
  const own = ps.ownSentences({ curriculum, attempts: [CLOSED(), OPEN()], move: "so_what", item: ITEM, open });
  assert.strictEqual(own.length, 2);
  assert.strictEqual(own[0].taskId, "t-open", "the newest first");
  assert.strictEqual(own[0].sentence, "This suggests that technology has not only improved his life but also gave him reminiscence.");
  assert.strictEqual(own[0].before, "For instance, my grandfather now can call his son in USA using a mobile phone.");
  assert.strictEqual(own[0].closed, false);
  assert.deepStrictEqual(own[0].questions, ["What changed for your grandfather?"]);
  assert.strictEqual(own[0].fault, "restates_point");
  assert.strictEqual(own[1].sentence, "This suggests that cycling has improved his life.");
  assert.strictEqual(own[1].before, "My cousin cycles every day and is never ill.");
  assert.strictEqual(own[1].closed, true);
});

test("a sentence that is too long, a try with no quote, a placement result and another level's skill are left out", () => {
  const open = new Set();
  const long = "This suggests that the way the whole city has changed over the last ten years has in the end improved his life for good, as everyone we know has seen.";
  const tooLong = attempt({ taskId: "long", text: "A point. " + long, result: { verdicts: verdicts("improved his life for good") } });
  const noQuote = attempt({ taskId: "none", result: { verdicts: verdicts("") } });
  const placement = attempt({ taskId: "place", result: { placement: true, verdicts: verdicts("has improved his life") } });
  const other = attempt({ taskId: "b2", skillId: "b2-example-comment" });
  const own = ps.ownSentences({ curriculum, attempts: [tooLong, noQuote, placement, other], move: "so_what", item: ITEM, open });
  assert.deepStrictEqual(own, []);
});

// The owner's live try (23 Oct): a 33-word example before the comment. It used to be dropped (it was over
// the 24-word limit of the sentence I rewrite), so the page and the judge never saw the chopsticks.
const TRAVEL_TEXT =
  "Travelling is not only teaches us about the world, but also about cultures around us. For example, when i travelled to china last year, I learned that people here use chopsticks to eat, because before i did not know that there is a different form of eating. This suggests that tavelling did not only open my eyes to the world but also taught me about the culture.";
const TRAVEL_COMMENT = "This suggests that tavelling did not only open my eyes to the world but also taught me about the culture.";
const TRAVEL_EXAMPLE = "For example, when i travelled to china last year, I learned that people here use chopsticks to eat, because before i did not know that there is a different form of eating.";

test("a long example before my comment is kept, so Fix yours shows it and the judge sees it", () => {
  const travel = attempt({ taskId: "travel", text: TRAVEL_TEXT, result: { verdicts: verdicts("taught me about the culture") } });
  const own = ps.ownSentences({ curriculum, attempts: [travel], move: "so_what", item: ITEM, open: new Set() });
  assert.strictEqual(own[0].sentence, TRAVEL_COMMENT);
  assert.strictEqual(own[0].before, TRAVEL_EXAMPLE);
  const veryLong = "A. " + Array.from({ length: mp.MAX_OWN_CONTEXT_WORDS + 1 }, () => "word").join(" ") + ". " + TRAVEL_COMMENT;
  assert.strictEqual(ps.sentenceBefore(veryLong, TRAVEL_COMMENT), "", "a sentence before of more than " + mp.MAX_OWN_CONTEXT_WORDS + " words is still left out");
  assert.strictEqual(ps.sentenceBefore(TRAVEL_TEXT, "Travelling is not only teaches us about the world, but also about cultures around us."), "", "the first sentence has none");
});

test("a set saved without my example gets it back from my tries; a set that has it is not changed", () => {
  const travel = attempt({ taskId: "travel", text: TRAVEL_TEXT });
  const saved = { move: "so_what", fix: [{ example: "", sentence: TRAVEL_COMMENT, hints: [] }, { example: "", sentence: "Not in any text at all.", hints: [] }] };
  const filled = ps.fillFixExamples(saved, [travel]);
  assert.strictEqual(filled.fix[0].example, TRAVEL_EXAMPLE);
  assert.strictEqual(filled.fix[1].example, "", "a sentence found in no try stays without one");
  assert.strictEqual(saved.fix[0].example, "", "the saved set itself is not changed");
  const whole = { move: "so_what", fix: [{ example: "Mine.", sentence: TRAVEL_COMMENT, hints: [] }] };
  assert.strictEqual(ps.fillFixExamples(whole, [travel]), whole);
});

test("one sentence per task (its newest try), the same sentence only once, at most 4, the chosen item first", () => {
  const sameText = (taskId, date) => attempt({ taskId, date });
  const tries = [sameText("p", YESTERDAY), sameText("p", TODAY), sameText("q", YESTERDAY), sameText("r", YESTERDAY), sameText("s", YESTERDAY)];
  const own = ps.ownSentences({ curriculum, attempts: tries, move: "so_what", item: ITEM, open: new Set() });
  assert.strictEqual(own.length, 1, "four tasks with the same sentence: it is listed once");
  const texts = ["A. One one one one. Sentence a here is weak.", "B. Two two two two. Sentence b here is weak.", "C. Three three three. Sentence c here is weak.", "D. Four four four four. Sentence d here is weak.", "E. Five five five five. Sentence e here is weak."];
  const many = texts.map((text, i) => attempt({ taskId: "m" + i, text, result: { verdicts: verdicts("here is weak") } }));
  assert.strictEqual(ps.ownSentences({ curriculum, attempts: many, move: "so_what", item: ITEM, open: new Set() }).length, ps.MAX_OWN);
  // Another item of the same move is used too, but after the chosen item's sentences.
  const otherItem = attempt({ taskId: "n", skillId: "c1-noun-phrase", text: "Rules matter. Rules make streets safer for children.", result: { verdicts: [{ id: "says-something", verdict: "not_yet", evidence: "make streets safer for children", reason: "x", fault: "", questions: [] }] } });
  const mixed = ps.ownSentences({ curriculum, attempts: [CLOSED(), otherItem], move: "so_what", item: ITEM, open: new Set() });
  assert.deepStrictEqual(mixed.map((o) => o.skillId), ["c1-example-comment", "c1-noun-phrase"]);
});

// ---- What code keeps of the model's answer ----

const context = (over = {}) => {
  const open = ps.openTaskIds([CLOSED(), OPEN()], NOW);
  const own = ps.ownSentences({ curriculum, attempts: [CLOSED(), OPEN()], move: "so_what", item: ITEM, open });
  return {
    move: "so_what",
    avoid: ps.avoidTopics(curriculum, "so_what", [CLOSED(), OPEN()], open),
    leak: ps.openLeak([CLOSED(), OPEN()], open),
    candidates: own.filter((o) => o.closed),
    openSentences: new Set(["this suggests that technology has not only improved his life but also gave him reminiscence."]),
    ...over,
  };
};
const problems = (kept, part) => kept.dropped.filter((d) => d.part === part).map((d) => d.problem);

test("a good answer is kept whole", () => {
  const kept = ps.tidyTailored(GOOD(), context());
  assert.deepStrictEqual(kept.dropped, []);
  assert.strictEqual(kept.see.length, 2);
  assert.strictEqual(kept.spot.length, 2);
  assert.strictEqual(kept.finish.length, 2);
  assert.strictEqual(kept.write.length, 2);
  assert.deepStrictEqual(kept.pair, { you: "This suggests that cycling has improved his life.", change: "This suggests that cycling has **made him fitter and calmer.**", note: "Say the exact change, not ‘improved’." });
});

test("a See it example needs exactly one marked part and the owner's text limits", () => {
  const reply = GOOD();
  reply.see = [{ text: "My neighbour feeds our cat. This shows small favours build trust." }, { text: "She swims. **It is never too late for anything we try to do in life, however old we are.**" }, { text: "One. Two. **Three.**" }];
  const kept = ps.tidyTailored(reply, context());
  assert.strictEqual(kept.see.length, 0);
  assert.match(problems(kept, "see")[0], /exactly one/);
  assert.match(problems(kept, "see")[1], /marked part has \d+ words/);
  assert.match(problems(kept, "see")[2], /more than 2 sentences/);
});

test("an item on a task topic, or with words of the open task's hidden answer, is dropped", () => {
  const reply = GOOD();
  reply.finish[0] = { point: "Online shopping is easy.", example: "I bought shoes in a minute." };
  reply.write[0] = { point: "Calls help a family.", example: "He phoned and it gave him a sense of belonging." };
  reply.see[0] = { text: "Our street shares a garden. **This gave him a sense of belonging.**" };
  const kept = ps.tidyTailored(reply, context());
  assert.match(problems(kept, "finish")[0], /task topic "online shopping"/);
  assert.match(problems(kept, "write")[0], /gave him a sense/);
  assert.match(problems(kept, "see")[0], /gave him a sense/);
  assert.strictEqual(kept.finish.length, 1);
  assert.strictEqual(kept.write.length, 1);
  assert.strictEqual(kept.see.length, 1);
});

test("a Spot it item needs exactly one option of each kind, short options, and an example when the move needs one", () => {
  const reply = GOOD();
  reply.spot = [
    { ...SPOT_A, options: [SPOT_A.options[0], { ...SPOT_A.options[1], kind: "move" }, SPOT_A.options[2]] },
    { ...SPOT_B, options: [SPOT_B.options[0], { text: "This shows that planning meals cuts a great deal of waste in every house we know.", kind: "move" }, SPOT_B.options[2]] },
    { ...SPOT_A, example: "" },
    { ...SPOT_A, options: SPOT_A.options.slice(0, 2) },
  ];
  const kept = ps.tidyTailored(reply, context());
  assert.strictEqual(kept.spot.length, 0);
  const found = problems(kept, "spot");
  assert.match(found[0], /exactly one option of the kind/);
  assert.match(found[1], /words \(at most 10\)/);
  assert.match(found[2], /no example/);
  assert.match(found[3], /exactly 3 options/);
});

test("a picture or chain item is only a point: an example the model adds is cleared", () => {
  const reply = GOOD();
  const kept = ps.tidyTailored({ ...reply, finish: [{ point: "A good boss makes work easier.", example: "She helped me on Monday." }] }, context({ move: "picture" }));
  assert.strictEqual(kept.finish[0].example, "");
  assert.strictEqual(ps.NEEDS_EXAMPLE.so_what, true);
});

test("the pair must be a sentence of a closed task with a small change that marks its new words", () => {
  const withPair = (pair, over = {}) => ps.tidyTailored({ ...GOOD(), pair }, context(over)).dropped.filter((d) => d.part === "pair").map((d) => d.problem);
  const base = GOOD().pair;
  // A sentence of the open task is never rewritten.
  assert.match(withPair({ ...base, you: "This suggests that technology has not only improved his life but also gave him reminiscence.", change: "This suggests that technology has **ended his loneliness.**" })[0], /not one of the closed tasks/);
  // ... even when the caller put it among the candidates by mistake.
  assert.match(withPair({ ...base, you: "This suggests that cycling has improved his life." }, { openSentences: new Set(["this suggests that cycling has improved his life."]) })[0], /also in the task that is still open/);
  assert.match(withPair({ ...base, change: "This suggests that cycling has made him fitter and calmer." })[0], /exactly one marked part/);
  assert.match(withPair({ ...base, change: "This suggests that cycling has improved his life." .replace("improved his life", "**improved his life**") })[0], /same sentence/);
  assert.match(withPair({ ...base, change: "This suggests that cycling has **made him fitter, calmer, happier, more social and much less ill.**" })[0], /marked part has \d+ words/);
  assert.match(withPair({ ...base, change: "This suggests that cycling has **made him much fitter and calmer than ever.** Also very happy and well." })[0], /adds or replaces 13 words \(at most 8\)/);
  assert.match(withPair({ ...base, change: "**Cycling** has made him fit." })[0], /keeps only 2 of the 8 words/);
  assert.match(withPair({ ...base, change: "This **really** suggests that cycling has made **him fitter**." })[0], /exactly one marked part/);
  assert.match(withPair({ ...base, change: "This suggests that **cycling** has made him fitter." })[0], /outside the marked part|keeps only/);
  // A note that is too long is dropped, the pair stays.
  const kept = ps.tidyTailored({ ...GOOD(), pair: { ...base, note: "Say the exact change you made here, not the general word improved, as that is too vague." } }, context());
  assert.strictEqual(kept.pair.note, "");
  assert.strictEqual(kept.pair.change, base.change);
});

test("a broken answer gives nothing and never throws", () => {
  for (const reply of [null, undefined, "text", 5, [], {}, { see: "x", spot: {}, finish: [null, 5, {}], write: [{}], pair: "no" }]) {
    const kept = ps.tidyTailored(reply, context());
    assert.deepStrictEqual([kept.see, kept.spot, kept.finish, kept.write, kept.pair], [[], [], [], [], null]);
  }
});

// ---- The fixed content ----

test("the fixed parts leave out what clashes with the open task, and never leave a pool empty", () => {
  const fixed = ps.fixedParts(CONTENT, "so_what", { avoid: ["libraries"], leak: ps.openLeak([], new Set()) });
  assert.ok(!fixed.spot.some((s) => s.topic === "libraries") && fixed.spot.length === 3);
  const all = ps.fixedParts(CONTENT, "so_what", { avoid: CONTENT.moves.so_what.spot.map((s) => s.topic), leak: ps.openLeak([], new Set()) });
  assert.strictEqual(all.spot.length, 4, "when every item would clash, the pool keeps them all");
  assert.strictEqual(fixed.hints.length, 2);
});

// ---- The set ----

test("a set from a good answer: tailored items first, filled up with the fixed ones, options shuffled once", async () => {
  const ask = fakeAsk();
  const built = await build(ask);
  assert.strictEqual(built.source, "tailored");
  assert.deepStrictEqual([built.skillId, built.itemId], [ITEM.skillId, ITEM.itemId]);
  const set = built.set;
  assert.strictEqual(set.move, "so_what");
  assert.strictEqual(set.source, "tailored");
  assert.deepStrictEqual(set.see.examples, [GOOD().see[0].text, GOOD().see[1].text]);
  assert.strictEqual(set.see.pair.you, "This suggests that cycling has improved his life.");
  assert.deepStrictEqual([set.spot.length, set.finish.length, set.write.length], [4, 4, 4]);
  assert.strictEqual(set.spot[0].point, SPOT_A.point);
  assert.strictEqual(set.spot[1].point, SPOT_B.point);
  assert.strictEqual(set.finish[0].point, "Early mornings are quiet.");
  assert.strictEqual(set.write[1].point, "Cold showers wake me up.");
  assert.strictEqual(set.finish[2].topic, "TV at dinner", "then the fixed items");
  // random() = 0 turns [a, b, c] into [b, c, a].
  assert.deepStrictEqual(set.spot[0].options.map((o) => o.kind), ["repeat", "general", "move"]);
  for (const spot of set.spot) assert.deepStrictEqual(spot.options.map((o) => o.kind).sort(), ["general", "move", "repeat"]);
  assert.deepStrictEqual(built.tailoredKept, { see: 2, spot: 2, finish: 2, write: 2, pair: true });
  assert.deepStrictEqual(built.dropped, []);
});

test("Fix yours uses 2 of my own weak sentences, with the check's questions behind the hint link", async () => {
  const built = await build(fakeAsk());
  assert.strictEqual(built.set.fix.length, 2);
  assert.strictEqual(built.set.fix[0].sentence, "This suggests that technology has not only improved his life but also gave him reminiscence.");
  assert.strictEqual(built.set.fix[0].example, "For instance, my grandfather now can call his son in USA using a mobile phone.");
  assert.deepStrictEqual(built.set.fix[0].hints, ["What changed for your grandfather?", ...CONTENT.moves.so_what.hints]);
  assert.strictEqual(built.set.fix[1].sentence, "This suggests that cycling has improved his life.");
  assert.deepStrictEqual(built.set.fix[1].hints, ["What changed for your cousin?", ...CONTENT.moves.so_what.hints]);
  assert.deepStrictEqual(built.set.hints, CONTENT.moves.so_what.hints);
});

test("ONE task-model call writes the set; each tailored Spot it item gets one small-model check", async () => {
  const ask = fakeAsk();
  await build(ask);
  const [first, ...checks] = ask.calls;
  assert.strictEqual(first.purpose, "practice_set");
  assert.strictEqual(first.model, TASK_MODEL);
  assert.strictEqual(first.maxTokens, ps.MAX_TOKENS);
  assert.strictEqual(first.userId, 1);
  assert.strictEqual(checks.length, 2);
  for (const check of checks) {
    assert.strictEqual(check.purpose, "practice_judge");
    assert.strictEqual(check.model, undefined, "the check uses the small model");
  }
  assert.strictEqual(ask.calls.filter((c) => c.purpose === "practice_set").length, 1);
});

test("what the model is told: the point, my sentences, only the closed sentences to rewrite, the topics to avoid", async () => {
  const ask = fakeAsk();
  await build(ask);
  const { system, user } = ask.calls[0];
  assert.match(system, /Say what your example proves/);
  assert.match(system, /at most 2 short sentences and 20 words/);
  assert.match(system, /<language>/);
  assert.match(user, /Point the learner is stuck on: Say what it proves, and why/);
  assert.match(user, /The habit that keeps stopping them: This only says your point again/);
  assert.match(user, /Weak sentence: This suggests that technology has not only improved/);
  const candidates = user.split("<rewrite_candidates>")[1].split("</rewrite_candidates>")[0];
  assert.match(candidates, /This suggests that cycling has improved his life\./);
  assert.doesNotMatch(candidates, /reminiscence/, "a sentence of the open task is never offered for a rewrite");
  assert.match(user, /<avoid_topics>technology helping older people; /);
  assert.match(user, /<model_item>/);
  // Golden rule 3: the open task's hidden answer and C1 version never go to the model.
  assert.ok(!user.includes("sense of belonging") && !system.includes("sense of belonging"));
});

test("a Spot it item the small model does not agree on is dropped, and the fixed items fill the pool", async () => {
  // The small model says option 1 of every item is right, whatever the kinds are.
  const built = await build(fakeAsk({ spotVerdict: (i) => (i === 0 ? "right" : "not_yet") }), { random: () => 0.999 });
  // random() just under 1 leaves the options in order, so the model's own order shows what was kept:
  assert.strictEqual(built.set.spot.filter((s) => s.point === SPOT_A.point).length, 1, "item A has the move option first");
  assert.strictEqual(built.set.spot.filter((s) => s.point === SPOT_B.point).length, 0, "item B has it second, so it is dropped");
  assert.strictEqual(built.set.spot.length, 4);
  assert.strictEqual(built.dropped.filter((d) => d.part === "spot").length, 1);
  assert.match(built.dropped[0].problem, /did not agree/);
  assert.strictEqual(rows("practice_item_dropped").length >= 1, true, "a dropped item is a quality row in the problem log");
});

test("a check of the options that cannot run drops the item instead of trusting it", async () => {
  const built = await build(fakeAsk({ failSpot: true }));
  assert.strictEqual(built.set.spot.length, 4);
  assert.ok(built.set.spot.every((s) => !s.point.startsWith("Parks") && !s.point.startsWith("Cooking")), "only the fixed items");
  assert.strictEqual(built.dropped.filter((d) => /could not run/.test(d.problem)).length, 2);
  assert.strictEqual(built.source, "tailored", "the see, finish and write items are still the AI's");
});

test("when the model call fails the set is the fixed content, and the problem log says so", async () => {
  const before = rows("practice_set_fallback").length;
  const ask = fakeAsk({ failSet: true });
  const built = await build(ask);
  assert.strictEqual(built.source, "fixed");
  assert.strictEqual(built.set.source, "fixed");
  assert.strictEqual(built.set.see.pair, null);
  assert.deepStrictEqual(built.set.see.examples, CONTENT.moves.so_what.see.slice(0, 2).map((e) => e.text));
  assert.deepStrictEqual(built.set.finish.map((f) => f.point), CONTENT.moves.so_what.finish.map((f) => f.point));
  assert.strictEqual(built.set.fix.length, 2, "Fix yours still uses my own sentences");
  assert.strictEqual(ask.calls.length, 1, "no Spot it check when nothing was written");
  assert.strictEqual(rows("practice_set_fallback").length, before + 1);
});

test("an answer with nothing usable is the fixed set too", async () => {
  const built = await build(fakeAsk({ set: { see: [], pair: { you: "", change: "", note: "" }, spot: [], finish: [], write: [] } }));
  assert.strictEqual(built.source, "fixed");
  const none = await build(fakeAsk({ set: null }));
  assert.strictEqual(none.source, "fixed");
});

test("with no tries of mine there are no own sentences and no pair: Fix yours is skipped and Ready needs 2 right answers", async () => {
  const built = await build(fakeAsk(), { attempts: [], openTaskId: null });
  assert.strictEqual(built.set.fix.length, 0);
  assert.strictEqual(built.set.see.pair, null);
  assert.strictEqual(built.dropped.filter((d) => d.part === "pair").length, 1, "the model made a pair from nothing: dropped");
  assert.strictEqual(mp.neededRights(built.set), 2);
  const run = mp.replay(built.set, [{ correct: true }, { correct: true }, { correct: true }]);
  assert.deepStrictEqual([run.step, run.ended, run.ready], ["done", true, true]);
});

test("a built set drives the run and the view: nothing in the view says which option is right", async () => {
  const built = await build(fakeAsk());
  const set = built.set;
  let run = mp.replay(set, []);
  assert.strictEqual(run.step, "spot");
  const view = mp.runView({ ...set, source: built.source }, mp.emptyRun());
  assert.strictEqual(view.step, "see");
  assert.strictEqual(view.see.pair.change.includes("fitter"), true);
  run = mp.replay(set, [{ correct: true }, { correct: true }, { correct: true }, { correct: true }]);
  assert.deepStrictEqual([run.ended, run.ready], [true, true]);
  const spotView = mp.runView(set, mp.replay(set, []));
  assert.ok(!JSON.stringify(spotView).includes('"kind"'));
  assert.strictEqual(spotView.item.options.length, 3);
  assert.strictEqual(mp.neededRights(set), 3);
});

test("the pair is only made from a closed task; with only the open task's sentences there is none", async () => {
  const ask = fakeAsk();
  const built = await build(ask, { attempts: [OPEN()] });
  const candidates = ask.calls[0].user.split("<rewrite_candidates>")[1].split("</rewrite_candidates>")[0].trim();
  assert.strictEqual(candidates, "", "no closed sentences to offer");
  assert.strictEqual(built.set.see.pair, null);
  assert.ok(built.dropped.some((d) => d.part === "pair"), "a pair made anyway is dropped");
});

test("an unknown move, an item that does not train it, and a level without practice content are refused", async () => {
  await assert.rejects(build(fakeAsk(), { move: "because" }), (e) => e.status === 400);
  await assert.rejects(build(fakeAsk(), { move: "chain" }), (e) => e.status === 400, "the comment item is not a chain item");
  await assert.rejects(build(fakeAsk(), { item: { skillId: "nope", itemId: "x" } }), (e) => e.status === 400);
  await assert.rejects(build(fakeAsk(), { content: null }), (e) => e.status === 400 && /no practice for this level/.test(e.message));
  await assert.rejects(build(fakeAsk(), { item: undefined }), (e) => e.status === 400);
});

test("the other two moves build too, from their own items", async () => {
  const chainReply = {
    see: [{ text: "The gym raised its fees. **So many members quit.**" }, { text: "Rain fell all week. **So the river rose.**" }],
    pair: { you: "", change: "", note: "" },
    spot: [{ point: "The bakery closed early.", example: "", options: [{ text: "So fewer people stopped there.", kind: "move" }, { text: "So the bakery shut early.", kind: "repeat" }, { text: "So life goes on in many ways.", kind: "general" }] }],
    finish: [{ point: "The lift broke.", example: "" }],
    write: [{ point: "The bus got slower.", example: "" }],
  };
  const built = await ps.buildSet(fakeAsk({ set: chainReply }), { move: "chain", curriculum, content: CONTENT, attempts: [], item: { skillId: "c1-cause-chain", itemId: "logical" }, level: "C1", userId: 1, now: NOW, random: () => 0 });
  assert.strictEqual(built.set.move, "chain");
  assert.strictEqual(built.set.source, "tailored");
  assert.strictEqual(built.set.finish[0].point, "The lift broke.");
  assert.strictEqual(built.set.finish[0].example, "");
  assert.strictEqual(built.set.finish.length, 4);
  const picture = await ps.buildSet(fakeAsk({ failSet: true }), { move: "picture", curriculum, content: CONTENT, attempts: [], item: { skillId: "c1-example-comment", itemId: "specific-example" }, level: "C1", userId: 1, now: NOW });
  assert.strictEqual(picture.set.move, "picture");
  assert.strictEqual(picture.set.spot.length, 4);
});

test("a stock opening of a move ('This shows that') is never copied words; the words after it still are", () => {
  const stockOpen = attempt({
    taskId: "t-stock", text: OPEN_TEXT, revealed: false, date: TODAY,
    result: { verdicts: verdicts("gave him reminiscence", { answer: "This shows that the calls remind him he is still close to his family." }) },
  });
  const leak = ps.openLeak([stockOpen], new Set(["t-stock"]));
  assert.strictEqual(ps.leakOf("This shows that the world is changing fast.", leak), "", "'this shows that the' alone is no copy");
  assert.strictEqual(ps.leakOf("As a result, the best part is the calls.", leak), "");
  assert.strictEqual(ps.leakOf("This shows that the calls remind him daily.", leak), "the calls remind him", "but the words after the opening are");
  assert.strictEqual(ps.leakOf("It shows how the calls remind him of home.", leak), "the calls remind him");
  // Words I wrote myself in the open task are always fine.
  const mine = attempt({ taskId: "t-mine", text: "My grandfather says the calls remind him of home.", revealed: false, date: TODAY, result: stockOpen.result });
  assert.strictEqual(ps.leakOf("The calls remind him daily.", ps.openLeak([mine], new Set(["t-mine"]))), "");
});

test("noAi: when the AI may not be asked, the set is the fixed content, the model is never called and the reason is logged", async () => {
  const before = rows("practice_set_fallback").length;
  const ask = fakeAsk();
  const built = await build(ask, { noAi: "This month's AI budget of $60.00 is used. Your writing stays here." });
  assert.strictEqual(built.source, "fixed");
  assert.strictEqual(ask.calls.length, 0);
  assert.deepStrictEqual(built.set.see.examples, CONTENT.moves.so_what.see.slice(0, 2).map((e) => e.text));
  assert.strictEqual(built.set.fix.length, 2, "my own sentences still make Fix yours");
  const logged = rows("practice_set_fallback");
  assert.strictEqual(logged.length, before + 1);
  assert.match(logged.at(-1).details, /budget of \$60\.00 is used/);
});

// ---- B2: the same set builder on the B2 ladder ----

const { loadLevels } = require("../curriculum");
const B2 = loadLevels().B2.curriculum;
const B2_CONTENT = mp.loadMovePractice(B2);
const B2_ITEM = { skillId: "b2-example", itemId: "shows" };
const B2_CLOSED_TEXT = "Sleep is important for students. A student who goes to bed at midnight often forgets what he studied. This shows that sleep is important for students.";
const B2_OPEN_TEXT = "Kindness is good for a street. Last week a woman helped me carry my bags up the stairs. This shows that kindness is good.";
const b2Verdicts = (evidence, extra = {}) => [
  { id: "point", verdict: "met", evidence: "Kindness is good for a street.", reason: "Clear.", fault: "", questions: [] },
  { id: "shows", verdict: "not_yet", evidence, reason: "It says the point again.", fault: "restates_point", questions: ["What did the woman's help show you?"], ...extra },
  { id: "accuracy", verdict: "met", evidence: "", reason: "Fine.", fault: "", questions: [] },
];
const B2_CLOSED = () => attempt({ taskId: "b2-closed", skillId: "b2-example", topic: "the importance of sleep", text: B2_CLOSED_TEXT, revealed: true, date: YESTERDAY, result: { verdicts: b2Verdicts("sleep is important for students") } });
const B2_OPEN = () =>
  attempt({
    taskId: "b2-open", skillId: "b2-example", topic: "kindness to strangers", text: B2_OPEN_TEXT, revealed: false, date: TODAY,
    result: { verdicts: b2Verdicts("kindness is good", { answer: "This shows that a small favour can make a day easier." }) },
  });
const buildB2 = (ask, over = {}) =>
  ps.buildSet(ask, { move: "so_what", curriculum: B2, content: B2_CONTENT, attempts: [B2_CLOSED(), B2_OPEN()], item: B2_ITEM, openTaskId: "b2-open", level: { targetLevel: "B2" }, userId: 1, now: NOW, random: () => 0, ...over });

test("the set prompt names the learner's own ladder: B1 to B2 and A2 to B1 words for B2, B2 to C1 and B1 words for C1 as before", () => {
  const c1 = ps.setSystem("so_what", "C1");
  assert.match(c1, /The learner writes at B2 and wants C1\./);
  assert.match(c1, /plain words a B1 reader knows, as little text as possible/);
  assert.match(c1, /C1 versions, which stay natural C1 English/);
  assert.strictEqual(ps.setSystem("so_what", "C1", curriculum), c1, "a C1 curriculum gives the same prompt, word for word");
  const b2 = ps.setSystem("so_what", { targetLevel: "B2" }, B2);
  assert.match(b2, /The learner writes at B1 and wants B2\./);
  assert.match(b2, /plain words an A2 or B1 reader knows, as little text as possible/);
  assert.match(b2, /Write for a reader at B1\./);
  assert.match(b2, /B2 versions, which stay natural B2 English/);
  assert.doesNotMatch(b2, /C1/);
  assert.match(b2, /Say what your example proves/);
});

test("a B2 learner's set: B2 prompt, B2 item and tries, B2 task topics kept out, B2 items fill the pools", async () => {
  const ask = fakeAsk();
  const built = await buildB2(ask);
  const { system, user } = ask.calls[0];
  assert.match(system, /wants B2/);
  assert.doesNotMatch(system, /C1/);
  assert.match(user, /Skill: Support a point with an example/);
  assert.match(user, /Point the learner is stuck on: Say what it shows/);
  assert.match(user, /Weak sentence: This shows that kindness is good\./);
  // My own closed task's sentence may be rewritten; the open task's never.
  const candidates = user.split("<rewrite_candidates>")[1].split("</rewrite_candidates>")[0];
  assert.match(candidates, /This shows that sleep is important for students\./);
  assert.doesNotMatch(candidates, /kindness is good/);
  // The topics to avoid are the B2 skills' topics (the open task's first), never a C1 one.
  assert.match(user, /<avoid_topics>kindness to strangers; /);
  assert.match(user, /the value of hobbies/);
  assert.doesNotMatch(user, /fast fashion|online shopping/);
  assert.ok(!user.includes("small favour can make a day easier"), "the hidden answer never goes to the model");
  // The fixed B2 items fill the pools after the tailored ones.
  assert.strictEqual(built.source, "tailored");
  assert.deepStrictEqual([built.skillId, built.itemId], ["b2-example", "shows"]);
  assert.strictEqual(built.set.finish[2].topic, B2_CONTENT.moves.so_what.finish[0].topic);
  assert.strictEqual(built.set.fix.length, 2, "both of my own B2 sentences");
  assert.strictEqual(built.set.fix[1].sentence, "This shows that sleep is important for students.");
  // The Spot it check of a tailored item is at the B2 bar too.
  const check = ask.calls.find((c) => c.purpose === "practice_judge");
  assert.match(check.system, /LOWEST band of B2/);
  assert.doesNotMatch(check.system, /C1/);
});

test("a B2 learner's set from the fixed content when the AI fails: B2 texts only, a practice always works", async () => {
  const built = await buildB2(fakeAsk({ failSet: true }));
  assert.strictEqual(built.source, "fixed");
  assert.deepStrictEqual(built.set.see.examples, B2_CONTENT.moves.so_what.see.slice(0, 2).map((e) => e.text));
  assert.deepStrictEqual(built.set.finish.map((f) => f.point), B2_CONTENT.moves.so_what.finish.map((f) => f.point));
  assert.strictEqual(built.set.spot.length, 4);
  assert.strictEqual(built.set.fix.length, 2);
  assert.deepStrictEqual(built.set.hints, B2_CONTENT.moves.so_what.hints);
  const run = mp.replay(built.set, [{ correct: true }, { correct: true }, { correct: true }, { correct: true }]);
  assert.deepStrictEqual([run.ended, run.ready], [true, true]);
});

test("the other two moves build on the B2 ladder too, from their own B2 items", async () => {
  const chain = await ps.buildSet(fakeAsk({ failSet: true }), { move: "chain", curriculum: B2, content: B2_CONTENT, attempts: [], item: { skillId: "b2-if-result", itemId: "exact-result" }, level: { targetLevel: "B2" }, userId: 1, now: NOW });
  assert.deepStrictEqual([chain.set.move, chain.set.finish.length, chain.set.finish[0].example], ["chain", 4, ""]);
  assert.strictEqual(chain.set.finish[0].point, B2_CONTENT.moves.chain.finish[0].point);
  const picture = await ps.buildSet(fakeAsk({ failSet: true }), { move: "picture", curriculum: B2, content: B2_CONTENT, attempts: [], item: { skillId: "b2-argue-opinion", itemId: "example" }, level: { targetLevel: "B2" }, userId: 1, now: NOW });
  assert.deepStrictEqual([picture.set.move, picture.set.spot.length], ["picture", 4]);
  // An item of the other ladder, or one that does not train the move, is refused.
  await assert.rejects(ps.buildSet(fakeAsk(), { move: "chain", curriculum: B2, content: B2_CONTENT, attempts: [], item: { skillId: "c1-cause-chain", itemId: "logical" }, level: "B2", userId: 1, now: NOW }), (e) => e.status === 400);
  await assert.rejects(ps.buildSet(fakeAsk(), { move: "chain", curriculum: B2, content: B2_CONTENT, attempts: [], item: { skillId: "b2-example", itemId: "shows" }, level: "B2", userId: 1, now: NOW }), (e) => e.status === 400);
});

test("the prompt lists every topic to keep away from, up to 24 (B2 chain has 20), and says their longer words count too", async () => {
  const ask = fakeAsk({ failSet: false });
  await ps.buildSet(ask, { move: "chain", curriculum: B2, content: B2_CONTENT, attempts: [], item: { skillId: "b2-cause-result", itemId: "exact-result" }, level: { targetLevel: "B2" }, userId: 1, now: NOW });
  const { system, user } = ask.calls[0];
  assert.ok(system.includes("do not use their longer words either (five letters or more, like 'school' in 'a longer school day')"));
  const shown = user.split("<avoid_topics>")[1].split("</avoid_topics>")[0].split("; ");
  assert.strictEqual(shown.length, 20, "all 20 B2 chain task topics, none cut off");
  assert.ok(shown.includes("not enough doctors in small towns") && shown.includes("free public transport"));
  assert.strictEqual(ps.MAX_AVOID_SHOWN, 24);
});

test("a tailored B2 item that uses a B2 task topic, or the open B2 answer's words, is dropped like any other", () => {
  const open = ps.openTaskIds([B2_CLOSED(), B2_OPEN()], NOW);
  const own = ps.ownSentences({ curriculum: B2, attempts: [B2_CLOSED(), B2_OPEN()], move: "so_what", item: B2_ITEM, open });
  const ctx = {
    move: "so_what",
    avoid: ps.avoidTopics(B2, "so_what", [B2_CLOSED(), B2_OPEN()], open),
    leak: ps.openLeak([B2_CLOSED(), B2_OPEN()], open),
    candidates: own.filter((o) => o.closed),
    openSentences: new Set(),
  };
  const reply = GOOD();
  reply.finish[0] = { point: "A good sleep helps me think.", example: "I woke up fresh." };
  reply.write[0] = { point: "Small favours help a day.", example: "A small favour can make a day easier for him." };
  const kept = ps.tidyTailored(reply, ctx);
  assert.match(problems(kept, "finish")[0], /task topic "the importance of sleep"/);
  assert.match(problems(kept, "write")[0], /the words "a small favour can" of the answer to the open task/);
});

// ---- The six moves added after the first three (23 Oct) ----

const NEW_MOVES = ["point", "because", "other_side", "limit", "weigh", "what_follows"];
const B2_LADDER = require("../curriculum").loadLevels().B2.curriculum;
const B2_CONTENT_MORE = mp.loadMovePractice(B2_LADDER);
const buildFor = (ask, move, ladder, content, level, over = {}) => {
  const item = mp.itemForMove(ladder, [], move);
  return ps.buildSet(ask, { move, curriculum: ladder, content, attempts: [], item, level, userId: 1, now: NOW, random: () => 0, ...over });
};

test("each new move has a shape in the set prompt, the move's own bar, and the needs-an-example table is right", () => {
  assert.deepStrictEqual(ps.NEEDS_EXAMPLE, { so_what: true, picture: false, chain: false, point: false, because: false, other_side: true, limit: false, weigh: false, what_follows: true });
  const prompts = new Set();
  for (const move of NEW_MOVES) {
    const system = ps.setSystem(move, "C1", curriculum);
    assert.ok(system.includes("The move: " + mp.MOVE_INFO[move].title + "."), move);
    assert.ok(system.includes(require("../move-practice-judge").MOVE_BARS[move]), move + " bar");
    assert.match(system, /kind move/, move);
    assert.match(system, /kind repeat/, move);
    assert.match(system, /kind general/, move);
    assert.doesNotMatch(system, /B2 versions/, move);
    prompts.add(system);
  }
  assert.strictEqual(prompts.size, 6, "every move has its own prompt");
  assert.match(ps.setSystem("point", "C1", curriculum), /Each item is only a topic: a short phrase of 1 to 4 words, not a sentence/);
  assert.match(ps.setSystem("other_side", "C1", curriculum), /the answers all start with 'But'|answers that all start with 'But'/);
  assert.match(ps.setSystem("weigh", "C1", curriculum), /sentences that all start with 'Overall,'/);
  assert.match(ps.setSystem("because", "C1", curriculum), /reasons that all start with 'The reason is that'/);
  assert.match(ps.setSystem("what_follows", "C1", curriculum), /endings that all start with 'This means that'/);
  assert.match(ps.setSystem("limit", "C1", curriculum), /one is vague, like 'only true sometimes'/);
});

test("a B2 learner's prompt for a new move says B1 to B2, A2 to B1 words, and never names C1", () => {
  for (const move of NEW_MOVES.filter((m) => m !== "limit")) {
    const system = ps.setSystem(move, { targetLevel: "B2" }, B2_LADDER);
    assert.match(system, /The learner writes at B1 and wants B2\./, move);
    assert.match(system, /A2 or B1 reader/, move);
    assert.doesNotMatch(system, /C1/, move);
  }
});

test("tidyTailored keeps what fits a new move's shape: a topic alone for `point`, a view and what they say for `other_side`", () => {
  const point = ps.tidyTailored(
    {
      see: [{ text: "Topic: night buses. **Point: night buses should be free.**" }],
      pair: { you: "", change: "", note: "" },
      spot: [{ point: "Zoos", example: "an example the model should not add", options: [{ text: "Zoos do more harm than good.", kind: "move" }, { text: "Zoos are in the news again.", kind: "repeat" }, { text: "Something should be done about zoos.", kind: "general" }] }],
      finish: [{ point: "Remote meetings", example: "Left over." }],
      write: [{ point: "Cash", example: "" }],
    },
    context({ move: "point", avoid: [] })
  );
  assert.deepStrictEqual(point.dropped, []);
  assert.strictEqual(point.spot[0].example, "", "a topic move gives no example");
  assert.strictEqual(point.finish[0].example, "");
  const other = ps.tidyTailored(
    {
      see: [],
      pair: { you: "", change: "", note: "" },
      spot: [
        { point: "Museums should be free.", example: "Some say free entry means crowded rooms.", options: [{ text: "But free entry brings in people who would never visit.", kind: "move" }, { text: "But museums should still be free for all.", kind: "repeat" }, { text: "But that is a silly worry.", kind: "general" }] },
        { point: "Museums should be free.", example: "", options: [{ text: "But free entry brings in people who would never visit.", kind: "move" }, { text: "But museums should still be free for all.", kind: "repeat" }, { text: "But that is a silly worry.", kind: "general" }] },
      ],
      finish: [{ point: "Zoos should close.", example: "" }],
      write: [{ point: "Cats should stay indoors.", example: "Some say cats need to run outside." }],
    },
    context({ move: "other_side", avoid: [] })
  );
  assert.strictEqual(other.spot.length, 1);
  assert.strictEqual(other.write.length, 1);
  assert.deepStrictEqual(problems(other, "spot"), ["it has no example"], "what the other side says is part of the item");
  assert.deepStrictEqual(problems(other, "finish"), ["it has no example"]);
});

test("a new move's item is dropped when it uses a task topic of the skills that train that move", () => {
  const context1 = context({ move: "weigh", avoid: ps.avoidTopics(curriculum, "weigh", [], new Set()) });
  const reply = {
    see: [],
    pair: { you: "", change: "", note: "" },
    spot: [],
    finish: [{ point: "Exams are fair but stressful.", example: "" }, { point: "Nuclear power is clean but risky.", example: "" }],
    write: [],
  };
  const kept = ps.tidyTailored(reply, context1);
  assert.strictEqual(kept.finish.length, 1);
  assert.match(problems(kept, "finish")[0], /task topic/);
});

test("each new move builds a fixed set that works without the AI, on its own ladder", async () => {
  for (const move of NEW_MOVES) {
    const built = await buildFor(fakeAsk({ failSet: true }), move, curriculum, CONTENT, "C1");
    assert.strictEqual(built.set.move, move);
    assert.strictEqual(built.source, "fixed");
    assert.deepStrictEqual([built.set.see.examples.length, built.set.spot.length, built.set.finish.length, built.set.write.length], [2, 4, 4, 4], "C1 " + move);
    assert.strictEqual(built.set.fix.length, 0, "no tries of mine, so no Fix yours");
    for (const spot of built.set.spot) assert.deepStrictEqual(spot.options.map((o) => o.kind).sort(), ["general", "move", "repeat"]);
    const lastSkill = mp.DEFAULT_ITEMS.C1[move];
    assert.deepStrictEqual([built.skillId, built.itemId], [lastSkill.skillId, lastSkill.itemId]);
  }
  for (const move of NEW_MOVES.filter((m) => m !== "limit")) {
    const built = await buildFor(fakeAsk({ failSet: true }), move, B2_LADDER, B2_CONTENT_MORE, { targetLevel: "B2" });
    assert.strictEqual(built.set.move, move);
    assert.deepStrictEqual([built.set.see.examples.length, built.set.spot.length, built.set.finish.length, built.set.write.length], [2, 4, 4, 4], "B2 " + move);
    assert.ok(built.skillId.startsWith("b2-"), move);
  }
  // The topic-only move gives no example, the other-side move always gives one.
  const point = await buildFor(fakeAsk({ failSet: true }), "point", curriculum, CONTENT, "C1");
  assert.ok(point.set.finish.every((f) => f.example === ""));
  const other = await buildFor(fakeAsk({ failSet: true }), "other_side", curriculum, CONTENT, "C1");
  assert.ok(other.set.finish.every((f) => f.example !== "") && other.set.write.every((f) => f.example !== ""));
});

test("B2 has no limit practice: a build for it is refused, and the item for it is none", async () => {
  await assert.rejects(ps.buildSet(fakeAsk(), { move: "limit", curriculum: B2_LADDER, content: B2_CONTENT_MORE, attempts: [], item: { skillId: "b2-pros-cons", itemId: "judgement" }, level: { targetLevel: "B2" }, userId: 1, now: NOW }), (e) => e.status === 400);
  assert.strictEqual(mp.itemForMove(B2_LADDER, [], "limit"), null);
});

test("a tailored set of a new move: the AI's items come first, the fixed ones fill up, and the pair comes from a closed task", async () => {
  const limitTry = (taskId, text, evidence, revealed, date) => ({
    id: taskId === "lc" ? 41 : 42, taskId, skillId: "c1-problem-solution", topic: "t " + taskId, text, passed: false, revealed, practice: false, date,
    result: { verdicts: [{ id: "evaluation", verdict: "not_yet", evidence, reason: "x", fault: "no_limit", questions: ["When would it not work?"] }] },
  });
  const closed = limitTry("lc", "Our town has too many cars. A bus pass would fix it. It would work very well for everyone.", "It would work very well for everyone.", true, YESTERDAY);
  const reply = {
    see: [{ text: "Free ferries cut road use. **This is only true when boats run at night.**" }],
    pair: { you: "It would work very well for everyone.", change: "It would work very well for everyone **only when passes cost little.**", note: "Name the exact condition." },
    spot: [{ point: "Free ferries would cut road use.", example: "", options: [{ text: "This is only true when boats run at night.", kind: "move" }, { text: "This is true because fewer people drive.", kind: "repeat" }, { text: "This is only true sometimes.", kind: "general" }] }],
    finish: [{ point: "Free swimming would help health.", example: "" }],
    write: [{ point: "Cheap kites would help parks.", example: "" }],
  };
  const ask = fakeAsk({ set: reply });
  const built = await ps.buildSet(ask, { move: "limit", curriculum, content: CONTENT, attempts: [closed], item: { skillId: "c1-problem-solution", itemId: "evaluation" }, level: "C1", userId: 1, now: NOW, random: () => 0 });
  assert.strictEqual(built.source, "tailored");
  assert.strictEqual(built.set.spot[0].point, "Free ferries would cut road use.");
  assert.strictEqual(built.set.spot.length, 4);
  assert.strictEqual(built.set.fix.length, 1, "my own weak limit sentence is Fix yours");
  assert.strictEqual(built.set.fix[0].sentence, "It would work very well for everyone.");
  assert.strictEqual(built.set.fix[0].hints[0], "When would it not work?", "the check's own question first");
  assert.ok(built.set.see.pair, "a pair from a closed task");
  const prompt = ask.calls.find((c) => c.purpose === "practice_set");
  assert.match(prompt.user, /Point the learner is stuck on: Say how well it would work/);
  assert.match(prompt.user, /The habit that keeps stopping them: This does not say when your idea stops being true\./);
  assert.match(prompt.system, /The move: Say when it is not true\./);
});
