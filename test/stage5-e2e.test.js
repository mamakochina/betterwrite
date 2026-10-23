// End-to-end test of Think first and Fix it together on stage 5 (short essay) of BOTH ladders (COACH-SPREAD, slice 4): real
// server, real database (in memory), the real small-model function with a FAKE client underneath, so it never calls the AI.
// - c1-essay-conclusion: an essay plan of five steps (the Think first prompt carries the job of each step, 'nothing new at the
//   end' comes back), the coach quotes a new argument in the conclusion and names the paragraph;
// - b2-essay-intro: a plan is ready; a general opening is written again in its place, the label names the first paragraph,
//   and no line a B2 learner reads says C1.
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

const COOKING = [
  "As ready meals and food delivery apps become part of everyday life, fewer young people learn to cook at home. Many educators therefore argue that cooking should become a compulsory school subject. I believe that it should, provided it is taught as a practical life skill rather than as an occasional treat.",
  "The strongest argument is health. Children who can prepare simple meals from fresh ingredients are less dependent on processed food, which is often high in salt, sugar and fat. Habits formed early tend to last, so a few hours of cooking each term could bring benefits that continue well into adulthood.",
  "Cooking also connects naturally with other subjects. Measuring ingredients uses maths, following a recipe practises careful reading, and planning a meal on a budget teaches basic money skills. Cooking lessons therefore need not take time from the core curriculum; they can reinforce it.",
  "The main obstacle is practical. Many schools lack suitable kitchens, and teachers would need training. These costs are real, but they could be reduced by sharing facilities between schools or by starting with simple dishes.",
  "In conclusion, cooking deserves a regular place in the timetable because it protects children's health and builds skills they will use every day. Moreover, cooking together would also make school canteens cheaper to run, because pupils could prepare part of the lunch themselves.",
].join("\n\n");
const NEW_ARGUMENT = "Moreover, cooking together would also make school canteens cheaper to run, because pupils could prepare part of the lunch themselves.";

test("a C1 essay plan of five steps: the prompt carries the job of each step, 'nothing new at the end' comes back, and the card carries the plan", async () => {
  assert.strictEqual((await chooseTarget("C1")).status, 200);
  const card = skillCard(allLevels.C1.curriculum.skills.find((s) => s.id === "c1-essay-conclusion"));
  assert.deepStrictEqual(card.think.rows.map((r) => r.id), ["position", "main1", "main2", "answer", "final"]);
  assert.strictEqual(card.think.modelNotes.length, 5);
  assert.strictEqual(card.think.linking.length, 4);
  assert.ok(card.think.faults.some((f) => f.id === "no_new_ending"));
  reply = { [THINK]: { rows: [1, 2, 3, 4, 5].map((n) => ({ n, verdict: "ok", reason: "" })), arrows: [arrow(1, 2, "clear", "does_its_job"), arrow(2, 3, "clear", "does_its_job"), arrow(3, 4, "clear", "does_its_job"), arrow(4, 5, "no_new_ending", "repeats", ["What follows from everything you wrote?"])] } };
  seen = [];
  const notes = ["Free bikes are worth the cost.", "Bikes cost less than roads.", "Riding keeps people healthy.", "So free bikes are a sound use of money.", "So free bikes are worth the cost."];
  const think = await call("POST", "/api/today/think", { skillId: "c1-essay-conclusion", topic: "free bikes", notes });
  assert.strictEqual(think.status, 200);
  assert.strictEqual(think.data.ready, false);
  assert.strictEqual(think.data.arrows[3].status, "no_new_ending");
  assert.match(seen[0].system, /- \[A final thought\]: the note ends with something NEW that follows from the whole plan/);
  assert.match(seen[0].system, /- \[Your answer\]: the note comes back to the view of the first note/);
  assert.match(seen[0].system, /Faults that can fit this step: no_new_ending, new_argument\./);
});

test("the coach quotes a new argument in the conclusion and names the paragraph; the shown line says where it goes", async () => {
  save("e-open", "c1-essay-conclusion", "should children learn to cook at school?", COOKING, { "no-new": { evidence: NEW_ARGUMENT, reason: "A new argument about canteens appears for the first time in the conclusion.", questions: ["Which body paragraph does this argument belong in?"] } }, "C1", {
    answers: "In conclusion, cooking deserves a regular place in the timetable because it protects children's health and builds skills they will use every day.",
  });
  const { data } = await call("GET", "/api/today");
  assert.strictEqual(data.coachMode, true);
  assert.strictEqual(data.open.taskId, "e-open");
  assert.strictEqual(data.open.coach.points[0].key, "c-no-new");
  reply = { [PARTS]: { parts: [{ ok: false, has: "" }], question: "Which body paragraph does this argument belong in?", frame: "cut", replace: "", lead: "", attempt: true } };
  seen = [];
  const started = await call("POST", "/api/today/coach", { taskId: "e-open", key: "c-no-new", action: "start" });
  assert.strictEqual(started.status, 200);
  const turn = started.data.coach.points[0].turns[0];
  assert.strictEqual(turn.text, "This sentence in your last paragraph brings a new argument into the conclusion. Take it out, or move it into a body paragraph.");
  assert.strictEqual(turn.quote, NEW_ARGUMENT);
  assert.strictEqual(turn.ending, null);
});

test("a B2 essay plan is ready; a general opening is written again in its place, the label names the first paragraph, never C1", async () => {
  assert.strictEqual((await chooseTarget("B2")).status, 200);
  const card = skillCard(allLevels.B2.curriculum.skills.find((s) => s.id === "b2-essay-intro"));
  assert.deepStrictEqual(card.think.rows.map((r) => r.id), ["context", "view", "reasons", "body1", "body2"]);
  reply = { [THINK]: { rows: [1, 2, 3, 4, 5].map((n) => ({ n, verdict: "ok", reason: "" })), arrows: [1, 2, 3, 4].map((n) => arrow(n, n + 1, "clear", "does_its_job")) } };
  seen = [];
  const think = await call("POST", "/api/today/think", { skillId: "b2-essay-intro", topic: "free bikes", notes: ["Cities lend free bikes.", "Free bikes are worth the cost.", "Cost and health.", "Bikes cost less than roads.", "Riding keeps people healthy."] });
  assert.strictEqual(think.data.ready, true);
  assert.match(seen[0].system, /moving from B1 to B2 in English writing/);
  assert.doesNotMatch(seen[0].system, /\bC1\b/);

  const model = allLevels.B2.curriculum.skills.find((s) => s.id === "b2-essay-intro").model.text;
  const opening = "In many popular cities, crowds of tourists now queue for hours outside famous churches, castles and museums.";
  assert.ok(model.includes(opening));
  const essay = model.replace(opening, "Tourism is very important today.");
  save("i-open", "b2-essay-intro", "should tourists pay to visit famous sights?", essay, { context: { evidence: "Tourism is very important today.", reason: "The opening is a general statement, not a real situation.", questions: ["Why do people ask this question today?"] } }, "B2", {
    view: "In my view, tourists should pay, because the money protects the sights and also helps the people who live around them.",
  });
  const { data } = await call("GET", "/api/today");
  assert.strictEqual(data.open.taskId, "i-open");
  reply = { [PARTS]: { parts: [{ ok: false, has: "" }], question: "Why do people ask this question today?", frame: "context", replace: "", lead: "", attempt: true } };
  seen = [];
  const started = await call("POST", "/api/today/coach", { taskId: "i-open", key: "c-context", action: "start" });
  assert.strictEqual(started.status, 200);
  const turn = started.data.coach.points[0].turns[0];
  assert.strictEqual(turn.ending.replacesSentence, true);
  assert.strictEqual(turn.ending.paragraph, "first paragraph");
  assert.strictEqual(turn.ending.added, " In recent years, ___");
  for (const request of seen) assert.doesNotMatch(request.system + request.user, /\bC1\b/, "no C1 for a B2 learner");
});
