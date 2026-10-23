// End-to-end test of Think first and Fix it together on stage 2 of BOTH ladders (COACH-SPREAD, slice 1): real server,
// real database (in memory), the real small-model function with a FAKE client underneath, so it never calls the AI.
// - a B2 profile: Think first (POST /api/today/think) and the coach (POST /api/today/coach) on b2-example, the prompts
//   name B2 and B1, the page data names the level;
// - a new C1 skill (c1-contrast-linkers): the coach writes the weak second sentence again in its place;
// - "Show me the answer" on a B2 point: a hidden answer that keeps too few of the learner's words is refused, the task
//   model writes another one, and it is placed in the text;
// - a stage 1 skill and a stage 3 skill of both ladders still have no coach;
// - the practice offer: none for the moves without practice (other side, point), nothing breaks.
process.env.BETTERWRITE_DB = ":memory:";
process.env.ANTHROPIC_API_KEY = "test-key-for-a-fake-client";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server, allLevels } = require("../server");
const { getClient } = require("../analyze");
const { saveAttempt } = require("../task-store");
const { HINT_MODEL, TASK_MODEL } = require("../config");

let seen = []; // every small-model request: { system, user, model }
let reply = {}; // marker in the system prompt -> the fake answer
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
const ANSWER = "You asked a learner ONE question";
const SHOWN = "asked to see the answer";
const THINK = "Before they write, they put the steps of their idea in short planning notes";

function verdicts(skill, notYet, extra = {}) {
  return [...skill.checklist.map((i) => i.id), "accuracy"].map((id) => {
    const bad = notYet[id];
    return bad
      ? { id, verdict: "not_yet", evidence: bad.evidence, reason: bad.reason, fault: bad.fault || "", questions: bad.questions || [], ...(bad.answer ? { answer: bad.answer } : {}) }
      : { id, verdict: "met", evidence: extra.evidence || "ok", reason: "Fine.", fault: "", questions: [] };
  });
}
function save(taskId, skillId, topic, text, notYet, level) {
  const skill = allLevels[level].curriculum.skills.find((s) => s.id === skillId);
  saveAttempt(1, { taskId, skillId, topic, text, passed: false, result: { verdicts: verdicts(skill, notYet), on_topic: { verdict: "met", reason: "On topic." }, other_issues: [], small_things: [], summary: "Not yet." } });
}

// ---- B2: Think first and the coach on b2-example ----

const SLEEP = "Sleep is very important for students because it affects how well they learn. For example, a student who goes to bed at midnight before an exam often forgets what he studied the day before. This shows that sleep is important for students.";
const SLEEP_SHOWS = "This shows that sleep is important for students.";

test("a B2 profile: Think first names B2 and B1, and the skill card carries the Think first data of b2-example", async () => {
  assert.strictEqual((await chooseTarget("B2")).status, 200);
  const page = await call("GET", "/api/today");
  assert.strictEqual(page.data.level, "B2");
  // Today's skill is the first never passed: stage 1. The skill card of b2-example is built the same way.
  const { skillCard } = require("../today");
  const card = skillCard(allLevels.B2.curriculum.skills.find((s) => s.id === "b2-example"));
  assert.deepStrictEqual(card.think.rows.map((r) => r.id), ["point", "example", "shows", "link"]);
  assert.deepStrictEqual(card.think.faults.map((f) => f.id), ["vague_example", "restates_point", "off_point", "topic_only"]);
  assert.strictEqual(card.think.modelNotes.length, 4);

  reply = { [THINK]: { rows: [{ n: 1, verdict: "ok", reason: "" }, { n: 2, verdict: "ok", reason: "" }], arrows: [{ from: 1, to: 2, new_in_second: "a moment", effect: "more_likely", status: "clear", questions: [] }] } };
  seen = [];
  const think = await call("POST", "/api/today/think", { skillId: "b2-example", topic: "the importance of sleep", notes: ["Sleep helps students learn.", "My brother stays up late and forgets his lesson."] });
  assert.strictEqual(think.status, 200);
  assert.strictEqual(think.data.ready, false, "two of the three needed steps");
  const system = seen[0].system;
  assert.match(system, /moving from B1 to B2 in English writing/);
  assert.match(system, /The B2 bar\./);
  assert.match(system, /lowest B2 band \(low, solid and high B2 all pass\)/);
  assert.doesNotMatch(system, /\bC1\b/);
  assert.match(system, /The learner reads your words at about B1\./);
});

test("the coach starts on b2-example, in B2 words, and the prompts never say C1", async () => {
  save("b2-open", "b2-example", "the importance of sleep", SLEEP, { shows: { evidence: SLEEP_SHOWS, reason: "It says the point again.", fault: "restates_point", questions: ["What happens to the student after he sleeps late?"] } }, "B2");
  const { data } = await call("GET", "/api/today");
  assert.strictEqual(data.coachMode, true, "b2-example is a coach skill");
  const open = data.open;
  assert.strictEqual(open.taskId, "b2-open");
  assert.strictEqual(open.coach.points[0].key, "c-shows");
  assert.strictEqual(open.coach.rungNames[4], "The B2 version");
  reply = {
    [PARTS]: { parts: [{ ok: false, has: "" }], question: "What changed for the student?", frame: "result", replace: "", lead: "" },
    [ANSWER]: { answered: "yes", says: "", question: "", after: "" },
  };
  seen = [];
  const started = await call("POST", "/api/today/coach", { taskId: "b2-open", key: "c-shows", action: "start" });
  assert.strictEqual(started.status, 200);
  const turn = started.data.coach.points[0].turns[0];
  assert.strictEqual(turn.text, "‘This shows that sleep is important for students’ does not say what changed yet.");
  assert.match(turn.ending.added, /which means ___/);
  const parts = seen.find((s) => /found not met yet/.test(s.system));
  assert.match(parts.user, /The point \(what B2 writing does\): After the example, a sentence says what the example shows/);
  assert.match(parts.system, /The learner reads your words at about B1\./);
  // "I don't know" gives the question; "Show me a B2 version" is the last rung's name.
  const dk = await call("POST", "/api/today/coach", { taskId: "b2-open", key: "c-shows", action: "dont_know" });
  assert.strictEqual(dk.data.coach.points[0].state.question, "What happens to the student after he sleeps late?");
  for (const request of seen) assert.doesNotMatch(request.system + request.user, /\bC1\b/, "no C1 for a B2 learner");
});

test("\"Show me the answer\" on a B2 point: a hidden answer that keeps too few of the words is refused, the task model writes another, and it goes in place of the sentence", async () => {
  save("b2-answer", "b2-example", "the importance of sleep", SLEEP, {
    shows: { evidence: SLEEP_SHOWS, reason: "It says the point again.", fault: "restates_point", questions: ["What happens to the student after he sleeps late?", "What does he do the next day?"], answer: "This means that sleep helps students learn." },
  }, "B2");
  reply = {
    [PARTS]: { parts: [{ ok: false, has: "" }], question: "What changed for the student?", frame: "result", replace: "", lead: "" },
    [SHOWN]: { sentence: "This shows that sleep is important for students, because tired students forget.", replaces: SLEEP_SHOWS, why: "It says why sleep matters for a student." },
    "ONE hint": { hint: "What does a tired student forget?" },
  };
  seen = [];
  await call("POST", "/api/today/coach", { taskId: "b2-answer", key: "c-shows", action: "start" });
  await call("POST", "/api/today/coach", { taskId: "b2-answer", key: "c-shows", action: "dont_know" });
  await call("POST", "/api/today/coach", { taskId: "b2-answer", key: "c-shows", action: "dont_know" });
  const shown = await call("POST", "/api/today/coach", { taskId: "b2-answer", key: "c-shows", action: "show_answer" });
  assert.strictEqual(shown.status, 200);
  assert.strictEqual(shown.data.answer.sentence, "This shows that sleep is important for students, because tired students forget.");
  assert.strictEqual(shown.data.answer.where, "Put it in place of your sentence ‘This shows that sleep is important…’.");
  const written = seen.find((s) => /asked to see the answer/.test(s.system));
  assert.ok(written, "the check's hidden answer kept 4 of the 8 words, so the task model wrote the answer");
  assert.match(written.system, /makes the point met for a B2 examiner \(the lowest B2 band is enough\)/);
  assert.match(written.system, /Use plain words a B1 learner knows/);
  assert.strictEqual(written.model, TASK_MODEL);
  // The answer is MY sentence plus a small piece: all 8 of my words are kept in order, 4 are new.
  const view = shown.data.coach.points[0];
  assert.strictEqual(view.stuck, false, "an answer is shown once on a point");
});

// ---- A new C1 skill: c1-contrast-linkers ----

const OFFICES = "Open-plan offices help colleagues talk. However, many offices have desks.";

test("a new C1 skill (c1-contrast-linkers): the coach writes the weak second sentence again in its place; a stuck point is offered the other-side practice", async () => {
  assert.strictEqual((await chooseTarget("C1")).status, 200);
  save("c1-open", "c1-contrast-linkers", "open-plan offices", OFFICES, {
    contrast: { evidence: "However, many offices have desks.", reason: "'However, many offices have desks' does not go against the first sentence.", questions: ["What do workers lose in an open room?"] },
  }, "C1");
  const { data } = await call("GET", "/api/today");
  assert.strictEqual(data.level, "C1");
  assert.strictEqual(data.coachMode, true);
  assert.strictEqual(data.open.coach.points[0].key, "c-contrast");
  assert.strictEqual(data.open.coach.points[0].move, "other_side");
  reply = {
    [PARTS]: { parts: [{ ok: false, has: "" }], question: "What goes against your first idea?", frame: "turn", replace: "", lead: "" },
    "ONE hint": { hint: "What do workers lose in an open room?" },
  };
  seen = [];
  const started = await call("POST", "/api/today/coach", { taskId: "c1-open", key: "c-contrast", action: "start" });
  assert.strictEqual(started.status, 200);
  const point = started.data.coach.points[0];
  assert.strictEqual(point.turns[0].text, "‘However, many offices have desks’ does not go the other way yet. Write it again like this:");
  assert.deepStrictEqual(point.turns[0].ending, { mine: "…Open-plan offices help colleagues talk.", replaced: "However, many offices have desks.", added: " However, ___", replacesSentence: true });
  assert.strictEqual(point.state.examples.source, "curriculum", "the item has its own two examples");
  assert.strictEqual(point.state.examples.items.length, 2);
  // Stuck (two "I don't know"s): "Show me the answer" is offered, and so is practice for answering the other side.
  await call("POST", "/api/today/coach", { taskId: "c1-open", key: "c-contrast", action: "dont_know" });
  const stuck = await call("POST", "/api/today/coach", { taskId: "c1-open", key: "c-contrast", action: "dont_know" });
  const after = stuck.data.coach.points[0];
  assert.strictEqual(after.stuck, true);
  assert.deepStrictEqual(after.practice, { offer: true, move: "other_side", title: "Answer the other side" });
  assert.ok(after.turns.some((t) => t.offer));
  // A practice for a move the point is not on is refused; the right move is allowed (the set is made by the route tests).
  const wrongMove = await call("POST", "/api/moves/start", { move: "point", taskId: "c1-open", key: "c-contrast" });
  assert.strictEqual(wrongMove.status, 400);
  assert.match(wrongMove.data.error, /no practice/);
  // "Keep trying the task" turns the offer down.
  const keep = await call("POST", "/api/today/coach", { taskId: "c1-open", key: "c-contrast", action: "practice_keep" });
  assert.strictEqual(keep.status, 200);
  assert.strictEqual(keep.data.coach.points[0].practice, undefined);
  // The Practice page lists every move of the C1 ladder.
  const moves = await call("GET", "/api/moves");
  assert.strictEqual(moves.status, 200);
  assert.deepStrictEqual(moves.data.moves.map((m) => m.move).sort(), ["because", "chain", "limit", "other_side", "picture", "point", "so_what", "weigh", "what_follows"]);
});

// ---- Stage 1 and stage 3 skills still have no coach ----

test("a stage 1 skill and a stage 3 skill of both ladders still have the normal feedback: no coach", async () => {
  const cases = [["C1", "c1-noun-phrase"], ["C1", "c1-controlling-idea"], ["B2", "b2-joined-ideas"], ["B2", "b2-main-idea"]];
  for (const [level, skillId] of cases) {
    assert.strictEqual((await chooseTarget(level)).status, 200);
    const skill = allLevels[level].curriculum.skills.find((s) => s.id === skillId);
    const idea = skill.checklist.find((i) => i.kind === "idea");
    assert.ok(idea, skillId + " has an idea item");
    save("no-coach-" + skillId, skillId, skill.topics[0], "A text. Another text.", { [idea.id]: { evidence: "A text.", reason: "Not yet.", questions: ["What is the point?"] } }, level);
    const { coachModeFor } = require("../today");
    assert.strictEqual(coachModeFor(skillId), false, skillId);
    const refused = await call("POST", "/api/today/coach", { taskId: "no-coach-" + skillId, key: "c-" + idea.id, action: "start" });
    assert.strictEqual(refused.status, 409, skillId);
    assert.match(refused.data.error, /Fix it together is not on for this skill/);
    const { data } = await call("GET", "/api/today");
    if (data.open && data.open.taskId === "no-coach-" + skillId) {
      assert.strictEqual(data.coachMode, false, skillId);
      assert.ok(!data.open.coach, skillId + ": no coach dialogue");
    }
    assert.ok(!allLevels[level].curriculum.skills.find((s) => s.id === skillId).think, skillId + ": no Think first");
  }
});

test("Think first is refused for a skill without think rows, in both ladders", async () => {
  for (const [level, skillId] of [["C1", "c1-summary-nouns"], ["C1", "c1-punctuation"], ["B2", "b2-refer-back"]]) {
    assert.strictEqual((await chooseTarget(level)).status, 200);
    const refused = await call("POST", "/api/today/think", { skillId, topic: "a topic", notes: ["one", "two"] });
    assert.strictEqual(refused.status, 400, skillId);
    assert.match(refused.data.error, /no Think first step/);
  }
});
