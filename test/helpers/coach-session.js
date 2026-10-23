// A scripted Fix it together session with a fake small model, for the tests of the stages that have paragraphs and
// essays (COACH-SPREAD, slices 2-4). session(curriculum, skill, result, writing, answers, checks) runs real coach.js
// steps: answers = { purpose: [reply, ...] } (the small model), checks = the full checks the coach asks for (the last
// one repeats; no checks = every point met).
const { runCoach, coachView } = require("../../coach");
const { findSmallThings } = require("../../small-things");

// A check result for a skill: every checklist item met, with `notYet` = { itemId: { evidence, reason, questions?, answer?, fault? } }
// not yet. Evidence of a met item is the first words of the text unless `metEvidence` says another.
function resultFor(skill, notYet = {}, metEvidence = {}) {
  const verdicts = skill.checklist.map((item) => {
    const bad = notYet[item.id];
    if (bad) return { id: item.id, verdict: "not_yet", evidence: bad.evidence, reason: bad.reason || "Not yet.", fault: bad.fault || "", questions: bad.questions || [], ...(bad.answer ? { answer: bad.answer } : {}) };
    return { id: item.id, verdict: "met", evidence: metEvidence[item.id] || "x", reason: "ok", fault: "", questions: [] };
  });
  verdicts.push({ id: "accuracy", verdict: "met", evidence: "x", reason: "ok", fault: "", questions: [] });
  return { verdicts, on_topic: { verdict: "met", reason: "ok" }, other_issues: [], small_things: [], summary: "Not yet." };
}

function session(curriculum, skill, result, writing, answers, checks, extra = {}) {
  const calls = [];
  const askModel = async (request) => {
    calls.push(request);
    const list = answers[request.purpose];
    if (!list) throw new Error("No fake answer for " + request.purpose);
    return list.length > 1 ? list.shift() : list[0];
  };
  const queue = checks && checks.length > 0 ? [...checks] : null;
  const fullCheck = async (text) => {
    const answer = JSON.parse(JSON.stringify(queue ? (queue.length > 1 ? queue.shift() : queue[0]) : result));
    if (!queue) for (const v of answer.verdicts) Object.assign(v, { verdict: "met", fault: "", questions: [] });
    answer.small_things = findSmallThings(text);
    return { result: answer, passed: answer.verdicts.every((v) => v.verdict === "met") };
  };
  const ctx = { skill, curriculum, result, writing, topic: extra.topic || "a topic", level: { targetLevel: curriculum.level }, userId: 1, taskId: "t-1", c1Text: "", notes: [], fullCheck, answersBefore: 0, freeAnswers: 2 };
  return {
    ctx,
    calls,
    askModel,
    async step(body) {
      const { store, reply } = await runCoach(askModel, ctx, body);
      ctx.result.coach = store;
      return reply;
    },
    view() {
      return coachView({ skill, curriculum, result: ctx.result, writing });
    },
    point(i = 0) {
      return this.view().points[i];
    },
  };
}

// The reply of the parts call: one part, not ok, with the frame and (for a paragraph) whether the sentence is a weak try.
const partsReply = (frame, extra = {}) => ({ parts: [{ ok: false, has: "" }], question: "What is the one thing your reader still wants to know here?", frame, replace: "", lead: "", ...extra });

module.exports = { session, resultFor, partsReply };
