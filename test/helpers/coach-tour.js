// A scripted tour of every step of "Fix it together" (coach.js) on the two C1 pilot skills, with a fake small
// model that records every request. Used by test/coach-pins.test.js (what a C1 learner sees and sends must not
// change) and test/coach-level.test.js (the same tour for a B2 learner never says "C1"). Not a test file.
process.env.BETTERWRITE_DB = ":memory:";

const { loadCurriculum } = require("../../curriculum");
const { runCoach, coachView, DIRECTIONS } = require("../../coach");
const { findSmallThings } = require("../../small-things");

const { curriculum: realCurriculum } = loadCurriculum();
const C1_READER = { targetLevel: "C1" };

const COMMENT = realCurriculum.skills.find((s) => s.id === "c1-example-comment");
const CHAIN = realCurriculum.skills.find((s) => s.id === "c1-cause-chain");

const GRANDFATHER =
  "Technology has improved the quality of life for older people. For instance, my grandfather now can call his son in USA using a mobile phone, whereas before he used to go years without ever contacting his son. This suggests that technology has not only improved his life but also gave him reminiscence.";
const TREES = "Planting trees in the city enhances the urban environment. As result, the city will have a better air quality, leading to less respiratory ilnesses.";

function grandfatherResult() {
  return {
    verdicts: [
      { id: "point", verdict: "met", evidence: "Technology has improved the quality of life for older people.", reason: "A clear point.", fault: "", questions: [] },
      { id: "specific-example", verdict: "met", evidence: "call his son in USA", reason: "A reader can picture it.", fault: "", questions: [] },
      { id: "comment", verdict: "not_yet", evidence: "gave him reminiscence", reason: "'reminiscence' means thinking about old times, not what the phone did for him.", fault: "restates_point", questions: ["In plain words, what changed for your grandfather?", "How does he feel after a call?"], answer: "This suggests that technology has not only improved his life but also given him a sense of closeness to his son." },
      { id: "accuracy", verdict: "not_yet", evidence: "in USA", reason: "'in USA': this country name takes 'the'.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    summary: "Not yet.",
  };
}

function treesResult() {
  return {
    verdicts: [
      { id: "chain", verdict: "met", evidence: "leading to less respiratory ilnesses", reason: "ok", fault: "", questions: [] },
      { id: "varied", verdict: "not_yet", evidence: "leading to", reason: "Only 'leading to' links your steps.", fault: "", questions: [] },
      { id: "logical", verdict: "not_yet", evidence: "enhances the urban environment", reason: "'enhances the urban environment' does not say what trees change.", fault: "jump", questions: ["What do the trees do to the air?"] },
      { id: "strength", verdict: "met", evidence: "will have", reason: "ok", fault: "", questions: [] },
      { id: "accuracy", verdict: "not_yet", evidence: "As result", reason: "'As result' needs 'a'.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "ok" },
    other_issues: [],
    small_things: [],
    summary: "Not yet.",
  };
}

const allMet = (result) => {
  const copy = JSON.parse(JSON.stringify(result));
  delete copy.coach;
  for (const v of copy.verdicts) Object.assign(v, { verdict: "met", reason: "It does what the item needs.", fault: "", questions: [] });
  return copy;
};

// The same fake model for every scenario: it records the whole request and answers by purpose.
function recorder(log) {
  let languageJudged = 0;
  return async (request) => {
    log.push({ purpose: request.purpose, system: request.system, user: request.user, schema: request.schema, model: request.model || "" });
    switch (request.purpose) {
      case "coach_parts":
        return { parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What changed for him after the calls?", frame: "feeling", replace: "gave him reminiscence", lead: "gave him" };
      case "coach_answer":
        return { answered: "no", says: "he got a phone", question: "How does he feel after a call?", after: "" };
      case "coach_ask_yourself":
        return { hint: "What were the years without calls like for him?" };
      case "coach_direction":
        return { question: "How does he feel now after a call?" };
      case "coach_answer_shown":
        return { sentence: "This suggests that technology has not only improved his life but also given him back a sense of closeness to his son.", replaces: "This suggests that technology has not only improved his life but also gave him reminiscence.", why: "It names what changed for him: he feels close to his son again." };
      case "coach_explain":
        return { answer: "Your 'gave him reminiscence' names a memory, not a change. Think of a friend who moved away: what you feel after a call is the change." };
      case "coach_examples":
        return { examples: ["The factory closed, **so the corner cafe lost its lunch trade**.", "Rent rose, **so young families moved out**."], shape: "one change, then so + the next change" };
      case "coach_check":
        languageJudged += 1;
        return languageJudged % 2 === 1
          ? { outcome: "still_there", feedback: "'leading to' is still the only link between your steps." }
          : { outcome: "fixed", feedback: "'which leads to' is a new link between your steps." };
      default:
        throw new Error("No fake answer for " + request.purpose);
    }
  };
}

function makeSession(curriculum, reader, skill, result, writing, topic, log, checks) {
  const queue = Array.isArray(checks) ? [...checks] : [checks];
  const fullCheck = async (text) => {
    const answer = JSON.parse(JSON.stringify(queue.length > 1 ? queue.shift() : queue[0]));
    answer.small_things = findSmallThings(text);
    return { result: answer, passed: answer.verdicts.every((v) => v.verdict === "met") && !answer.small_things.some((t) => t.blocking) };
  };
  const ctx = { skill, curriculum, result, writing, topic, level: reader, userId: 1, taskId: "t-1", c1Text: "", notes: [], fullCheck, answersBefore: 0, freeAnswers: 2 };
  const out = [];
  return {
    out,
    async step(askModel, body) {
      try {
        const { store, reply } = await runCoach(askModel, ctx, body);
        ctx.result.coach = store;
        out.push({ body, reply });
      } catch (error) {
        out.push({ body, error: error.message, status: error.status || 0 });
      }
    },
    view() {
      return coachView({ skill, curriculum, result: ctx.result, writing });
    },
  };
}

// A tour of every coach step on both pilots. Everything it sends and shows is recorded.
async function tour(curriculum = realCurriculum, reader = C1_READER) {
  const session = (...args) => makeSession(curriculum, reader, ...args);
  const log = [];
  const askModel = recorder(log);
  const runs = {};

  // Example and comment: the ladder to the end, the shown answer, "I don't understand".
  const ladder = session(COMMENT, grandfatherResult(), GRANDFATHER, "technology helping older people", log, allMet(grandfatherResult()));
  for (const body of [
    { key: "c-comment", action: "start" },
    { key: "c-comment", action: "dont_know" },
    { key: "c-comment", action: "answer", answer: "he got a phone" },
    { key: "c-comment", action: "answer", answer: "he talks more" },
    { key: "c-comment", action: "dont_know" },
    { key: "c-comment", action: "direction", direction: DIRECTIONS.so_what[0].label },
    { key: "c-comment", action: "dont_know" },
    { key: "c-comment", action: "dont_know" },
    { key: "c-comment", action: "show_answer" },
    { key: "c-comment", action: "explain" },
    { key: "c-comment", action: "check_sentence", text: GRANDFATHER.replace("gave him reminiscence", "given him a sense of closeness to his son") },
  ]) await ladder.step(askModel, body);
  runs.comment = { steps: ladder.out, view: ladder.view() };

  // The same item without the curriculum's own examples: the model writes "See it done" at C1.
  const bare = JSON.parse(JSON.stringify(COMMENT));
  for (const item of bare.checklist) {
    delete item.examples;
    delete item.exampleShape;
  }
  const noExamples = session(bare, grandfatherResult(), GRANDFATHER, "technology helping older people", log, allMet(grandfatherResult()));
  await noExamples.step(askModel, { key: "c-comment", action: "start" });
  runs.commentWithoutExamples = { steps: noExamples.out, view: noExamples.view() };

  // A yes answer (the frame line and the place), then a check that is still not yet (the full check's own reason).
  const saidYes = async (request) => (request.purpose === "coach_answer" ? { answered: "yes", says: "", question: "", after: "" } : askModel(request));
  const yes = session(COMMENT, grandfatherResult(), GRANDFATHER, "technology helping older people", log, grandfatherResult());
  for (const body of [
    { key: "c-comment", action: "start" },
    { key: "c-comment", action: "dont_know" },
    { key: "c-comment", action: "answer", answer: "he feels close to his son again" },
    { key: "c-comment", action: "check_sentence", text: GRANDFATHER.replace("gave him reminiscence", "given him a sense of closeness to his son") },
  ]) await yes.step(saidYes, body);
  runs.commentYes = { steps: yes.out, view: yes.view() };

  // Cause chain: an idea point, a language point (not the last, so the language judge), then the small slips.
  const logicalMet = treesResult();
  logicalMet.verdicts.find((v) => v.id === "logical").verdict = "met";
  const chain = session(CHAIN, treesResult(), TREES, "a city planting more trees", log, [logicalMet, allMet(treesResult())]);
  const explained = TREES.replace("environment.", "environment, because trees take in dust and fumes.");
  for (const body of [
    { key: "c-logical", action: "start" },
    { key: "c-logical", action: "dont_know" },
    { key: "c-logical", action: "dont_know" },
    { key: "c-logical", action: "check_sentence", text: explained },
    { key: "c-varied", action: "explain", text: explained },
    { key: "c-varied", action: "check_sentence", text: explained.replace("ilnesses", "illnesses") },
    { key: "c-varied", action: "check_sentence", text: explained.replace("leading to", "which leads to") },
    { key: "slips", action: "check_sentence", text: explained.replace("As result", "As a result").replace("leading to", "which leads to").replace("ilnesses", "illnesses") },
  ]) await chain.step(askModel, body);
  runs.chain = { steps: chain.out, view: chain.view() };

  // "Show me the answer" with no hidden answer from the check: the task model writes it.
  const noAnswer = grandfatherResult();
  delete noAnswer.verdicts.find((v) => v.id === "comment").answer;
  const shown = session(COMMENT, noAnswer, GRANDFATHER, "technology helping older people", log, allMet(grandfatherResult()));
  for (const body of [
    { key: "c-comment", action: "start" },
    { key: "c-comment", action: "dont_know" },
    { key: "c-comment", action: "dont_know" },
    { key: "c-comment", action: "dont_know" },
    { key: "c-comment", action: "show_answer" },
  ]) await shown.step(askModel, body);
  runs.commentShown = { steps: shown.out, view: shown.view() };

  // A chat that was opened and then asked again after the C1 version rung: the 409 message.
  const reveal = session(COMMENT, grandfatherResult(), GRANDFATHER, "technology helping older people", log, allMet(grandfatherResult()));
  for (const action of ["start", "dont_know", "dont_know", "dont_know", "dont_know", "dont_know", "dont_know"]) await reveal.step(askModel, { key: "c-comment", action });
  runs.reveal = { steps: reveal.out, view: reveal.view() };

  return { requests: log, runs };
}


module.exports = { tour, COMMENT, CHAIN, C1_READER, realCurriculum, GRANDFATHER, TREES, grandfatherResult, treesResult, makeSession, recorder, allMet };
