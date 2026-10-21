// Tests for "Fix it together" (coach.js) with a FAKE small model: the order of the points, the
// verdict line, the yes / unclear / no answers, the "I don't know" ladder, the frame table, the
// checks on what the model writes, and "Check this sentence".
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { loadCurriculum } = require("../curriculum");
const {
  coachView, coachPoints, canCoach, runCoach, editedSentence, seeTheMove, isHabit, usedFrame, frameTemplate,
  FRAMES, DIRECTIONS, RUNG_NAMES, MAX_COACH_CALLS, LAST_RUNG,
} = require("../coach");
const { questionProblem } = require("../think-questions");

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

// A fake small model: answers by purpose, from a queue for each purpose (the last answer repeats).
function fakeModel(answers) {
  const calls = [];
  const askModel = async (request) => {
    calls.push(request);
    const list = answers[request.purpose];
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

test("a text that is off topic, or a check with nothing to fix, gets no dialogue", () => {
  const off = grandfatherResult();
  off.on_topic = { verdict: "not_yet", reason: "Off topic." };
  assert.strictEqual(canCoach(off), false);
  assert.strictEqual(coachView({ skill: SKILL, curriculum, result: off }), null);
  const all = grandfatherResult();
  all.verdicts.forEach((v) => (v.verdict = "met"));
  assert.strictEqual(coachView({ skill: SKILL, curriculum, result: all }), null);
});

test("the view: the verdict line names what is good, the first point opens with the check's question", () => {
  const view = coachView({ skill: SKILL, curriculum, result: grandfatherResult() });
  assert.strictEqual(view.lead, "Your point and your example are good. Two things to fix, one at a time. You write every word; I only ask.");
  assert.strictEqual(view.current, 0);
  assert.strictEqual(view.points[0].n, 1);
  assert.strictEqual(view.points[0].quote, "gave him reminiscence");
  assert.strictEqual(view.points[0].state.question, "In plain words, what changed for your grandfather?");
  assert.strictEqual(view.points[0].state.rung, 1);
  assert.ok(!("itemText" in view.points[0]), "the checklist text is for the AI only");
  assert.strictEqual(view.points[1].state.stage, "fix");
  const plain = coachView({ skill: SKILL, curriculum, result: grandfatherResult(), settings: { sayI: false } });
  assert.match(plain.lead, /the coach only asks\.$/);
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

test("a yes answer: the coach confirms and gives a frame from the code table, never words", async () => {
  const s = session();
  const { askModel, calls } = fakeModel({ coach_answer: [{ answered: "yes", line: "That is your real point, and it is stronger than \"improved his life\".", frame: "feeling" }] });
  const reply = await s.step(askModel, { key: "c-comment", action: "answer", answer: "He feels close to his son again." });
  assert.strictEqual(reply.answered, "yes");
  const state = s.state();
  assert.strictEqual(state.stage, "frame");
  assert.strictEqual(state.frameKind, "feeling");
  assert.strictEqual(state.answer, "He feels close to his son again.");
  assert.strictEqual(calls[0].purpose, "coach_answer");
  assert.ok(calls[0].user.includes("<answer>He feels close to his son again.</answer>"));
  assert.ok(calls[0].user.includes("Your question: In plain words, what changed for your grandfather?"));
});

test("a frame kind the model does not know falls back to the item's move", async () => {
  const s = session();
  const { askModel } = fakeModel({ coach_answer: [{ answered: "yes", line: "Good, that is the change.", frame: "poem" }] });
  await s.step(askModel, { key: "c-comment", action: "answer", answer: "he feels close" });
  assert.strictEqual(s.state().frameKind, "reason");
});

test("every frame has a gap, and every direction's own question follows the question rule", () => {
  for (const frames of Object.values(FRAMES)) for (const frame of frames) assert.ok(frame.includes("___"), frame);
  for (const list of Object.values(DIRECTIONS)) for (const d of list) assert.strictEqual(questionProblem(d.ask), "", d.ask);
  assert.strictEqual(RUNG_NAMES.length, LAST_RUNG);
});

test("an unclear answer gets the next question; two in a row go one rung down", async () => {
  const s = session();
  const { askModel } = fakeModel({
    coach_answer: [{ answered: "unclear", line: "\"he got a phone\" is what he has, not a change for him.", frame: "feeling" }],
    coach_ask_yourself: [{ hint: "What were the years without calls like for him?" }],
  });
  await s.step(askModel, { key: "c-comment", action: "answer", answer: "he got a phone" });
  let state = s.state();
  assert.strictEqual(state.rung, 1);
  assert.strictEqual(state.misses, 1);
  assert.strictEqual(state.question, "How does he feel after a call?");
  assert.match(state.say, /not a change for him/);
  await s.step(askModel, { key: "c-comment", action: "answer", answer: "he uses it" });
  state = s.state();
  assert.strictEqual(state.rung, 2);
  assert.strictEqual(state.misses, 0);
  assert.strictEqual(state.question, "What were the years without calls like for him?");
  assert.match(state.say, /Let's make it smaller/);
});

test("\"I don't know\": the ladder goes question, ask yourself, directions, see the move, then the C1 version", async () => {
  const s = session();
  const { askModel, calls } = fakeModel({
    coach_ask_yourself: [{ hint: "What were the years without calls like for him?" }],
    coach_direction: [{ question: "How does he feel now after a call?" }],
  });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  assert.strictEqual(s.state().rung, 2);
  assert.strictEqual(s.state().question, "What were the years without calls like for him?");

  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  assert.strictEqual(s.state().rung, 3);
  assert.deepStrictEqual(s.state().directions, DIRECTIONS.so_what.map((d) => d.label));
  assert.strictEqual(s.state().question, "");
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "answer", answer: "x" }), /no question/);
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "direction", direction: "how they feel" }), /Pick one/);
  await s.step(askModel, { key: "c-comment", action: "direction", direction: "what it proves" });
  assert.strictEqual(s.state().question, "How does he feel now after a call?");
  assert.strictEqual(s.state().directions, null);

  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  assert.strictEqual(s.state().rung, 4);
  assert.match(s.state().say, /Public libraries/);
  assert.match(s.state().say, /fills gaps other services miss/);
  assert.strictEqual(s.state().question, "In plain words, what changed for your grandfather?");

  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  assert.strictEqual(s.state().rung, 5);
  assert.strictEqual(s.state().stage, "reveal");
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "dont_know" }), /Show me a C1 version/);
  // Rungs 1 and 4 are code (no AI); 2 and the direction question are the small model.
  assert.deepStrictEqual(calls.map((c) => c.purpose), ["coach_ask_yourself", "coach_direction"]);
});

test("see the move uses the skill's own thinking notes for the item's move", () => {
  const [comment] = coachPoints(SKILL, curriculum, grandfatherResult());
  assert.match(seeTheMove(SKILL, comment), /^Look at the same step in the example on another topic \(“Public libraries”\): it fills gaps/);
  assert.strictEqual(seeTheMove({ model: { topic: "x" } }, comment), "");
});

test("a direction question that breaks the question rule twice falls back to the code table's question", async () => {
  const s = session();
  const { askModel } = fakeModel({
    coach_ask_yourself: [{ hint: "What were the years without calls like for him?" }],
    coach_direction: [{ question: "Does he feel better?" }],
  });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "dont_know" });
  await s.step(askModel, { key: "c-comment", action: "direction", direction: "why it happens" });
  assert.strictEqual(s.state().question, "Why does this happen?");
});

test("a coach line that gives away a sentence of the writing is refused (asked once more, then an error)", async () => {
  const s = session();
  const { askModel, calls } = fakeModel({ coach_answer: [{ answered: "yes", line: "Write: This suggests that technology has not only improved his life but also given him closeness.", frame: "feeling" }] });
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "answer", answer: "close to his son" }), /could not read your answer/);
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(s.state().stage, "ask");
});

test("a coach line with 4 words in a row from the C1 version is refused", async () => {
  const s = session();
  s.ctx.c1Text = "It has given him a renewed sense of closeness to his son.";
  const { askModel } = fakeModel({ coach_answer: [{ answered: "yes", line: "Yes: a renewed sense of closeness is it.", frame: "feeling" }] });
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "answer", answer: "close" }), /could not read/);
});

test("empty or long answers, a wrong point and an unknown action are refused without a call", async () => {
  const s = session();
  const { askModel, calls } = fakeModel({});
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "answer", answer: "  " }), /a few words first/);
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "answer", answer: "x".repeat(201) }), /A few words are enough/);
  await assert.rejects(s.step(askModel, { key: "c-accuracy", action: "check_sentence", text: WRITING }), /Finish point 1 first/);
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "fly" }), /Unknown action/);
  assert.strictEqual(calls.length, 0);
});

test("check this sentence: unchanged is caught by code; right moves on to the next point", async () => {
  const s = session();
  const { askModel, calls } = fakeModel({ coach_check: [{ outcome: "correct", feedback: "'a sense of closeness' names the exact change." }] });
  const same = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: WRITING });
  assert.strictEqual(same.outcome, "same");
  assert.strictEqual(calls.length, 0);

  const right = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: FIXED_IDEA });
  assert.strictEqual(right.outcome, "correct");
  assert.match(right.from, /gave him reminiscence\.$/);
  assert.match(right.to, /a sense of closeness to his son\.$/);
  assert.strictEqual(calls[0].purpose, "coach_check");
  assert.ok(calls[0].user.includes("<answer>This suggests that technology"));
  const view = s.view();
  assert.strictEqual(view.current, 1);
  assert.strictEqual(view.text, FIXED_IDEA);
});

test("a language point: the quoted words still there is caught by code; the small model confirms a fix", async () => {
  const s = session();
  const { askModel, calls } = fakeModel({ coach_check: [{ outcome: "correct", feedback: "That works." }] });
  await s.step(askModel, { key: "c-comment", action: "check_sentence", text: FIXED_IDEA });
  const still = await s.step(askModel, { key: "c-accuracy", action: "check_sentence", text: FIXED_IDEA.replace("mobile phone", "phone") });
  assert.strictEqual(still.outcome, "same");
  assert.match(still.feedback, /“in USA” are still the same/);
  assert.strictEqual(calls.length, 1);
  const done = await s.step(askModel, { key: "c-accuracy", action: "check_sentence", text: FIXED_IDEA.replace("in USA", "in the USA") });
  assert.strictEqual(done.outcome, "correct");
  assert.strictEqual(s.view().current, -1);
  await assert.rejects(s.step(askModel, { key: "c-accuracy", action: "explain" }), /Every point is done/);
});

test("a wrong sentence stays on the point with the judge's line", async () => {
  const s = session();
  const { askModel } = fakeModel({ coach_check: [{ outcome: "error", feedback: "'closeness' is good, but say to whom." }] });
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

test("the opening question of an idea point with none is written once (start)", async () => {
  const result = grandfatherResult();
  result.verdicts[2].questions = [];
  const s = session(result);
  assert.strictEqual(s.state().question, "");
  const { askModel, calls } = fakeModel({ coach_ask_yourself: [{ hint: "What changed for him after the calls?" }] });
  await s.step(askModel, { key: "c-comment", action: "start" });
  assert.strictEqual(s.state().question, "What changed for him after the calls?");
  await s.step(askModel, { key: "c-comment", action: "start" });
  assert.strictEqual(calls.length, 1);
});

test("too many coach calls for one try are refused", async () => {
  const result = grandfatherResult();
  result.coach = { calls: MAX_COACH_CALLS, text: "", points: {} };
  const s = session(result);
  const { askModel } = fakeModel({});
  await assert.rejects(s.step(askModel, { key: "c-comment", action: "dont_know" }), /a lot of help/);
});

test("a frame used right becomes a word bank template; one that was already there does not count", async () => {
  assert.strictEqual(frameTemplate("a sense of ___"), "a sense of ...");
  assert.strictEqual(frameTemplate("now ___ where before ___"), "now ... where before ...");
  assert.deepStrictEqual(usedFrame("feeling", "but also gave him reminiscence.", "but also given him a sense of closeness."), { phrase: "a sense of ...", meaning: "Names a feeling exactly." });
  assert.strictEqual(usedFrame("feeling", "a sense of pride.", "a real sense of joy."), null);
  assert.strictEqual(usedFrame("feeling", "x.", "He is happy."), null);
  // In the dialogue: a confirmed answer (frame "feeling"), then the sentence with the frame.
  const s = session();
  const { askModel } = fakeModel({
    coach_answer: [{ answered: "yes", line: "That is your real point.", frame: "feeling" }],
    coach_check: [{ outcome: "correct", feedback: "That works." }],
  });
  await s.step(askModel, { key: "c-comment", action: "answer", answer: "close to his son" });
  const reply = await s.step(askModel, { key: "c-comment", action: "check_sentence", text: FIXED_IDEA });
  assert.deepStrictEqual(reply.frame, { phrase: "a sense of ...", meaning: "Names a feeling exactly." });
});

test("the edited sentence is the one that keeps the most of the old words", () => {
  const old = "This suggests that technology has not only improved his life but also gave him reminiscence.";
  assert.match(editedSentence(FIXED_IDEA, old), /^This suggests/);
  assert.strictEqual(editedSentence("", old), "");
});
