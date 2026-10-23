// Tests for "Fix it together" (coach.js) with a FAKE small model: the order of the points, the
// verdict line, the yes / unclear / no answers, the "I don't know" ladder, the frame table, the
// checks on what the model writes, and "Check this sentence".
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { loadCurriculum } = require("../curriculum");
const {
  coachView, coachPoints, canCoach, runCoach, editedSentence, seeTheMove, isHabit, usedFrame, frameTemplate, frameAnchor, sameFullCheck, cutReply, FRAME_KINDS_BY_MOVE, ITEM_PARTS, endingFor, leadLine,
  FRAMES, DIRECTIONS, RUNG_NAMES, MAX_COACH_CALLS, LAST_RUNG, isStuck, COACH_RULES,
  answerProblem, MIN_KEPT_SHARE, MAX_NEW_WORDS, MAX_NEW_SENTENCE_WORDS,
  practicePoint, changePractice, rememberPractice, finishPractice,
} = require("../coach");
const { OFFER_LINE, AFTER_LINE } = require("../move-practice");
const { listUsage } = require("../usage-log");
const { questionProblem } = require("../think-questions");
const { findSmallThings } = require("../small-things");
const { GuidedFixError } = require("../guided-fix");

const { curriculum } = loadCurriculum();
const SKILL = curriculum.skills.find((s) => s.id === "c1-example-comment");
const CHAIN = curriculum.skills.find((s) => s.id === "c1-cause-chain");

const WRITING =
  "Technology has improved the quality of life for older people. For instance, my grandfather now can call his son in USA using a mobile phone, whereas before he used to go years without ever contacting his son. This suggests that technology has not only improved his life but also gave him reminiscence.";
const FIXED_IDEA = WRITING.replace("gave him reminiscence", "given him a sense of closeness to his son");

// The fast check's answer for the grandfather text: the comment and accuracy are not yet.
function grandfatherResult() {
  return {
    verdicts: [
      { id: "point", verdict: "met", evidence: "Technology has improved the quality of life for older people.", reason: "A clear point.", fault: "", questions: [] },
      { id: "specific-example", verdict: "met", evidence: "call his son in USA", reason: "A reader can picture it.", fault: "", questions: [] },
      {
        id: "comment", verdict: "not_yet", evidence: "gave him reminiscence", reason: "'reminiscence' means thinking about old times, not what the phone did for him.", fault: "restates_point",
        questions: ["In plain words, what changed for your grandfather?", "How does he feel after a call?"],
      },
      { id: "accuracy", verdict: "not_yet", evidence: "in USA", reason: "'in USA': this country name takes 'the'.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    summary: "Not yet.",
  };
}

// What the parts call says about the grandfather comment by default: neither part is there yet.
const DEFAULT_PARTS = { parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What changed for him after the calls?", frame: "feeling", replace: "gave him reminiscence", lead: "gave him" };

// A fake small model: answers by purpose, from a queue for each purpose (the last answer repeats).
function fakeModel(answers) {
  const calls = [];
  const askModel = async (request) => {
    calls.push(request);
    const language = request.purpose === "coach_check" && request.schema.properties.outcome.enum.includes("fixed");
    const list = answers[language ? "coach_language" : request.purpose] || (request.purpose === "coach_parts" ? [DEFAULT_PARTS] : null);
    if (!list) throw new Error("No fake answer for " + request.purpose);
    return list.length > 1 ? list.shift() : list[0];
  };
  return { askModel, calls };
}

// The full check's answer with some verdicts changed: changes = { itemId: "met" | "not_yet" | { verdict, evidence, reason, questions } }.
function checked(changes, base = grandfatherResult()) {
  const { coach, ...result } = JSON.parse(JSON.stringify(base));
  for (const v of result.verdicts) {
    const change = changes[v.id];
    if (change === undefined) continue;
    Object.assign(v, typeof change === "string" ? { verdict: change } : change);
    if (v.verdict === "met") Object.assign(v, { reason: v.reason || "ok", fault: "", questions: [] });
  }
  return result;
}
const allMet = (result) => checked(Object.fromEntries(result.verdicts.map((v) => [v.id, { verdict: "met", reason: "It does what the item needs." }])), result);

// One coach step at a time: the saved dialogue goes into the result, like the route does.
// checks = the fake full check's answers, in order (the last one repeats); none = every verdict met.
// fullChecks = the texts the full check was asked about.
function session(result = grandfatherResult(), skill = SKILL, writing = WRITING, checks = []) {
  const fullChecks = [];
  const fullCheck = async (text) => {
    fullChecks.push(text);
    const answer = JSON.parse(JSON.stringify(checks.length > 1 ? checks.shift() : checks[0] || allMet(result)));
    answer.small_things = findSmallThings(text); // like checkTask(): code finds the capital and the full stop
    return { result: answer, passed: answer.verdicts.every((v) => v.verdict === "met") && !answer.small_things.some((t) => t.blocking) };
  };
  const ctx = { skill, curriculum, result, writing, topic: "technology helping older people", level: { targetLevel: "C1" }, userId: 1, taskId: "t-1", c1Text: "", notes: [], fullCheck };
  return {
    ctx,
    fullChecks,
    async step(askModel, body) {
      const { store, reply } = await runCoach(askModel, ctx, body);
      ctx.result.coach = store;
      return reply;
    },
    view(focus = null) {
      return coachView({ skill, curriculum, result: ctx.result, focus });
    },
    state(key = "c-comment") {
      return this.view().points.find((p) => p.key === key).state;
    },
  };
}

test("the points come one at a time: idea items first, then ONE point for all the small slips (accuracy, other issues, a missing full stop)", () => {
  const result = grandfatherResult();
  result.other_issues = [{ pattern: "collocation_error", title: "Word partner", quote: "call his son", explanation: "A plain reason." }];
  result.small_things = [{ id: "final_punctuation", blocking: true, title: "End with a full stop", howToFix: "Add a full stop at the end." }, { id: "double_space", blocking: false, title: "x", howToFix: "y" }];
  const points = coachPoints(SKILL, curriculum, result);
  assert.deepStrictEqual(points.map((p) => p.key + ":" + p.kind), ["c-comment:idea", "slips:slips"]);
  assert.deepStrictEqual(points[1].slips, [
    { quote: "in USA", line: "'in USA': this country name takes 'the'." },
    { quote: "call his son", line: "A plain reason." },
    { quote: "", line: "Add a full stop at the end." },
  ]);
  // The view opens the slips point with one line and the list; the page marks each slip.
  const view = coachView({ skill: SKILL, curriculum, result });
  assert.deepStrictEqual(view.points[1].turns, [{ who: "coach", text: "Three small slips. Fix them all in your text, then check once.", list: points[1].slips }]);
  assert.strictEqual(view.lead, "Your point and your example are good. One idea to add, then three small slips. You write every word; I only ask.");
});

test("a language checklist item comes after the idea items (cause chain)", () => {
  const result = {
    verdicts: [
      { id: "chain", verdict: "met", evidence: "x", reason: "ok" },
      { id: "varied", verdict: "not_yet", evidence: "so", reason: "Only 'so'." },
      { id: "logical", verdict: "not_yet", evidence: "buyers buy", reason: "A jump.", questions: ["What do buyers learn first?"] },
      { id: "accuracy", verdict: "met", evidence: "x", reason: "ok" },
    ],
    on_topic: { verdict: "met", reason: "ok" },
  };
  assert.deepStrictEqual(coachPoints(CHAIN, curriculum, result).map((p) => p.key), ["c-logical", "c-varied"]);
});

test("a text that is off topic gets ONE coach card (no points, the full check open); nothing to fix gets no dialogue", async () => {
  const off = grandfatherResult();
  off.on_topic = { verdict: "not_yet", reason: "Your text is about your grandfather's phone calls, not small shops." };
  assert.strictEqual(canCoach(off), false);
  const view = coachView({ skill: SKILL, curriculum, result: off });
  assert.deepStrictEqual(view.offTopic, { reason: "Your text is about your grandfather's phone calls, not small shops." });
  assert.deepStrictEqual(view.points, []);
  assert.strictEqual(view.current, -1);
  // No coach steps on an off-topic try: change the topic or the text, then check again.
  const s = session(off);
  await assert.rejects(s.step(fakeModel({}).askModel, { key: "c-comment", action: "dont_know" }), /not about the task's topic/);
  const all = grandfatherResult();
  all.verdicts.forEach((v) => (v.verdict = "met"));
  assert.strictEqual(coachView({ skill: SKILL, curriculum, result: all }), null);
});


test("the main habit line: the same habit as the fault, or the general idea habit on an idea point", () => {
  const point = coachPoints(SKILL, curriculum, grandfatherResult())[0];
  assert.strictEqual(isHabit(point, null), false);
  assert.strictEqual(isHabit(point, { habit: { kind: "idea", name: "Say the exact change, not a general result" } }), true);
  assert.strictEqual(isHabit(point, { habit: { kind: "fault", fault: "restates_point", name: "Say what the example proves, not the point again" } }), true);
  assert.strictEqual(isHabit(point, { habit: { kind: "fault", fault: "vague_example", name: "Give an example a reader can picture" } }), false);
  const language = coachPoints(SKILL, curriculum, grandfatherResult())[1];
  assert.strictEqual(isHabit(language, { habit: { kind: "idea", name: "x" } }), false);
});



// ---- The first real try (21 Oct): the grandfather comment got "because ___" and then a 5-sentence reply ----

const LAST = "This suggests that technology has not only improved his life but also gave him reminiscence.";

// The grandfather result with a separate verb-form point on "gave him" (so the frame may fix 'gave').
function withVerbPoint() {
  const result = grandfatherResult();
  result.other_issues = [{ pattern: "tense_error", title: "Verb form", quote: "gave him", explanation: "After 'has', use 'given'." }];
  return result;
}





// ---- The second real try (21 Oct): "a sense of belonging" was there, and the judge asked for it again ----

const BELONGING = WRITING.replace("gave him reminiscence", "given him a sense of belonging");
// The check had quoted the words that did not change, so a judge tied to the quote saw nothing fixed.
function belongingResult() {
  const result = grandfatherResult();
  result.verdicts[2].evidence = "technology has not only improved his life";
  return result;
}




test("a language point that is not the last: an unchanged sentence is caught by code; a changed one goes to the language judge", async () => {
  const result = {
    verdicts: [
      { id: "chain", verdict: "met", evidence: "leading to less respiratory ilnesses", reason: "ok", fault: "", questions: [] },
      { id: "varied", verdict: "not_yet", evidence: "leading to", reason: "Only 'leading to' links your steps.", fault: "", questions: [] },
      { id: "logical", verdict: "not_yet", evidence: "enhances the urban environment", reason: "'enhances the urban environment' does not say what trees change.", fault: "jump", questions: ["What do the trees do to the air?"] },
      { id: "accuracy", verdict: "not_yet", evidence: "As result", reason: "'As result' needs 'a'.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "ok" }, other_issues: [], small_things: [], summary: "Not yet.",
  };
  const s = session(result, CHAIN, TREES, [checked({ logical: "met" }, result)]);
  const { askModel, calls } = fakeModel({ coach_language: [{ outcome: "still_there", feedback: "'leading to' is still the only link." }, { outcome: "fixed", feedback: "'which leads to' is a new link." }] });
  const explained = TREES.replace("environment.", "environment, because trees take in dust and fumes.");
  // The idea point is judged by the full check (logical met; varied and the slips still not yet).
  await s.step(askModel, { key: "c-logical", action: "check_sentence", text: explained });
  assert.deepStrictEqual(s.fullChecks, [explained]);
  const same = await s.step(askModel, { key: "c-varied", action: "check_sentence", text: explained });
  assert.strictEqual(same.outcome, "same");
  assert.strictEqual(calls.length, 0);
  // The sentence changed elsewhere and 'leading to' is still there: the judge decides, not code.
  const still = await s.step(askModel, { key: "c-varied", action: "check_sentence", text: explained.replace("a better air quality", "better air quality") });
  assert.strictEqual(still.outcome, "error");
  assert.strictEqual(still.feedback, "'leading to' is still the only link.");
  assert.ok(calls[0].user.includes("Is this problem still in the new sentence?"));
  const done = await s.step(askModel, { key: "c-varied", action: "check_sentence", text: explained.replace("leading to", "which leads to") });
  assert.strictEqual(done.outcome, "correct");
  assert.strictEqual(s.view().points[s.view().current].key, "slips");
  assert.strictEqual(s.fullChecks.length, 1, "no full check while a point is still open");
});

// ---- The third real try (21 Oct): a stale verb-form point blocked the dialogue ----

const LONELY = WRITING.replace(
  "This suggests that technology has not only improved his life but also gave him reminiscence.",
  "This suggests that technology helped him out of his loneliness but also gave him a sense of belonging.",
);
function withStaleVerbPoint() {
  const result = grandfatherResult();
  result.other_issues = [{ pattern: "tense_error", title: "Verb form after 'has'", quote: "also gave", explanation: "'has not only improved' is present perfect, but 'gave' is past simple." }];
  return result;
}

test("real case 6: the small slips (accuracy and a stale verb-form issue) are one point, fixed together and checked once by the full check", async () => {
  const result = withStaleVerbPoint();
  const s = session(result, SKILL, WRITING, [checked({ comment: "met" }, result), checked({ comment: "met", accuracy: "met" }, result)]);
  const { askModel, calls } = fakeModel({});
  const reply = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: LONELY });
  assert.strictEqual(reply.outcome, "correct");
  const view = s.view();
  assert.strictEqual(view.points.length, 2);
  assert.strictEqual(view.points[view.current].key, "slips");
  assert.deepStrictEqual(view.points[1].slips.map((x) => x.quote), ["in USA", "also gave"]);
  // One check for all the slips: the full check (accuracy met now; an other issue alone never stops a pass).
  const same = await s.step(askModel, { key: "slips", action: "check_sentence", text: LONELY });
  assert.strictEqual(same.outcome, "same");
  const last = await s.step(askModel, { key: "slips", action: "check_sentence", text: LONELY.replace("in USA", "in the USA") });
  assert.strictEqual(last.outcome, "correct");
  assert.strictEqual(calls.length, 0, "no small judge for the slips");
  assert.deepStrictEqual(s.fullChecks, [LONELY, LONELY.replace("in USA", "in the USA")]);
  // 'also gave' is still in my text: the check allows it, and the coach says so (never "no small slips left").
  assert.strictEqual(chat(s, "slips").at(-1), "coach: That works: no slip stops a pass now. One small slip is still in your text, which is allowed. Fix it too if you can.");
  const done = s.view().points.find((p) => p.key === "slips").turns.at(-1);
  assert.deepStrictEqual(done.list.map((x) => x.quote), ["also gave"]);
  assert.deepStrictEqual(s.view().optional, [], "the chat already lists it: not twice");
  assert.strictEqual(s.view().current, -1);
  assert.strictEqual(s.view().passed, true);
});

test("real case 6b: slips the full check still finds stay, as its new list, in one bubble", async () => {
  const result = withStaleVerbPoint();
  result.verdicts[2].verdict = "met";
  const s = session(result, SKILL, WRITING, [checked({ accuracy: { verdict: "not_yet", evidence: "also gave", reason: "'gave' does not match 'has not only improved'." } }, { ...result, other_issues: [] })]);
  const { askModel } = fakeModel({});
  const reply = await s.step(askModel, { key: "slips", action: "check_sentence", text: WRITING.replace("in USA", "in the USA") });
  assert.strictEqual(reply.outcome, "error");
  const point = s.view().points[0];
  assert.deepStrictEqual(point.slips, [{ quote: "also gave", line: "'gave' does not match 'has not only improved'." }]);
  assert.strictEqual(point.turns.at(-1).text, "Not yet: one small slip. Fix it in your text, then check.");
  assert.deepStrictEqual(point.turns.at(-1).list, point.slips);
  assert.strictEqual(s.view().current, 0);
});

// ---- The live log (21 Oct, 14:28): "I don't know" failed 3 times on 13-15-word questions ----

const LONG_QUESTION = "How does regular contact with his son specifically change your grandfather's daily life or feelings?";



// ---- The coach card (fixed template, 21 Oct): see it done, then the frame; questions only on request ----

const BELONGING_TEXT = WRITING.replace("gave him reminiscence", "given him a sense of belonging");
function belongingNotYet() {
  const result = grandfatherResult();
  result.verdicts[2].evidence = "technology has not only improved his life";
  return result;
}
const BELONGING_PARTS = { parts: [{ ok: true, has: "a sense of belonging" }, { ok: false, has: "" }], question: "Why does a call give him that feeling?", frame: "reason", replace: "", lead: "" };





test("real case 1 (frames): the missing part decides the frame kind; a comment's 'what changed' never gets 'because'", async () => {
  assert.deepStrictEqual(FRAME_KINDS_BY_MOVE.so_what, ["feeling", "result", "change"]);
  assert.deepStrictEqual(ITEM_PARTS["c1-example-comment"].comment.map((p) => p.kinds), [["feeling", "result", "change"]], "the comment needs one part: what the example shows; the why is not needed (23 Oct)");
  assert.ok(FRAMES.reason.every((f) => f.startsWith(", because")), "because is only ever added after my words");
  const s = session();
  const { askModel } = fakeModel({ coach_parts: [{ ...DEFAULT_PARTS, frame: "reason" }] });
  await s.step(askModel, { key: "c-comment", action: "start" });
  assert.strictEqual(s.state().frameKind, "feeling");
  const t = session();
  const fake2 = fakeModel({ coach_parts: [{ ...DEFAULT_PARTS, frame: "poem" }] });
  await t.step(fake2.askModel, { key: "c-comment", action: "start" });
  assert.strictEqual(t.state().frameKind, "feeling", "an unknown kind: the first kind of the missing part");
});

test("a ✓ row keeps only my own words from the sentence; when the model sees every part, the last one is still missing", async () => {
  // The example item has two parts (the comment has one: what the example shows).
  const s = session(treesExampleResult(), SKILL, TREES);
  const { askModel } = fakeModel({ coach_parts: [{ ...TREES_PARTS, parts: [{ ok: true, has: "made him so very happy every day" }, { ok: true, has: "because he loves it" }] }] });
  await s.step(askModel, { key: "c-specific-example", action: "start" });
  assert.deepStrictEqual(s.state("c-specific-example").parts, [
    { name: "Who exactly it happens to", called: "who exactly it happens to", ok: true, has: "" },
    { name: "What exactly happens to them", called: "what exactly happens to them", ok: false, has: "" },
  ]);
  // The comment has one part: when the model sees it in the sentence, the check still said not yet, so it is missing.
  const c = session();
  await c.step(fakeModel({ coach_parts: [{ ...DEFAULT_PARTS, parts: [{ ok: true, has: "gave him reminiscence" }] }] }).askModel, { key: "c-comment", action: "start" });
  assert.deepStrictEqual(c.state().parts, [{ name: "What changed", called: "what changed", ok: false, has: "" }]);
});

test("real case 7: a question of 14 words twice: one retry asking for under 10 words, then the check's question, then the code one", async () => {
  const db = require("../db");
  db.exec("DELETE FROM usage_log");
  const long = "How does regular contact with his son specifically change your grandfather's daily life or feelings?";
  const s = session();
  const { askModel, calls } = fakeModel({ coach_parts: [{ ...DEFAULT_PARTS, question: long }] });
  await s.step(askModel, { key: "c-comment", action: "start" });
  assert.strictEqual(calls.length, 2, "one retry");
  assert.ok(calls[1].user.includes("Write it again in UNDER 10 words."));
  // The check's own question comes first anyway (it is made from the check's hidden answer).
  assert.strictEqual(s.state().firstQuestion, "In plain words, what changed for your grandfather?");
  // No question from the check: the code one, and the fallback is logged.
  const result = grandfatherResult();
  result.verdicts[2].questions = [];
  const t = session(result);
  await t.step(fakeModel({ coach_parts: [{ ...DEFAULT_PARTS, question: long }] }).askModel, { key: "c-comment", action: "start" });
  assert.strictEqual(t.state().firstQuestion, "What changes for the person in your example: what they do, have or feel?");
  assert.ok(db.prepare("SELECT * FROM usage_log WHERE kind = 'quality' AND name = 'coach_fallback'").get());
});

test("the parts call failing still opens the point: every part missing, the first part's frame, a code question", async () => {
  const s = session();
  const failing = async () => {
    throw new GuidedFixError("Could not reach the AI service.", 502);
  };
  await s.step(failing, { key: "c-comment", action: "start" });
  assert.deepStrictEqual(s.state().parts.map((p) => p.ok), [false]);
  assert.strictEqual(s.state().frameKind, "feeling");
  assert.strictEqual(s.state().firstQuestion, "In plain words, what changed for your grandfather?");
});




test("empty or long answers, no question yet, a wrong point and an unknown action are refused", async () => {
  const s = session();
  const { askModel } = fakeModel({});
  await s.step(askModel, { key: "c-comment", action: "start" });
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "answer", answer: "close" }), /no question/);
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "answer", answer: "  " }), /a few words first/);
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "answer", answer: "x".repeat(201) }), /A few words are enough/);
  await assert.rejects(s.step(askModel, { key: "c-accuracy", action: "check_sentence", text: WRITING }), /Finish point 1 first/);
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "fly" }), /Unknown action/);
});

test("I don't understand and the direction question never end in an error", async () => {
  const s = session();
  const failing = async () => {
    throw new GuidedFixError("Could not reach the AI service.", 502);
  };
  const reply = await s.step(failing, { key: "c-comment", action: "explain" });
  assert.match(reply.answer, /^Here it is another way\. Look at ‘gave him reminiscence’ in your text\./);
  const t = session();
  const { askModel } = fakeModel({ coach_ask_yourself: [{ hint: "What were the years without calls like?" }] });
  for (let i = 0; i < 3; i++) await t.step(askModel, { key: "c-comment", action: "dont_know" });
  await t.step(failing, { key: "c-comment", action: "direction", direction: "what it proves" });
  assert.strictEqual(t.state().question, "What does this moment prove about your point?");
});



test("a frame used right becomes a word bank template; one that was already there does not count", async () => {
  assert.strictEqual(frameTemplate("a sense of ___"), "a sense of ...");
  assert.strictEqual(frameTemplate(", because ___"), "because ...");
  assert.deepStrictEqual(usedFrame("feeling", "but also gave him reminiscence.", "but also given him a sense of closeness."), { phrase: "a sense of ...", meaning: "Names a feeling exactly." });
  assert.strictEqual(usedFrame("feeling", "a sense of pride.", "a real sense of joy."), null);
  const s = session();
  const { askModel } = fakeModel({});
  await s.step(askModel, { key: "c-comment", action: "start" });
  const reply = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: FIXED_IDEA });
  assert.deepStrictEqual(reply.frame, { phrase: "a sense of ...", meaning: "Names a feeling exactly." });
});

test("an item with no examples: the small model writes two, checked by code; a broken pair falls back to the skill's model sentence", async () => {
  const db = require("../db");
  db.exec("DELETE FROM usage_log");
  const bare = { ...SKILL, checklist: SKILL.checklist.map((i) => (i.id === "comment" ? { ...i, examples: undefined, exampleShape: undefined } : i)) };
  const good = { examples: ["The new bus lane cut her commute in half, **because buses no longer wait in traffic.**", "Fines made drivers slow down, **because a ticket costs a week of lunches.**"], shape: "the change, because + the reason" };
  const s = session(grandfatherResult(), bare);
  const { askModel } = fakeModel({ coach_examples: [good] });
  await s.step(askModel, { key: "c-comment", action: "start" });
  assert.deepStrictEqual(s.state().examples, { items: good.examples, shape: good.shape, source: "model" });
  // Sharing a content word with my writing ("grandfather") is not allowed: twice, then the model sentence.
  const t = session(grandfatherResult(), bare);
  const fake2 = fakeModel({ coach_examples: [{ examples: ["My grandfather **smiled**.", "x **y**."], shape: "z" }] });
  await t.step(fake2.askModel, { key: "c-comment", action: "start" });
  assert.strictEqual(t.state().examples.source, "model");
  assert.strictEqual(t.state().examples.items.length, 1);
  assert.ok(t.state().examples.items[0].includes("**For example**"), t.state().examples.items[0]);
  assert.ok(db.prepare("SELECT * FROM usage_log WHERE name = 'coach_rejected'").get());
});

test("the main habit line comes once per task, on the first point only", async () => {
  const focus = { habit: { kind: "idea", name: "Say the exact change, not a general result" } };
  const result = grandfatherResult();
  result.verdicts[1] = { ...result.verdicts[1], verdict: "not_yet", questions: [] };
  const view = coachView({ skill: SKILL, curriculum, result, focus });
  assert.deepStrictEqual(view.points.map((p) => p.habit), [true, false, false]);
});

// ---- The chat (21 Oct, after the live try): one coach sentence per bubble, the end of MY sentence ----

// The chat of the first point as short lines: "coach: …" / "you: …", an ending as "[…mine + added]".
// The dialogue only: the practice offer ("Practise it now") is part of the view but not a line of the chat.
function chat(s, key = "c-comment") {
  return s.view().points.find((p) => p.key === key).turns.filter((t) => !t.offer).map((t) => t.who + ": " + t.text + (t.ending ? " [" + t.ending.mine + (t.ending.replaced ? " ~~" + t.ending.replaced + "~~" : "") + t.ending.added + "]" : "") + (t.keepNote ? " (keep note)" : "") + (t.room ? " {" + t.room + "}" : ""));
}
const LIVE = WRITING.replace("This suggests that technology has not only improved his life but also gave him reminiscence.", "This suggests that technology helped him out of his loneliness but also gave him a sense of belonging.");
const LIVE_LAST = "This suggests that technology helped him out of his loneliness but also gave him a sense of belonging.";
function liveNotYet() {
  const result = grandfatherResult();
  result.verdicts[2].evidence = "technology helped him out of his loneliness";
  return result;
}

test("a point opens with ONE coach sentence and the end of MY sentence with the new words (no question, no examples block)", async () => {
  const s = session();
  const { askModel } = fakeModel({});
  await s.step(askModel, { key: "c-comment", action: "start" });
  assert.deepStrictEqual(chat(s), [
    "coach: ‘gave him reminiscence’ does not say what changed yet. […his life but also gave him ~~reminiscence~~ a sense of ___] (keep note)",
  ]);
  assert.strictEqual(s.state().question, "");
  assert.strictEqual(s.state().examples.items.length, 2, "kept for 'See an example', not in the bubble");
});

test("the live sentence: the opening line never says 'but not the why'; the new words come AFTER my sentence, never cut at 'suggests that'", async () => {
  const s = session(liveNotYet(), SKILL, LIVE);
  const { askModel } = fakeModel({ coach_parts: [{ parts: [{ ok: true, has: "a sense of belonging" }, { ok: false, has: "" }], question: "Why does a call give him that feeling?", frame: "reason", replace: "", lead: "" }] });
  await s.step(askModel, { key: "c-comment", action: "start" });
  assert.deepStrictEqual(chat(s), [
    "coach: ‘technology helped him out of his loneliness’ does not say what changed yet. […gave him a sense of belonging, which gives a sense of ___] (keep note)",
  ]);
  // The bug of the live try: the model saw nothing and picked a long "replace" in the middle.
  const t = session(liveNotYet(), SKILL, LIVE);
  const bad = fakeModel({ coach_parts: [{ parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What changed?", frame: "feeling", replace: "technology helped him out of his loneliness but also gave him a sense of belonging", lead: "" }] });
  await t.step(bad.askModel, { key: "c-comment", action: "start" });
  const ending = t.view().points[0].turns[0].ending;
  assert.strictEqual(ending.mine, "…gave him a sense of belonging");
  assert.ok(!ending.mine.includes("suggests that"));
  assert.strictEqual(ending.added, ", which gives a sense of ___");
});

// The slips as separate mistakes on the list (like languagePoints() in coach.js).
const slipOthers = (points) => points.filter((p) => p.kind === "slips").flatMap((p) => p.slips.map((x, i) => ({ key: "slips-" + i, quote: x.quote })));

test("the frame anchor: a few words at the end may be replaced (with one listed word fixed); anything else is added after my words", () => {
  const [comment] = coachPoints(SKILL, curriculum, withVerbPoint());
  const others = slipOthers(coachPoints(SKILL, curriculum, withVerbPoint()));
  const anchor = frameAnchor(LAST, comment, "feeling", { replace: "gave him reminiscence", lead: "given him" }, others);
  assert.deepStrictEqual(anchor, { keep: "This suggests that technology has not only improved his life but also", replace: "gave him reminiscence", lead: "given him", end: true, add: false });
  // "given" is not my word: my real words stay as they are (crossed out), and "given him" is new and bold.
  assert.deepStrictEqual(endingFor(LAST, { frameKind: "feeling", anchor }), { mine: "…his life but also", replaced: "gave him reminiscence", added: " given him a sense of ___" });
  const plain = coachPoints(SKILL, curriculum, grandfatherResult());
  assert.strictEqual(frameAnchor(LAST, plain[0], "feeling", { replace: "gave him reminiscence", lead: "given him" }, slipOthers(plain)).lead, "gave him");
  assert.strictEqual(frameAnchor(LAST, comment, "feeling", { replace: "gave him reminiscence", lead: "given him closeness" }, others).lead, "");
  assert.strictEqual(frameAnchor(LIVE_LAST, comment, "feeling", { replace: "technology helped him out of his loneliness", lead: "" }, others).add, true, "long and in the middle: added after");
  assert.strictEqual(frameAnchor(LAST, comment, "feeling", { replace: "gave him reminiscence", lead: "" }, others, true).add, true, "a part is there: keep all my words");
  assert.deepStrictEqual(frameAnchor(LAST, comment, "reason", {}, others), { keep: LAST.slice(0, -1), replace: "", lead: "", end: true, add: true });
});

test("the 'connected him with his son' case in the chat: I don't know, the question, my answer, one fixed line", async () => {
  const s = session(liveNotYet(), SKILL, LIVE);
  const { askModel } = fakeModel({
    coach_parts: [{ parts: [{ ok: true, has: "a sense of belonging" }, { ok: false, has: "" }], question: "Why does a call give him that feeling?", frame: "reason", replace: "", lead: "" }],
    coach_answer: [{ answered: "no", says: "he feels connected", question: "Why does feeling connected matter to him?" }],
  });
  await s.step(askModel, { key: "c-comment", action: "start" });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "answer", answer: "connected him with his son" });
  assert.deepStrictEqual(chat(s).slice(1), [
    "you: I don't know.",
    "coach: In plain words, what changed for your grandfather?",
    "you: connected him with his son",
    // The model's 'he feels connected' is a reworded quote: it is in neither my text nor my answer, so it is left out (F2).
    "coach: Not yet: that is not what changed yet. Why does feeling connected matter to him?",
  ]);
});

test("a yes answer: one fixed line, then the end of my sentence again; an unsafe 'says' gets the plain code line", async () => {
  const s = session(liveNotYet(), SKILL, LIVE);
  const parts = { parts: [{ ok: true, has: "a sense of belonging" }, { ok: false, has: "" }], question: "Why does a call give him that feeling?", frame: "reason", replace: "", lead: "" };
  const { askModel } = fakeModel({ coach_parts: [parts], coach_answer: [{ answered: "yes", says: "", question: "" }] });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "answer", answer: "every call reminds him he is still part of the family" });
  // The judge never says a part is DONE (F1): the sentence itself is judged by the full check.
  assert.strictEqual(chat(s).at(-1), "coach: Good idea. Now write it in your sentence, in the gap. […gave him a sense of belonging, which gives a sense of ___]");
  assert.strictEqual(s.state().stage, "frame");
  const t = session(liveNotYet(), SKILL, LIVE);
  const fake2 = fakeModel({ coach_parts: [parts], coach_answer: [{ answered: "no", says: "that he is connected with his son again now", question: "Does he like it?" }] });
  await t.step(fake2.askModel, { key: "c-comment", action: "dont_know" });
  await t.step(fake2.askModel, { key: "c-comment", action: "answer", answer: "connected" });
  assert.strictEqual(chat(t).at(-1), "coach: Not yet: that is not what changed yet. How does he feel after a call?");
});

test("\"I don't know\": the question, a smaller question, directions, the move on another topic, then the C1 version", async () => {
  const s = session();
  const { askModel, calls } = fakeModel({
    coach_ask_yourself: [{ hint: "What were the years without calls like for him?" }],
    coach_direction: [{ question: "How does he feel now after a call?" }],
  });
  await s.step(askModel, { key: "c-comment", action: "start" });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  assert.deepStrictEqual(s.state().directions, DIRECTIONS.so_what.map((d) => d.label));
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "answer", answer: "x" }), /no question/);
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "direction", direction: "how they feel" }), /Pick one/);
  await s.step(askModel, { key: "c-comment", action: "direction", direction: "what it proves" });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  const lines = chat(s).slice(1);
  assert.deepStrictEqual(lines.slice(0, 8), [
    "you: I don't know.",
    "coach: In plain words, what changed for your grandfather?",
    "you: I don't know.",
    "coach: How does he feel after a call?",
    "you: I don't know.",
    "coach: Which part is missing? Pick one:",
    "you: What it proves.",
    "coach: How does he feel now after a call?",
  ]);
  assert.match(lines[9], /^coach: Look at the same step in the example on another topic \(“Public libraries”\)/);
  assert.match(lines[11], /^coach: This one is hard to find alone\./);
  assert.strictEqual(s.state().stage, "reveal");
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "dont_know" }), /Show me a C1 version/);
  assert.deepStrictEqual(calls.map((c) => c.purpose), ["coach_parts", "coach_direction"], "the check's questions cost no call");
  assert.strictEqual(RUNG_NAMES.length, LAST_RUNG);
});

test("two wrong answers in a row go one rung down, in one coach bubble", async () => {
  const s = session();
  const { askModel } = fakeModel({
    coach_answer: [{ answered: "no", says: "he got a phone", question: "How does he feel after a call?" }],
    coach_ask_yourself: [{ hint: "What were the years without calls like for him?" }],
  });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "answer", answer: "he got a phone" });
  await s.step(askModel, { key: "c-comment", action: "answer", answer: "a phone" });
  assert.strictEqual(s.state().rung, 2);
  assert.strictEqual(chat(s).at(-1), "coach: Not yet: that is not what changed yet. What were the years without calls like for him?");
});

test("a sentence that is not right yet: the full check's own reason and its question, about my new words", async () => {
  const feelOk = WRITING.replace("gave him reminiscence", "made him feel ok");
  const s = session(grandfatherResult(), SKILL, WRITING, [
    checked({ comment: { verdict: "not_yet", evidence: "made him feel ok", reason: "'feel ok' does not say what changed for him.", questions: ["What can he do now that he could not before?"] } }),
  ]);
  const { askModel } = fakeModel({});
  await s.step(askModel, { key: "c-comment", action: "start" });
  const reply = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: feelOk });
  assert.strictEqual(reply.outcome, "error");
  assert.deepStrictEqual(chat(s).slice(1), [
    "you: This suggests that technology has not only improved his life but also made him feel ok.",
    "coach: Not yet: 'feel ok' does not say what changed for him. What can he do now that he could not before?",
  ]);
  const state = s.state();
  assert.strictEqual(state.stage, "ask");
  assert.strictEqual(state.question, "What can he do now that he could not before?");
  assert.strictEqual(state.feedback, "'feel ok' does not say what changed for him.");
  // The point is now about the full check's words: the mark moves to them, and my text is its text.
  assert.strictEqual(s.view().points[0].quote, "made him feel ok");
  assert.strictEqual(state.redo.text, feelOk);
  // The same text again: code says nothing changed (no second full check).
  assert.strictEqual((await s.step(askModel, { key: "c-comment", action: "check_sentence", text: feelOk })).outcome, "same");
  assert.strictEqual(s.fullChecks.length, 1);
});

test("cutReply keeps whole sentences: at most 2, at most 35 words, without a leading 'Not yet.'", () => {
  assert.strictEqual(cutReply("Not yet. One. Two. Three."), "One. Two.");
  const long = "word ".repeat(33).trim() + ".";
  assert.strictEqual(cutReply(long + " Another short one here."), long);
});

test("every frame has a gap, and every direction's own question follows the question rule", () => {
  for (const frames of Object.values(FRAMES)) for (const frame of frames) assert.ok(frame.includes("___"), frame);
  for (const list of Object.values(DIRECTIONS)) for (const d of list) assert.strictEqual(questionProblem(d.ask), "", d.ask);
  assert.strictEqual(RUNG_NAMES.length, LAST_RUNG);
});



test("see the move uses the skill's own thinking notes for the item's move", () => {
  const [comment] = coachPoints(SKILL, curriculum, grandfatherResult());
  assert.match(seeTheMove(SKILL, comment), /^Look at the same step in the example on another topic \(“Public libraries”\): it fills gaps/);
  assert.strictEqual(seeTheMove({ model: { topic: "x" } }, comment), "");
});






test("check this sentence on an idea point: unchanged is caught by code; the full check of my whole text says right, and the next point comes", async () => {
  const s = session(grandfatherResult(), SKILL, WRITING, [checked({ comment: { verdict: "met", reason: "'a sense of closeness' names the exact change." } })]);
  const { askModel, calls } = fakeModel({});
  const same = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: WRITING });
  assert.strictEqual(same.outcome, "same");
  assert.strictEqual(s.fullChecks.length, 0);

  const right = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: FIXED_IDEA });
  assert.strictEqual(right.outcome, "correct");
  assert.strictEqual(right.feedback, "'a sense of closeness' names the exact change.");
  assert.match(right.from, /gave him reminiscence\.$/);
  assert.match(right.to, /a sense of closeness to his son\.$/);
  assert.deepStrictEqual(s.fullChecks, [FIXED_IDEA]);
  assert.strictEqual(calls.length, 0, "no second judge: the full check decides");
  const view = s.view();
  assert.strictEqual(view.current, 1);
  assert.strictEqual(view.text, FIXED_IDEA);
});

test("a missing full stop is one of the small slips: the full check of my text decides, like Check my sentences", async () => {
  const result = grandfatherResult();
  result.verdicts.forEach((v) => (v.verdict = "met"));
  result.small_things = [{ id: "final_punctuation", blocking: true, title: "End with a full stop", howToFix: "Add a full stop at the end." }];
  const s = session(result, SKILL, WRITING.slice(0, -1));
  const { askModel, calls } = fakeModel({});
  assert.deepStrictEqual(s.view().points.map((p) => p.key), ["slips"]);
  const same = await s.step(askModel, { key: "slips", action: "check_sentence", text: WRITING.slice(0, -1) });
  assert.strictEqual(same.outcome, "same");
  assert.strictEqual(s.fullChecks.length, 0);
  const ok = await s.step(askModel, { key: "slips", action: "check_sentence", text: WRITING });
  assert.strictEqual(ok.outcome, "correct");
  assert.strictEqual(calls.length, 0);
  assert.deepStrictEqual(s.fullChecks, [WRITING]);
});

test("\"I don't understand\" asks the coach to explain the point another way, and keeps the answers", async () => {
  const s = session();
  const { askModel, calls } = fakeModel({ coach_explain: [{ answer: "Your 'gave him reminiscence' names a memory, not a change. Think of a friend who moved away: what you feel after a call is the change." }] });
  const reply = await s.step(askModel, { key: "c-comment", action: "explain" });
  assert.match(reply.answer, /friend who moved away/);
  assert.strictEqual(calls[0].purpose, "coach_explain");
  assert.ok(calls[0].user.includes("Explain this point another way"));
  assert.strictEqual(s.state().explained.length, 1);
});


test("too many coach calls for one try are refused", async () => {
  const result = grandfatherResult();
  result.coach = { calls: MAX_COACH_CALLS, text: "", points: {} };
  const s = session(result);
  const { askModel } = fakeModel({});
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "dont_know" }), /a lot of help/);
});


test("the edited sentence is the one that keeps the most of the old words", () => {
  const old = "This suggests that technology has not only improved his life but also gave him reminiscence.";
  assert.match(editedSentence(FIXED_IDEA, old), /^This suggests/);
  assert.strictEqual(editedSentence("", old), "");
});

// ---- The live loop (21 Oct, 15:09): a store from before the chat made "start" answer with nothing ----

// The saved store of try 116: an idea point from the older shape, with parts but no turns.
function oldShapeResult(stage = "frame") {
  const result = grandfatherResult();
  result.coach = {
    calls: 8,
    keepNoteShown: false,
    points: {
      "c-comment": {
        stage, rung: 2, misses: 0, pool: [], asked: ["What changed for him?"], question: "", say: "You say 'connected him with his son'...", parts: [{ name: "What changed", ok: true, has: "connected him" }, { name: "Why", ok: false, has: "" }],
        directions: null, direction: "", answer: "he feels loved", confirm: "", frameKind: "feeling", feedback: "Almost. You repeated it—delete these words.", explained: [],
      },
    },
  };
  return result;
}

test("a point saved in the old shape (no turns) starts again fresh: start adds the opening line, the reset is logged, the calls are kept", async () => {
  const db = require("../db");
  db.exec("DELETE FROM usage_log");
  const s = session(oldShapeResult());
  assert.strictEqual(s.state().stage, "ask", "the view already shows it fresh");
  assert.deepStrictEqual(s.view().points[0].turns, []);
  const { askModel, calls } = fakeModel({});
  const reply = await s.step(askModel, { key: "c-comment", action: "start" });
  assert.strictEqual(reply.started, true);
  assert.strictEqual(s.view().points[0].turns.length, 1);
  assert.strictEqual(s.view().points[0].turns[0].who, "coach");
  assert.strictEqual(s.ctx.result.coach.calls, 9, "the old calls are kept, one more for the opening");
  assert.ok(calls.some((c) => c.purpose === "coach_parts"));
  const row = db.prepare("SELECT * FROM usage_log WHERE kind = 'quality' AND name = 'coach_state_reset'").get();
  assert.ok(row, "the reset is logged");
  assert.match(row.details, /"itemId":"c-comment"/);
  // A second start changes nothing and costs nothing: no call, the calls do not grow.
  const again = await s.step(askModel, { key: "c-comment", action: "start" });
  assert.strictEqual(again.started, false);
  assert.strictEqual(s.ctx.result.coach.calls, 9);
  assert.strictEqual(s.view().points[0].turns.length, 1);
});

test("an old-shape point that was done stays done", () => {
  const s = session(oldShapeResult("done"));
  assert.strictEqual(s.state().stage, "done");
  assert.strictEqual(s.view().points[s.view().current].key, "slips");
});

test("start never answers with nothing: a point with parts but no coach line is opened; a start that says nothing is an error, not saved", async () => {
  const result = grandfatherResult();
  result.coach = { calls: 3, keepNoteShown: false, points: { "c-comment": { stage: "ask", rung: 0, misses: 0, pool: [], asked: [], question: "", line: "", parts: [{ name: "What changed", ok: false, has: "" }], turns: [], explained: [] } } };
  const s = session(result);
  await s.step(fakeModel({}).askModel, { key: "c-comment", action: "start" });
  assert.strictEqual(s.view().points[0].turns.filter((t) => t.who === "coach").length, 1);
  // A language point has nothing to start (it opens with its own line, no call).
  const t = session(grandfatherResult());
  t.ctx.result.verdicts[2].verdict = "met";
  await assert.rejects(t.step(fakeModel({}).askModel, { key: "slips", action: "start" }), (e) => e.status === 409);
});

// ---- The trees tries (22 Oct, the live app on d1113c5): the coach asked for a city and a number,
// added a second "for instance ___", called new words "left from before" and built a broken frame ----

const TREES = "Planting trees in the city enhances the urban environment. As result, the city will have a better air quality, leading to less respiratory ilnesses.";

// The fast check's answer for the trees text on the example skill (try 118).
function treesExampleResult() {
  return {
    verdicts: [
      { id: "point", verdict: "met", evidence: "Planting trees in the city enhances the urban environment.", reason: "A clear claim.", fault: "", questions: [] },
      {
        id: "specific-example", verdict: "not_yet", evidence: "the city will have a better air quality", reason: "This is a general future result, with nothing a reader can picture.", fault: "vague_example",
        questions: ["Which city or street planted the trees?", "What exactly changed there afterwards?"],
      },
      { id: "comment", verdict: "not_yet", evidence: "leading to less respiratory ilnesses", reason: "Nothing says what an example proves.", fault: "", questions: [] },
      { id: "accuracy", verdict: "not_yet", evidence: "As result", reason: "'As result' needs a small word before 'result'.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    summary: "Not yet.",
  };
}
const TREES_PARTS = { parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "Which city and how many trees were planted?", frame: "example", replace: "", lead: "" };

test("trees: a missing example is ONE new sentence after mine, never a tail on a sentence about illnesses", async () => {
  const s = session(treesExampleResult(), SKILL, TREES);
  const { askModel } = fakeModel({ coach_parts: [TREES_PARTS] });
  await s.step(askModel, { key: "c-specific-example", action: "start" });
  assert.deepStrictEqual(chat(s, "c-specific-example"), [
    "coach: Your text has no example a reader can picture yet. Add one new sentence: […quality, leading to less respiratory ilnesses. For example, ___] (keep note)",
  ]);
  assert.strictEqual(s.state("c-specific-example").anchor.newSentence, true);
});

test("trees: a question that asks for a city or a number is never asked, by the model or from the check's list", async () => {
  const s = session(treesExampleResult(), SKILL, TREES);
  const { askModel, calls } = fakeModel({ coach_parts: [TREES_PARTS, { ...TREES_PARTS, question: "How many trees were planted there?" }] });
  await s.step(askModel, { key: "c-specific-example", action: "dont_know" });
  const parts = calls.filter((c) => c.purpose === "coach_parts");
  assert.strictEqual(parts.length, 2, "the fact question was rejected once, then the second one too");
  assert.ok(parts[0].system.includes("Never ask for a fact the learner would have to know or look up"));
  assert.match(parts[1].user, /Your question was rejected \(asks for a fact/);
  // The check's own list has "Which city or street planted the trees?": skipped too.
  const asked = s.state("c-specific-example").question;
  assert.strictEqual(asked, "What exactly changed there afterwards?");
  assert.strictEqual(questionProblem(asked), "");
});

test("trees: the example direction tells the model what it means, so 'what exactly' never becomes 'which illness'", async () => {
  const s = session(treesExampleResult(), SKILL, TREES);
  const { askModel, calls } = fakeModel({
    coach_parts: [{ ...TREES_PARTS, question: "Who lives on a street with new trees?" }],
    coach_ask_yourself: [{ hint: "What does one neighbour notice first?" }],
    coach_direction: [{ question: "What exactly does she do on her walk?" }],
  });
  await s.step(askModel, { key: "c-specific-example", action: "dont_know" });
  await s.step(askModel, { key: "c-specific-example", action: "dont_know" });
  await s.step(askModel, { key: "c-specific-example", action: "dont_know" });
  assert.deepStrictEqual(s.state("c-specific-example").directions, ["who it happens to", "what they do or see", "the moment"]);
  await s.step(askModel, { key: "c-specific-example", action: "direction", direction: "what they do or see" });
  const direction = calls.find((c) => c.purpose === "coach_direction");
  assert.ok(direction.user.includes("The direction the learner chose: what they do or see (it means: What exactly does that person do or see?)"));
});

test("trees: a new example sentence is judged by the full check of my whole text", async () => {
  const s = session(treesExampleResult(), SKILL, TREES, [checked({ "specific-example": { verdict: "met", reason: "'a nurse who cycles past the new trees' is one person." } }, treesExampleResult())]);
  const { askModel } = fakeModel({ coach_parts: [TREES_PARTS] });
  await s.step(askModel, { key: "c-specific-example", action: "start" });
  // Nothing added yet: code says where the sentence goes, no call.
  const same = await s.step(askModel, { key: "c-specific-example", action: "check_sentence", text: TREES });
  assert.strictEqual(same.outcome, "same");
  assert.strictEqual(same.feedback, "Add your new sentence right after ‘…to less respiratory ilnesses’, then check.");
  assert.strictEqual(s.fullChecks.length, 0);
  const sentence = "For example, a nurse who cycles past the new trees every morning no longer needs her inhaler.";
  const right = await s.step(askModel, { key: "c-specific-example", action: "check_sentence", text: TREES + " " + sentence });
  assert.deepStrictEqual(s.fullChecks, [TREES + " " + sentence]);
  assert.strictEqual(right.outcome, "correct");
  assert.strictEqual(right.from, "", "an added sentence is all new");
  assert.strictEqual(right.to, sentence);
  assert.strictEqual(chat(s, "c-specific-example").at(-2), "you: " + sentence);
});

test("trees: an example put into the old sentence that is still a group: the full check's reason, no second 'for instance', and the mark on its words", async () => {
  const group = "for instance citizens who live in places with trees";
  const s = session(treesExampleResult(), SKILL, TREES, [
    checked({ "specific-example": { verdict: "not_yet", evidence: group, reason: "'citizens who live in places with trees' is a group, not one person a reader can picture.", questions: ["Which city or street?", "Who is one person living there?"] } }, treesExampleResult()),
  ]);
  const { askModel } = fakeModel({ coach_parts: [TREES_PARTS], coach_language: [{ outcome: "still_there", feedback: "'As result' still needs a small word." }] });
  await s.step(askModel, { key: "c-specific-example", action: "start" });
  const tail = TREES.replace("ilnesses.", "illnesses, " + group + ", report better breathing.");
  const reply = await s.step(askModel, { key: "c-specific-example", action: "check_sentence", text: tail });
  assert.strictEqual(reply.outcome, "error");
  const point = s.view().points.find((p) => p.key === "c-specific-example");
  const last = point.turns.at(-1);
  // The fact question ("Which city or street?") of the check is skipped.
  assert.strictEqual(last.text, "Not yet: 'citizens who live in places with trees' is a group, not one person a reader can picture. Who is one person living there?");
  assert.strictEqual(last.ending, undefined, "no frame tail after a full check's not yet");
  assert.strictEqual(point.quote, group);
});

test("trees, cause chain: the opening quotes my words in plain English, and no frame takes the place of my verb", async () => {
  const result = {
    verdicts: [
      { id: "chain", verdict: "met", evidence: "leading to less respiratory ilnesses", reason: "ok" },
      { id: "varied", verdict: "met", evidence: "leading to", reason: "ok" },
      { id: "logical", verdict: "not_yet", evidence: "enhances the urban environment", reason: "'enhances the urban environment' does not say what trees change.", fault: "jump", questions: ["What do the trees do to the air?"] },
      { id: "accuracy", verdict: "not_yet", evidence: "As result", reason: "'As result' needs 'a'." },
    ],
    on_topic: { verdict: "met", reason: "ok" },
  };
  const s = session(result, CHAIN, TREES);
  const { askModel } = fakeModel({ coach_parts: [{ parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What exactly do trees change in the air?", frame: "result", replace: "enhances the urban environment", lead: "" }] });
  await s.step(askModel, { key: "c-logical", action: "start" });
  assert.deepStrictEqual(chat(s, "c-logical"), [
    "coach: ‘enhances the urban environment’ does not say what exactly changes yet. […the city enhances the urban environment, which means ___] (keep note)",
  ]);
  assert.ok(!chat(s, "c-logical")[0].includes("which leaves them"));
  assert.ok(!/link between steps|missing step/.test(chat(s, "c-logical")[0]));
});

test("only a feeling frame after my own verb may replace my last words", () => {
  const sentence = "Planting trees in the city enhances the urban environment.";
  const point = { key: "c-logical", quote: "enhances the urban environment", move: "chain" };
  assert.strictEqual(frameAnchor(sentence, point, "result", { replace: "enhances the urban environment", lead: "" }, []).add, true);
  const grandfather = { key: "c-comment", quote: "gave him reminiscence", move: "so_what" };
  const anchor = frameAnchor(LAST, grandfather, "feeling", { replace: "gave him reminiscence", lead: "gave him" }, []);
  assert.strictEqual(anchor.add, false);
  assert.strictEqual(anchor.lead, "gave him");
  // A feeling frame with none of my words before it is added after my words instead.
  assert.strictEqual(frameAnchor(LAST, grandfather, "feeling", { replace: "gave him reminiscence", lead: "" }, []).add, true);
});

test("\"I don't understand\" explains my sentence as it is now, with what the coach last said about it (21 Oct: gave / given)", async () => {
  const result = grandfatherResult();
  result.verdicts[2].verdict = "met";
  result.other_issues = [{ pattern: "tense_error", title: "Verb form after 'has'", quote: "also gave", explanation: "'has not only improved' needs 'given' after 'but also', not 'gave'." }];
  const rewritten = WRITING.replace("has not only improved his life but also gave him reminiscence", "helped him out of his loneliness but also given him a sense of belonging");
  const s = session(result, SKILL, WRITING, [checked({ accuracy: { verdict: "not_yet", evidence: "also given", reason: "'given' does not match 'helped': use the same form as 'helped'." } }, { ...result, other_issues: [] })]);
  const { askModel, calls } = fakeModel({ coach_explain: [{ answer: "Both 'helped' and 'given' tell one story in the past, so they take the same form." }] });
  await s.step(askModel, { key: "slips", action: "check_sentence", text: rewritten });
  await s.step(askModel, { key: "slips", action: "explain", text: rewritten });
  const explain = calls.find((c) => c.purpose === "coach_explain");
  assert.ok(explain.user.includes("<sentence>This suggests that technology helped him out of his loneliness but also given him a sense of belonging.</sentence>"));
  assert.ok(explain.user.includes("'given' does not match 'helped'"));
  assert.ok(!explain.user.includes("<sentence>" + LAST));
});

// ---- "I don't understand" in the chat follows the same rules as the "What to fix" list (task-explain.js) ----

const CLEAN_EXPLAIN = "Your 'gave him reminiscence' names a memory, not a change. Say what changed for him after the calls. Example: 'The video lessons gave the pupils fresh confidence.'";

test("chat explain: a reply that quotes replacement words is asked again, told why; the second reply is shown", async () => {
  const s = session();
  const leaking = "Your 'gave him reminiscence' is the problem. Use 'a sense of' and a feeling instead.";
  const { askModel, calls } = fakeModel({ coach_explain: [{ answer: leaking }, { answer: CLEAN_EXPLAIN }] });
  const reply = await s.step(askModel, { key: "c-comment", action: "explain" });
  assert.strictEqual(reply.answer, CLEAN_EXPLAIN);
  assert.strictEqual(calls.length, 2);
  assert.ok(!calls[0].user.includes("Your last answer was rejected"));
  assert.match(calls[1].user, /Your last answer was rejected: .*'a sense of'.*Write it again\./);
  assert.deepStrictEqual(s.state().explained.map((e) => e.answer), [CLEAN_EXPLAIN]);
  assert.ok(!JSON.stringify(s.state().turns).includes("a sense of"));
  // The rules of the "What to fix" button are in the prompt.
  assert.match(calls[0].system, /Never give the words that would replace the learner's words/);
  assert.match(calls[0].system, /Never start with "Yes" or "No"/);
});

test("chat explain: two replies that quote replacement words give the code text, never the leak, and a quality row is logged", async () => {
  const db = require("../db");
  db.exec("DELETE FROM usage_log");
  const s = session();
  const { askModel, calls } = fakeModel({
    coach_explain: [
      { answer: "Your 'gave him reminiscence' needs 'a sense of' and a feeling." },
      { answer: "Change 'reminiscence' to 'closeness' in 'gave him reminiscence'." },
    ],
  });
  const reply = await s.step(askModel, { key: "c-comment", action: "explain" });
  assert.strictEqual(calls.length, 2);
  assert.match(reply.answer, /^Here it is another way\. Look at ‘gave him reminiscence’ in your text\. The check found this: /);
  assert.match(reply.answer, /press “See an example”/);
  assert.doesNotMatch(reply.answer, /closeness|a sense of/);
  assert.strictEqual(s.state().explained[0].answer, reply.answer);
  const rows = db.prepare("SELECT * FROM usage_log WHERE kind = 'quality' AND name = 'explain_fallback'").all();
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(JSON.parse(rows[0].details).purpose, "coach_explain");
  assert.strictEqual(rows[0].skill_id, SKILL.id);
});

test("chat explain: on a small-slips point an example that repeats the wrong words ('in USA') is asked again, told why; an idea point's example is not checked this way", async () => {
  const result = grandfatherResult();
  result.verdicts[2].verdict = "met"; // the slips are the first point
  const s = session(result);
  const repeating = "Your 'in USA' leaves out a small word that country names like this one need. Example: 'My cousin has lived in USA for years.'";
  const right = "Your 'in USA' leaves out a small word that country names like this one need. Example: 'My cousin has lived in the Netherlands for years.'";
  const slips = fakeModel({ coach_explain: [{ answer: repeating }, { answer: right }] });
  const reply = await s.step(slips.askModel, { key: "slips", action: "explain" });
  assert.strictEqual(reply.answer, right);
  assert.strictEqual(slips.calls.length, 2);
  assert.match(slips.calls[1].user, /Your last answer was rejected: The example repeats the mistake: it uses 'in usa'/);
  assert.match(slips.calls[0].system, /never contain the learner's mistake/);
  // An idea point shows the same move on another topic, so its example may share words ('gave him').
  const idea = fakeModel({ coach_explain: [{ answer: "Your 'gave him reminiscence' names a memory, not a change. Example: 'The video lessons gave him fresh confidence.'" }] });
  const shared = await session().step(idea.askModel, { key: "c-comment", action: "explain" });
  assert.match(shared.answer, /gave him fresh confidence/);
  assert.strictEqual(idea.calls.length, 1);
});

test("chat explain: a leading 'Yes,' is cut and the next letter gets a capital; a reply that is only 'Yes.' is asked again", async () => {
  const s = session();
  const { askModel, calls } = fakeModel({ coach_explain: [{ answer: "Yes, " + CLEAN_EXPLAIN.charAt(0).toLowerCase() + CLEAN_EXPLAIN.slice(1) }] });
  const reply = await s.step(askModel, { key: "c-comment", action: "explain" });
  assert.strictEqual(reply.answer, CLEAN_EXPLAIN);
  assert.strictEqual(calls.length, 1, "a reply that only had a leading Yes is fine once the word is taken away");
  const t = session();
  const again = fakeModel({ coach_explain: [{ answer: "Yes." }, { answer: CLEAN_EXPLAIN }] });
  assert.strictEqual((await t.step(again.askModel, { key: "c-comment", action: "explain" })).answer, CLEAN_EXPLAIN);
  assert.strictEqual(again.calls.length, 2);
});

test("chat explain: a clean reply passes unchanged, its example sentence may hold any words, and a quote from my edited text is mine", async () => {
  const s = session();
  const { askModel, calls } = fakeModel({ coach_explain: [{ answer: CLEAN_EXPLAIN }] });
  const reply = await s.step(askModel, { key: "c-comment", action: "explain" });
  assert.strictEqual(reply.answer, CLEAN_EXPLAIN);
  assert.strictEqual(calls.length, 1);
  // Words I typed after the check are mine too: quoting them is fine.
  const edited = WRITING.replace("gave him reminiscence", "gave him fond memories");
  const t = session();
  const mine = "Your 'gave him fond memories' names a memory, not a change. Say what changed for him after the calls.";
  const other = fakeModel({ coach_explain: [{ answer: mine }] });
  assert.strictEqual((await t.step(other.askModel, { key: "c-comment", action: "explain", text: edited })).answer, mine);
  assert.strictEqual(other.calls.length, 1);
});

test("the coach only shows MY real words as mine: an ending that is not a piece of my sentence is never shown (22 Oct: 'Planting trees in the city which leaves them ___')", () => {
  const sentence = "Planting trees in the city enhances the urban environment.";
  // The anchor of the live try: my verb phrase cut out, a frame glued on.
  const live = { keep: "Planting trees in the city", replace: "enhances the urban environment", lead: "", end: true, add: false };
  // A chat saved with that anchor now shows ALL my words, with the new words after them.
  const ending = endingFor(sentence, { frameKind: "result", anchor: live });
  assert.deepStrictEqual(ending, { mine: "…the city enhances the urban environment", added: ", which means ___" });
  // An anchor whose words are not in my sentence at all: the new words go after ALL my words.
  const wrong = { keep: "Planting many trees in our city", replace: "makes it nicer", lead: "", end: true, add: false };
  assert.deepStrictEqual(endingFor(sentence, { frameKind: "result", anchor: wrong }), { mine: "…the city enhances the urban environment", added: ", which means ___" });
  // In every case, what is shown as mine (and crossed out) is really in my sentence.
  for (const e of [ending, endingFor(sentence, { frameKind: "result", anchor: wrong }), endingFor(LAST, { frameKind: "feeling", anchor: { keep: "This suggests that technology has not only improved his life but also", replace: "gave him reminiscence", lead: "gave him", end: true, add: false } })]) {
    const shown = (e.mine.replace(/^…/, "") + " " + (e.replaced || "")).trim();
    assert.ok((" " + sentence + " " + LAST + " ").replace(/[.,]/g, "").includes(shown.replace(/[.,]/g, "")), shown);
  }
});

test("the verdict line says 'your steps ARE good' (22 Oct: 'Your steps is good.')", () => {
  const slips = (n) => ({ kind: "slips", slips: new Array(n).fill({ quote: "x", line: "y" }) });
  assert.strictEqual(leadLine(CHAIN, { verdicts: [{ id: "chain", verdict: "met" }, { id: "logical", verdict: "not_yet" }] }, [{ kind: "idea" }, { kind: "language" }, slips(2)], true), "Your steps are good. One idea to add, one wording fix, then two small slips. You write every word; I only ask.");
  assert.strictEqual(leadLine(SKILL, { verdicts: [{ id: "point", verdict: "met" }] }, [{ kind: "idea" }], true), "Your point is good. One idea to add. You write every word; I only ask.");
  assert.strictEqual(leadLine(SKILL, { verdicts: [] }, [{ kind: "idea" }, { kind: "idea" }, slips(3)], false), "Two ideas to add, then three small slips. You write every word; the coach only asks.");
});

test("a chat saved under the old rules is not replayed: the live trees chat of 22 Oct starts again with my real words", async () => {
  const result = {
    verdicts: [
      { id: "chain", verdict: "met", evidence: "better air quality, leading to less respiratory ilnesses", reason: "ok" },
      { id: "varied", verdict: "met", evidence: "leading to", reason: "ok" },
      { id: "logical", verdict: "not_yet", evidence: "enhances the urban environment", reason: "'enhances the urban environment' does not say what trees change.", fault: "jump", questions: ["What do the trees do to the air?", "How does that air affect people's bodies?"] },
      { id: "accuracy", verdict: "not_yet", evidence: "As result", reason: "'As result' needs 'a'." },
    ],
    on_topic: { verdict: "met", reason: "ok" },
  };
  // The point as the live app saved it this morning (try 117), before the rules of 22 Oct.
  result.coach = {
    calls: 2, text: "", keepNoteShown: true,
    points: {
      "c-logical": {
        stage: "ask", rung: 1, misses: 0, pool: ["What do the trees do to the air?", "How does that air affect people's bodies?"], asked: ["What exactly do trees change in the air?"],
        question: "What exactly do trees change in the air?", line: "", missing: 0, directions: null, direction: "", answer: "", frameKind: "result",
        parts: [{ name: "Each step follows", called: "the link between steps", ok: false, has: "" }, { name: "Nothing skipped", called: "the missing step", ok: false, has: "" }],
        anchor: { keep: "Planting trees in the city", replace: "enhances the urban environment", lead: "", end: true, add: false }, feedback: "", explained: [],
        firstQuestion: "What exactly do trees change in the air?", sentence: "Planting trees in the city enhances the urban environment.",
        turns: [
          { who: "coach", text: "Your sentence does not yet say the link between steps or the missing step. Start with the link between steps.", ending: { mine: "…trees in the city", added: " which leaves them ___" }, keepNote: true },
          { who: "you", text: "I don't know." },
          { who: "coach", text: "What exactly do trees change in the air?" },
        ],
      },
    },
  };
  const s = session(result, CHAIN, TREES);
  // On a reload, the old lines are not shown: the page asks the server to open the point again.
  assert.deepStrictEqual(s.view().points[0].turns, []);
  const { askModel } = fakeModel({ coach_parts: [{ parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What do the trees do to the air?", frame: "result", replace: "enhances the urban environment", lead: "" }] });
  await s.step(askModel, { key: "c-logical", action: "start" });
  assert.deepStrictEqual(chat(s, "c-logical"), ["coach: ‘enhances the urban environment’ does not say what exactly changes yet. […the city enhances the urban environment, which means ___]"]);
  assert.strictEqual(s.ctx.result.coach.calls, 3, "the old calls are kept");
  assert.strictEqual(s.state("c-logical").rules, COACH_RULES);
  // A point that was done under the old rules stays done.
  const done = JSON.parse(JSON.stringify(result));
  done.coach.points["c-logical"].stage = "done";
  assert.strictEqual(session(done, CHAIN, TREES).state("c-logical").stage, "done");
});

// ---- One judge (22 Oct, try 117 → 119): the coach said "That works", then the full check said not yet ----

// The full check of the live trees try 117 (cause chain), from the live database.
function trees117() {
  return {
    verdicts: [
      { id: "chain", verdict: "met", evidence: "better air quality, leading to less respiratory ilnesses", reason: "'leading to' adds a new result after 'better air quality'.", fault: "", questions: [] },
      { id: "varied", verdict: "met", evidence: "leading to", reason: "'leading to' adds a different link from 'As result'.", fault: "", questions: [] },
      {
        id: "logical", verdict: "not_yet", evidence: "enhances the urban environment", reason: "'enhances the urban environment' does not say what trees change, so the step to 'better air quality' is skipped.", fault: "jump",
        questions: ["What do the trees do to the air?", "How does that air affect people's bodies?"],
      },
      { id: "accuracy", verdict: "not_yet", evidence: "As result", reason: "'As result' is missing an article before 'result'.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    summary: "Not yet.",
  };
}
const FRESHER = TREES.replace("environment.", "environment, so now the air is fresher.");

test("live trees try: '…, so now the air is fresher' is never 'That works' while the full check still finds the step missing", async () => {
  // The answer the full check gave on try 119, for this very text.
  const s = session(trees117(), CHAIN, TREES, [
    checked({
      logical: {
        verdict: "not_yet", evidence: "enhances the urban environment, so now the air is fresher",
        reason: "'enhances the urban environment' does not say what trees do, so a reader cannot see why 'the air is fresher'.",
        questions: ["What is in the city air before the trees?", "What do the trees do to it?", "Why does that make the air fresher?"],
      },
    }, trees117()),
  ]);
  const { askModel } = fakeModel({ coach_parts: [{ parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What exactly do trees change in the city?", frame: "result", replace: "", lead: "" }] });
  await s.step(askModel, { key: "c-logical", action: "start" });
  const reply = await s.step(askModel, { key: "c-logical", action: "check_sentence", text: FRESHER });
  assert.strictEqual(reply.outcome, "error");
  assert.deepStrictEqual(s.fullChecks, [FRESHER]);
  const lines = chat(s, "c-logical");
  assert.ok(!lines.some((l) => /That works/.test(l)), lines.join("\n"));
  assert.strictEqual(lines.at(-1), "coach: Not yet: 'enhances the urban environment' does not say what trees do, so a reader cannot see why 'the air is fresher'. What is in the city air before the trees?");
  const point = s.view().points[0];
  assert.strictEqual(point.state.stage, "ask");
  assert.strictEqual(point.quote, "enhances the urban environment, so now the air is fresher");
  // "I don't know" asks the check's next question, in order (they are made from its hidden answer).
  const hint = fakeModel({});
  await s.step(hint.askModel, { key: "c-logical", action: "dont_know" });
  assert.strictEqual(chat(s, "c-logical").at(-1), "coach: What do the trees do to it?");
  assert.strictEqual(hint.calls.length, 0);
});

test("the end of the chat: a point the full check no longer marks met goes back to work ('Not yet after all'), never a silent 'done'", async () => {
  const s = session(grandfatherResult(), SKILL, WRITING, [
    checked({ comment: "met" }),
    // The last point's full check: accuracy right now, but the comment is not met in the whole text.
    checked({ accuracy: "met", comment: { verdict: "not_yet", evidence: "a sense of closeness to his son", reason: "'a sense of closeness' says what changed, but not why the calls matter.", questions: ["Why do the calls matter to him?"] } }),
  ]);
  const { askModel, calls } = fakeModel({});
  await s.step(askModel, { key: "c-comment", action: "check_sentence", text: FIXED_IDEA });
  // While fixing the slip I also rewrote much of my comment: more than a wording fix, so the new verdict stands.
  const final = FIXED_IDEA.replace("in USA", "in the USA").replace("This suggests that technology has not only improved his life but also given him", "So the phone has given him");
  const reply = await s.step(askModel, { key: "slips", action: "check_sentence", text: final });
  assert.strictEqual(reply.outcome, "correct");
  assert.deepStrictEqual(reply.followed, ["c-comment"]);
  assert.deepStrictEqual(s.fullChecks, [FIXED_IDEA, final], "the last point and the end share one full check");
  assert.strictEqual(calls.length, 0);
  const view = s.view();
  assert.strictEqual(view.points[view.current].key, "c-comment");
  assert.strictEqual(chat(s).at(-1), "coach: Not yet after all: 'a sense of closeness' says what changed, but not why the calls matter. Why do the calls matter to him?");
  assert.strictEqual(view.points[0].state.stage, "ask");
  // The full check of the final text is kept for "Check my sentences".
  assert.strictEqual(s.ctx.result.coach.checked.text, final);
  assert.strictEqual(s.ctx.result.coach.checked.passed, false);
});

test("the full check is the same only for the same text (spaces aside) and the same Think first notes", () => {
  const saved = { text: "One. Two.", notes: ["a"], result: {}, passed: true };
  assert.strictEqual(sameFullCheck(saved, "One.  Two.\n", ["a"]), true);
  assert.strictEqual(sameFullCheck(saved, "One. Two!", ["a"]), false);
  assert.strictEqual(sameFullCheck(saved, "One. Two.", ["b"]), false);
  assert.strictEqual(sameFullCheck(null, "One. Two.", []), false);
});

// The live try 120 (22 Oct): 'because trees suck pollution' fixed the jump, but now 'better air quality'
// repeats 'the air is fresher', so the chain item (right on try 2) broke. The coach must say so.
const SUCKS = FRESHER.replace("fresher.", "fresher because trees suck pollution.");

test("live trees try 3: my fix breaks a point that was right, so the coach adds it ('One more point') instead of saying all is done", async () => {
  const result = checked({ logical: { verdict: "not_yet", evidence: "enhances the urban environment, so now the air is fresher", reason: "'enhances the urban environment' does not say what trees do.", questions: ["What do the trees do to the air?"] }, accuracy: "met" }, trees117());
  const s = session(result, CHAIN, FRESHER, [
    checked({
      logical: { verdict: "met", evidence: "trees suck pollution", reason: "Trees taking in pollution explains why the air is fresher." },
      chain: { verdict: "not_yet", evidence: "the city will have a better air quality", reason: "'better air quality' says the same as 'the air is fresher', so it is not a new result.", fault: "repeat", questions: ["What changes for people who breathe this fresher air?"] },
      accuracy: "met",
    }, trees117()),
  ]);
  const { askModel } = fakeModel({});
  await s.step(askModel, { key: "c-logical", action: "start" });
  const reply = await s.step(askModel, { key: "c-logical", action: "check_sentence", text: SUCKS });
  assert.strictEqual(reply.outcome, "correct");
  assert.deepStrictEqual(reply.followed, ["c-chain"]);
  const view = s.view();
  assert.strictEqual(view.points.length, 2);
  assert.strictEqual(view.points[view.current].key, "c-chain");
  assert.strictEqual(view.passed, null, "not all done, so no verdict for the whole text yet");
  const chain = view.points[1];
  assert.strictEqual(chain.quote, "the city will have a better air quality");
  assert.deepStrictEqual(chain.turns.map((t) => t.text), ["One more point: 'better air quality' says the same as 'the air is fresher', so it is not a new result. What changes for people who breathe this fresher air?"]);
  assert.strictEqual(chain.state.stage, "ask");
  // The added point is saved with the dialogue, so a reload shows it too.
  assert.strictEqual(s.ctx.result.coach.extra[0].key, "c-chain");
});

test("every point done and the full check passes: the view says so, so the last bubble can say the full check agrees", async () => {
  const result = withStaleVerbPoint();
  result.verdicts[2].verdict = "met";
  const s = session(result);
  const { askModel } = fakeModel({});
  await s.step(askModel, { key: "slips", action: "check_sentence", text: LONELY });
  assert.strictEqual(s.view().current, -1);
  assert.strictEqual(s.view().passed, true);
});

// ---- The live trees example task (try 118, 22 Oct afternoon): point 2 was about a sentence that was gone ----

const DAD = "Planting trees in the city enhances the urban environment. As a result, the city will have a better air quality, leading to less respiratory illnesses. For example because the air is cleaner people will not have many allergies, as my dad who lives in London in an area full of trees, reports better breathing while walking in the streets.";

// The full check of my text after point 1 (from the live database).
function dadCheck() {
  return checked({
    "specific-example": { verdict: "met", evidence: "my dad who lives in London in an area full of trees, reports better breathing while walking in the streets", reason: "Names a person, a place and what he notices." },
    comment: {
      verdict: "not_yet", evidence: "while walking in the streets", reason: "No sentence after 'while walking in the streets' says what the dad's case proves for your point, or why.",
      questions: ["What does your dad's experience show about planting trees?", "Why do trees change what he breathes in?"],
    },
    accuracy: { verdict: "not_yet", evidence: "less respiratory illnesses", reason: "'illnesses' is a plural noun you can count, but 'less' is used only with uncountable nouns." },
  }, treesExampleResult());
}

test("live trees example: after point 1, the next points are about the newest full check's words, so they are marked and their lines fit my text", async () => {
  const s = session(treesExampleResult(), SKILL, TREES, [dadCheck()]);
  const { askModel } = fakeModel({ coach_parts: [{ parts: [{ ok: true, has: "reports better breathing" }, { ok: false, has: "" }], question: "Why does he breathe better there?", frame: "reason", replace: "", lead: "" }] });
  // Point 1 is fixed (judged by the full check of my whole text).
  const reply = await s.step(askModel, { key: "c-specific-example", action: "check_sentence", text: DAD });
  assert.strictEqual(reply.outcome, "correct");
  const view = s.view();
  const [, comment, accuracy] = view.points;
  // The marks: the words of the newest check, which are in my text now (the old ones are not).
  assert.strictEqual(comment.quote, "while walking in the streets");
  assert.strictEqual(accuracy.quote, "less respiratory illnesses");
  assert.ok(DAD.includes(comment.quote) && DAD.includes(accuracy.quote));
  assert.ok(!DAD.includes("leading to less respiratory ilnesses"), "the first check's words are gone from my text");
  // The slips point lists the newest check's slips, not "'As result' has no article" (already fixed).
  assert.strictEqual(accuracy.key, "slips");
  assert.deepStrictEqual(accuracy.turns, [{ who: "coach", text: "One small slip. Fix it in your text, then check.", list: [{ quote: "less respiratory illnesses", line: "'illnesses' is a plural noun you can count, but 'less' is used only with uncountable nouns." }] }]);
  // Opening point 2: the full check's own reason, about the dad's sentence; its questions come first.
  // My text has no comment yet (the check's words for it are in my example, my last sentence): the
  // comment is a NEW sentence after the example, and my text already has 3 sentences, so the coach
  // names the one that does no job for this skill (2026-10-22: I added the comment to my example
  // sentence, and the paragraph kept growing).
  await s.step(askModel, { key: "c-comment", action: "start" });
  const room = "This task is 2-3 sentences and you have three. ‘As a result, the city will…’ does no job for this skill: take it out to make room.";
  assert.deepStrictEqual(chat(s), ["coach: No sentence after 'while walking in the streets' says what the dad's case proves for your point, or why. […breathing while walking in the streets. This shows that ___ because ___.] (keep note) {" + room + "}"]);
  assert.strictEqual(s.state().sentence, "For example because the air is cleaner people will not have many allergies, as my dad who lives in London in an area full of trees, reports better breathing while walking in the streets.");
  assert.strictEqual(s.state().frameKind, "proves");
  assert.ok(s.state().parts.every((p) => !p.ok), "no part of a comment is there yet");
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  assert.strictEqual(chat(s).at(-1), "coach: What does your dad's experience show about planting trees?");
  // A good answer: it goes in the new sentence's gap, and the room line comes again.
  const yes = fakeModel({ coach_answer: [{ answered: "yes", says: "", question: "", after: "" }] });
  await s.step(yes.askModel, { key: "c-comment", action: "answer", answer: "trees clean the air, so people get sick less" });
  assert.strictEqual(chat(s).at(-1), "coach: Good idea. Write it as a new sentence, in the gap. […breathing while walking in the streets. This shows that ___ because ___.] {" + room + "}");
  // Unchanged text: the coach says where the new sentence goes.
  const same = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: DAD });
  assert.strictEqual(same.outcome, "same");
  assert.strictEqual(same.feedback, "Add your new sentence right after ‘…walking in the streets’, then check.");
});

test("live trees example: a point opened on the old words before this fix starts again on the newest full check", async () => {
  const result = treesExampleResult();
  result.coach = {
    calls: 12, text: DAD, keepNoteShown: true, extra: [],
    checked: { text: DAD, notes: [], result: dadCheck(), passed: false },
    points: {
      "c-specific-example": { stage: "done", turns: [{ who: "coach", text: "That works." }], rules: 2 },
      "c-comment": {
        stage: "ask", rung: 0, misses: 0, pool: [], asked: [], question: "", line: "", missing: 1, directions: null, direction: "", answer: "", frameKind: "reason", anchor: null, feedback: "", explained: [], rules: 2,
        parts: [{ name: "What changed", called: "what changed", ok: true, has: "better air quality" }, { name: "Why", called: "the why", ok: false, has: "" }],
        sentence: "As result, the city will have a better air quality, leading to less respiratory ilnesses.",
        turns: [{ who: "coach", text: "Your sentence says what changed (‘better air quality’) but not the why.", ending: { mine: "…quality, leading to less respiratory ilnesses", added: ", because ___" } }],
      },
      "c-accuracy": { stage: "fix", feedback: "", explained: [] },
    },
  };
  const s = session(result, SKILL, TREES);
  const view = s.view();
  assert.deepStrictEqual(view.points[1].turns, [], "the old opening is not replayed");
  assert.strictEqual(view.points[1].quote, "while walking in the streets");
  assert.strictEqual(view.points[2].quote, "less respiratory illnesses");
  const { askModel } = fakeModel({});
  await s.step(askModel, { key: "c-comment", action: "start" });
  assert.match(chat(s)[0], /^coach: No sentence after 'while walking in the streets'/);
});

// ---- "Show me the answer" (22 Oct): stuck on a point, I can see the answer; a pass then does not count ----

test("stuck after two not-yet checks of an idea point: the coach offers the answer, written by the stronger model, once", async () => {
  const notYet = (words) => checked({ comment: { verdict: "not_yet", evidence: words, reason: "'" + words + "' does not say what the calls prove.", questions: ["What do the calls prove about technology?"] } });
  const s = session(grandfatherResult(), SKILL, WRITING, [notYet("made him feel ok"), notYet("made him feel fine")]);
  const { askModel, calls } = fakeModel({ coach_answer_shown: [{ sentence: "This suggests that technology has not only improved his life but also given him back a sense of closeness to his son.", why: "It names what changed for him: he feels close to his son again." }] });
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "show_answer" }), (e) => e.status === 409, "not stuck yet: no answer");
  await s.step(askModel, { key: "c-comment", action: "check_sentence", text: WRITING.replace("gave him reminiscence", "made him feel ok") });
  assert.strictEqual(s.view().points[0].stuck, false, "one not yet is not stuck");
  await s.step(askModel, { key: "c-comment", action: "check_sentence", text: WRITING.replace("gave him reminiscence", "made him feel fine") });
  assert.strictEqual(s.view().points[0].stuck, true);
  const reply = await s.step(askModel, { key: "c-comment", action: "show_answer" });
  assert.strictEqual(reply.answer.sentence, "This suggests that technology has not only improved his life but also given him back a sense of closeness to his son.");
  const shown = calls.find((c) => c.purpose === "coach_answer_shown");
  assert.strictEqual(shown.model, "claude-sonnet-5-5");
  assert.ok(shown.user.includes("What the check says is missing: 'made him feel fine' does not say what the calls prove."), "the newest full check's note");
  assert.ok(shown.user.includes("made him feel fine"), "my text as it is now");
  const turns = s.view().points[0].turns;
  assert.deepStrictEqual(turns.slice(-2).map((t) => t.who + ": " + t.text), ["you: Show me the answer.", "coach: Here is one way to say it:"]);
  assert.deepStrictEqual(turns.at(-1).answer, reply.answer);
  assert.strictEqual(s.ctx.result.coach.answers, 1, "the try counts it: after more than 2 answers on a task, a pass does not count");
  assert.strictEqual(turns.at(-1).used, 1);
  assert.strictEqual(turns.at(-1).free, 2);
  // Shown once: the point is no longer "stuck", and I write it in my own words and check as usual.
  assert.strictEqual(s.state().stage, "frame");
  assert.strictEqual(s.view().points[0].stuck, false);
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "show_answer" }), (e) => e.status === 409);
});

test("stuck after two 'I don't know': the answer is offered too; an answer that breaks the rules twice is an error, nothing saved", async () => {
  const s = session();
  const { askModel } = fakeModel({ coach_ask_yourself: [{ hint: "What were the years without calls like for him?" }], coach_answer_shown: [{ sentence: "Too short.", why: "" }] });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  assert.strictEqual(s.view().points[0].stuck, false);
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  assert.strictEqual(s.view().points[0].stuck, true);
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "show_answer" }), (e) => e.status === 502);
  assert.strictEqual(s.ctx.result.coach.answers, 0);
  assert.strictEqual(isStuck({ stage: "done", rung: 3 }), false);
  assert.strictEqual(isStuck({ stage: "ask", notYets: 2, answer: { sentence: "x" } }), false);
});

// 22 Oct (live bug, owner's attempt 123): my own typed answer to a coach question was saved in the same
// field as the answer the coach shows (state.answer), so after I had typed one, "Show me the answer"
// never appeared and the route refused it. The shown answer has its own field now (state.shown).
const SHOWN_ANSWER = { sentence: "This suggests that technology has not only improved his life but also given him back a sense of closeness to his son.", why: "It names what changed for him: he feels close to his son again." };
// The same answer as the coach shows it: in place of my comment sentence (it keeps most of its words).
const SHOWN_PLACED = {
  ...SHOWN_ANSWER,
  replaces: "This suggests that technology has not only improved his life but also gave him reminiscence.",
  where: "Put it in place of your sentence ‘This suggests that technology has not…’.",
};

test("I typed my own answer, then pressed 'I don't know': I am stuck, the answer is offered and shown; then it is not offered again", async () => {
  const s = session();
  const { askModel } = fakeModel({
    coach_answer: [{ answered: "no", says: "", question: "How does he feel after a call?" }],
    coach_ask_yourself: [{ hint: "What were the years without calls like for him?" }],
    coach_answer_shown: [SHOWN_ANSWER],
  });
  await s.step(askModel, { key: "c-comment", action: "start" });
  assert.strictEqual(s.view().points[0].stuck, false, "the first card asks nothing yet: not stuck");
  await s.step(askModel, { key: "c-comment", action: "dont_know" }); // the coach asks its question
  await s.step(askModel, { key: "c-comment", action: "answer", answer: "trees help absorb particles" });
  assert.strictEqual(s.state().answer, "trees help absorb particles", "my typed answer is saved as mine");
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  assert.strictEqual(s.state().answer, "trees help absorb particles");
  assert.strictEqual(isStuck(s.state()), true, "my typed answer must not hide the link");
  assert.strictEqual(s.view().points[0].stuck, true);
  const reply = await s.step(askModel, { key: "c-comment", action: "show_answer" });
  assert.deepStrictEqual(reply.answer, SHOWN_PLACED);
  // The shown answer is in its own field; my typed answer is untouched.
  assert.deepStrictEqual(s.state().shown, SHOWN_PLACED);
  assert.strictEqual(s.state().answer, "trees help absorb particles");
  assert.strictEqual(s.ctx.result.coach.answers, 1);
});

test("after the answer was shown: not stuck any more, and a second 'Show me the answer' is refused", async () => {
  const s = session();
  const { askModel, calls } = fakeModel({
    coach_answer: [{ answered: "no", says: "", question: "How does he feel after a call?" }],
    coach_ask_yourself: [{ hint: "What were the years without calls like for him?" }],
    coach_answer_shown: [SHOWN_ANSWER],
  });
  await s.step(askModel, { key: "c-comment", action: "start" });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "answer", answer: "trees help absorb particles" });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "show_answer" });
  assert.strictEqual(isStuck(s.state()), false);
  assert.strictEqual(s.view().points[0].stuck, false);
  const before = calls.length;
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "show_answer" }), (e) => e.status === 409);
  assert.strictEqual(calls.length, before, "a refused answer costs no call");
  assert.strictEqual(s.ctx.result.coach.answers, 1, "and is not counted");
  // More "I don't know" presses do not bring the link back either.
  assert.strictEqual(isStuck({ stage: "frame", rung: 5, notYets: 3, answer: "mine", shown: SHOWN_ANSWER }), false);
});

test("a chat saved before the fix: the shown answer was in state.answer, with a coach turn that carries it: still counts as shown", async () => {
  const s = session();
  const { askModel } = fakeModel({});
  await s.step(askModel, { key: "c-comment", action: "start" });
  const saved = s.ctx.result.coach.points["c-comment"];
  // The old shape: no `shown`; `answer` holds the shown answer (or, after my own answer, my text was overwritten by it).
  delete saved.shown;
  saved.rung = 3;
  saved.answer = SHOWN_ANSWER;
  saved.turns.push({ who: "you", text: "Show me the answer." }, { who: "coach", text: "Here is one way to say it:", answer: SHOWN_ANSWER, used: 1, free: 2 });
  assert.strictEqual(isStuck(s.state()), false);
  assert.strictEqual(s.view().points[0].stuck, false);
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "show_answer" }), (e) => e.status === 409);
  // Only the coach turn is enough too (my typed answer is a string in `answer`), and a typed answer alone is not.
  assert.strictEqual(isStuck({ stage: "ask", rung: 3, answer: "trees help absorb particles", turns: [{ who: "coach", text: "Here is one way to say it:", answer: SHOWN_ANSWER }] }), false);
  assert.strictEqual(isStuck({ stage: "ask", rung: 3, answer: "trees help absorb particles", turns: [{ who: "coach", text: "A question?" }, { who: "you", text: "trees help absorb particles" }] }), true);
});

test("the live shape (stage reveal, rung 5, my typed answer, no coach answer turn) is stuck, the page model says so, and the answer is shown", async () => {
  const s = session();
  const { askModel } = fakeModel({ coach_answer_shown: [SHOWN_ANSWER] });
  await s.step(askModel, { key: "c-comment", action: "start" });
  const saved = s.ctx.result.coach.points["c-comment"];
  Object.assign(saved, { stage: "reveal", rung: 5, notYets: 0, answer: "trees help absorb particles" });
  delete saved.shown;
  assert.ok(!saved.turns.some((t) => t.who === "coach" && t.answer), "no answer was ever shown");
  assert.strictEqual(isStuck(s.state()), true);
  const point = s.view().points[0];
  assert.strictEqual(point.stuck, true);
  assert.strictEqual(point.state.stage, "reveal");
  const reply = await s.step(askModel, { key: "c-comment", action: "show_answer" });
  assert.deepStrictEqual(reply.answer, SHOWN_PLACED);
  assert.strictEqual(s.view().points[0].stuck, false);
  assert.strictEqual(s.state().answer, "trees help absorb particles");
});

test("Show me the answer uses the check's own hidden answer (its questions were made from it), with no AI call", async () => {
  const result = grandfatherResult();
  result.verdicts[2].answer = "This suggests that technology has not only improved his life but also given him back a sense of closeness to his son.";
  const s = session(result);
  const { askModel, calls } = fakeModel({});
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  // The ladder asked the check's two questions, in order.
  assert.deepStrictEqual(chat(s).filter((l) => l.startsWith("coach: ") && l.endsWith("?")), ["coach: In plain words, what changed for your grandfather?", "coach: How does he feel after a call?"]);
  const reply = await s.step(askModel, { key: "c-comment", action: "show_answer" });
  assert.strictEqual(reply.answer.sentence, result.verdicts[2].answer);
  assert.ok(!calls.some((c) => c.purpose === "coach_answer_shown"), "no call: the check's answer");
  // After a not-yet check on a new text, the answer comes from that newest full check.
  const t = session(grandfatherResult(), SKILL, WRITING, [checked({ comment: { verdict: "not_yet", evidence: "made him feel ok", reason: "'feel ok' says nothing exact.", answer: "This suggests that technology has not only improved his life but also made him feel close to his son again.", questions: ["What changed for him?"] } })]);
  await t.step(askModel, { key: "c-comment", action: "check_sentence", text: WRITING.replace("gave him reminiscence", "made him feel ok") });
  await t.step(askModel, { key: "c-comment", action: "check_sentence", text: WRITING.replace("gave him reminiscence", "made him feel okay") });
  const second = await t.step(askModel, { key: "c-comment", action: "show_answer" });
  assert.strictEqual(second.answer.sentence, "This suggests that technology has not only improved his life but also made him feel close to his son again.");
});

// ---- Live tries 123 and 124 (22 Oct, evening): "the coach does not know the skill; the paragraph keeps getting bigger" ----

const { placeAnswer, smallEdit } = require("../coach");

const SLEEP = "Sleep deprivation is a common phenomenon among youth. As a result, young people suffer from mental fatigue, leading to low perfomance in daily life.";
const SLEEP_MAY = "Sleep deprivation is a common phenomenon among youth. As a result, young people suffer from mental fatigue, which may lead to low performance in daily life.";

// The try's own check of SLEEP (live try 124): the chain is right, only its strength is not yet.
function sleepResult() {
  return {
    verdicts: [
      { id: "chain", verdict: "met", evidence: "As a result, young people suffer from mental fatigue, leading to low perfomance", reason: "'mental fatigue' leads on to a second, new result.", fault: "", questions: [] },
      { id: "varied", verdict: "met", evidence: "As a result, young people suffer from mental fatigue, leading to low perfomance", reason: "Two different links.", fault: "", questions: [] },
      { id: "logical", verdict: "met", evidence: "young people suffer from mental fatigue, leading to low perfomance", reason: "Fatigue makes 'low perfomance' likely.", fault: "", questions: [] },
      { id: "strength", verdict: "not_yet", evidence: "suffer from mental fatigue, leading to low perfomance", reason: "Both links are stated as certain: no word like 'may' or 'often'.", fault: "", questions: [] },
      { id: "accuracy", verdict: "met", evidence: "leading to low perfomance in daily life", reason: "Only one spelling slip.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    summary: "Show how strong a link is.",
  };
}

// The live full check of SLEEP_MAY: 'may' is there now, but the SAME chain is suddenly a jump.
function sleepMayCheck() {
  return checked({
    strength: { verdict: "met", evidence: "may lead to low performance", reason: "'may' shows the link is possible, not certain." },
    logical: {
      verdict: "not_yet", evidence: "which may lead to low performance in daily life", fault: "jump",
      reason: "Nothing explains how 'mental fatigue' makes performance low; a reader still wonders what tired young people cannot do.",
      questions: ["What does mental fatigue make hard for them?", "What goes wrong at school because of that?"],
    },
  }, sleepResult());
}

test("live try 124: adding 'may' (a wording fix) never brings back a thinking point the check had called right; the text passes", async () => {
  const s = session(sleepResult(), CHAIN, SLEEP, [sleepMayCheck()]);
  const { askModel } = fakeModel({});
  assert.deepStrictEqual(s.view().points.map((p) => p.key), ["c-strength"]);
  const reply = await s.step(askModel, { key: "c-strength", action: "check_sentence", text: SLEEP_MAY });
  assert.strictEqual(reply.outcome, "correct");
  assert.strictEqual(reply.followed, undefined, "no 'One more point'");
  assert.deepStrictEqual(s.fullChecks, [SLEEP_MAY]);
  const view = s.view();
  assert.strictEqual(view.current, -1);
  assert.strictEqual(view.passed, true, "the pass is worked out again from the kept verdict");
  const logical = s.ctx.result.coach.checked.result.verdicts.find((v) => v.id === "logical");
  assert.strictEqual(logical.verdict, "met");
  assert.strictEqual(logical.kept, true);
  assert.strictEqual(s.ctx.result.coach.checked.passed, true, "Check my sentences reuses this very check");
});

test("a 'wording fix' that adds a whole sentence is not small: the check's new verdict stands ('One more point'), and the coach says where the new step goes", async () => {
  const more = SLEEP_MAY + " Many of them fall asleep in class.";
  const s = session(sleepResult(), CHAIN, SLEEP, [sleepMayCheck()]);
  const reply = await s.step(fakeModel({}).askModel, { key: "c-strength", action: "check_sentence", text: more });
  assert.strictEqual(reply.outcome, "correct");
  assert.deepStrictEqual(reply.followed, ["c-logical"]);
  assert.strictEqual(chat(s, "c-logical")[0], "coach: One more point: nothing explains how 'mental fatigue' makes performance low; a reader still wonders what tired young people cannot do. What does mental fatigue make hard for them?");
  // A good answer: the model says where it goes (my own words, checked by code), so the new step goes
  // between the two steps it links, never at the end.
  const yes = fakeModel({ coach_answer: [{ answered: "yes", says: "", question: "", after: "suffer from mental fatigue" }] });
  await s.step(yes.askModel, { key: "c-logical", action: "answer", answer: "they cannot concentrate in class" });
  assert.strictEqual(chat(s, "c-logical").at(-1), "coach: Good idea. Write it into your text right after ‘suffer from mental fatigue’, as a new step.");
  // The prompt knew the task and its length, and which parts are already right.
  const user = yes.calls.find((c) => c.purpose === "coach_answer").user;
  assert.match(user, /The task: Write 2-3 sentences explaining a chain of causes and effects about /);
  assert.match(user, /Length of this task: 2-3 sentences, 25-90 words\./);
  assert.match(user, /- Show at least two steps: already right; keep it as it is/);
  assert.match(user, /- Each step leads to the next: not yet/);
});

test("the place of a good answer must be my own words: made-up words are never shown, the old line stays", async () => {
  const more = SLEEP_MAY + " Many of them fall asleep in class.";
  const s = session(sleepResult(), CHAIN, SLEEP, [sleepMayCheck()]);
  await s.step(fakeModel({}).askModel, { key: "c-strength", action: "check_sentence", text: more });
  const yes = fakeModel({ coach_answer: [{ answered: "yes", says: "", question: "", after: "suffer from tiredness" }] });
  await s.step(yes.askModel, { key: "c-logical", action: "answer", answer: "they cannot concentrate" });
  assert.strictEqual(chat(s, "c-logical").at(-1), "coach: Good idea. Now write it in your sentence.");
});

test("smallEdit: a few words changed in the same sentences is small; a new sentence or a rewrite is not", () => {
  assert.strictEqual(smallEdit(SLEEP, SLEEP_MAY), true);
  assert.strictEqual(smallEdit(SLEEP, SLEEP_MAY + " Many of them fall asleep in class."), false);
  assert.strictEqual(smallEdit(SLEEP, "Sleep deprivation is a common phenomenon among youth. Because of this, students and workers lose focus during the day, so their marks and work slowly get worse."), false);
});

// The live try 124 after my second answer: the coach's answer ended with my own words.
const SLEEP_SECOND = "As a result, young people suffer from mental fatigue, which may lead to low performance in daily life because a mentally fatigue person cannot communicate correctly.";
const SLEEP_LONG = "Sleep deprivation is a common phenomenon among youth. " + SLEEP_SECOND;
const SLEEP_ANSWER = "A tired person struggles to follow conversations and explain ideas, so misunderstandings pile up at school or work, which is why mental fatigue may lead to low performance in daily life.";
const DAD_LAST = "For example because the air is cleaner people will not have many allergies, as my dad who lives in London in an area full of trees, reports better breathing while walking in the streets.";

test("placeAnswer: the answer that repeated my own ending takes the place of that sentence, never sits after it", () => {
  assert.deepStrictEqual(placeAnswer(SLEEP_LONG, SLEEP_SECOND, SLEEP_ANSWER), { replaces: SLEEP_SECOND, where: "Put it in place of your sentence ‘As a result, young people suffer…’." });
  // A new sentence that copies nothing goes right after the sentence the point is about.
  assert.deepStrictEqual(placeAnswer(DAD, DAD_LAST, "This shows that trees make city air healthier because their leaves catch dust."), {
    after: DAD_LAST,
    where: "Add it as a new sentence right after ‘…walking in the streets’.",
  });
  // An answer that says again what two of my sentences say cannot go in without a repeat.
  assert.strictEqual(placeAnswer(SLEEP_LONG, SLEEP_SECOND, "Sleep deprivation is a common phenomenon among youth, so young people suffer from mental fatigue, which may lead to low performance in daily life."), null);
});

test("Show me the answer: the check's own answer that cannot go in without a repeat is not shown; the task model writes one that says where it goes", async () => {
  const result = grandfatherResult();
  result.verdicts[2].answer = "Technology has improved the quality of life for older people, and this suggests that technology has not only improved his life but also given him closeness.";
  const s = session(result);
  const { askModel, calls } = fakeModel({ coach_answer_shown: [{ sentence: "The calls have made him feel close to his family again, because he no longer waits years for news.", replaces: "", why: "It says what the calls changed for him." }] });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  const reply = await s.step(askModel, { key: "c-comment", action: "show_answer" });
  const shown = calls.find((c) => c.purpose === "coach_answer_shown");
  assert.ok(shown, "the check's answer repeated two of my sentences, so a new one was written");
  assert.strictEqual(reply.answer.where, "Add it as a new sentence right after ‘…also gave him reminiscence’.");
  assert.match(shown.user, /Length of this task: 2-3 sentences, 25-90 words\./);
  assert.ok(shown.schema.required.includes("replaces"));
});

test("a comment that is missing: the opening says to add ONE new sentence after the example, with the comment frame (live try 123)", async () => {
  const result = treesExampleResult();
  // The first check of live try 123: point and example right, no comment after the example.
  Object.assign(result.verdicts.find((v) => v.id === "specific-example"), { verdict: "met", evidence: "my dad who lives in London in an area full of trees, reports better breathing while walking in the streets", reason: "A person, a place, what he notices.", fault: "", questions: [] });
  Object.assign(result.verdicts.find((v) => v.id === "comment"), { verdict: "not_yet", evidence: "while walking in the streets", reason: "No sentence follows the example to say what 'better breathing' proves about trees and why.", fault: "", questions: ["What does your dad's case show about trees?"] });
  const s = session(result, SKILL, DAD);
  const { askModel } = fakeModel({ coach_parts: [{ parts: [{ ok: true, has: "better breathing" }, { ok: false, has: "" }], question: "Why does he breathe better there?", frame: "reason", replace: "", lead: "" }] });
  await s.step(askModel, { key: "c-comment", action: "start" });
  const line = chat(s).at(-1);
  assert.match(line, /^coach: Your example has no comment after it yet\. Add one new sentence after it: \[…breathing while walking in the streets\. This shows that ___ because ___\.\]/);
  assert.match(line, /\{This task is 2-3 sentences and you have three\. ‘As a result, the city will…’ does no job for this skill: take it out to make room\.\}$/);
  assert.ok(!/says what changed/.test(line), "'better breathing' is the example, not a comment");
});

// ---- The shown answer is MY sentence plus a small piece (23 Oct) ----
// My live tries 22-23 Oct: the hidden and the shown answers were showcase sentences two levels above a B2
// learner ("This showed me that something as ordinary as eating follows local custom, so travel makes us
// question habits we assumed were universal, ..."). Code now checks every shown answer (answerProblem()).

const TRAVEL = "Travelling not only broadens our understanding of the world but also exposes us to different cultures and traditions. For example, when I travelled to China last year, I discovered that chopsticks are commonly used for eating, which was unfamiliar to me at the time. This experience helped me realise that everyday habits can vary significantly across cultures. Ultimately, travelling broadens our horizons by challenging our assumptions and giving us a deeper appreciation of the diverse ways in which people live.";
const TRAVEL_EXAMPLE = "For example, when I travelled to China last year, I discovered that chopsticks are commonly used for eating, which was unfamiliar to me at the time.";
const TRAVEL_COMMENT = "This experience helped me realise that everyday habits can vary significantly across cultures.";
// My own comment sentence plus a small piece (7 new words), and a showcase sentence of the kind that went wrong.
const SMALL_STEP = "This experience helped me realise that everyday habits can vary significantly across cultures, because each place develops its own customs.";
const SHOWCASE = "This showed me that something as ordinary as eating follows local custom, so travel makes us question habits we assumed were universal.";
const NEW_SENTENCE = "A small habit like eating with chopsticks shows how different daily life can be in another country.";
const LONG_NEW_SENTENCE = "A small habit like eating with chopsticks shows how different daily life can be in another country, and why travelling makes us question what we thought was normal everywhere.";

// The fast check's answer for the travel text, with the comment not yet and `answer` as its hidden answer.
function travelResult(answer = "") {
  return {
    verdicts: [
      { id: "point", verdict: "met", evidence: "Travelling not only broadens our understanding of the world", reason: "A clear point.", fault: "", questions: [] },
      { id: "specific-example", verdict: "met", evidence: "when I travelled to China last year, I discovered that chopsticks are commonly used for eating", reason: "The writer, a place, a time and what they noticed.", fault: "", questions: [] },
      {
        id: "comment", verdict: "not_yet", evidence: "everyday habits can vary significantly across cultures", reason: "'everyday habits can vary' does not say why the chopsticks matter.", fault: "restates_point",
        questions: ["What did the chopsticks show you about habits?", "Why do habits differ between places?"], ...(answer ? { answer } : {}),
      },
      { id: "accuracy", verdict: "met", evidence: "Ultimately, travelling broadens our horizons", reason: "Controlled.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    summary: "Not yet.",
  };
}

// A session on the travel text where I am stuck on the comment (two "I don't know"), ready to ask for the answer.
async function stuckOnTravel(answer, writtenAnswers) {
  const s = session(travelResult(answer), SKILL, TRAVEL);
  const model = fakeModel({ coach_answer_shown: writtenAnswers });
  await s.step(model.askModel, { key: "c-comment", action: "dont_know" });
  await s.step(model.askModel, { key: "c-comment", action: "dont_know" });
  assert.strictEqual(s.view().points.find((p) => p.key === "c-comment").stuck, true);
  return { s, ...model };
}

test("answerProblem: a shown answer is my own sentence plus a small piece, or ONE short new sentence", () => {
  const rewrite = { replaces: TRAVEL_COMMENT };
  const added = { after: TRAVEL_EXAMPLE };
  assert.strictEqual(answerProblem(SMALL_STEP, rewrite), "", "all 13 of my words kept, 7 new ones");
  assert.strictEqual(answerProblem(NEW_SENTENCE, added), "", "a new sentence of 17 words");
  // The showcase sentence keeps 4 of my 13 words (at least 8 are needed) ...
  assert.strictEqual(answerProblem(SHOWCASE, rewrite), "it keeps only 4 of the 13 words of the sentence it replaces: keep at least 8, in the same order");
  // ... and as a new sentence it is 22 words, two over the limit.
  assert.strictEqual(answerProblem(SHOWCASE, added), "a new sentence has at most 20 words, this one has 22");
  assert.strictEqual(answerProblem(LONG_NEW_SENTENCE, added), "a new sentence has at most 20 words, this one has 29");
  // My sentence kept whole, but 15 new words on top: at most 12.
  assert.strictEqual(
    answerProblem("This experience helped me realise that everyday habits can vary significantly across cultures, because every community slowly builds its own tools, manners, rules and customs over many generations.", rewrite),
    "it adds or replaces 15 words: at most 12"
  );
  // Exactly the limits are fine: 12 new words on my 13, a new sentence of 20 words.
  assert.strictEqual(answerProblem("This experience helped me realise that everyday habits can vary significantly across cultures, because each place builds its own tools, manners and rules.", rewrite), "");
  assert.strictEqual(answerProblem("A small habit like eating with chopsticks shows how different daily life can be in another country, which surprised me.", added), "");
  assert.match(answerProblem("Too short.", added), /fewer than 3 words/);
  assert.strictEqual(MIN_KEPT_SHARE, 0.6);
  assert.strictEqual(MAX_NEW_WORDS, 12);
  assert.strictEqual(MAX_NEW_SENTENCE_WORDS, 20);
});

test("Show me the answer: the check's own-sentence answer (my sentence plus a small piece) is shown at once, with no AI call", async () => {
  const { s, askModel, calls } = await stuckOnTravel(SMALL_STEP, [{ sentence: "never used", replaces: "", why: "" }]);
  const reply = await s.step(askModel, { key: "c-comment", action: "show_answer" });
  assert.strictEqual(reply.answer.sentence, SMALL_STEP);
  assert.strictEqual(reply.answer.replaces, TRAVEL_COMMENT);
  assert.strictEqual(reply.answer.where, "Put it in place of your sentence ‘This experience helped me realise that…’.");
  assert.ok(!calls.some((c) => c.purpose === "coach_answer_shown"), "no call: the check's answer");
});

test("Show me the answer: the check's showcase answer is not shown; the task model writes my sentence plus a small piece, and the rejection is logged", async () => {
  const written = { sentence: SMALL_STEP, replaces: TRAVEL_COMMENT, why: "It adds the reason: each place has its own customs." };
  const { s, askModel, calls } = await stuckOnTravel(SHOWCASE, [written]);
  const reply = await s.step(askModel, { key: "c-comment", action: "show_answer" });
  assert.strictEqual(calls.filter((c) => c.purpose === "coach_answer_shown").length, 1, "the hidden answer was too big, so the task model wrote one");
  assert.strictEqual(reply.answer.sentence, SMALL_STEP);
  assert.strictEqual(reply.answer.replaces, TRAVEL_COMMENT);
  assert.strictEqual(reply.answer.why, written.why);
  const rejected = listUsage(1, "2000-01-01T00:00:00.000Z").filter((r) => r.name === "coach_rejected" && r.details.purpose === "coach_answer_from_check").at(-1);
  assert.match(rejected.details.problem, /a new sentence has at most 20 words, this one has 22/);
});

test("Show me the answer: the task model's prompt says my words, 60%, at most 12 new words, plain words and 20 words for a new sentence", async () => {
  const { s, askModel, calls } = await stuckOnTravel("", [{ sentence: SMALL_STEP, replaces: TRAVEL_COMMENT, why: "It adds the reason." }]);
  await s.step(askModel, { key: "c-comment", action: "show_answer" });
  const system = calls.find((c) => c.purpose === "coach_answer_shown").system;
  assert.match(system, /THEIR OWN sentence with the smallest change/);
  assert.match(system, /the lowest C1 band is enough/);
  assert.match(system, /keep at least 60% of its words in the same order, and add or replace at most 12 words/);
  assert.match(system, /plain words a B2 learner knows: no rare, literary or showy words/);
  assert.match(system, /ONE new sentence of at most 20 plain words/);
  assert.match(system, /The <language> rules at the end are for the "why" line only/);
  assert.ok(!/at most 35 words|in natural C1 English, honest/.test(system), "the showcase wording is gone");
});

test("Show me the answer: a showcase answer from the task model is asked for once more, told why; the second one is shown", async () => {
  const { s, askModel, calls } = await stuckOnTravel("", [
    { sentence: SHOWCASE, replaces: TRAVEL_COMMENT, why: "It makes the lesson sharper." },
    { sentence: SMALL_STEP, replaces: TRAVEL_COMMENT, why: "It adds the reason." },
  ]);
  const reply = await s.step(askModel, { key: "c-comment", action: "show_answer" });
  const written = calls.filter((c) => c.purpose === "coach_answer_shown");
  assert.strictEqual(written.length, 2, "one retry");
  assert.ok(!written[0].user.includes("was rejected"));
  assert.match(written[1].user, /Your sentence was rejected \(it keeps only 4 of the 13 words of the sentence it replaces: keep at least 8, in the same order\)\. Write it again by the rules: keep their own words/);
  assert.strictEqual(reply.answer.sentence, SMALL_STEP);
  assert.strictEqual(s.ctx.result.coach.answers, 1);
});

test("Show me the answer: two answers that are not my sentence plus a small piece are the error, and nothing is counted or shown", async () => {
  const { s, askModel, calls } = await stuckOnTravel("", [{ sentence: SHOWCASE, replaces: TRAVEL_COMMENT, why: "x" }, { sentence: LONG_NEW_SENTENCE, replaces: "", why: "x" }]);
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "show_answer" }), (e) => e.status === 502 && /could not write the answer just now/.test(e.message));
  assert.strictEqual(calls.filter((c) => c.purpose === "coach_answer_shown").length, 2);
  assert.strictEqual(s.ctx.result.coach.answers, 0);
  assert.strictEqual(s.state().shown, null);
});

test("Show me the answer: when the part is missing entirely, one short new sentence goes right after the sentence the point is about", async () => {
  const { s, askModel } = await stuckOnTravel(NEW_SENTENCE, []);
  const reply = await s.step(askModel, { key: "c-comment", action: "show_answer" });
  assert.strictEqual(reply.answer.sentence, NEW_SENTENCE);
  assert.strictEqual(reply.answer.replaces, undefined);
  assert.strictEqual(reply.answer.after.startsWith("This experience helped me realise"), true);
  assert.match(reply.answer.where, /^Add it as a new sentence right after ‘…/);
});

test("COACH_RULES: a chat opened under the rules before 23 Oct starts again (the old hidden answers and the stricter notes), a done point stays done", async () => {
  const s = session();
  const { askModel } = fakeModel({});
  await s.step(askModel, { key: "c-comment", action: "start" });
  const saved = s.ctx.result.coach.points["c-comment"];
  assert.strictEqual(saved.rules, COACH_RULES);
  assert.ok(s.view().points[0].turns.length > 0);
  saved.rules = COACH_RULES - 1;
  assert.deepStrictEqual(s.view().points[0].turns, [], "an old line is not replayed");
  await s.step(askModel, { key: "c-comment", action: "start" });
  assert.strictEqual(s.state().rules, COACH_RULES);
  s.ctx.result.coach.points["c-comment"].stage = "done";
  s.ctx.result.coach.points["c-comment"].rules = COACH_RULES - 1;
  assert.strictEqual(s.state().stage, "done");
});

// ---- Practice on a stuck point (2026-10-23): the offer, "Keep trying the task", and Ready ----

// A comment point that is stuck: two "I don't know"s (the second one makes it stuck).
async function stuckSession() {
  const s = session();
  const { askModel } = fakeModel({ coach_ask_yourself: [{ hint: "What were the years without calls like for him?" }] });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  return { s, askModel };
}
const offered = (s) => s.view().points[0].turns.filter((t) => t.offer);

test("a stuck point on a practice move gets the offer as its newest coach line, once, and it is not a saved line", async () => {
  const { s } = await stuckSession();
  const point = s.view().points[0];
  assert.strictEqual(point.stuck, true);
  assert.deepStrictEqual(point.practice, { offer: true, move: "so_what", title: "Say what your example proves" });
  assert.deepStrictEqual(point.turns.at(-1), { who: "coach", text: OFFER_LINE, offer: true });
  assert.strictEqual(offered(s).length, 1);
  assert.ok(!s.ctx.result.coach.points["c-comment"].turns.some((t) => t.offer), "computed for the view, never saved");
  // The first time it is made, the problem log gets one row; the practice note is saved without the offer line.
  assert.strictEqual(s.ctx.result.coach.points["c-comment"].practice.offered, true);
  assert.ok(listUsage(1, "2000-01-01").some((row) => row.name === "practice_offered" && row.taskId === "t-1" && row.details.itemId === "comment" && row.details.move === "so_what"));
});

test("no offer before the point is stuck or after the answer was shown; a stuck point of the move `point` now gets one", async () => {
  const s = session();
  const { askModel } = fakeModel({ coach_ask_yourself: [{ hint: "What were the years without calls like for him?" }], coach_answer_shown: [{ sentence: "This suggests that technology has not only improved his life but also given him a sense of closeness to his son.", why: "It names what changed." }] });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  assert.strictEqual(offered(s).length, 0, "one 'I don't know' is not stuck");
  assert.strictEqual(s.view().points[0].practice, undefined);
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "show_answer" });
  assert.strictEqual(offered(s).length, 0, "the answer was shown: not stuck any more");
  // The point item (move 'point') has practice since 24 Oct: stuck, it gets the offer like any other idea point.
  const result = checked({ point: { verdict: "not_yet", evidence: "Technology has improved the quality of life for older people.", reason: "It is only a topic." } });
  const p = session(result, SKILL, WRITING);
  const pointView = p.view().points.find((x) => x.key === "c-point");
  assert.strictEqual(pointView.move, "point");
  p.ctx.result.coach = { calls: 0, text: "", keepNoteShown: false, answers: 0, points: { "c-point": { ...p.state("c-point"), rung: 3, turns: [{ who: "coach", text: "x" }], rules: COACH_RULES } }, checked: null, extra: [] };
  assert.strictEqual(p.view().points.find((x) => x.key === "c-point").stuck, true);
  assert.deepStrictEqual(p.view().points.find((x) => x.key === "c-point").practice, { offer: true, move: "point", title: "Make a clear point" });
});

test("\"Keep trying the task\": the offer is gone for good, no call is made, and it cannot be pressed twice", async () => {
  const { s, askModel } = await stuckSession();
  const calls = s.ctx.result.coach.calls;
  await s.step(askModel, { key: "c-comment", action: "practice_keep" });
  assert.strictEqual(offered(s).length, 0);
  assert.strictEqual(s.view().points[0].practice, undefined);
  assert.strictEqual(s.ctx.result.coach.points["c-comment"].practice.kept, true);
  assert.strictEqual(s.ctx.result.coach.calls, calls, "no model call, no coach call counted");
  assert.strictEqual(s.view().points[0].stuck, true, "it is still stuck: 'Show me the answer' stays");
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "practice_keep" }), (e) => e.status === 409);
  // And not stuck yet: nothing to turn down.
  const fresh = session();
  await assert.rejects(fresh.step(fakeModel({}).askModel, { key: "c-comment", action: "practice_keep" }), (e) => e.status === 409);
});

test("a started practice is remembered on the point: no new offer, a note for the page; Ready starts the counters again", async () => {
  const { s } = await stuckSession();
  changePractice(s.ctx.result, "c-comment", (state) => rememberPractice(state, 42));
  assert.deepStrictEqual(s.view().points[0].practice, { setId: 42, ready: false });
  assert.strictEqual(offered(s).length, 0);
  assert.strictEqual(s.view().points[0].stuck, true);
  const before = s.state().turns.length;
  assert.strictEqual(changePractice(s.ctx.result, "c-comment", finishPractice), true);
  const state = s.state();
  assert.deepStrictEqual([state.notYets, state.rung, state.misses, state.stage, state.question], [0, 0, 0, "frame", ""]);
  assert.deepStrictEqual(state.practice, { offered: true, setId: 42, ready: true });
  assert.deepStrictEqual(state.turns.slice(before), [{ who: "coach", text: AFTER_LINE }]);
  assert.strictEqual(s.view().points[0].stuck, false, "the counters start again");
  assert.deepStrictEqual(s.view().points[0].practice, { setId: 42, ready: true });
  // A second Ready is never offered again: the point keeps its note.
  assert.strictEqual(offered(s).length, 0);
});

test("practicePoint finds an idea point with its state and note; changePractice needs a saved chat", async () => {
  const { s } = await stuckSession();
  const found = practicePoint(SKILL, curriculum, s.ctx.result, "c-comment");
  assert.deepStrictEqual([found.point.key, found.point.move, found.stuck], ["c-comment", "so_what", true]);
  assert.strictEqual(found.practice.offered, true);
  assert.strictEqual(practicePoint(SKILL, curriculum, s.ctx.result, "c-nope"), null);
  assert.strictEqual(practicePoint(SKILL, curriculum, grandfatherResult(), "slips"), null, "a language or slips point is not an idea point");
  assert.strictEqual(changePractice(grandfatherResult(), "c-comment", () => {}), false, "nothing saved for the point yet");
  assert.strictEqual(changePractice(s.ctx.result, "c-unknown", () => {}), false);
});

test("the comment item needs one part: the opening line never says 'but not the why'", async () => {
  assert.strictEqual(ITEM_PARTS["c1-example-comment"].comment.length, 1);
  const s = session();
  await s.step(fakeModel({ coach_parts: [{ ...DEFAULT_PARTS, parts: [{ ok: true, has: "gave him reminiscence" }, { ok: false, has: "" }] }] }).askModel, { key: "c-comment", action: "start" });
  assert.ok(!chat(s).some((line) => /the why/.test(line)), chat(s).join(" | "));
});

// ---- Live try 136 (23 Oct): the coach follows my paragraph as it is now ----
// "But there is no such a phrase. Make sure the coach is up to date with the new paragraph." The coach
// helped me swap my example ('PE classes gave me a respite...') for the 20-rounds run. Then it said "One
// small slip" right above "Four slips, two allowed", "That works: no small slips left" with 'i'am' still
// in my text, and opened "One more point" in the words of a check of an older text. The texts, verdicts
// and reasons are the ones the live app saved (without the old Think first note in them).
const SPORT_FIRST = "The reason why doing sports at school is beneficial is that it is not only good for the body but also for the mind. For instance, when I was at school, PE classes gave me a respite from the mundane everyday lessons. Because after that I felt like iam ready to tackle more lessons. Thats why sports in school are important.";
const SPORT_RUN = "The reason why doing sports at school is beneficial is that it is not only good for the body but also for the mind. For instance, when I was a student at school, the PE etachers asked us to run 20 rounds rounds the stadium, and after that I felt like i'am ready to tackle more lessons. Thats why sports in school are important.";
const SPORT_SLIPS_FIXED = "The reason why doing sports at school is beneficial is that it is not only good for the body but also for the mind. For instance, when I was a student at school, the PE teacher asked us to run 20 rounds the stadium, and after that I felt like i'am ready to tackle more lessons. That's why sports in school are important.";

// The try's own check: the example is vague, the comment is right, four slips.
function sportFirstResult() {
  return {
    verdicts: [
      { id: "point", verdict: "met", evidence: "it is not only good for the body but also for the mind", reason: "Claims school sport helps both body and mind, so the point is clear.", fault: "", questions: [] },
      { id: "specific-example", verdict: "not_yet", evidence: "PE classes gave me a respite from the mundane everyday lessons", reason: "'PE classes' over all your school years gives no moment; a reader cannot tell what you did or when.", fault: "vague_example", questions: ["What exactly did you do in those PE classes?", "At what moment in your school day?"] },
      { id: "comment", verdict: "met", evidence: "after that I felt like iam ready to tackle more lessons", reason: "Says what changed for you: you felt ready for more lessons after PE.", fault: "", questions: [] },
      { id: "accuracy", verdict: "not_yet", evidence: "Because after that I felt like iam ready to tackle more lessons.", reason: "Four slips, two allowed: 'iam' is spelled wrong, 'Thats' has no apostrophe, 'Because...' is not a full sentence, and 'iam ready' is present after past 'felt'.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "The writing is about the benefits of doing sport at school." },
    other_issues: [],
    small_things: [],
    summary: "Not yet.",
  };
}

// The full check of my text with the run: the example works now, my comment went into the example
// sentence (so the comment is not yet), and four new slips.
function sportRunCheck() {
  const result = sportFirstResult();
  result.verdicts[1] = { id: "specific-example", verdict: "met", evidence: "the PE etachers asked us to run 20 rounds rounds the stadium", reason: "A PE teacher, a stadium and 20 rounds: a reader can picture it.", fault: "", questions: [] };
  result.verdicts[2] = { id: "comment", verdict: "not_yet", evidence: "Thats why sports in school are important.", reason: "It repeats the point and says nothing new about the run.", fault: "restates_point", questions: ["What does running do for you after sitting in lessons?"] };
  result.verdicts[3] = { id: "accuracy", verdict: "not_yet", evidence: "etachers", reason: "Four slips, two are allowed: 'etachers' spelling, 'rounds rounds' repeated word, 'i'am' wrong form, 'Thats' missing apostrophe.", fault: "", questions: [] };
  return result;
}

// The full check after my slips fix: two slips are left and allowed; the comment is still not yet, in
// this check's own words and questions.
function sportSlipsFixedCheck() {
  const result = sportRunCheck();
  result.verdicts[1].evidence = "the PE teacher asked us to run 20 rounds the stadium";
  result.verdicts[2] = { id: "comment", verdict: "not_yet", evidence: "That's why sports in school are important.", reason: "'That's why sports in school are important' repeats your point; nothing after the example says what the run did for you.", fault: "restates_point", questions: ["What did the run give you during the school day?", "Why did that help you with the next lessons?"] };
  result.verdicts[3] = { id: "accuracy", verdict: "met", evidence: "not only good for the body but also for the mind", reason: "Handles 'not only... but also' correctly; only two small slips, within the limit.", fault: "", questions: [] };
  result.other_issues = [
    { pattern: "other", title: "Missing preposition", quote: "20 rounds the stadium", explanation: "'rounds' and 'the stadium' need a preposition between them to show where the running happened." },
    { pattern: "spelling", title: "Wrong short form of 'I am'", quote: "i'am", explanation: "'i'am' has the apostrophe in the wrong place, and the pronoun 'i' needs a capital letter." },
  ];
  return result;
}

test("live try 136: the slips line counts the slips the accuracy line names ('Four small slips'), in the bubble and in the lead line", () => {
  const view = coachView({ skill: SKILL, curriculum, result: sportFirstResult(), writing: SPORT_FIRST });
  const slips = view.points.find((p) => p.key === "slips");
  assert.strictEqual(slips.turns[0].text, "Four small slips. Fix them all in your text, then check once.");
  assert.match(view.lead, /One idea to add, then four small slips\./);
});

test("live try 136: the coach follows my new paragraph: a true 'That works' for the slips, the list I was shown, and 'One more point' in the newest check's words", async () => {
  const s = session(sportFirstResult(), SKILL, SPORT_FIRST, [sportRunCheck(), sportSlipsFixedCheck()]);
  const { askModel } = fakeModel({});
  // 1. My new example: the full check says it works, and adds my comment as one more point (after the slips).
  const example = await s.step(askModel, { key: "c-specific-example", action: "check_sentence", text: SPORT_RUN });
  assert.strictEqual(example.outcome, "correct");
  assert.deepStrictEqual(example.followed, ["c-comment"]);
  let view = s.view();
  assert.strictEqual(view.points[view.current].key, "slips");
  // The slips I see now are the newest check's, counted as it counts them.
  const slipsNow = view.points[view.current];
  assert.deepStrictEqual(slipsNow.turns.map((t) => t.text), ["Four small slips. Fix them all in your text, then check once."]);
  assert.deepStrictEqual(slipsNow.turns[0].list.map((x) => x.quote), ["etachers"]);
  // The comment's line quotes none of my words ("It repeats the point"), so the coach says which words.
  assert.strictEqual(chat(s).at(0), "coach: One more point, about ‘Thats why sports in school are important’: it repeats the point and says nothing new about the run. What does running do for you after sitting in lessons?");

  // 2. My slips fix: no slip stops a pass now, but two are still there, and the coach says so with their list.
  const slips = await s.step(askModel, { key: "slips", action: "check_sentence", text: SPORT_SLIPS_FIXED });
  assert.strictEqual(slips.outcome, "correct");
  view = s.view();
  const done = view.points.find((p) => p.key === "slips");
  assert.deepStrictEqual(done.turns.map((t) => t.who + ": " + t.text), [
    "coach: Four small slips. Fix them all in your text, then check once.",
    "you: For instance, when I was a student at school, the PE teacher asked us to run 20 rounds the stadium, and after that I felt like i'am ready to tackle more lessons. That's why sports in school are important.",
    "coach: That works: no slip stops a pass now. Two small slips are still in your text, which is allowed. Fix them too if you can.",
  ]);
  // The first bubble still shows the list I was shown then ('etachers'...), not the try's first one ('Because...').
  assert.deepStrictEqual(done.turns[0].list.map((x) => x.quote), ["etachers"]);
  assert.deepStrictEqual(done.turns[2].list.map((x) => x.quote), ["20 rounds the stadium", "i'am"]);
  assert.deepStrictEqual(view.optional, [], "the chat already lists the two slips: not twice");

  // 3. The comment point follows the check of my paragraph as it is now: its words, its question, its text.
  assert.strictEqual(view.points[view.current].key, "c-comment");
  assert.deepStrictEqual(chat(s), ["coach: One more point: 'That's why sports in school are important' repeats your point; nothing after the example says what the run did for you. What did the run give you during the school day?"]);
  assert.strictEqual(view.points[view.current].quote, "That's why sports in school are important.");
  assert.strictEqual(s.ctx.result.coach.extra.find((e) => e.key === "c-comment").quote, "That's why sports in school are important.", "the saved point follows the newest check too");
  assert.ok(!JSON.stringify(view.points).includes("'Because...' is not a full sentence"), "the try's first slips list is not shown any more");
  // 4. "Check this sentence" with nothing changed for this point is not a try on it (my slip fixes are not).
  const same = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: SPORT_SLIPS_FIXED });
  assert.strictEqual(same.outcome, "same");
  assert.ok(!s.state().notYets, "no 'not yet' was counted");
  assert.deepStrictEqual(s.fullChecks, [SPORT_RUN, SPORT_SLIPS_FIXED], "no third full check");
});

test("a point a check added and I never worked on goes when a newer check of my paragraph finds it met", async () => {
  const fixedLater = sportSlipsFixedCheck();
  fixedLater.verdicts[2] = { id: "comment", verdict: "met", evidence: "after that I felt like i'am ready to tackle more lessons", reason: "Says what the run did for you.", fault: "", questions: [] };
  const s = session(sportFirstResult(), SKILL, SPORT_FIRST, [sportRunCheck(), fixedLater]);
  const { askModel } = fakeModel({});
  await s.step(askModel, { key: "c-specific-example", action: "check_sentence", text: SPORT_RUN });
  assert.deepStrictEqual(s.view().points.map((p) => p.key), ["c-specific-example", "slips", "c-comment"]);
  await s.step(askModel, { key: "slips", action: "check_sentence", text: SPORT_SLIPS_FIXED });
  const view = s.view();
  assert.deepStrictEqual(view.points.map((p) => p.key), ["c-specific-example", "slips"], "the comment point is gone");
  assert.strictEqual(view.current, -1);
  assert.strictEqual(view.passed, true);
});

test("a slips point saved before 23 Oct (no `opened`) still replays the list it opened with", () => {
  const result = sportFirstResult();
  result.coach = {
    calls: 2, text: SPORT_SLIPS_FIXED, points: {
      "c-specific-example": { stage: "done", turns: [{ who: "coach", text: "That works." }], rules: COACH_RULES },
      // The live shape: the list of the check of SPORT_RUN in `redo`, and no coach line with a list after it.
      slips: { stage: "done", feedback: "No small slips left.", explained: [], redo: { text: SPORT_RUN, slips: [{ quote: "etachers", line: "Four slips, two are allowed: 'etachers' spelling, 'rounds rounds' repeated word, 'i'am' wrong form, 'Thats' missing apostrophe." }] }, turns: [{ who: "you", text: "I fixed the slips." }, { who: "coach", text: "That works: no small slips left." }] },
    },
    checked: { text: SPORT_SLIPS_FIXED, notes: [], result: sportSlipsFixedCheck(), passed: false }, extra: [], answers: 0,
  };
  const slips = coachView({ skill: SKILL, curriculum, result, writing: SPORT_FIRST }).points.find((p) => p.key === "slips");
  assert.deepStrictEqual(slips.turns[0].list.map((x) => x.quote), ["etachers"]);
});
