// End-to-end test of Think first and Fix it together on stage 4 (full paragraph) of BOTH ladders (COACH-SPREAD, slice 3):
// real server, real database (in memory), the real small-model function with a FAKE client underneath, so it never calls
// the AI.
// - c1-developed-argument: a plan of six steps (the Think first prompt carries the job of each step, a fault of the ending
//   comes back), the coach adds the answer after an objection that is never answered;
// - b2-other-view: the same in B2 words, a plan is ready, no coach line says C1;
// - c1-formal-register (a wording skill): no Think first, but Fix it together on its idea point.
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

// ---- C1: a full argument ----

const ARGUMENT =
  "Long train journeys should include a silent carriage, for two practical reasons. First, silence lets commuters finish real work, since noise breaks the focus that reports and emails need. Second, it helps tired travellers sleep, so they arrive rested for the day ahead of them. Some people say a silent carriage wastes seats at quiet hours of the day. Many travellers would also find the rules hard to follow after a long week of work, and staff would have to remind them again and again. Even so, a single carriage is a small price for a calmer train. So a small change in seating could make long journeys calmer for everyone who rides.";
const OBJECTION = "Some people say a silent carriage wastes seats at quiet hours of the day.";

test("a C1 plan of six steps: the prompt carries the job of each step, the ending can be 'nothing new', and the card carries the plan", async () => {
  assert.strictEqual((await chooseTarget("C1")).status, 200);
  const card = skillCard(allLevels.C1.curriculum.skills.find((s) => s.id === "c1-developed-argument"));
  assert.deepStrictEqual(card.think.rows.map((r) => r.id), ["position", "reason1", "reason2", "objection", "answer", "ending"]);
  assert.strictEqual(card.think.modelNotes.length, 6);
  assert.strictEqual(card.think.linking.length, 5);
  assert.deepStrictEqual(card.think.faults.map((f) => f.id), ["no_support", "repeat", "no_contrast", "unanswered", "no_new_ending", "new_argument"]);
  const ok = { rows: [1, 2, 3, 4, 5, 6].map((n) => ({ n, verdict: "ok", reason: "" })) };
  reply = { [THINK]: { ...ok, arrows: [arrow(1, 2, "clear", "does_its_job"), arrow(2, 3, "clear", "does_its_job"), arrow(3, 4, "clear", "does_its_job"), arrow(4, 5, "clear", "does_its_job"), arrow(5, 6, "no_new_ending", "repeats", ["What follows from your reasons, that you have not said yet?"])] } };
  seen = [];
  const notes = ["Trains should have a silent carriage.", "Silence lets commuters work.", "It helps tired travellers sleep.", "Some say it wastes seats.", "But it is full at peak hours.", "So trains should have a silent carriage."];
  const think = await call("POST", "/api/today/think", { skillId: "c1-developed-argument", topic: "silent carriages", notes });
  assert.strictEqual(think.status, 200);
  assert.strictEqual(think.data.ready, false);
  assert.strictEqual(think.data.arrows[4].status, "no_new_ending");
  const system = seen[0].system;
  assert.match(system, /- \[What follows\]: the note ends with something NEW that follows from the whole plan/);
  assert.match(system, /Faults that can fit this step: no_new_ending, new_argument\./);
  assert.match(system, /- \[Your answer\]: the note answers the note before it/);
  assert.match(system, /- \[What the other side says\]: the note gives the OTHER side, with a reason, that goes against the note before it/);
});

test("an objection named and never answered: the coach adds the answer as a new sentence right after it", async () => {
  save("a-open", "c1-developed-argument", "silent carriages on trains", ARGUMENT, { concession: { evidence: OBJECTION, reason: "The objection is named but never answered with a reason.", fault: "unanswered", questions: ["What is your reason against what the other side says?"] } }, "C1", {
    position: "Long train journeys should include a silent carriage, for two practical reasons.",
    "two-reasons": "First, silence lets commuters finish real work, since noise breaks the focus that reports and emails need.",
    conclusion: "So a small change in seating could make long journeys calmer for everyone who rides.",
  });
  const { data } = await call("GET", "/api/today");
  assert.strictEqual(data.coachMode, true);
  assert.strictEqual(data.open.taskId, "a-open");
  assert.strictEqual(data.open.coach.points[0].key, "c-concession");
  reply = { [PARTS]: { parts: [{ ok: false, has: "" }], question: "What is your reason against what the other side says?", frame: "answer", replace: "", lead: "", attempt: false } };
  seen = [];
  const started = await call("POST", "/api/today/coach", { taskId: "a-open", key: "c-concession", action: "start" });
  assert.strictEqual(started.status, 200);
  const turn = started.data.coach.points[0].turns[0];
  assert.strictEqual(turn.text, "Your text does not answer the other side yet. Add one new sentence:");
  assert.strictEqual(turn.ending.newSentence, true);
  assert.strictEqual(turn.ending.added, " This ignores the fact that ___");
  const parts = seen.find((s) => /found not met yet/.test(s.system));
  assert.match(parts.system, /- attempt: true when the sentence sits where the job/);
});

// ---- B2: the other view ----

const VIEW =
  "Cinemas should ban phones during films, and I will explain why. A bright screen in a dark room spoils the film for everybody who sits behind the person with the phone. Many people also talk or send messages during the best scenes of a film, and it is hard to stay calm when this happens. Staff cannot always see who is using a phone, because the room is dark and the seats are close together. A ban would be easy to explain at the door, and it would also make the film feel special again. For these reasons, I think every cinema should have a clear rule about phones.";
const FIRST = "Cinemas should ban phones during films, and I will explain why.";

test("a B2 plan of three steps is ready; with no other view the coach adds a sentence, in B2 words and never C1", async () => {
  assert.strictEqual((await chooseTarget("B2")).status, 200);
  const card = skillCard(allLevels.B2.curriculum.skills.find((s) => s.id === "b2-other-view"));
  assert.deepStrictEqual(card.think.rows.map((r) => r.id), ["position", "otherview", "answer"]);
  reply = { [THINK]: { rows: [1, 2, 3].map((n) => ({ n, verdict: "ok", reason: "" })), arrows: [arrow(1, 2, "clear", "does_its_job"), arrow(2, 3, "clear", "does_its_job")] } };
  seen = [];
  const think = await call("POST", "/api/today/think", { skillId: "b2-other-view", topic: "phones in cinemas", notes: ["Phones should be banned.", "Some say a phone is needed in an emergency.", "But staff can call for help."] });
  assert.strictEqual(think.data.ready, true);
  assert.match(seen[0].system, /moving from B1 to B2 in English writing/);
  assert.doesNotMatch(seen[0].system, /\bC1\b/);

  save("v-open", "b2-other-view", "phones in cinemas", VIEW, { "other-view": { evidence: FIRST, reason: "The paragraph never says what people on the other side think.", questions: ["What would a thoughtful person on the other side say?"] } }, "B2", { position: FIRST });
  const { data } = await call("GET", "/api/today");
  assert.strictEqual(data.open.taskId, "v-open");
  reply = { [PARTS]: { parts: [{ ok: false, has: "" }], question: "What would a thoughtful person on the other side say?", frame: "other_view", replace: "", lead: "", attempt: true } };
  seen = [];
  const started = await call("POST", "/api/today/coach", { taskId: "v-open", key: "c-other-view", action: "start" });
  const turn = started.data.coach.points[0].turns[0];
  // The sentence is quoted by the met position: it stays, and the other view is a new sentence after it.
  assert.strictEqual(turn.ending.newSentence, true);
  assert.strictEqual(turn.ending.added, " Some people argue that ___");
  for (const request of seen) assert.doesNotMatch(request.system + request.user, /\bC1\b/, "no C1 for a B2 learner");
});

// ---- A wording skill: no Think first, Fix it together on its idea point ----

test("a wording skill (c1-formal-register): Think first is refused, the idea point still has the coach", async () => {
  assert.strictEqual((await chooseTarget("C1")).status, 200);
  const refused = await call("POST", "/api/today/think", { skillId: "c1-formal-register", topic: "a topic", notes: ["one", "two"] });
  assert.strictEqual(refused.status, 400);
  assert.match(refused.data.error, /no Think first step/);
  const text = "It is widely recognised that social media has changed the lives of teenagers. It could be argued that this change is significant. There is evidence to suggest that young people spend several hours a day on such platforms. This development is of considerable importance to educators, parents and policymakers alike. It would therefore appear that the matter deserves careful attention. Nevertheless, it remains difficult to draw firm conclusions at present. Further consideration of the issue would be desirable.";
  save("f-open", "c1-formal-register", "the effects of social media on teenagers", text, { argument: { evidence: "It could be argued that this change is significant.", reason: "Formal phrases, but no reason or evidence.", fault: "no_reason", questions: ["What changes for a teenager?"] } }, "C1");
  const { data } = await call("GET", "/api/today");
  assert.strictEqual(data.coachMode, true);
  assert.strictEqual(data.skill.think, null);
  assert.strictEqual(data.open.coach.points[0].key, "c-argument");
  reply = { [PARTS]: { parts: [{ ok: false, has: "" }], question: "What changes for a teenager?", frame: "reason", replace: "", lead: "", attempt: false } };
  const started = await call("POST", "/api/today/coach", { taskId: "f-open", key: "c-argument", action: "start" });
  assert.strictEqual(started.status, 200);
  assert.strictEqual(started.data.coach.points[0].turns[0].ending.added, ", because ___");
});
