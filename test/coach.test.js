// Tests for "Fix it together" (coach.js) with a FAKE small model: the order of the points, the
// verdict line, the yes / unclear / no answers, the "I don't know" ladder, the frame table, the
// checks on what the model writes, and "Check this sentence".
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { loadCurriculum } = require("../curriculum");
const {
  coachView, coachPoints, canCoach, runCoach, editedSentence, seeTheMove, isHabit, usedFrame, frameTemplate, frameAnchor, frameAction, cutReply, FRAME_KINDS_BY_MOVE, ITEM_PARTS, endingFor, leadLine,
  FRAMES, DIRECTIONS, RUNG_NAMES, MAX_COACH_CALLS, LAST_RUNG,
} = require("../coach");
const { questionProblem } = require("../think-questions");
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

// One coach step at a time: the saved dialogue goes into the result, like the route does.
function session(result = grandfatherResult(), skill = SKILL, writing = WRITING) {
  const ctx = { skill, curriculum, result, writing, topic: "technology helping older people", level: { targetLevel: "C1" }, userId: 1, taskId: "t-1", c1Text: "" };
  return {
    ctx,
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

test("the points come one at a time: idea items first, then accuracy, other issues and small things", () => {
  const result = grandfatherResult();
  result.other_issues = [{ pattern: "collocation_error", title: "Word partner", quote: "call his son", explanation: "A plain reason." }];
  result.small_things = [{ id: "final_punctuation", blocking: true, title: "End with a full stop", howToFix: "Add a full stop at the end." }, { id: "double_space", blocking: false, title: "x", howToFix: "y" }];
  const keys = coachPoints(SKILL, curriculum, result).map((p) => p.key + ":" + p.kind);
  assert.deepStrictEqual(keys, ["c-comment:idea", "c-accuracy:language", "o-0:language", "s-final_punctuation:small"]);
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

const BROKEN = WRITING.replace("This suggests that technology has not only improved his life but also gave him reminiscence.", "Because he feels lonely but also gave him reminiscence.");
const LAST = "This suggests that technology has not only improved his life but also gave him reminiscence.";
const LONG_REPLY = "Not yet. The sentence 'Because he feels lonely but also gave him reminiscence.' has a grammar problem: 'but also gave' does not connect to 'feels lonely'. You need to complete the thought: what does the technology do for him because he feels lonely? Change the words after 'also' to show a complete reason or result. Try again.";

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




test("a language point: an unchanged sentence is caught by code; a changed one always goes to the judge", async () => {
  const s = session();
  const { askModel, calls } = fakeModel({
    coach_check: [{ outcome: "yes", leftover: "", feedback: "That works." }],
    coach_language: [{ outcome: "still_there", feedback: "'in USA' still needs 'the'." }, { outcome: "fixed", feedback: "'the USA' is right now." }],
  });
  await s.step(askModel, { key: "c-comment", action: "check_sentence", text: FIXED_IDEA });
  const same = await s.step(askModel, { key: "c-accuracy", action: "check_sentence", text: FIXED_IDEA });
  assert.strictEqual(same.outcome, "same");
  assert.strictEqual(calls.length, 1);
  // The sentence changed elsewhere and 'in USA' is still there: the judge decides, not code.
  const still = await s.step(askModel, { key: "c-accuracy", action: "check_sentence", text: FIXED_IDEA.replace("mobile phone", "phone") });
  assert.strictEqual(still.outcome, "error");
  assert.strictEqual(still.feedback, "'in USA' still needs 'the'.");
  const language = calls[1];
  assert.ok(language.user.includes("Is this problem still in the new sentence?"));
  assert.ok(language.user.includes("<old>For instance, my grandfather now can call his son in USA"));
  const done = await s.step(askModel, { key: "c-accuracy", action: "check_sentence", text: FIXED_IDEA.replace("in USA", "in the USA") });
  assert.strictEqual(done.outcome, "correct");
  assert.strictEqual(s.view().current, -1);
  await assert.rejects(s.step(askModel, { key: "c-accuracy", action: "explain" }), /Every point is done/);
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

test("real case 6: a point whose sentence I rewrote is checked again on the way; fixed ones tick, and the dialogue never dead-ends", async () => {
  const s = session(withStaleVerbPoint());
  const { askModel, calls } = fakeModel({
    coach_check: [{ outcome: "yes", leftover: "", feedback: "'a sense of belonging' names the change." }],
    coach_language: [{ outcome: "fixed", feedback: "'helped … gave' now match." }],
  });
  const reply = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: LONELY });
  assert.strictEqual(reply.outcome, "correct");
  assert.deepStrictEqual(reply.alsoFixed, [{ key: "o-0", name: "Verb form after 'has'", feedback: "Fixed on the way: 'helped … gave' now match." }]);
  // The 'in USA' sentence did not change, so that point was not checked again (no extra call).
  assert.strictEqual(calls.length, 2);
  const view = s.view();
  assert.strictEqual(view.points.find((p) => p.key === "o-0").state.stage, "done");
  assert.strictEqual(view.points[view.current].key, "c-accuracy");
  // The last open point fixed: every point is done, so the full check opens.
  await s.step(askModel, { key: "c-accuracy", action: "check_sentence", text: LONELY.replace("in USA", "in the USA") });
  assert.strictEqual(s.view().current, -1);
});

test("real case 6b: the stale point itself, with 'also gave' still there but right now, is judged, never refused by code", async () => {
  const result = withStaleVerbPoint();
  result.verdicts[2].verdict = "met";
  result.verdicts[3].verdict = "met";
  const s = session(result);
  const { askModel, calls } = fakeModel({ coach_language: [{ outcome: "fixed", feedback: "'helped … gave' now match." }] });
  const reply = await s.step(askModel, { key: "o-0", action: "check_sentence", text: LONELY });
  assert.strictEqual(reply.outcome, "correct");
  assert.strictEqual(calls.length, 1);
  assert.ok(calls[0].user.includes("<new>This suggests that technology helped him out of his loneliness but also gave him a sense of belonging.</new>"));
  assert.strictEqual(s.view().current, -1);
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
  assert.deepStrictEqual(ITEM_PARTS["c1-example-comment"].comment.map((p) => p.kinds), [["feeling", "result", "change"], ["reason"]]);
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
  const s = session();
  const { askModel } = fakeModel({ coach_parts: [{ ...DEFAULT_PARTS, parts: [{ ok: true, has: "made him so very happy every day" }, { ok: true, has: "because he loves it" }] }] });
  await s.step(askModel, { key: "c-comment", action: "start" });
  assert.deepStrictEqual(s.state().parts, [{ name: "What changed", called: "what changed", ok: true, has: "" }, { name: "Why", called: "the why", ok: false, has: "" }]);
  assert.strictEqual(s.state().frameKind, "reason");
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
  assert.strictEqual(s.state().firstQuestion, "In plain words, what changed for your grandfather?");
  assert.ok(db.prepare("SELECT * FROM usage_log WHERE kind = 'quality' AND name = 'coach_fallback'").get());
  const result = grandfatherResult();
  result.verdicts[2].questions = [];
  const t = session(result);
  await t.step(fakeModel({ coach_parts: [{ ...DEFAULT_PARTS, question: long }] }).askModel, { key: "c-comment", action: "start" });
  assert.strictEqual(t.state().firstQuestion, "What changes for the person in your example: what they do, have or feel?");
});

test("the parts call failing still opens the point: every part missing, the first part's frame, a code question", async () => {
  const s = session();
  const failing = async () => {
    throw new GuidedFixError("Could not reach the AI service.", 502);
  };
  await s.step(failing, { key: "c-comment", action: "start" });
  assert.deepStrictEqual(s.state().parts.map((p) => p.ok), [false, false]);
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
  assert.match(reply.answer, /^Here it is another way: /);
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
  const { askModel } = fakeModel({ coach_check: [{ outcome: "yes", leftover: "", feedback: "That works." }] });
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
function chat(s, key = "c-comment") {
  return s.view().points.find((p) => p.key === key).turns.map((t) => t.who + ": " + t.text + (t.ending ? " [" + t.ending.mine + (t.ending.replaced ? " ~~" + t.ending.replaced + "~~" : "") + t.ending.added + "]" : "") + (t.keepNote ? " (keep note)" : ""));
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

test("the live sentence: the present part is named with my words; the new words come AFTER my sentence, never cut at 'suggests that'", async () => {
  const s = session(liveNotYet(), SKILL, LIVE);
  const { askModel } = fakeModel({ coach_parts: [{ parts: [{ ok: true, has: "a sense of belonging" }, { ok: false, has: "" }], question: "Why does a call give him that feeling?", frame: "reason", replace: "", lead: "" }] });
  await s.step(askModel, { key: "c-comment", action: "start" });
  assert.deepStrictEqual(chat(s), [
    "coach: Your sentence says what changed (‘a sense of belonging’) but not the why. […gave him a sense of belonging, because ___] (keep note)",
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

test("the frame anchor: a few words at the end may be replaced (with one listed word fixed); anything else is added after my words", () => {
  const [comment] = coachPoints(SKILL, curriculum, withVerbPoint());
  const others = coachPoints(SKILL, curriculum, withVerbPoint()).filter((p) => p.kind === "language");
  const anchor = frameAnchor(LAST, comment, "feeling", { replace: "gave him reminiscence", lead: "given him" }, others);
  assert.deepStrictEqual(anchor, { keep: "This suggests that technology has not only improved his life but also", replace: "gave him reminiscence", lead: "given him", end: true, add: false });
  // "given" is not my word: my real words stay as they are (crossed out), and "given him" is new and bold.
  assert.deepStrictEqual(endingFor(LAST, { frameKind: "feeling", anchor }), { mine: "…his life but also", replaced: "gave him reminiscence", added: " given him a sense of ___" });
  const plain = coachPoints(SKILL, curriculum, grandfatherResult());
  assert.strictEqual(frameAnchor(LAST, plain[0], "feeling", { replace: "gave him reminiscence", lead: "given him" }, plain.filter((p) => p.kind === "language")).lead, "gave him");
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
    "coach: Why does a call give him that feeling?",
    "you: connected him with his son",
    "coach: Not yet: that says ‘he feels connected’ again. Why does feeling connected matter to him?",
  ]);
});

test("a yes answer: one fixed line, then the end of my sentence again; an unsafe 'says' gets the plain code line", async () => {
  const s = session(liveNotYet(), SKILL, LIVE);
  const parts = { parts: [{ ok: true, has: "a sense of belonging" }, { ok: false, has: "" }], question: "Why does a call give him that feeling?", frame: "reason", replace: "", lead: "" };
  const { askModel } = fakeModel({ coach_parts: [parts], coach_answer: [{ answered: "yes", says: "", question: "" }] });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "answer", answer: "every call reminds him he is still part of the family" });
  assert.strictEqual(chat(s).at(-1), "coach: Yes: that is the why. Put it in the gap. […gave him a sense of belonging, because ___]");
  assert.strictEqual(s.state().stage, "frame");
  const t = session(liveNotYet(), SKILL, LIVE);
  const fake2 = fakeModel({ coach_parts: [parts], coach_answer: [{ answered: "no", says: "that he is connected with his son again now", question: "Does he like it?" }] });
  await t.step(fake2.askModel, { key: "c-comment", action: "dont_know" });
  await t.step(fake2.askModel, { key: "c-comment", action: "answer", answer: "connected" });
  assert.strictEqual(chat(t).at(-1), "coach: Not yet: that is not the why yet. In plain words, what changed for your grandfather?");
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
    "coach: What changed for him after the calls?",
    "you: I don't know.",
    "coach: What were the years without calls like for him?",
    "you: I don't know.",
    "coach: Which part is missing? Pick one:",
    "you: What it proves.",
    "coach: How does he feel now after a call?",
  ]);
  assert.match(lines[9], /^coach: Look at the same step in the example on another topic \(“Public libraries”\)/);
  assert.match(lines[11], /^coach: This one is hard to find alone\./);
  assert.strictEqual(s.state().stage, "reveal");
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "dont_know" }), /Show me a C1 version/);
  assert.deepStrictEqual(calls.map((c) => c.purpose), ["coach_parts", "coach_ask_yourself", "coach_direction"]);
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
  assert.strictEqual(chat(s).at(-1), "coach: Not yet: that says ‘he got a phone’ again. What were the years without calls like for him?");
});

test("a sentence that is not right yet: one coach line and the end of my NEW sentence; no question unless I ask", async () => {
  const s = session();
  const { askModel } = fakeModel({ coach_check: [{ outcome: "not_yet", leftover: "", present: "", feedback: "Not yet. 'feel ok' does not say what changed. Try again." }] });
  await s.step(askModel, { key: "c-comment", action: "start" });
  await s.step(askModel, { key: "c-comment", action: "check_sentence", text: WRITING.replace("gave him reminiscence", "made him feel ok") });
  assert.deepStrictEqual(chat(s).slice(1), [
    "you: This suggests that technology has not only improved his life but also made him feel ok.",
    "coach: Not yet: 'feel ok' does not say what changed. […but also made him feel ok, which gives a sense of ___]",
  ]);
  assert.strictEqual(s.state().rung, 0);
  assert.strictEqual(s.state().question, "");
});

test("the live judge: the broken sentence gets one plain line, never the long paragraph", async () => {
  const s = session(withVerbPoint());
  const { askModel, calls } = fakeModel({
    coach_parts: [{ ...DEFAULT_PARTS, lead: "given him" }],
    coach_check: [{ outcome: "not_yet", leftover: "", present: "", feedback: LONG_REPLY }],
    coach_language: [{ outcome: "still_there", feedback: "'gave him' must be 'given him' after 'has'." }],
  });
  await s.step(askModel, { key: "c-comment", action: "start" });
  const reply = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: BROKEN });
  assert.strictEqual(reply.outcome, "error");
  assert.strictEqual(calls.filter((c) => c.purpose === "coach_check" && c.schema.properties.outcome.enum.includes("yes")).length, 2);
  const line = chat(s).at(-1).replace(/ \[.*\]$/, "");
  assert.ok(!/grammar problem|connect|complete the thought/i.test(line), line);
  assert.ok(line.split(/\s+/).length <= 22, line);
  assert.strictEqual(line, "coach: Not yet: ‘gave him reminiscence’ is still there, so the sentence does not say your idea yet.");
});

test("the live almost: the judge's present words tick the part; a leftover that IS the working part is never named; never 'delete' what works", async () => {
  const s = session(liveNotYet(), SKILL, LIVE.replace("gave him a sense of belonging", "gave him reminiscence"));
  const { askModel, calls } = fakeModel({
    coach_answer: [{ answered: "yes", says: "", question: "" }],
    coach_check: [{ outcome: "almost", leftover: "gave him a sense of belonging", present: "a sense of belonging", feedback: "Almost. You repeated 'helped him out of his loneliness but also gave him a sense of belonging'—delete these words and keep only the reason why." }],
  });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "answer", answer: "He feels close to his son again." });
  const reply = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: LIVE });
  const judge = calls.find((c) => c.purpose === "coach_check");
  assert.ok(judge.user.includes('The thought the learner said they would add: "He feels close to his son again."'));
  assert.deepStrictEqual(judge.schema.properties.outcome.enum, ["yes", "almost", "not_yet"]);
  assert.strictEqual(reply.outcome, "almost");
  assert.strictEqual(reply.leftover, "", "the leftover was the working part");
  assert.deepStrictEqual(s.state().parts.map((p) => [p.ok, p.has]), [[true, "a sense of belonging"], [false, ""]]);
  assert.strictEqual(chat(s).at(-1), "coach: Almost: your sentence says what changed (‘a sense of belonging’) but not the why. […gave him a sense of belonging, because ___]");
  assert.ok(!/delete/i.test(chat(s).at(-1)));
});

test("an almost with a real leftover names only it, and the mark moves to it", async () => {
  const s = session(liveNotYet(), SKILL, LIVE.replace("gave him a sense of belonging", "gave him reminiscence"));
  const { askModel } = fakeModel({ coach_check: [{ outcome: "almost", leftover: "helped him out of his loneliness", present: "a sense of belonging", feedback: "Almost." }] });
  await s.step(askModel, { key: "c-comment", action: "start" });
  const reply = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: LIVE });
  assert.strictEqual(reply.leftover, "helped him out of his loneliness");
  assert.strictEqual(s.state().leftover, "helped him out of his loneliness");
  assert.match(chat(s).at(-1), /^coach: Almost: only ‘helped him out of his loneliness’ is left from before\. Replace it with the why\./);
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






test("check this sentence: unchanged is caught by code; right moves on to the next point", async () => {
  const s = session();
  const { askModel, calls } = fakeModel({ coach_check: [{ outcome: "yes", leftover: "", feedback: "'a sense of closeness' names the exact change." }] });
  const same = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: WRITING });
  assert.strictEqual(same.outcome, "same");
  assert.strictEqual(calls.length, 0);

  const right = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: FIXED_IDEA });
  assert.strictEqual(right.outcome, "correct");
  assert.match(right.from, /gave him reminiscence\.$/);
  assert.match(right.to, /a sense of closeness to his son\.$/);
  assert.strictEqual(calls[0].purpose, "coach_check");
  assert.ok(calls[0].user.includes("<new>This suggests that technology"));
  const view = s.view();
  assert.strictEqual(view.current, 1);
  assert.strictEqual(view.text, FIXED_IDEA);
});

test("a wrong sentence stays on the point with the judge's line", async () => {
  const s = session();
  const { askModel } = fakeModel({ coach_check: [{ outcome: "not_yet", leftover: "", feedback: "'closeness' is good, but say to whom." }] });
  const reply = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: FIXED_IDEA });
  assert.strictEqual(reply.outcome, "error");
  assert.strictEqual(s.state().stage, "ask");
  assert.strictEqual(s.state().feedback, "'closeness' is good, but say to whom.");
});

test("a small thing is checked by code alone", async () => {
  const result = grandfatherResult();
  result.verdicts.forEach((v) => (v.verdict = "met"));
  result.small_things = [{ id: "final_punctuation", blocking: true, title: "End with a full stop", howToFix: "Add a full stop at the end." }];
  const s = session(result, SKILL, WRITING.slice(0, -1));
  const { askModel, calls } = fakeModel({});
  const still = await s.step(askModel, { key: "s-final_punctuation", action: "check_sentence", text: WRITING.slice(0, -1) });
  assert.strictEqual(still.outcome, "error");
  const ok = await s.step(askModel, { key: "s-final_punctuation", action: "check_sentence", text: WRITING });
  assert.strictEqual(ok.outcome, "correct");
  assert.strictEqual(calls.length, 0);
});

test("\"I don't understand\" asks the coach to explain the point another way, and keeps the answers", async () => {
  const s = session();
  const { askModel, calls } = fakeModel({ coach_explain: [{ answer: "Think of a friend who moved away: what you feel after a call is the change." }] });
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
  assert.strictEqual(s.view().points[s.view().current].key, "c-accuracy");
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
  await assert.rejects(t.step(fakeModel({}).askModel, { key: "c-accuracy", action: "start" }), (e) => e.status === 409);
});

// ---- The trees tries (22 Oct, the live app on d1113c5): the coach asked for a city and a number,
// added a second "for instance ___", called new words "left from before" and built a broken frame ----

const TREES = "Planting trees in the city enhances the urban environment. As result, the city will have a better air quality, leading to less respiratory ilnesses.";
const TREES_LAST = "As result, the city will have a better air quality, leading to less respiratory ilnesses.";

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

test("trees: the new example sentence is what the judge reads (the same model as the full check, with my whole text)", async () => {
  const s = session(treesExampleResult(), SKILL, TREES);
  const { askModel, calls } = fakeModel({ coach_check: [{ outcome: "yes", leftover: "", present: "", feedback: "'a nurse who cycles past the new trees' is one person a reader can picture." }] });
  await s.step(askModel, { key: "c-specific-example", action: "start" });
  // Nothing added yet: code says where the sentence goes, no call.
  const same = await s.step(askModel, { key: "c-specific-example", action: "check_sentence", text: TREES });
  assert.strictEqual(same.outcome, "same");
  assert.strictEqual(same.feedback, "Add your new sentence right after ‘…to less respiratory ilnesses’, then check.");
  const added = TREES + " For example, a nurse who cycles past the new trees every morning no longer needs her inhaler.";
  const right = await s.step(askModel, { key: "c-specific-example", action: "check_sentence", text: added });
  const judge = calls.find((c) => c.purpose === "coach_check");
  assert.strictEqual(judge.model, "claude-sonnet-5-5");
  assert.ok(judge.user.includes("<before>" + TREES_LAST + "</before>"));
  assert.ok(judge.user.includes("<original></original>\n<new>For example, a nurse who cycles past the new trees every morning no longer needs her inhaler.</new>"));
  assert.ok(judge.user.includes("<text>" + added + "</text>"));
  assert.strictEqual(right.outcome, "correct");
  assert.strictEqual(right.from, "", "an added sentence is all new");
});

test("trees: an example put into the old sentence is judged there; a 'not yet' never starts with praise and never asks for 'for instance' twice", async () => {
  const s = session(treesExampleResult(), SKILL, TREES);
  const { askModel } = fakeModel({
    coach_check: [{ outcome: "not_yet", leftover: "", present: "", feedback: "You added people and a detail about trees, which is good. Say who one of these people is and what they do." }],
    coach_language: [{ outcome: "still_there", feedback: "'As result' still needs a small word." }],
  });
  await s.step(askModel, { key: "c-specific-example", action: "start" });
  const tail = TREES.replace("ilnesses.", "illnesses, for instance citizens who live in places with trees, report better breathing.");
  const reply = await s.step(askModel, { key: "c-specific-example", action: "check_sentence", text: tail });
  assert.strictEqual(reply.outcome, "error");
  const last = s.view().points.find((p) => p.key === "c-specific-example").turns.at(-1);
  assert.strictEqual(last.text, "Not yet: say who one of these people is and what they do.");
  assert.strictEqual(last.ending, null, "my sentence already has 'for instance': no second one");
});

test("trees: words I just added to answer the coach are never 'left from before' (the 'almost' becomes a plain not yet)", async () => {
  const s = session(treesExampleResult(), SKILL, TREES);
  const { askModel } = fakeModel({
    coach_check: [{ outcome: "almost", leftover: "like cold and allergy", present: "", feedback: "Almost. Remove 'like cold and allergy'—you already named the illnesses." }],
    coach_language: [{ outcome: "still_there", feedback: "'As result' still needs a small word." }],
  });
  await s.step(askModel, { key: "c-specific-example", action: "start" });
  const edited = TREES.replace("ilnesses.", "illnesses like cold and allergy, for instance citizens who live in places with trees, report better breathing.");
  const reply = await s.step(askModel, { key: "c-specific-example", action: "check_sentence", text: edited });
  assert.strictEqual(reply.outcome, "error");
  assert.strictEqual(reply.leftover, "");
  const last = chat(s, "c-specific-example").at(-1);
  assert.strictEqual(last, "coach: Not yet: your sentence does not say who exactly it happens to yet.");
  assert.ok(!/left from before|remove/i.test(last));
});

test("trees: the judge is told the coach's last question, so its answer is never a leftover", async () => {
  const s = session(treesExampleResult(), SKILL, TREES);
  const { askModel, calls } = fakeModel({ coach_parts: [{ ...TREES_PARTS, question: "Who lives on a street with new trees?" }], coach_check: [{ outcome: "not_yet", leftover: "", present: "", feedback: "Say what she does." }] });
  await s.step(askModel, { key: "c-specific-example", action: "dont_know" });
  await s.step(askModel, { key: "c-specific-example", action: "check_sentence", text: TREES + " For example, my neighbour." });
  assert.ok(calls.find((c) => c.purpose === "coach_check").user.includes("The coach's last question to the learner: \"Who lives on a street with new trees?\" (words that answer it are new words, never a leftover)"));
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
  result.verdicts[3].verdict = "met";
  result.other_issues = [{ pattern: "tense_error", title: "Verb form after 'has'", quote: "also gave", explanation: "'has not only improved' needs 'given' after 'but also', not 'gave'." }];
  const s = session(result);
  const rewritten = WRITING.replace("has not only improved his life but also gave him reminiscence", "helped him out of his loneliness but also given him a sense of belonging");
  const { askModel, calls } = fakeModel({
    coach_language: [{ outcome: "still_there", feedback: "'given' does not match 'helped': use the same form as 'helped'." }],
    coach_explain: [{ answer: "Both verbs tell one story in the past, so they take the same form." }],
  });
  await s.step(askModel, { key: "o-0", action: "check_sentence", text: rewritten });
  await s.step(askModel, { key: "o-0", action: "explain", text: rewritten });
  const explain = calls.find((c) => c.purpose === "coach_explain");
  assert.ok(explain.user.includes("<sentence>This suggests that technology helped him out of his loneliness but also given him a sense of belonging.</sentence>"));
  assert.ok(explain.user.includes("'given' does not match 'helped'"));
  assert.ok(!explain.user.includes("<sentence>" + LAST));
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
  assert.strictEqual(leadLine(CHAIN, { verdicts: [{ id: "chain", verdict: "met" }, { id: "logical", verdict: "not_yet" }] }, 4, true), "Your steps are good. Four things to fix, one at a time. You write every word; I only ask.");
  assert.strictEqual(leadLine(SKILL, { verdicts: [{ id: "point", verdict: "met" }] }, 1, true), "Your point is good. One thing to fix. You write every word; I only ask.");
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
  assert.strictEqual(s.state("c-logical").rules, 2);
  // A point that was done under the old rules stays done.
  const done = JSON.parse(JSON.stringify(result));
  done.coach.points["c-logical"].stage = "done";
  assert.strictEqual(session(done, CHAIN, TREES).state("c-logical").stage, "done");
});
