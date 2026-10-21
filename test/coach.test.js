// Tests for "Fix it together" (coach.js) with a FAKE small model: the order of the points, the
// verdict line, the yes / unclear / no answers, the "I don't know" ladder, the frame table, the
// checks on what the model writes, and "Check this sentence".
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { loadCurriculum } = require("../curriculum");
const {
  coachView, coachPoints, canCoach, runCoach, editedSentence, seeTheMove, isHabit, usedFrame, frameTemplate, frameAnchor, frameAction, cutReply, FRAME_KINDS_BY_MOVE, cardLines, ITEM_PARTS,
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


test("real case 2: the frame is anchored in my own sentence; the lead may fix one word only when it is a listed mistake", () => {
  const [comment] = coachPoints(SKILL, curriculum, withVerbPoint());
  const others = coachPoints(SKILL, curriculum, withVerbPoint()).filter((p) => p.kind === "language");
  const anchor = frameAnchor(LAST, comment, "feeling", { replace: "gave him reminiscence", lead: "given him" }, others);
  assert.deepStrictEqual(anchor, { keep: "This suggests that technology has not only improved his life but also", replace: "gave him reminiscence", lead: "given him", end: true, add: false });
  assert.strictEqual(frameAction({ anchor, frameKind: "feeling" }), "Put the frame at the end: ‘…but also given him a sense of ___’.");
  // 'gave' is not a listed mistake: my own word goes back in.
  const plain = coachPoints(SKILL, curriculum, grandfatherResult());
  assert.strictEqual(frameAnchor(LAST, plain[0], "feeling", { replace: "gave him reminiscence", lead: "given him" }, plain.filter((p) => p.kind === "language")).lead, "gave him");
  // Words the model made up are not my sentence: the check's quote instead; my idea in the lead: no lead.
  assert.strictEqual(frameAnchor(LAST, comment, "feeling", { replace: "made him happy", lead: "" }, others).replace, "gave him reminiscence");
  assert.strictEqual(frameAnchor(LAST, comment, "feeling", { replace: "gave him reminiscence", lead: "given him closeness" }, others).lead, "");
  // A reason is only added at the end of my sentence.
  assert.deepStrictEqual(frameAnchor(LAST, comment, "reason", {}, others), { keep: LAST.slice(0, -1), replace: "", lead: "", end: true, add: true });
});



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

test("a point opens with the card: item, parts, See it done, the frame; NO question in the first turn", async () => {
  const s = session();
  assert.strictEqual(s.view().points[0].card, null, "not opened yet");
  const { askModel, calls } = fakeModel({});
  await s.step(askModel, { key: "c-comment", action: "start" });
  const comment = SKILL.checklist.find((i) => i.id === "comment");
  assert.deepStrictEqual(cardLines(s.view().points[0].card), [
    "Say what it proves, and why",
    "✗ What changed: not said yet",
    "✗ Why: not said yet",
    "See it done:",
    "– " + comment.examples[0],
    "– " + comment.examples[1],
    "Shape: " + comment.exampleShape,
    "Frame: …but also gave him a sense of ___ / …but also gave him feel ___ again",
  ]);
  assert.strictEqual(s.state().question, "", "the question waits for I don't know");
  assert.strictEqual(s.state().firstQuestion, "What changed for him after the calls?");
  assert.strictEqual(calls[0].purpose, "coach_parts");
  assert.deepStrictEqual(calls[0].schema.properties.frame.enum, ["feeling", "result", "change", "reason"]);
  assert.ok(calls[0].user.includes("1. What changed (frame kinds: feeling, result, change)\n2. Why (frame kinds: reason)"));
  assert.strictEqual(calls.length, 1, "the examples come from the curriculum: no call");
});

test("the real case 'connected him with his son': the card is exactly its lines, before and after the answer", async () => {
  const s = session(belongingNotYet(), SKILL, BELONGING_TEXT);
  const { askModel } = fakeModel({
    coach_parts: [BELONGING_PARTS],
    coach_answer: [{ answered: "no", says: "he feels connected", question: "Why does feeling connected matter to him?" }],
  });
  await s.step(askModel, { key: "c-comment", action: "start" });
  const comment = SKILL.checklist.find((i) => i.id === "comment");
  const top = ["Say what it proves, and why", "✓ What changed: “a sense of belonging”", "✗ Why: not said yet", "See it done:", "– " + comment.examples[0], "– " + comment.examples[1], "Shape: " + comment.exampleShape];
  const frame = "Frame: …sense of belonging, because ___";
  assert.deepStrictEqual(cardLines(s.view().points[0].card), [...top, frame]);
  // "I don't know": the question comes (rung 1), at most 10 words.
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  assert.deepStrictEqual(cardLines(s.view().points[0].card), [...top, "Question: Why does a call give him that feeling?", frame]);
  // My answer says the change again: one fixed line with one slot, and the next question.
  await s.step(askModel, { key: "c-comment", action: "answer", answer: "connected him with his son" });
  assert.deepStrictEqual(cardLines(s.view().points[0].card), [...top, "Not yet: that says ‘he feels connected’ again. Why does feeling connected matter to him?", frame]);
});

test("a yes answer: one fixed line with the missing part, then the gap", async () => {
  const s = session(belongingNotYet(), SKILL, BELONGING_TEXT);
  const { askModel } = fakeModel({ coach_parts: [BELONGING_PARTS], coach_answer: [{ answered: "yes", says: "", question: "" }] });
  await s.step(askModel, { key: "c-comment", action: "dont_know" }); // opens the point and asks
  await s.step(askModel, { key: "c-comment", action: "answer", answer: "every call reminds him he is still part of the family" });
  assert.strictEqual(s.view().points[0].card.line, "Yes: that is the why. Put it in the gap.");
  assert.strictEqual(s.state().stage, "frame");
});

test("a 'says' slot that is too long or unsafe gets the plain code line; a bad question gets the code question", async () => {
  const s = session(belongingNotYet(), SKILL, BELONGING_TEXT);
  const { askModel } = fakeModel({
    coach_parts: [BELONGING_PARTS],
    coach_answer: [{ answered: "no", says: "that he is connected with his son again now", question: "Does he like it?" }],
  });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "answer", answer: "connected" });
  assert.strictEqual(s.view().points[0].card.line, "Not yet: that is not the why yet. In plain words, what changed for your grandfather?");
});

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

test("\"I don't know\": the question, a smaller question, directions, the move on another topic, then the C1 version", async () => {
  const s = session();
  const { askModel, calls } = fakeModel({
    coach_ask_yourself: [{ hint: "What were the years without calls like for him?" }],
    coach_direction: [{ question: "How does he feel now after a call?" }],
  });
  await s.step(askModel, { key: "c-comment", action: "start" });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  assert.strictEqual(s.state().rung, 1);
  assert.strictEqual(s.view().points[0].card.line, "Question: What changed for him after the calls?");
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  assert.strictEqual(s.state().rung, 2);
  assert.strictEqual(s.state().question, "What were the years without calls like for him?");
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  assert.strictEqual(s.state().rung, 3);
  assert.deepStrictEqual(s.state().directions, DIRECTIONS.so_what.map((d) => d.label));
  assert.strictEqual(s.view().points[0].card.line, "Which part is missing? Pick one:");
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "answer", answer: "x" }), /no question/);
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "direction", direction: "how they feel" }), /Pick one/);
  await s.step(askModel, { key: "c-comment", action: "direction", direction: "what it proves" });
  assert.strictEqual(s.state().question, "How does he feel now after a call?");
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  assert.strictEqual(s.state().rung, 4);
  assert.match(s.view().points[0].card.line, /Public libraries/);
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  assert.strictEqual(s.state().rung, 5);
  assert.strictEqual(s.state().stage, "reveal");
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "dont_know" }), /Show me a C1 version/);
  assert.deepStrictEqual(calls.map((c) => c.purpose), ["coach_parts", "coach_ask_yourself", "coach_direction"]);
  assert.strictEqual(RUNG_NAMES.length, LAST_RUNG);
});

test("two wrong answers in a row go one rung down", async () => {
  const s = session();
  const { askModel } = fakeModel({
    coach_answer: [{ answered: "no", says: "he got a phone", question: "How does he feel after a call?" }],
    coach_ask_yourself: [{ hint: "What were the years without calls like for him?" }],
  });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "answer", answer: "he got a phone" });
  assert.strictEqual(s.state().rung, 1);
  assert.strictEqual(s.view().points[0].card.line, "Not yet: that says ‘he got a phone’ again. How does he feel after a call?");
  await s.step(askModel, { key: "c-comment", action: "answer", answer: "a phone" });
  assert.strictEqual(s.state().rung, 2);
  assert.strictEqual(s.state().question, "What were the years without calls like for him?");
});

test("a sentence that is not right yet brings the question when none was asked yet", async () => {
  const s = session();
  const { askModel } = fakeModel({ coach_check: [{ outcome: "not_yet", leftover: "", feedback: "'feel ok' does not say what changed." }] });
  await s.step(askModel, { key: "c-comment", action: "start" });
  await s.step(askModel, { key: "c-comment", action: "check_sentence", text: WRITING.replace("gave him reminiscence", "made him feel ok") });
  assert.strictEqual(s.state().rung, 1);
  assert.strictEqual(s.view().points[0].card.line, "Not yet. 'feel ok' does not say what changed. Put the frame at the end: ‘…but also gave him a sense of ___’. What changed for him after the calls?");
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

test("real case 3 (judge): the broken sentence gets at most 2 plain sentences (35 words) that name the frame", async () => {
  const s = session(withVerbPoint());
  const { askModel, calls } = fakeModel({
    coach_parts: [{ ...DEFAULT_PARTS, lead: "given him" }],
    coach_check: [{ outcome: "not_yet", leftover: "", feedback: LONG_REPLY }],
    coach_language: [{ outcome: "still_there", feedback: "'gave him' must be 'given him' after 'has'." }],
  });
  await s.step(askModel, { key: "c-comment", action: "start" });
  const reply = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: BROKEN });
  assert.strictEqual(reply.outcome, "error");
  assert.strictEqual(calls.filter((c) => c.purpose === "coach_check" && c.schema.properties.outcome.enum.includes("yes")).length, 2);
  assert.ok(!/grammar problem|connect|complete the thought/i.test(reply.feedback), reply.feedback);
  assert.ok(reply.feedback.split(/\s+/).length <= 35, reply.feedback);
  assert.ok(reply.feedback.endsWith("Put the frame at the end: ‘…but also given him a sense of ___’."), reply.feedback);
});

test("real cases 4 and 5: the judge reads the WHOLE sentence with my answer; almost names only the leftover and moves the mark", async () => {
  const s = session(belongingNotYet(), SKILL, BELONGING_TEXT.replace("given him a sense of belonging", "gave him reminiscence"));
  const { askModel, calls } = fakeModel({
    coach_answer: [{ answered: "yes", says: "", question: "" }],
    coach_check: [{ outcome: "almost", leftover: "improved his life", feedback: "Almost. 'improved his life' still repeats your first sentence. Replace those words with what the calls did for him." }],
  });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "answer", answer: "He feels close to his son again." });
  const reply = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: BELONGING_TEXT });
  const judge = calls.find((c) => c.purpose === "coach_check");
  assert.ok(judge.user.includes("This is an IDEA point. What C1 writing does here: " + SKILL.checklist.find((i) => i.id === "comment").text));
  assert.ok(judge.user.includes('The thought the learner said they would add: "He feels close to his son again."'));
  assert.ok(!judge.user.includes("The learner's words the point was about"));
  assert.deepStrictEqual(judge.schema.properties.outcome.enum, ["yes", "almost", "not_yet"]);
  assert.strictEqual(reply.outcome, "almost");
  assert.strictEqual(reply.leftover, "improved his life");
  assert.strictEqual(s.state().leftover, "improved his life");
  assert.strictEqual(s.view().points[0].card.line, "Almost. 'improved his life' still repeats your first sentence. Replace those words with what the calls did for him.");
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
