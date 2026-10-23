// End-to-end test of Think first and Fix it together on stage 3 (short paragraph) of BOTH ladders (COACH-SPREAD, slice 2):
// real server, real database (in memory), the real small-model function with a FAKE client underneath, so it never calls
// the AI.
// - a C1 skill (c1-counterargument): the Think first prompt carries the job of each step, a fault of the plan is shown,
//   the coach writes a weak answer again in its place and "Show me the answer" takes that sentence's place whole;
// - a B2 skill (b2-pros-cons): the same in B2 words, a plan is ready, the last sentence is written again with the weighing frame;
// - c1-problem-solution: a point whose sentence a met point quotes gets a new sentence, never a replacement.
process.env.BETTERWRITE_DB = ":memory:";
process.env.ANTHROPIC_API_KEY = "test-key-for-a-fake-client";

const test = require("node:test");
const assert = require("node:assert");
const { server, allLevels } = require("../server");
const { getClient } = require("../analyze");
const { saveAttempt } = require("../task-store");
const { skillCard } = require("../today");
const { HINT_MODEL, TASK_MODEL } = require("../config");

let seen = [];
let reply = {};
let baseUrl;

test.before(async () => {
  const client = getClient();
  client.messages.create = async (request) => {
    seen.push({ system: request.system, user: request.messages[0].content, model: request.model });
    const marker = Object.keys(reply).find((m) => request.system.includes(m));
    if (!marker) throw new Error("No fake answer for: " + request.system.slice(0, 100));
    const answer = reply[marker];
    return { model: request.model || HINT_MODEL, usage: { input_tokens: 50, output_tokens: 20 }, content: [{ type: "text", text: JSON.stringify(Array.isArray(answer) ? (answer.length > 1 ? answer.shift() : answer[0]) : answer) }] };
  };
  client.beta.messages.create = async () => ({ model: TASK_MODEL, stop_reason: "end_turn", usage: { input_tokens: 500, output_tokens: 200 }, content: [{ type: "text", text: JSON.stringify({ mistakes: [], correct_uses: [], phrase_uses: [], word_upgrade: [] }) }] });
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => {
  server.closeAllConnections();
  server.close();
});

async function call(method, path, body) {
  const response = await fetch(baseUrl + path, method === "GET" ? {} : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}
const chooseTarget = (targetLevel) => call("PUT", "/api/profile", { targetLevel, goal: "General" });

const PARTS = "against ONE point a check found not met yet";
const THINK = "Before they write, they put the steps of their idea in short planning notes";

function verdicts(skill, notYet, metEvidence = {}) {
  return [...skill.checklist.map((i) => i.id), "accuracy"].map((id) => {
    const bad = notYet[id];
    return bad
      ? { id, verdict: "not_yet", evidence: bad.evidence, reason: bad.reason, fault: bad.fault || "", questions: bad.questions || [], ...(bad.answer ? { answer: bad.answer } : {}) }
      : { id, verdict: "met", evidence: metEvidence[id] || "ok", reason: "Fine.", fault: "", questions: [] };
  });
}
function save(taskId, skillId, topic, text, notYet, level, metEvidence) {
  const skill = allLevels[level].curriculum.skills.find((s) => s.id === skillId);
  saveAttempt(1, { taskId, skillId, topic, text, passed: false, result: { verdicts: verdicts(skill, notYet, metEvidence), on_topic: { verdict: "met", reason: "On topic." }, other_issues: [], small_things: [], summary: "Not yet." } });
}
const arrow = (from, to, status, effect, questions = []) => ({ from, to, new_in_second: status === "clear" ? "a reason" : "nothing new", effect, status, questions });

// ---- C1: the other side, a weak answer ----

const COUNTER =
  "Some argue that everyone should go to university, because a degree leads to better jobs and a more secure future. There is some truth in this, since graduates often earn more on average than people who leave school at eighteen. However, this is not true for everybody. Many skilled trades pay well without a degree, and the training is usually paid by the employer. Universities are also very expensive for families with several children, and many students finish with large debts. In my opinion, young people should choose the path that suits them best, not the one that sounds most impressive.";
const WEAK = "However, this is not true for everybody.";

test("a C1 plan: the Think first data and prompt carry the job of each step, and a fault of the plan comes back", async () => {
  assert.strictEqual((await chooseTarget("C1")).status, 200);
  const card = skillCard(allLevels.C1.curriculum.skills.find((s) => s.id === "c1-counterargument"));
  assert.deepStrictEqual(card.think.rows.map((r) => r.id), ["other", "reason", "answer"]);
  assert.deepStrictEqual(card.think.faults.map((f) => f.id), ["no_support", "repeat", "unanswered"]);
  assert.deepStrictEqual(card.think.linking, [["They argue this because ...", "..., since ..."], ["Yet this overlooks ...", "However, ..."]]);
  assert.strictEqual(card.think.modelNotes.length, 3);
  reply = {
    [THINK]: {
      rows: [{ n: 1, verdict: "ok", reason: "" }, { n: 2, verdict: "ok", reason: "" }, { n: 3, verdict: "ok", reason: "" }],
      arrows: [arrow(1, 2, "clear", "does_its_job"), arrow(2, 3, "unanswered", "other_job", ["What is your own reason for disagreeing?"])],
    },
  };
  seen = [];
  const think = await call("POST", "/api/today/think", { skillId: "c1-counterargument", topic: "tuition fees", notes: ["Some think fees are fair.", "Students get a better job later.", "Fees are still bad."] });
  assert.strictEqual(think.status, 200);
  assert.strictEqual(think.data.ready, false);
  assert.strictEqual(think.data.toFix, 1);
  assert.strictEqual(think.data.arrows[1].status, "unanswered");
  const system = seen[0].system;
  assert.match(system, /- \[Their reason\]: the note gives a reason or a detail that backs up the note before it/);
  assert.match(system, /- \[Your answer\]: the note answers the note before it \(the view of the other side\) with a reason of the writer's own/);
  assert.match(system, /Faults that can fit this step: unanswered, repeat\./);
  assert.match(system, /The C1 bar\./);
  // The same notes with a clear second arrow: ready.
  reply = {
    [THINK]: { rows: [{ n: 1, verdict: "ok", reason: "" }, { n: 2, verdict: "ok", reason: "" }, { n: 3, verdict: "ok", reason: "" }], arrows: [arrow(1, 2, "clear", "does_its_job"), arrow(2, 3, "clear", "does_its_job")] },
  };
  const ready = await call("POST", "/api/today/think", { skillId: "c1-counterargument", topic: "tuition fees", notes: ["Some think fees are fair.", "Students get a better job later.", "But fees keep poorer students out of the best courses."] });
  assert.strictEqual(ready.data.ready, true);
  // A fault of another skill is not a fault of this plan: the arrow is dropped and the answer cannot be used.
  reply = { [THINK]: { rows: [{ n: 1, verdict: "ok", reason: "" }, { n: 2, verdict: "ok", reason: "" }], arrows: [arrow(1, 2, "no_decision", "other_job", ["Which side wins?"])] } };
  const wrong = await call("POST", "/api/today/think", { skillId: "c1-counterargument", topic: "tuition fees", notes: ["Some think fees are fair.", "Students get a better job later.", ""] });
  assert.strictEqual(wrong.status, 502);
});

test("the coach writes a weak answer again in its place, and the answer it shows takes that sentence's place whole", async () => {
  save("c-open", "c1-counterargument", "whether everyone should go to university", COUNTER, { rebuttal: { evidence: WEAK, reason: "The answer gives no reason.", questions: ["What is your reason for disagreeing?", "Who does not need a degree?"], answer: "However, this ignores young people who learn faster by working." } }, "C1", {
    opposing: "Some argue that everyone should go to university, because a degree leads to better jobs and a more secure future.",
    fair: "There is some truth in this, since graduates often earn more on average than people who leave school at eighteen.",
  });
  const { data } = await call("GET", "/api/today");
  assert.strictEqual(data.coachMode, true);
  assert.strictEqual(data.open.taskId, "c-open");
  assert.strictEqual(data.open.coach.points[0].key, "c-rebuttal");
  reply = { [PARTS]: { parts: [{ ok: false, has: "" }], question: "What is your reason for disagreeing?", frame: "answer", replace: "", lead: "", attempt: true } };
  seen = [];
  const started = await call("POST", "/api/today/coach", { taskId: "c-open", key: "c-rebuttal", action: "start" });
  assert.strictEqual(started.status, 200);
  const turn = started.data.coach.points[0].turns[0];
  assert.strictEqual(turn.text, "‘However, this is not true for everybody’ does not answer the other side yet. Write it again like this:");
  assert.strictEqual(turn.ending.replacesSentence, true);
  assert.strictEqual(turn.ending.replaced, WEAK);
  const parts = seen.find((s) => /found not met yet/.test(s.system));
  assert.match(parts.system, /- attempt: true when the sentence sits where the job/);
  for (const action of ["dont_know", "dont_know"]) assert.strictEqual((await call("POST", "/api/today/coach", { taskId: "c-open", key: "c-rebuttal", action })).status, 200);
  const shown = await call("POST", "/api/today/coach", { taskId: "c-open", key: "c-rebuttal", action: "show_answer" });
  assert.strictEqual(shown.status, 200);
  const last = shown.data.coach.points[0].turns.at(-1);
  assert.strictEqual(last.answer.where, "Put it in place of your sentence ‘However, this is not true for…’.");
  assert.strictEqual(last.answer.whole, true);
  assert.strictEqual(last.answer.sentence, "However, this ignores young people who learn faster by working.");
  assert.strictEqual(last.room, undefined);
});

// ---- B2: advantages and disadvantages ----

const PROS =
  "Studying online has clear advantages and disadvantages. One advantage is that students can learn from home, so they save time and money on travel. On the other hand, it is harder to stay focused without a teacher in the room, because it is easy to open another tab or answer a message. Many students also miss talking to friends after class. So there are good and bad points about studying online.";
const LAST = "So there are good and bad points about studying online.";

test("a B2 plan is ready; the last sentence is written again with the weighing frame, in B2 words", async () => {
  assert.strictEqual((await chooseTarget("B2")).status, 200);
  const card = skillCard(allLevels.B2.curriculum.skills.find((s) => s.id === "b2-pros-cons"));
  assert.deepStrictEqual(card.think.rows.map((r) => r.id), ["advantage", "disadvantage", "judgement"]);
  assert.deepStrictEqual(card.think.faults.map((f) => f.id), ["no_contrast", "repeat", "no_comparison"]);
  reply = {
    [THINK]: { rows: [{ n: 1, verdict: "ok", reason: "" }, { n: 2, verdict: "ok", reason: "" }, { n: 3, verdict: "ok", reason: "" }], arrows: [arrow(1, 2, "clear", "does_its_job"), arrow(2, 3, "clear", "does_its_job")] },
  };
  seen = [];
  const think = await call("POST", "/api/today/think", { skillId: "b2-pros-cons", topic: "working from a cafe", notes: ["Cafes are lively, so it is easy to feel inspired.", "Cafes are noisy, so it is hard to read.", "Noise matters more, because I cannot think."] });
  assert.strictEqual(think.data.ready, true);
  assert.match(seen[0].system, /moving from B1 to B2 in English writing/);
  assert.match(seen[0].system, /The learner reads your words at about B1\./);
  assert.doesNotMatch(seen[0].system, /\bC1\b/);

  save("b-open", "b2-pros-cons", "studying abroad", PROS, { judgement: { evidence: LAST, reason: "It does not say which side matters more.", questions: ["Which side matters more to you, and why?"] } }, "B2", {
    advantage: "One advantage is that students can learn from home, so they save time and money on travel.",
    disadvantage: "it is harder to stay focused without a teacher in the room, because it is easy to open another tab or answer a message",
  });
  const { data } = await call("GET", "/api/today");
  assert.strictEqual(data.open.taskId, "b-open");
  reply = { [PARTS]: { parts: [{ ok: false, has: "" }], question: "Which side matters more to you, and why?", frame: "weigh", replace: "", lead: "", attempt: true } };
  seen = [];
  const started = await call("POST", "/api/today/coach", { taskId: "b-open", key: "c-judgement", action: "start" });
  assert.strictEqual(started.status, 200);
  const turn = started.data.coach.points[0].turns[0];
  assert.strictEqual(turn.ending.replacesSentence, true);
  assert.strictEqual(turn.ending.added, " On balance, ___ matters more because ___");
  assert.strictEqual(turn.ending.replaced, LAST);
  for (const request of seen) assert.doesNotMatch(request.system + request.user, /\bC1\b/, "no C1 for a B2 learner");
});

// ---- A sentence that a met point quotes is never written again ----

test("a missing cause: the problem sentence is quoted by a met point, so the cause is a new sentence after it", async () => {
  assert.strictEqual((await chooseTarget("C1")).status, 200);
  const text = "Many night-shift nurses cannot get home safely after work. One way to deal with this is for hospitals to run a cheap shared minibus after midnight. The service would be easy to start because the hospital already owns the vehicles. Staff could book a seat through a simple phone message each afternoon. Nurses would then arrive home rested and ready for the next shift. The idea is cheap, and it protects people who already work very hard for their patients.";
  const problem = "Many night-shift nurses cannot get home safely after work.";
  save("p-open", "c1-problem-solution", "a missing bus", text, { cause: { evidence: problem, reason: "No cause is given.", questions: ["Why does this problem happen?"] } }, "C1", { problem });
  reply = { [PARTS]: { parts: [{ ok: false, has: "" }], question: "Why does this problem happen?", frame: "cause", replace: "", lead: "", attempt: true } };
  const { data } = await call("GET", "/api/today");
  assert.strictEqual(data.open.taskId, "p-open");
  const started = await call("POST", "/api/today/coach", { taskId: "p-open", key: "c-cause", action: "start" });
  const turn = started.data.coach.points[0].turns[0];
  assert.strictEqual(turn.text, "Your text does not say why it happens yet. Add one new sentence:");
  assert.strictEqual(turn.ending.newSentence, true);
  assert.strictEqual(turn.ending.added, " This happens because ___");
});
