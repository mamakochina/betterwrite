// End-to-end test of Practice for the B2 ladder and for every skill WITHOUT "Fix it together" (23 Oct): real
// server, real database (in memory), the real small-model function with a FAKE client underneath, so it never
// calls the AI. Covers a B2 profile on the Practice page (Made for you, a set, the answers, Ready, the B2 bar),
// and the offer in the "What to fix" list of a skill without the coach (a B2 skill, and a C1 skill outside
// the pilots): still not yet on the 2nd try, or after hint 2; one practice per item per task; Carry on; the
// line after Ready; what the routes refuse.
process.env.BETTERWRITE_DB = ":memory:";
process.env.ANTHROPIC_API_KEY = "test-key-for-a-fake-client";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server, ai } = require("../server");
const { getClient } = require("../analyze");
const { checkTask, checkTaskRecords } = require("../task-check");
const { settleBackground } = require("../today-routes");
const { saveAttempt, getAttempts } = require("../task-store");
const { getSet, getAnswers, listSets } = require("../move-practice-store");
const { HINT_MODEL, TASK_MODEL } = require("../config");
const mp = require("../move-practice");

// These tests are about the list of a skill WITHOUT "Fix it together" (the path every skill outside the coach skills
// still has: stage 1 and stages 3-5 of both ladders). b2-example now has the coach (COACH-SPREAD, slice 1), so for this
// file it is taken out of the coach skills: the tests then check the list path with the same B2 item as before.
const today = require("../today");
today.COACH_SKILLS.splice(today.COACH_SKILLS.indexOf("b2-example"), 1);

const B2_SKILL = "b2-example"; // point, specific-example (picture), shows (so_what)
const B2_TEXT = "Kindness is good for a street. A neighbour helped many people last year. This shows that kindness is good.";
const B2_TOPIC = "the value of hobbies";
const C1_SKILL = "c1-noun-phrase"; // says-something (so_what); not a pilot skill
const C1_TEXT = "Rules matter. Rules make streets safer for children.";

function verdictsFor(ids, evidence = "kindness is good") {
  return ids.map((id) => ({ id, verdict: "not_yet", evidence, reason: "It says the point again.", fault: id === "shows" ? "restates_point" : "vague_example", questions: ["What did the neighbour's help show you?"] }));
}
// A saved try of the B2 task: the item ids in `notYet` are not yet, every other item is met.
function saveB2Try(taskId, notYet, over = {}) {
  const skill = require("../server").allLevels.B2.curriculum.skills.find((s) => s.id === B2_SKILL);
  const verdicts = [...skill.checklist.map((i) => i.id), "accuracy"].map((id) => {
    const bad = notYet.includes(id);
    return bad
      ? { id, verdict: "not_yet", evidence: id === "specific-example" ? "A neighbour helped many people last year" : "kindness is good", reason: "Not yet.", fault: id === "shows" ? "restates_point" : "vague_example", questions: ["What did the neighbour's help show you?"] }
      : { id, verdict: "met", evidence: "Kindness is good for a street", reason: "Fine.", fault: "", questions: [] };
  });
  return saveAttempt(1, { taskId, skillId: B2_SKILL, topic: B2_TOPIC, text: B2_TEXT, passed: false, result: { verdicts, on_topic: { verdict: "met", reason: "On topic." }, other_issues: [], small_things: [], summary: "Not yet." }, ...over });
}

// ---- The fake client ----

// The set the fake model writes for the B2 move "say what your example proves" (every rule accepts it).
const SPOT_A = { point: "A tidy hallway keeps mornings calm.", example: "Today I found my keys at once and left on time.", options: [{ text: "This shows that order saves me stress.", kind: "move" }, { text: "This suggests that a tidy hallway keeps mornings calm.", kind: "repeat" }, { text: "This shows that tidy things are important.", kind: "general" }] };
const SPOT_B = { point: "Evening classes change lives.", example: "My aunt now teaches the dance she found there.", options: [{ text: "This suggests that classes change lives.", kind: "repeat" }, { text: "This shows that a new hobby can become a job.", kind: "move" }, { text: "This shows that classes are good for everyone.", kind: "general" }] };
const SET_REPLY = {
  see: [{ text: "My sister paints our fence every spring. **This shows that she loves our home.**" }, { text: "Our bus driver greets everyone by name. **This shows that small habits build trust.**" }],
  pair: { you: "", change: "", note: "" },
  spot: [SPOT_A, SPOT_B],
  finish: [{ point: "Early mornings are quiet.", example: "At six I hear only birds." }, { point: "A short walk clears my head.", example: "After lunch I walked round the block and felt calmer." }],
  write: [{ point: "A garden makes a street friendlier.", example: "Our neighbours now meet there every Saturday." }, { point: "Cold showers wake me up.", example: "I step in and feel alert in a minute." }],
};
const KINDS = new Map([...SPOT_A.options, ...SPOT_B.options].map((o) => [o.text, o.kind]));

let judge = [];
let calls = [];
let baseUrl;

// The fake API of the task check (the real check code runs on its answer): every item met except `shows`, which
// is not yet, with a quote that is in the writing so the real validator accepts it; and the records call.
function fakeTaskMessage(request) {
  const schema = request.output_config.format.schema;
  let answer;
  if (schema.properties.verdicts) {
    const ids = schema.properties.verdicts.items.properties.id.enum;
    answer = {
      verdicts: ids.map((id) =>
        id === "shows"
          ? { id, verdict: "not_yet", evidence: "This shows that kindness is good", reason: "It says the point again.", fault: "restates_point", questions: ["What did the neighbour's help show you?"] }
          : { id, verdict: "met", evidence: "Kindness is good for a street", reason: "A plain reason.", fault: "", questions: [] }
      ),
      on_topic: { verdict: "met", reason: "You stay on the topic." },
      other_issues: [],
      summary: "One short summary.",
    };
  } else if (schema.properties.mistakes) {
    answer = { mistakes: [], correct_uses: [], phrase_uses: [], word_upgrade: [] };
  } else {
    answer = { text: "In better words.", changes: [] };
  }
  return { model: TASK_MODEL, stop_reason: "end_turn", usage: { input_tokens: 100, output_tokens: 200 }, content: [{ type: "text", text: JSON.stringify(answer) }] };
}

test.before(async () => {
  ai.checkTask = (input) => checkTask(input, async (request) => fakeTaskMessage(request));
  ai.checkTaskRecords = (input) => checkTaskRecords(input, async (request) => fakeTaskMessage(request));
  const client = getClient();
  client.messages.create = async (request) => {
    calls.push(request);
    const text = (answer, model = HINT_MODEL) => ({ model, usage: { input_tokens: 400, output_tokens: 150 }, content: [{ type: "text", text: JSON.stringify(answer) }] });
    if (request.system.includes("You write a short English writing practice")) return text(SET_REPLY, TASK_MODEL);
    if (request.system.includes("You check a multiple-choice item")) {
      const options = [...request.messages[0].content.matchAll(/^Option \d+: (.*)$/gm)].map((m) => m[1]);
      return text({ options: options.map((o) => ({ verdict: KINDS.get(o) === "move" ? "right" : "not_yet" })) });
    }
    if (request.system.includes("You judge ONE answer")) return text(judge.length > 1 ? judge.shift() : judge[0]);
    if (request.system.includes("ONE hint")) {
      const first = request.messages[0].content.includes("HINT 1, ASK YOURSELF");
      return text({ hint: first ? "Who is the person in your example?" : "Say what a reader still wants to know after your example." });
    }
    throw new Error("Unexpected prompt: " + request.system.slice(0, 80));
  };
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

const RIGHT = { fault: "none", line: "That works: you say what the example shows.", question: "" };
const rightIndex = (setId, itemIndex) => getSet(1, setId).set.spot[itemIndex].options.findIndex((o) => o.kind === "move");
const usage = (name) => db.prepare("SELECT * FROM usage_log WHERE name = ? ORDER BY id").all(name);
const count = (table) => db.prepare("SELECT COUNT(*) AS n FROM " + table + " WHERE user_id = 1").get().n;

// ---- A B2 profile on the Practice page ----

test("a B2 profile has practice: the page is available in B2, the eight moves (no limit), nothing Made for you yet", async () => {
  assert.strictEqual((await chooseTarget("B2")).status, 200);
  const { status, data } = await call("GET", "/api/moves");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual([data.available, data.level, data.madeForYou], [true, "B2", null]);
  assert.deepStrictEqual(data.moves.map((m) => [m.move, m.status, m.label]), mp.movesFor(require("../server").allLevels.B2.curriculum).map((move) => [move, null, "Start the practice"]));
  assert.deepStrictEqual(data.moves.map((m) => m.move), ["so_what", "picture", "chain", "point", "because", "other_side", "weigh", "what_follows"], "B2 has no limit item, so no limit practice");
  assert.strictEqual((await call("POST", "/api/moves/start", { move: "limit" })).status, 400, "and a start for it is refused");
});

test("Made for you counts the B2 tries: the move whose item stopped most of them", async () => {
  for (let i = 0; i < 3; i++) saveB2Try("b2-old-" + i, ["shows"], { date: "2026-10-1" + i + "T09:00:00.000Z" });
  const { data } = await call("GET", "/api/moves");
  assert.strictEqual(data.madeForYou.move, "so_what");
  assert.strictEqual(data.madeForYou.skill, B2_SKILL);
  assert.strictEqual(data.madeForYou.line, "This point stopped 3 of your 3 tries on this skill.");
  assert.deepStrictEqual(data.moves.map((m) => m.move), ["picture", "chain", "point", "because", "other_side", "weigh", "what_follows"]);
});

let setId;

test("starting from the Practice page: the set is about the B2 item, and the AI is told it is a B2 learner", async () => {
  calls = [];
  const { status, data } = await call("POST", "/api/moves/start", { move: "so_what" });
  assert.strictEqual(status, 200);
  setId = data.setId;
  assert.deepStrictEqual([data.move, data.status, data.source], ["so_what", "started", "tailored"]);
  const row = getSet(1, setId);
  assert.deepStrictEqual([row.skillId, row.itemId, row.taskId, row.pointKey], [B2_SKILL, "shows", null, null]);
  const prompt = calls.find((c) => c.system.includes("You write a short English writing practice"));
  assert.match(prompt.system, /The learner writes at B1 and wants B2\./);
  assert.match(prompt.system, /plain words an A2 or B1 reader knows/);
  assert.doesNotMatch(prompt.system, /C1/);
  assert.match(prompt.messages[0].content, /Point the learner is stuck on: Say what it shows/);
  assert.match(prompt.messages[0].content, /Weak sentence: This shows that kindness is good\./);
  // The Spot it checks of the tailored items are at the lowest band of B2.
  const checks = calls.filter((c) => c.system.includes("You check a multiple-choice item"));
  assert.strictEqual(checks.length, 2);
  assert.ok(checks.every((c) => /LOWEST band of B2/.test(c.system) && !/C1/.test(c.system)));
  // The fixed B2 content fills the pools (a B2 text, never a C1 one).
  const b2 = mp.loadMovePractice(require("../server").allLevels.B2.curriculum).moves.so_what;
  assert.ok(row.set.finish.some((f) => b2.finish.some((x) => x.point === f.point)));
});

test("the answers are judged at the lowest band of B2; three right answers make me Ready", async () => {
  await call("GET", "/api/moves/set?id=" + setId + "&seen=1");
  judge = [RIGHT];
  calls = [];
  const spot = await call("POST", "/api/moves/answer", { setId, choice: rightIndex(setId, 0) });
  assert.deepStrictEqual([spot.data.result.correct, spot.data.view.step], [true, "finish"]);
  const finish = await call("POST", "/api/moves/answer", { setId, answer: "the day starts with calm and I feel ready" });
  assert.deepStrictEqual([finish.data.result.verdict, finish.data.view.step], ["right", "fix"]);
  const judgeCall = calls.find((c) => c.system.includes("You judge ONE answer"));
  assert.match(judgeCall.system, /LOWEST band of B2: a plain, honest sentence/);
  assert.match(judgeCall.system, /Write for a reader at B1\./);
  assert.match(judgeCall.system, /The real check's own words for this point, as background: After the example, a sentence says what the example shows/);
  assert.doesNotMatch(judgeCall.system, /C1/);
  const fix = await call("POST", "/api/moves/answer", { setId, answer: "This shows that a neighbour who helps makes the street feel safe." });
  assert.strictEqual(fix.data.view.step, "write");
  const done = await call("POST", "/api/moves/answer", { setId, answer: "This shows that a calm start helps me think." });
  assert.deepStrictEqual([done.data.status, done.data.view.ready], ["ready", true]);
  assert.strictEqual(getSet(1, setId).status, "ready");
  assert.strictEqual(usage("practice_ready").length, 1);
  const home = await call("GET", "/api/moves");
  assert.deepStrictEqual(home.data.past.map((p) => [p.move, p.rights, p.ready]), [["so_what", 3, true]]);
  assert.strictEqual(home.data.madeForYou.status, "ready");
});

// ---- The offer in the "What to fix" list of a skill without the coach ----

test("the first try: nothing is offered; the second try that is still not yet offers the idea items of the moves", async () => {
  saveB2Try("b2-task-1", ["specific-example", "shows"]);
  const first = await call("GET", "/api/today");
  assert.strictEqual(first.data.skill.id, B2_SKILL);
  assert.strictEqual(first.data.open.taskId, "b2-task-1");
  assert.strictEqual(first.data.coachMode, false);
  assert.strictEqual(first.data.open.practice, undefined, "no offer on the first try");
  assert.ok(!JSON.stringify(first.data).includes("hint_rungs"), "the page never gets the server's notes");
  saveB2Try("b2-task-1", ["specific-example", "shows"]);
  const second = await call("GET", "/api/today");
  assert.deepStrictEqual(second.data.open.practice.map((o) => [o.key, o.move, o.state, o.setId]), [["c-specific-example", "picture", "offer", null], ["c-shows", "so_what", "offer", null]]);
  assert.strictEqual(second.data.open.practice[1].title, "Say what your example proves");
});

test("the offers of the saved tries, and the problem log gets one practice_offered row per item per task", async () => {
  const before = usage("practice_offered").length;
  const { offersForTask } = require("../move-practice-offer");
  const curriculum = require("../server").allLevels.B2.curriculum;
  const noted = offersForTask({ userId: 1, curriculum, attempts: getAttempts(1), taskId: "b2-task-1", noteOffers: true });
  assert.strictEqual(noted.length, 2);
  const rows = usage("practice_offered").slice(before);
  assert.deepStrictEqual(rows.map((r) => JSON.parse(r.details).itemId).sort(), ["shows", "specific-example"]);
  assert.match(rows[0].details, /"where":"fix_list"/);
  offersForTask({ userId: 1, curriculum, attempts: getAttempts(1), taskId: "b2-task-1", noteOffers: true });
  assert.strictEqual(usage("practice_offered").length, before + 2, "not written again for the same items of the same task");
  // The note is kept with the newest try, and the page never sees it.
  const newest = getAttempts(1).filter((a) => a.taskId === "b2-task-1").at(-1);
  assert.deepStrictEqual(newest.result.practice_offered, { "c-specific-example": true, "c-shows": true });
});

test("hint 2 on an item offers practice on the first try; the rung is saved with the try and comes back after a reload", async () => {
  saveB2Try("b2-task-2", ["shows"]);
  const hint1 = await call("POST", "/api/today/hint", { taskId: "b2-task-2", rung: 1 });
  assert.strictEqual(hint1.status, 200);
  assert.strictEqual(hint1.data.itemId, "shows");
  assert.strictEqual(hint1.data.practice, undefined, "hint 1 is not enough");
  const hint2 = await call("POST", "/api/today/hint", { taskId: "b2-task-2", rung: 2 });
  assert.deepStrictEqual([hint2.status, hint2.data.rung, hint2.data.name], [200, 2, "Name the missing step"]);
  assert.deepStrictEqual(hint2.data.practice.map((o) => [o.key, o.state]), [["c-shows", "offer"]]);
  const saved = getAttempts(1).filter((a) => a.taskId === "b2-task-2").at(-1);
  assert.deepStrictEqual(saved.result.hint_rungs, { shows: 2 });
  const reload = await call("GET", "/api/today");
  assert.strictEqual(reload.data.open.taskId, "b2-task-2");
  assert.deepStrictEqual(reload.data.open.practice.map((o) => o.key), ["c-shows"]);
  assert.ok(!JSON.stringify(reload.data).includes("hint_rungs"));
  // A lower rung asked later never lowers the saved rung.
  await call("POST", "/api/today/hint", { taskId: "b2-task-2", rung: 1 });
  assert.deepStrictEqual(getAttempts(1).filter((a) => a.taskId === "b2-task-2").at(-1).result.hint_rungs, { shows: 2 });
});

test("Practise it now from the list: ONE set for this item of this task, a way back to the task, and it comes back for the same item", async () => {
  calls = [];
  const before = listSets(1).length;
  const start = await call("POST", "/api/moves/start", { move: "so_what", taskId: "b2-task-2", key: "c-shows" });
  assert.strictEqual(start.status, 200);
  const id = start.data.setId;
  const row = getSet(1, id);
  assert.deepStrictEqual([row.taskId, row.pointKey, row.skillId, row.itemId, row.source], ["b2-task-2", "c-shows", B2_SKILL, "shows", "tailored"]);
  assert.deepStrictEqual(start.data.from, { taskId: "b2-task-2", topic: B2_TOPIC }, "the way back to the open task");
  assert.strictEqual(listSets(1).length, before + 1);
  const prompt = calls.find((c) => c.system.includes("You write a short English writing practice")).messages[0].content;
  assert.match(prompt, /Weak sentence: This shows that kindness is good\./, "my own weak sentence of the open task is in the set (Fix yours)");
  assert.match(prompt, /<avoid_topics>the value of hobbies; /, "the open task's topic is kept out");
  // The same item again: the set made before comes back, with no second model call.
  calls = [];
  const again = await call("POST", "/api/moves/start", { move: "so_what", taskId: "b2-task-2", key: "c-shows" });
  assert.strictEqual(again.data.setId, id);
  assert.strictEqual(calls.length, 0);
  assert.strictEqual(listSets(1).length, before + 1);
  // The list now says Carry on for this item.
  const mid = await call("GET", "/api/today");
  assert.deepStrictEqual(mid.data.open.practice.map((o) => [o.key, o.state, o.setId]), [["c-shows", "carry_on", id]]);
  // Play it to Ready: the list says so.
  judge = [RIGHT];
  await call("GET", "/api/moves/set?id=" + id + "&seen=1");
  await call("POST", "/api/moves/answer", { setId: id, choice: rightIndex(id, 0) });
  await call("POST", "/api/moves/answer", { setId: id, answer: "the day starts with calm and I feel ready" });
  await call("POST", "/api/moves/answer", { setId: id, answer: "This shows that a neighbour who helps makes the street feel safe." });
  const last = await call("POST", "/api/moves/answer", { setId: id, answer: "This shows that a calm start helps me think." });
  assert.deepStrictEqual([last.data.status, last.data.view.ready], ["ready", true]);
  const back = await call("GET", "/api/today");
  assert.deepStrictEqual(back.data.open.practice.map((o) => [o.key, o.state, o.setId]), [["c-shows", "ready", id]]);
  assert.strictEqual(back.data.open.practice[0].title, mp.MOVE_INFO.so_what.title);
});

test("what the start route refuses for a point of the list: not stuck, not that move, not an idea item, not there, a task that is over", async () => {
  saveB2Try("b2-fresh", ["shows", "specific-example"]);
  const stuck = async (body) => (await call("POST", "/api/moves/start", body)).status;
  assert.strictEqual(await stuck({ move: "so_what", taskId: "b2-fresh", key: "c-shows" }), 409, "one try and no hint: not stuck yet");
  saveB2Try("b2-fresh", ["shows", "specific-example"]);
  assert.strictEqual(await stuck({ move: "chain", taskId: "b2-fresh", key: "c-shows" }), 400, "the item trains another move");
  assert.strictEqual(await stuck({ move: "so_what", taskId: "b2-fresh", key: "c-point" }), 400, "the item trains `point`, not so_what");
  assert.strictEqual(await stuck({ move: "so_what", taskId: "b2-fresh", key: "c-accuracy" }), 400);
  assert.strictEqual(await stuck({ move: "so_what", taskId: "b2-fresh", key: "c-nope" }), 400);
  assert.strictEqual(await stuck({ move: "so_what", taskId: "b2-fresh", key: "shows" }), 400);
  assert.strictEqual(await stuck({ move: "so_what", taskId: "no-such-task", key: "c-shows" }), 400);
  assert.strictEqual(await stuck({ move: "so_what", taskId: 5, key: "c-shows" }), 400);
  assert.strictEqual(await stuck({ move: "so_what", taskId: "b2-fresh" }), 400);
  const ok = await call("POST", "/api/moves/start", { move: "picture", taskId: "b2-fresh", key: "c-specific-example" });
  assert.strictEqual(ok.status, 200, "the 2nd try is still not yet: stuck");
  // A task that is over (every try used) is refused with a calm way on.
  for (let i = 0; i < 5; i++) saveB2Try("b2-over", ["shows"]);
  const over = await call("POST", "/api/moves/start", { move: "so_what", taskId: "b2-over", key: "c-shows" });
  assert.strictEqual(over.status, 409);
  assert.match(over.data.error, /This task is over\. Start the practice from the Practice page/);
});

test("practice from the list never changes my progress, the ledger or the word bank: only its own tables and the try's notes grew", async () => {
  assert.deepStrictEqual([count("events"), count("word_bank"), count("phrase_uses"), count("reasoning_events"), count("skill_uses")], [0, 0, 0, 0, 0]);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM task_attempts WHERE user_id = 1 AND passed = 1").get().n, 0, "no practice answer is a pass");
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM task_reveals WHERE user_id = 1").get().n, 0);
});

test("the real check route: the 2nd try that is still not yet carries the offer in its answer, once per item per task", async () => {
  // A new B2 task cannot start on a skill that is not today's, so the first try is saved; the checks run for real.
  saveB2Try("b2-task-3", ["shows"]);
  const second = await call("POST", "/api/today/check", { skillId: B2_SKILL, topic: B2_TOPIC, taskId: "b2-task-3", text: B2_TEXT.replace("last year", "last winter") });
  assert.strictEqual(second.status, 200);
  assert.strictEqual(second.data.coachMode, false);
  assert.deepStrictEqual(second.data.result.verdicts.filter((v) => v.verdict === "not_yet").map((v) => v.id), ["shows"]);
  assert.deepStrictEqual(second.data.practice.map((o) => [o.key, o.move, o.state]), [["c-shows", "so_what", "offer"]]);
  assert.ok(!JSON.stringify(second.data).includes("practice_offered") && !JSON.stringify(second.data).includes("hint_rungs"), "the server's notes never reach the page");
  assert.strictEqual(usage("practice_offered").filter((r) => r.task_id === "b2-task-3").length, 1);
  // The same text again is the saved result: the offer is still there, and the log row is not written twice.
  const reused = await call("POST", "/api/today/check", { skillId: B2_SKILL, topic: B2_TOPIC, taskId: "b2-task-3", text: B2_TEXT.replace("last year", "last winter") });
  assert.strictEqual(reused.data.reused, true);
  assert.deepStrictEqual(reused.data.practice.map((o) => o.key), ["c-shows"]);
  assert.strictEqual(usage("practice_offered").filter((r) => r.task_id === "b2-task-3").length, 1);
  await settleBackground();
  // One try and hint 1: nothing yet (an old task, so it does not become today's open task).
  saveB2Try("b2-task-4", ["shows"], { date: "2026-10-01T09:00:00.000Z" });
  const only = await call("POST", "/api/today/hint", { taskId: "b2-task-4", rung: 1 });
  assert.strictEqual(only.data.practice, undefined, "one try and hint 1: nothing yet");
});

// ---- A C1 skill outside the pilots, and the pilot skills as they were ----

test("a C1 skill without the coach gets the offer too, and a pilot skill's check answer carries none (its coach offers)", async () => {
  assert.strictEqual((await chooseTarget("C1")).status, 200);
  const verdicts = [
    { id: "says-something", verdict: "not_yet", evidence: "make streets safer for children", reason: "It says little.", fault: "restates_point", questions: ["What does safer mean for a child?"] },
    { id: "accuracy", verdict: "met", evidence: "", reason: "Fine.", fault: "", questions: [] },
  ];
  const noun = require("../server").allLevels.C1.curriculum.skills.find((s) => s.id === C1_SKILL);
  const full = [...noun.checklist.filter((i) => i.id !== "says-something").map((i) => ({ id: i.id, verdict: "met", evidence: "Rules matter", reason: "Fine.", fault: "", questions: [] })), ...verdicts];
  for (let i = 0; i < 2; i++) saveAttempt(1, { taskId: "c1-task", skillId: C1_SKILL, topic: "online shopping", text: C1_TEXT, passed: false, result: { verdicts: full, on_topic: { verdict: "met", reason: "On topic." }, other_issues: [], small_things: [], summary: "Not yet." } });
  const today = await call("GET", "/api/today");
  assert.strictEqual(today.data.level, "C1");
  assert.strictEqual(today.data.open.taskId, "c1-task");
  assert.strictEqual(today.data.coachMode, false);
  assert.deepStrictEqual(today.data.open.practice.map((o) => [o.key, o.move, o.state]), [["c-says-something", "so_what", "offer"]]);
  const start = await call("POST", "/api/moves/start", { move: "so_what", taskId: "c1-task", key: "c-says-something" });
  assert.strictEqual(start.status, 200);
  const row = getSet(1, start.data.setId);
  assert.deepStrictEqual([row.skillId, row.itemId, row.pointKey], [C1_SKILL, "says-something", "c-says-something"]);
  assert.deepStrictEqual(start.data.from, { taskId: "c1-task", topic: "online shopping" });
  // A pilot skill (c1-example-comment) keeps its own offer inside Fix it together: no list offer for it.
  const pilot = require("../server").allLevels.C1.curriculum.skills.find((s) => s.id === "c1-example-comment");
  const pilotVerdicts = [...pilot.checklist.map((i) => i.id), "accuracy"].map((id) => ({ id, verdict: id === "comment" ? "not_yet" : "met", evidence: "x", reason: "x", fault: "", questions: [] }));
  const { offersForTask } = require("../move-practice-offer");
  for (let i = 0; i < 2; i++) saveAttempt(1, { taskId: "pilot-task", skillId: "c1-example-comment", topic: "sport at school", text: "x y z", passed: false, result: { verdicts: pilotVerdicts } });
  assert.deepStrictEqual(offersForTask({ userId: 1, curriculum: require("../server").allLevels.C1.curriculum, attempts: getAttempts(1), taskId: "pilot-task" }), []);
});

test("a skill with a Ready practice for the item shows it until the item is met; a met item is not in the list", async () => {
  await chooseTarget("B2");
  const { offersForTask } = require("../move-practice-offer");
  const curriculum = require("../server").allLevels.B2.curriculum;
  saveB2Try("b2-task-2", []); // a new try of the task where everything is met
  assert.deepStrictEqual(offersForTask({ userId: 1, curriculum, attempts: getAttempts(1), taskId: "b2-task-2" }), []);
});

test("a failure inside the offer never breaks the hint: no offer, one error row each time, the hint still comes back", async () => {
  const store = require("../move-practice-store");
  const { offersForTask, rememberHint } = require("../move-practice-offer");
  const curriculum = require("../server").allLevels.B2.curriculum;
  saveB2Try("b2-boom", ["shows"]);
  saveB2Try("b2-boom", ["shows"]);
  assert.deepStrictEqual(offersForTask({ userId: 1, curriculum, attempts: getAttempts(1), taskId: "b2-boom" }).map((o) => o.key), ["c-shows"], "it works while the practice table is there");
  const before = usage("practice_offer").length;
  const real = store.setsForTask;
  store.setsForTask = () => {
    throw new Error("the practice table is not there");
  };
  try {
    assert.deepStrictEqual(offersForTask({ userId: 1, curriculum, attempts: getAttempts(1), taskId: "b2-boom" }), []);
    // The hint route answers as usual, without an offer, when the offer part fails.
    const hint = await call("POST", "/api/today/hint", { taskId: "b2-boom", rung: 1 });
    assert.strictEqual(hint.status, 200);
    assert.deepStrictEqual([hint.data.rung, hint.data.itemId, hint.data.practice], [1, "shows", undefined]);
  } finally {
    store.setsForTask = real;
  }
  const rows = usage("practice_offer").slice(before);
  assert.strictEqual(rows.length, 2, "one error row for each failed call");
  assert.match(rows[0].details, /"route":"practice offer"/);
  assert.match(rows[0].details, /the practice table is not there/);
  assert.strictEqual(rows[0].kind, "error");
  assert.strictEqual(rows[0].task_id, "b2-boom");
  // A try that is not there: nothing is saved, nothing is thrown.
  assert.strictEqual(rememberHint(1, 999999, "shows", 2), false);
});

test("\"Reset all my data\" empties the practice tables", async () => {
  assert.ok(listSets(1).length > 0);
  const reset = await call("POST", "/api/reset", {});
  assert.strictEqual(reset.status, 200);
  assert.strictEqual(listSets(1).length, 0);
  assert.strictEqual(count("practice_answers"), 0);
});
