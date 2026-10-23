// Tests for the coach changes of 2026-10-22 (COACHING-CHECK M5, S10, F1, F2, F3) with a FAKE small model:
// the slips that stop a pass are a point and the others are a quiet optional list (M5); the lead line quotes
// the good words (S10); the answer judge never says a part is done (F1); every quote shown as mine is in my
// text (F2); a question is never asked twice on one point (F3).
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { loadCurriculum } = require("../curriculum");
const { coachView, coachPoints, runCoach, leadLine, goodQuote, nextQuestion, optionalSlips, slipsLeft, ALT_QUESTIONS } = require("../coach");
const { findSmallThings } = require("../small-things");

const { curriculum } = loadCurriculum();
const SKILL = curriculum.skills.find((s) => s.id === "c1-example-comment");
const CHAIN = curriculum.skills.find((s) => s.id === "c1-cause-chain");

const WRITING =
  "Technology has improved the quality of life for older people. For instance, my grandfather now can call his son in USA using a mobile phone, whereas before he used to go years without ever contacting his son. This suggests that technology has not only improved his life but also gave him reminiscence.";

function grandfatherResult() {
  return {
    verdicts: [
      { id: "point", verdict: "met", evidence: "Technology has improved the quality of life for older people.", reason: "A clear point.", fault: "", questions: [] },
      { id: "specific-example", verdict: "met", evidence: "call his son in USA", reason: "A reader can picture it.", fault: "", questions: [] },
      {
        id: "comment", verdict: "not_yet", evidence: "gave him reminiscence", reason: "'reminiscence' means thinking about old times, not what the phone did for him.", fault: "restates_point",
        questions: ["In plain words, what changed for your grandfather?", "How does he feel after a call?"],
      },
      { id: "accuracy", verdict: "met", evidence: "Technology has", reason: "No slip gets in the way.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    summary: "Not yet.",
  };
}

const OTHER = { pattern: "collocation_error", title: "Word partner", quote: "call his son", explanation: "A plain reason." };
const BLOCKING = { id: "final_punctuation", blocking: true, title: "Full stop at the end", howToFix: "Add a full stop at the end." };

// ---- M5: the slips that stop a pass are a point; the others are a quiet optional list ----

test("M5: other issues alone are no point: the only point is the idea, and they are an optional list", () => {
  const result = grandfatherResult();
  result.other_issues = [OTHER];
  assert.deepStrictEqual(coachPoints(SKILL, curriculum, result).map((p) => p.key), ["c-comment"]);
  assert.deepStrictEqual(slipsLeft(result), []);
  assert.deepStrictEqual(optionalSlips(result), [{ quote: "call his son", line: "A plain reason." }]);
  const view = coachView({ skill: SKILL, curriculum, result });
  assert.deepStrictEqual(view.points.map((p) => p.key), ["c-comment"]);
  assert.deepStrictEqual(view.optional, [{ quote: "call his son", line: "A plain reason." }]);
  // The lead line counts only what is required.
  assert.match(view.lead, /One idea to add\. You write every word; I only ask\.$/);
  assert.doesNotMatch(view.lead, /slip/);
});

test("M5: a missing space (glued words) is an optional note too; double space is not listed", () => {
  const result = grandfatherResult();
  result.small_things = [
    { id: "glued_words", blocking: false, title: "Missing space", howToFix: "Put a space between “fresher” and “because”." },
    { id: "double_space", blocking: false, title: "Double space", howToFix: "Remove the double space." },
  ];
  assert.deepStrictEqual(optionalSlips(result), [{ quote: "", line: "Put a space between “fresher” and “because”." }]);
  assert.deepStrictEqual(coachPoints(SKILL, curriculum, result).map((p) => p.key), ["c-comment"]);
});

test("M5: when accuracy is not yet or a small thing blocks, ALL the slips are the one required point and the optional list is empty", () => {
  const notYet = grandfatherResult();
  notYet.verdicts[3] = { id: "accuracy", verdict: "not_yet", evidence: "in USA", reason: "'in USA': this country name takes 'the'.", fault: "", questions: [] };
  notYet.other_issues = [OTHER];
  const points = coachPoints(SKILL, curriculum, notYet);
  assert.deepStrictEqual(points.map((p) => p.key), ["c-comment", "slips"]);
  assert.deepStrictEqual(points[1].slips.map((s) => s.quote), ["in USA", "call his son"]);
  assert.deepStrictEqual(optionalSlips(notYet), []);

  const blocking = grandfatherResult();
  blocking.other_issues = [OTHER];
  blocking.small_things = [BLOCKING];
  assert.deepStrictEqual(coachPoints(SKILL, curriculum, blocking).map((p) => p.key), ["c-comment", "slips"]);
  assert.deepStrictEqual(coachView({ skill: SKILL, curriculum, result: blocking }).optional, []);
  assert.match(coachView({ skill: SKILL, curriculum, result: blocking }).lead, /One idea to add, then two small slips\./);
});

test("M5: with only the idea point done, nothing is left that keeps 'Check my sentences' waiting", async () => {
  const result = grandfatherResult();
  result.other_issues = [OTHER];
  const fixed = WRITING.replace("gave him reminiscence", "given him a sense of closeness to his son");
  const checkedResult = JSON.parse(JSON.stringify(result));
  checkedResult.verdicts[2] = { ...checkedResult.verdicts[2], verdict: "met", reason: "It says what changed.", questions: [] };
  const ctx = {
    skill: SKILL, curriculum, result, writing: WRITING, topic: "technology", level: { targetLevel: "C1" }, userId: 1, taskId: "t", c1Text: "", notes: [],
    fullCheck: async (text) => ({ result: { ...checkedResult, small_things: findSmallThings(text) }, passed: false }),
  };
  const askModel = async () => {
    throw new Error("no small model call is needed for a point judged by the full check");
  };
  const { store } = await runCoach(askModel, ctx, { key: "c-comment", action: "check_sentence", text: fixed });
  ctx.result.coach = store;
  const view = coachView({ skill: SKILL, curriculum, result: ctx.result, writing: WRITING });
  assert.strictEqual(view.current, -1, "every point is done, so the page enables the check");
  assert.strictEqual(view.optional.length, 1, "the optional note stays, quietly");
});

// ---- S10: the lead line quotes the good words ----

test("S10: goodQuote keeps at most 8 words that are really in the text; a cut quote ends with …; anything else is empty", () => {
  assert.strictEqual(goodQuote("call his son in USA", WRITING), "call his son in USA");
  assert.strictEqual(goodQuote("Technology has improved the quality of life for older people.", WRITING), "Technology has improved the quality of life for…");
  assert.strictEqual(goodQuote("  'call his son in USA'. ", WRITING), "call his son in USA", "quote marks and the full stop are not part of it");
  assert.strictEqual(goodQuote("call her daughter in Spain", WRITING), "", "words that are not in the text");
  assert.strictEqual(goodQuote("", WRITING), "");
  assert.strictEqual(goodQuote("call his son", undefined), "", "without the text nothing can be checked");
  assert.strictEqual(goodQuote("CALL HIS SON in usa", WRITING), "CALL HIS SON in usa", "capitals do not matter for the check");
});

test("S10: the lead line quotes the met parts' own words when the text is known; without it, as before", () => {
  const result = grandfatherResult();
  const points = [{ kind: "idea" }];
  assert.strictEqual(
    leadLine(SKILL, result, points, true, WRITING),
    "Your point works: ‘Technology has improved the quality of life for…’. Your example works: ‘call his son in USA’. One idea to add. You write every word; I only ask."
  );
  assert.strictEqual(leadLine(SKILL, result, points, true), "Your point and your example are good. One idea to add. You write every word; I only ask.");
  // Evidence that is not in the text (or an item that is not met) is never quoted.
  result.verdicts[1].evidence = "call her daughter in Spain";
  assert.strictEqual(leadLine(SKILL, result, points, true, WRITING), "Your point works: ‘Technology has improved the quality of life for…’. Your example works. One idea to add. You write every word; I only ask.");
});

// ---- F1: the answer judge never says a part is done ----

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

function session(result, answers, skill = SKILL, writing = WRITING) {
  const ctx = { skill, curriculum, result, writing, topic: "technology", level: { targetLevel: "C1" }, userId: 1, taskId: "t-1", c1Text: "", notes: [], fullCheck: async () => { throw new Error("no full check here"); } };
  const model = fakeModel(answers);
  return {
    ctx,
    model,
    async step(body) {
      const { store, reply } = await runCoach(model.askModel, ctx, body);
      ctx.result.coach = store;
      return reply;
    },
    chat(key = "c-comment") {
      const point = coachView({ skill, curriculum, result: ctx.result }).points.find((p) => p.key === key);
      return point.turns.map((t) => t.who + ": " + t.text);
    },
    state(key = "c-comment") {
      return coachView({ skill, curriculum, result: ctx.result }).points.find((p) => p.key === key).state;
    },
  };
}

const PARTS = { parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What changed for him after the calls?", frame: "feeling", replace: "gave him reminiscence", lead: "gave him" };

test("F1: a good answer gets 'Good idea, now write it in your sentence', never 'Yes: that is the why'", async () => {
  const s = session(grandfatherResult(), { coach_parts: [PARTS], coach_answer: [{ answered: "yes", says: "", question: "" }] });
  await s.step({ key: "c-comment", action: "start" });
  await s.step({ key: "c-comment", action: "dont_know" });
  const reply = await s.step({ key: "c-comment", action: "answer", answer: "he feels close to his son again" });
  assert.strictEqual(reply.answered, "yes");
  assert.strictEqual(reply.line, "Good idea. Now write it in your sentence.");
  const lines = s.chat();
  assert.strictEqual(lines.at(-1), "coach: Good idea. Now write it in your sentence, in the gap.");
  assert.ok(!lines.some((l) => /Yes:/.test(l)), lines.join("\n"));
  assert.strictEqual(s.state().stage, "frame");
});

// ---- F2: every quote shown as mine is in my text ----

test("F2: the model's reworded 'says' is never shown as a quote; words really in my text or my answer are", async () => {
  const invented = session(grandfatherResult(), { coach_parts: [PARTS], coach_answer: [{ answered: "no", says: "less pollution causes fewer allergies", question: "How does he feel after a call?" }] });
  await invented.step({ key: "c-comment", action: "start" });
  await invented.step({ key: "c-comment", action: "dont_know" });
  await invented.step({ key: "c-comment", action: "answer", answer: "less polution?" });
  assert.strictEqual(invented.chat().at(-1), "coach: Not yet: that is not what changed yet. How does he feel after a call?");

  const inText = session(grandfatherResult(), { coach_parts: [PARTS], coach_answer: [{ answered: "no", says: "used to go years", question: "How does he feel after a call?" }] });
  await inText.step({ key: "c-comment", action: "start" });
  await inText.step({ key: "c-comment", action: "dont_know" });
  await inText.step({ key: "c-comment", action: "answer", answer: "he used to go years without calls" });
  assert.strictEqual(inText.chat().at(-1), "coach: Not yet: that says ‘used to go years’ again. How does he feel after a call?");

  const inAnswer = session(grandfatherResult(), { coach_parts: [PARTS], coach_answer: [{ answered: "no", says: "he got a phone", question: "How does he feel after a call?" }] });
  await inAnswer.step({ key: "c-comment", action: "start" });
  await inAnswer.step({ key: "c-comment", action: "dont_know" });
  await inAnswer.step({ key: "c-comment", action: "answer", answer: "he got a phone" });
  assert.strictEqual(inAnswer.chat().at(-1), "coach: Not yet: ‘he got a phone’ is not what changed yet. How does he feel after a call?");
});

test("F2: the opening line quotes the check's words only when they are in my text", async () => {
  const result = grandfatherResult();
  result.verdicts[2].evidence = "gave him reminiscences and joy"; // not in the text
  const s = session(result, { coach_parts: [PARTS] });
  await s.step({ key: "c-comment", action: "start" });
  assert.strictEqual(s.chat()[0], "coach: Your sentence does not say what changed yet.");
});

test("F2: the view leaves out a quote that is not in the text it was found in; with no text nothing is checked", () => {
  const result = grandfatherResult();
  result.verdicts[2].evidence = "gave him reminiscences and joy";
  result.verdicts[3] = { id: "accuracy", verdict: "not_yet", evidence: "a sentence nobody wrote", reason: "A slip.", fault: "", questions: [] };
  const checked = coachView({ skill: SKILL, curriculum, result, writing: WRITING });
  assert.strictEqual(checked.points[0].quote, "");
  assert.deepStrictEqual(checked.points[1].turns[0].list, [{ quote: "", line: "A slip." }]);
  const unchecked = coachView({ skill: SKILL, curriculum, result });
  assert.strictEqual(unchecked.points[0].quote, "gave him reminiscences and joy");
});

// ---- F3: never the same question twice on one point ----

test("F3: nextQuestion gives the check's question, the move's plain question, then others, and never one that was asked", () => {
  const state = { pool: ["What does he feel now?"], asked: [] };
  const point = { move: "so_what" };
  const seen = [];
  for (let i = 0; i < 20; i++) {
    const q = nextQuestion(point, state);
    if (!q) break;
    assert.ok(!seen.includes(q), "asked twice: " + q);
    seen.push(q);
    state.asked.push(q);
  }
  assert.strictEqual(seen[0], "What does he feel now?");
  assert.strictEqual(seen[1], "What changes for the person in your example: what they do, have or feel?");
  assert.deepStrictEqual(seen.slice(2, 5), ALT_QUESTIONS.so_what);
  assert.strictEqual(nextQuestion(point, state), "", "every question was asked");
  // A question is the same question whatever its capitals and punctuation.
  assert.strictEqual(nextQuestion(point, { pool: [], asked: ["WHAT DOES HE FEEL NOW"].concat(seen.slice(1)) }), "");
  for (const questions of Object.values(ALT_QUESTIONS)) {
    for (const q of questions) assert.ok(q.split(" ").length <= 10 && /^(What|Why|Who|Where|When|How)\b/.test(q), q);
  }
});

const TREES = "Planting trees in the city enhances the urban environment. As a result, the city will have a better air quality, leading to less respiratory illnesses.";
function chainResult(reason) {
  return {
    verdicts: [
      { id: "chain", verdict: "met", evidence: "the city will have a better air quality", reason: "ok", fault: "", questions: [] },
      { id: "varied", verdict: "met", evidence: "As a result", reason: "ok", fault: "", questions: [] },
      { id: "logical", verdict: "not_yet", evidence: "enhances the urban environment", reason, fault: "jump", questions: [] },
      { id: "strength", verdict: "met", evidence: "will have", reason: "ok", fault: "", questions: [] },
      { id: "accuracy", verdict: "met", evidence: "Planting trees", reason: "ok", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "ok" },
    other_issues: [],
    small_things: [],
    summary: "Not yet.",
  };
}

test("F3: a full check that sends the same point back again never asks a question twice; at the end it shows the model line", async () => {
  const result = chainResult("'enhances the urban environment' does not say what trees do.");
  const ctx = {
    skill: CHAIN, curriculum, result, writing: TREES, topic: "trees", level: { targetLevel: "C1" }, userId: 1, taskId: "t-9", c1Text: "", notes: [],
    fullCheck: async (text) => ({ result: { ...JSON.parse(JSON.stringify(result)), small_things: findSmallThings(text) }, passed: false }),
  };
  const askModel = async (request) => {
    if (request.purpose === "coach_parts") return { parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What do the trees do to the air?", frame: "result", replace: "", lead: "" };
    if (request.purpose === "coach_examples") return { examples: [], shape: "" };
    throw new Error("unexpected " + request.purpose);
  };
  const run = async (body) => {
    const { store, reply } = await runCoach(askModel, ctx, body);
    ctx.result.coach = store;
    return reply;
  };
  await run({ key: "c-logical", action: "start" });
  const asked = [];
  const stateOf = () => coachView({ skill: CHAIN, curriculum, result: ctx.result }).points.find((p) => p.key === "c-logical").state;
  let text = TREES;
  for (let i = 0; i < 12; i++) {
    text += " ";
    text = text.replace(/ +$/, "") + " Trees help " + "again ".repeat(i + 1).trim() + ".";
    await run({ key: "c-logical", action: "check_sentence", text });
    const state = stateOf();
    if (state.question) asked.push(state.question);
    if (!state.question) break;
  }
  assert.strictEqual(new Set(asked.map((q) => q.toLowerCase())).size, asked.length, "a question was asked twice: " + asked.join(" | "));
  const state = stateOf();
  assert.strictEqual(state.question, "", "no question is left, so none is asked again");
  assert.ok(state.rung >= 4, "the coach shows the model line (rung " + state.rung + ")");
  const last = coachView({ skill: CHAIN, curriculum, result: ctx.result }).points.find((p) => p.key === "c-logical").turns.filter((t) => !t.offer).at(-1).text;
  assert.match(last, /^Not yet: /);
  assert.match(last, /Look at the same step in the example on another topic/);
});

test("F3: two 'I don't know' in a row never ask the same question, and the model line asks nothing", async () => {
  const s = session(grandfatherResult(), {
    coach_parts: [PARTS],
    // The small model offers the same question again for "Ask yourself": it is skipped.
    coach_ask_yourself: [{ hint: "What changed for him after the calls?" }, { hint: "What changed for him after the calls?" }],
  });
  await s.step({ key: "c-comment", action: "start" });
  await s.step({ key: "c-comment", action: "dont_know" }); // rung 1
  await s.step({ key: "c-comment", action: "dont_know" }); // rung 2
  await s.step({ key: "c-comment", action: "dont_know" }); // rung 3
  const asked = s.state().asked;
  assert.strictEqual(new Set(asked.map((q) => q.toLowerCase())).size, asked.length, asked.join(" | "));
  assert.strictEqual(s.state().rung, 3);
  assert.ok(Array.isArray(s.state().directions));
  // One more "I don't know": the model line, which asks nothing (it used to ask the first question again).
  await s.step({ key: "c-comment", action: "dont_know" });
  assert.strictEqual(s.state().rung, 4);
  assert.strictEqual(s.state().question, "");
  assert.doesNotMatch(s.chat().at(-1), /\?$/);
});

// ---- S2: one weakness, one entry in the coach list ----

test("S2: two idea items that failed on the same words are ONE point that names both; the full check never adds the second back while the first is open", async () => {
  const result = chainResult("'enhances the urban environment' does not say what trees do.");
  // The chain item fails on the same words as the logical one, and says so.
  result.verdicts[0] = { id: "chain", verdict: "not_yet", evidence: "enhances the urban environment", reason: "A reader cannot see the next result.", fault: "", questions: [] };
  result.verdicts[2].same_as = "chain";
  const points = coachPoints(CHAIN, curriculum, result);
  assert.deepStrictEqual(points.map((p) => p.key), ["c-chain"]);
  assert.match(points[0].name, / \+ /);
  assert.deepStrictEqual(points[0].alsoKeys, ["c-logical"]);
  // The view has one point, and the lead line counts one idea.
  const view = coachView({ skill: CHAIN, curriculum, result });
  assert.strictEqual(view.points.length, 1);
  assert.match(view.lead, /One idea to add\./);

  // A full check of a new text that still marks both: the second one is not added as "One more point".
  const ctx = {
    skill: CHAIN, curriculum, result, writing: TREES, topic: "trees", level: { targetLevel: "C1" }, userId: 1, taskId: "t-11", c1Text: "", notes: [],
    fullCheck: async (text) => ({ result: { ...JSON.parse(JSON.stringify(result)), small_things: findSmallThings(text) }, passed: false }),
  };
  const askModel = async (request) => {
    if (request.purpose === "coach_parts") return { parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What do the trees do to the air?", frame: "result", replace: "", lead: "" };
    if (request.purpose === "coach_examples") return { examples: [], shape: "" };
    throw new Error("unexpected " + request.purpose);
  };
  const { store, reply } = await runCoach(askModel, ctx, { key: "c-chain", action: "check_sentence", text: TREES + " Trees clean the air." });
  ctx.result.coach = store;
  assert.strictEqual(reply.outcome, "error");
  assert.strictEqual(coachView({ skill: CHAIN, curriculum, result: ctx.result }).points.length, 1);
});

test("S2: when the first item is fixed and the second is still not yet on different words, the second comes as 'One more point'", async () => {
  const result = chainResult("x");
  result.verdicts[0] = { id: "chain", verdict: "not_yet", evidence: "enhances the urban environment", reason: "A reader cannot see the next result.", fault: "", questions: [] };
  result.verdicts[2].same_as = "chain";
  // The newest full check: chain is met now, logical is still not yet, on other words.
  const newer = JSON.parse(JSON.stringify(result));
  newer.verdicts[0] = { id: "chain", verdict: "met", evidence: "enhances the urban environment", reason: "ok", fault: "", questions: [] };
  delete newer.verdicts[2].same_as;
  newer.verdicts[2].evidence = "the city will have a better air quality";
  const ctx = {
    skill: CHAIN, curriculum, result, writing: TREES, topic: "trees", level: { targetLevel: "C1" }, userId: 1, taskId: "t-12", c1Text: "", notes: [],
    fullCheck: async (text) => ({ result: { ...newer, small_things: findSmallThings(text) }, passed: false }),
  };
  const askModel = async (request) => {
    if (request.purpose === "coach_parts") return { parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What do the trees do to the air?", frame: "result", replace: "", lead: "" };
    if (request.purpose === "coach_examples") return { examples: [], shape: "" };
    throw new Error("unexpected " + request.purpose);
  };
  const { store, reply } = await runCoach(askModel, ctx, { key: "c-chain", action: "check_sentence", text: TREES + " Trees clean the air." });
  ctx.result.coach = store;
  assert.strictEqual(reply.outcome, "correct");
  assert.deepStrictEqual(reply.followed, ["c-logical"]);
  const view = coachView({ skill: CHAIN, curriculum, result: ctx.result });
  assert.deepStrictEqual(view.points.map((p) => p.key), ["c-chain", "c-logical"]);
  // The reason "x" quotes none of my words, so the line says which words it is about (withMyWords()).
  assert.match(view.points[1].turns[0].text, /^One more point, about ‘the city will have a better air quality’: x /);
});
