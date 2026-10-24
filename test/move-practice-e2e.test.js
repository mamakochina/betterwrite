// End-to-end test of the Practice routes (move-practice-routes.js): real server, real database (in memory),
// the real small-model function with a FAKE client underneath, so it never calls the AI. Covers the page's
// data, starting a set, every kind of answer, Ready, the offer on a stuck coach point (once per point), and
// what the routes refuse.
process.env.BETTERWRITE_DB = ":memory:";
process.env.ANTHROPIC_API_KEY = "test-key-for-a-fake-client";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server } = require("../server");
const { getClient } = require("../analyze");
const { saveAttempt, updateAttemptResult, getAttempts } = require("../task-store");
const { getSet, getAnswers, listSets } = require("../move-practice-store");
const { HINT_MODEL, TASK_MODEL } = require("../config");
const { COACH_RULES } = require("../coach");
const mp = require("../move-practice");

const SKILL_ID = "c1-example-comment";
const TOPIC = "technology helping older people";
const WRITING =
  "Technology has improved the quality of life for older people. For instance, my grandfather now can call his son in USA using a mobile phone. This suggests that technology has not only improved his life but also gave him reminiscence.";
const HIDDEN = "Calling his son every week gave him a sense of belonging in a new country.";

function notYetResult(over = {}) {
  return {
    verdicts: [
      { id: "point", verdict: "met", evidence: "Technology has improved the quality of life for older people.", reason: "A clear point.", fault: "", questions: [] },
      { id: "specific-example", verdict: "met", evidence: "call his son in USA", reason: "A reader can picture it.", fault: "", questions: [] },
      { id: "comment", verdict: "not_yet", evidence: "gave him reminiscence", reason: "It does not say what changed.", fault: "restates_point", answer: HIDDEN, questions: ["What changed for your grandfather?"] },
      { id: "accuracy", verdict: "met", evidence: "", reason: "Fine.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    summary: "Not yet.",
    ...over,
  };
}

// The tailored set the fake model writes (every rule of move-practice-set.js accepts it).
const SPOT_A = { point: "Parks help people relax.", example: "On Sundays I watch families picnic by the lake.", options: [{ text: "This shows that shared spaces bring families together.", kind: "move" }, { text: "This suggests that parks help people relax.", kind: "repeat" }, { text: "This shows that parks are important for everyone.", kind: "general" }] };
const SPOT_B = { point: "Cooking at home saves money.", example: "Last week my lunches cost almost nothing.", options: [{ text: "This suggests that home cooking is cheap.", kind: "repeat" }, { text: "This shows that planning meals cuts waste.", kind: "move" }, { text: "This shows that food is very important.", kind: "general" }] };
const SET_REPLY = {
  see: [{ text: "My neighbour feeds our cat when we are away. **This shows small favours build trust.**" }, { text: "She learned to swim at forty. **This shows it is never too late.**" }],
  pair: { you: "", change: "", note: "" },
  spot: [SPOT_A, SPOT_B],
  finish: [{ point: "Early mornings are quiet.", example: "At six I hear only birds." }, { point: "A short walk clears my head.", example: "After lunch I walked round the block and felt calmer." }],
  write: [{ point: "A garden makes a street friendlier.", example: "Our neighbours now meet there every Saturday." }, { point: "Cold showers wake me up.", example: "I step in and feel alert in a minute." }],
};
const KINDS = new Map([...SPOT_A.options, ...SPOT_B.options].map((o) => [o.text, o.kind]));

// The fake client: answers by what the system prompt says it is for. `judge` is a queue for the judge.
let judge = [];
let calls = [];
let setReply = SET_REPLY;
let failSet = false;
let baseUrl;

test.before(async () => {
  const client = getClient();
  client.messages.create = async (request) => {
    calls.push(request);
    const text = (answer, model = HINT_MODEL) => ({ model, usage: { input_tokens: 400, output_tokens: 150 }, content: [{ type: "text", text: JSON.stringify(answer) }] });
    if (request.system.includes("You write a short English writing practice")) {
      if (failSet) throw new Error("The AI service had a problem.");
      return text(setReply, TASK_MODEL);
    }
    if (request.system.includes("You check a multiple-choice item")) {
      const options = [...request.messages[0].content.matchAll(/^Option \d+: (.*)$/gm)].map((m) => m[1]);
      return text({ options: options.map((o) => ({ verdict: KINDS.get(o) === "move" ? "right" : "not_yet" })) });
    }
    if (request.system.includes("You judge ONE answer")) return text(judge.length > 1 ? judge.shift() : judge[0]);
    if (request.system.includes("ONE hint")) return text({ hint: "Who is the person in your example?" });
    throw new Error("Unexpected prompt: " + request.system.slice(0, 80));
  };
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => server.close());

async function call(method, path, body) {
  const response = await fetch(baseUrl + path, method === "GET" ? {} : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}

const RIGHT = { verdict: "right", line: "That works: you say what changed.", question: "" };
const NOT_YET = { verdict: "not_yet", line: "Not yet: it says the point again.", question: "What changed for the person in your example?" };
const rightIndex = (setId, itemIndex) => getSet(1, setId).set.spot[itemIndex].options.findIndex((o) => o.kind === "move");
const purposes = () => db.prepare("SELECT purpose FROM ai_calls ORDER BY id").all().map((r) => r.purpose);
const usage = (name) => db.prepare("SELECT * FROM usage_log WHERE name = ? ORDER BY id").all(name);

// A pilot task left open, with the coach already stuck on its comment point (rung 2 = two "I don't know"s).
function stuckTask(taskId, { practice = undefined } = {}) {
  const result = notYetResult();
  result.coach = {
    calls: 2, text: "", keepNoteShown: true, answers: 0,
    points: {
      "c-comment": {
        stage: "ask", rung: 2, misses: 0, pool: [], asked: ["What changed for him?"], question: "What changed for him after the calls?", line: "", firstQuestion: "What changed?",
        parts: [{ name: "What changed", called: "what changed", ok: false, has: "" }, { name: "Why", called: "the why", ok: false, has: "" }], missing: 0,
        directions: null, direction: "", answer: "", shown: null, frameKind: "feeling", anchor: null, feedback: "", explained: [], rules: COACH_RULES,
        examples: { items: [], shape: "" }, sentence: "This suggests that technology has not only improved his life but also gave him reminiscence.",
        turns: [{ who: "coach", text: "‘gave him reminiscence’ does not say what changed yet." }, { who: "you", text: "I don't know." }, { who: "coach", text: "What changed for him after the calls?" }],
        ...(practice ? { practice } : {}),
      },
    },
    checked: null, extra: [],
  };
  saveAttempt(1, { taskId, skillId: SKILL_ID, topic: TOPIC, text: WRITING, passed: false, result });
}

// ---- The page's data ----

test("GET /api/moves with no tries: the nine moves, none Practising, nothing Made for you", async () => {
  const { status, data } = await call("GET", "/api/moves");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual([data.available, data.level, data.minutes, data.madeForYou, data.past, data.current], [true, "C1", 5, null, [], null]);
  assert.deepStrictEqual(data.moves.map((m) => [m.move, m.status, m.action, m.label]), mp.PRACTICE_MOVES.map((move) => [move, null, "start", "Start the practice"]));
  assert.deepStrictEqual(data.moves.map((m) => m.title), ["Say what your example proves", "Give a specific example", "Each step leads to the next", "Make a clear point", "Give a real reason", "Answer the other side", "Say when it is not true", "Say which matters more", "End with what follows"]);
  assert.strictEqual(data.moves[0].title, "Say what your example proves");
  assert.strictEqual(data.moves[0].line, "Nothing has stopped you here yet.");
});

test("GET /api/moves: the move that stopped most of my tries is Made for you, counted from my saved checks", async () => {
  for (let i = 0; i < 3; i++) saveAttempt(1, { taskId: "old-" + i, skillId: SKILL_ID, topic: TOPIC, text: WRITING, passed: false, result: notYetResult(), date: "2026-10-1" + i + "T09:00:00.000Z" });
  const { data } = await call("GET", "/api/moves");
  assert.strictEqual(data.madeForYou.move, "so_what");
  assert.strictEqual(data.madeForYou.line, "This point stopped 3 of your 3 tries on this skill.");
  assert.strictEqual(data.madeForYou.label, "Start the practice");
  assert.deepStrictEqual(data.moves.map((m) => m.move), mp.PRACTICE_MOVES.filter((m) => m !== "so_what"), "the move made for me is not listed twice");
});

// ---- A set: start, answers, Ready ----

let setId;

test("POST /api/moves/start: ONE task-model call writes a tailored set, each Spot it item is checked, and the set is saved", async () => {
  calls = [];
  const { status, data } = await call("POST", "/api/moves/start", { move: "so_what" });
  assert.strictEqual(status, 200);
  setId = data.setId;
  assert.deepStrictEqual([data.move, data.title, data.status, data.source, data.from], ["so_what", "Say what your example proves", "started", "tailored", null]);
  assert.deepStrictEqual([data.view.step, data.view.count, data.view.bar.map((s) => s.state)], ["see", "Step 1 of 5", ["now", "later", "later", "later", "later"]]);
  assert.deepStrictEqual(data.view.see.examples, SET_REPLY.see.map((e) => e.text));
  assert.strictEqual(data.view.see.shape, "This shows that …");
  const list = purposes();
  assert.strictEqual(list.filter((p) => p === "practice_set").length, 1);
  assert.strictEqual(list.filter((p) => p === "practice_judge").length, 2, "one check for each tailored Spot it item");
  assert.strictEqual(calls.filter((c) => c.system.includes("You write a short English writing practice")).length, 1);
  assert.ok(!JSON.stringify(data).includes('"kind"'), "nothing in the answer says which option is right");
  const row = usage("practice_started").at(-1);
  assert.match(row.details, /"source":"tailored"/);
  // The prompt: the point, the stopped tries, no hidden answer (the three old tries are closed).
  const prompt = calls.find((c) => c.system.includes("You write a short English writing practice"));
  assert.match(prompt.messages[0].content, /Point the learner is stuck on: Say what it proves, and why/);
});

test("GET /api/moves/set: the same view again; seen=1 goes past See it; a set that is not there is a calm 404", async () => {
  const again = await call("GET", "/api/moves/set?id=" + setId);
  assert.strictEqual(again.data.view.step, "see");
  const seen = await call("GET", "/api/moves/set?id=" + setId + "&seen=1");
  assert.deepStrictEqual([seen.data.view.step, seen.data.view.stepName, seen.data.view.item.options.length], ["spot", "Spot it", 3]);
  assert.ok(!JSON.stringify(seen.data).includes('"kind"'));
  assert.strictEqual((await call("GET", "/api/moves/set?id=99999")).status, 404);
  assert.strictEqual((await call("GET", "/api/moves/set")).status, 404);
});

test("Spot it: a choice is checked by code, a wrong one has a plain line, and the run goes on to Finish it", async () => {
  const wrongIndex = getSet(1, setId).set.spot[0].options.findIndex((o) => o.kind === "repeat");
  const { status, data } = await call("POST", "/api/moves/answer", { setId, choice: wrongIndex });
  assert.strictEqual(status, 200);
  assert.deepStrictEqual([data.result.kind, data.result.correct, data.result.line], ["choice", false, "That says the point again."]);
  assert.strictEqual(data.result.rightIndex, rightIndex(setId, 0));
  assert.deepStrictEqual([data.view.step, data.view.stepName, data.view.item.frame], ["finish", "Finish it", "This shows that"]);
  assert.strictEqual((await call("POST", "/api/moves/answer", { setId, choice: 7 })).status, 400, "Finish it needs words, not a choice");
});

test("Finish it: a not-yet keeps the same item and its question; a sentence that is too short is a nudge, not a try", async () => {
  judge = [NOT_YET];
  calls = [];
  const nudge = await call("POST", "/api/moves/answer", { setId, answer: "ok" });
  assert.strictEqual(nudge.status, 200);
  assert.deepStrictEqual([nudge.data.result.line, nudge.data.result.counts], ["Write a full sentence.", false]);
  assert.strictEqual(getAnswers(1, setId).length, 1, "not saved");
  assert.strictEqual(calls.length, 0, "no model call for a nudge");
  const first = await call("POST", "/api/moves/answer", { setId, answer: "birds sing and it is calm" });
  assert.deepStrictEqual([first.data.result.verdict, first.data.result.line, first.data.result.question], ["not_yet", NOT_YET.line, NOT_YET.question]);
  assert.deepStrictEqual([first.data.view.step, first.data.view.tries, first.data.view.item.point], ["finish", 1, "Early mornings are quiet."], "the same item stays for another try");
  assert.deepStrictEqual(first.data.last, { answer: "birds sing and it is calm", line: NOT_YET.line, question: NOT_YET.question });
  // A reload shows the same: the question and my words come back.
  const reload = await call("GET", "/api/moves/set?id=" + setId);
  assert.deepStrictEqual(reload.data.last, first.data.last);
  assert.deepStrictEqual(reload.data.view.item, first.data.view.item);
  // The second try is right: the step ends and Fix yours is next, with my own weak sentence from an old try.
  judge = [RIGHT];
  const second = await call("POST", "/api/moves/answer", { setId, answer: "the day starts with calm" });
  assert.deepStrictEqual([second.data.result.verdict, second.data.view.step], ["right", "fix"]);
  assert.strictEqual(second.data.last, null);
  assert.strictEqual(second.data.view.item.sentence, "This suggests that technology has not only improved his life but also gave him reminiscence.");
});

test("Fix yours, then Write it: three right answers are Ready, and the run is saved", async () => {
  judge = [RIGHT];
  const fix = await call("POST", "/api/moves/answer", { setId, answer: "This suggests that technology has brought him close to his son again." });
  assert.deepStrictEqual([fix.data.result.verdict, fix.data.view.step], ["right", "write"]);
  const { data } = await call("POST", "/api/moves/answer", { setId, answer: "it shows the day starts calmly for me" });
  assert.deepStrictEqual([data.status, data.view.ended, data.view.ready, data.view.message], ["ready", true, true, "Ready! You did this move on your own."]);
  assert.deepStrictEqual(data.proof.map((p) => [p.step, p.text]), [["Finish it", "the day starts with calm"], ["Fix yours", "This suggests that technology has brought him close to his son again."], ["Write it", "it shows the day starts calmly for me"]]);
  assert.strictEqual(getSet(1, setId).status, "ready");
  assert.ok(getSet(1, setId).finishedAt);
  assert.strictEqual(usage("practice_ready").length, 1);
  assert.strictEqual((await call("POST", "/api/moves/answer", { setId, answer: "more words after the end" })).status, 409);
  // The page lists it: the move is Ready, and the set is in "Your past practice".
  const home = await call("GET", "/api/moves");
  const made = home.data.madeForYou;
  assert.deepStrictEqual([made.move, made.status, made.action, made.label], ["so_what", "ready", "start", "Practise again"]);
  assert.strictEqual(made.line, "This point stopped 3 of your 3 tries on this skill.", "the card keeps saying why it was made for me");
  assert.deepStrictEqual(home.data.past.map((p) => [p.setId, p.move, p.rights, p.ready]), [[setId, "so_what", 3, true]]);
  assert.strictEqual(home.data.current, null);
});

// Plays a set with right answers all the way: Spot it by the kinds in the saved set, the rest by the judge.
async function playToReady(id) {
  judge = [RIGHT];
  await call("GET", "/api/moves/set?id=" + id + "&seen=1");
  for (let i = 0; i < 12; i++) {
    const { data } = await call("GET", "/api/moves/set?id=" + id + "&seen=1");
    if (data.view.ended) return data;
    let body = { setId: id, answer: "this shows a calm start helps me think." };
    if (data.view.item.options) {
      const shown = data.view.item.options.join("|");
      const spot = getSet(1, id).set.spot.find((sp) => sp.options.map((o) => o.text).join("|") === shown);
      body = { setId: id, choice: spot.options.findIndex((o) => o.kind === "move") };
    }
    await call("POST", "/api/moves/answer", body);
  }
  return (await call("GET", "/api/moves/set?id=" + id)).data;
}

test("a move that is Ready says when, and offers to practise it again", async () => {
  const started = await call("POST", "/api/moves/start", { move: "chain" });
  const done = await playToReady(started.data.setId);
  assert.strictEqual(done.status, "ready");
  const home = await call("GET", "/api/moves");
  const chain = home.data.moves.find((m) => m.move === "chain");
  assert.deepStrictEqual([chain.status, chain.action, chain.label], ["ready", "start", "Practise again"]);
  assert.match(chain.line, /^You did this right on \d{1,2} \w{3}\.$/);
  assert.ok(home.data.past.some((p) => p.move === "chain" && p.ready));
});

test("practice never changes my progress, the ledger or the word bank: only its own tables grew", async () => {
  const count = (table) => db.prepare("SELECT COUNT(*) AS n FROM " + table + " WHERE user_id = 1").get().n;
  assert.deepStrictEqual([count("events"), count("word_bank"), count("phrase_uses"), count("reasoning_events"), count("skill_uses")], [0, 0, 0, 0, 0]);
  assert.strictEqual(count("task_attempts"), 3, "only the three tries this test made");
});

test("the routes refuse what does not fit: no words, a bad choice, a set that is over, a move that does not exist", async () => {
  const fresh = (await call("POST", "/api/moves/start", { move: "picture" })).data.setId;
  assert.strictEqual((await call("POST", "/api/moves/answer", { setId: fresh })).status, 400, "no choice");
  assert.strictEqual((await call("POST", "/api/moves/answer", { setId: fresh, choice: 9 })).status, 400);
  assert.strictEqual((await call("POST", "/api/moves/answer", { setId: fresh, choice: -1 })).status, 400);
  const right = getSet(1, fresh).set.spot[0].options.findIndex((o) => o.kind === "move");
  const done = await call("POST", "/api/moves/answer", { setId: fresh, choice: right });
  assert.strictEqual(done.data.result.correct, true);
  assert.strictEqual((await call("POST", "/api/moves/answer", { setId: fresh, answer: "   " })).status, 400);
  assert.strictEqual((await call("POST", "/api/moves/answer", { setId: 424242, choice: 0 })).status, 404);
  assert.strictEqual((await call("POST", "/api/moves/start", { move: "no_such_move" })).status, 400);
  assert.strictEqual((await call("POST", "/api/moves/start", {})).status, 400);
  assert.strictEqual((await call("POST", "/api/moves/answer", "not json")).status, 400);
});

test("when the set call fails the practice still starts, on fixed content, and it says so", async () => {
  failSet = true;
  try {
    const { status, data } = await call("POST", "/api/moves/start", { move: "chain" });
    assert.strictEqual(status, 200);
    assert.deepStrictEqual([data.source, data.view.see.examples.length], ["fixed", 2]);
    assert.strictEqual(usage("practice_set_fallback").length, 1);
  } finally {
    failSet = false;
  }
});

// ---- The offer on a stuck coach point ----

test("a stuck point on a practice move gets the offer as its newest bubble; \"Keep trying the task\" turns it down for good", async () => {
  stuckTask("stuck-keep");
  const today = await call("GET", "/api/today");
  const point = today.data.open.coach.points[0];
  assert.strictEqual(point.stuck, true);
  assert.deepStrictEqual(point.practice, { offer: true, move: "so_what", title: "Say what your example proves" });
  assert.deepStrictEqual(point.turns.at(-1), { who: "coach", text: mp.OFFER_LINE, offer: true });
  assert.strictEqual(point.turns.filter((t) => t.offer).length, 1);
  const kept = await call("POST", "/api/today/coach", { taskId: "stuck-keep", key: "c-comment", action: "practice_keep" });
  assert.strictEqual(kept.status, 200);
  assert.ok(!kept.data.coach.points[0].practice && !kept.data.coach.points[0].turns.some((t) => t.offer), "no offer any more");
  assert.strictEqual(getAttempts(1).find((a) => a.taskId === "stuck-keep").result.coach.points["c-comment"].practice.kept, true);
  assert.strictEqual(usage("practice_kept").length, 1);
  assert.strictEqual((await call("POST", "/api/today/coach", { taskId: "stuck-keep", key: "c-comment", action: "practice_keep" })).status, 409, "nothing left to turn down");
  const start = await call("POST", "/api/moves/start", { move: "so_what", taskId: "stuck-keep", key: "c-comment" });
  assert.strictEqual(start.status, 409, "turned down: the point is not offered again");
});

test("practise it now: a set for THIS point, once per point; Ready starts the point's counters again with one coach line", async () => {
  stuckTask("stuck-go");
  db.exec("DELETE FROM usage_log WHERE name = 'practice_offered'");
  const before = listSets(1).length;
  calls = [];
  const start = await call("POST", "/api/moves/start", { move: "so_what", taskId: "stuck-go", key: "c-comment" });
  assert.strictEqual(start.status, 200);
  assert.strictEqual(listSets(1).length, before + 1);
  const id = start.data.setId;
  const row = getSet(1, id);
  assert.deepStrictEqual([row.taskId, row.pointKey, row.skillId, row.itemId, row.source], ["stuck-go", "c-comment", SKILL_ID, "comment", "tailored"]);
  assert.deepStrictEqual(start.data.from, { taskId: "stuck-go", topic: TOPIC }, "the way back to the open task");
  // The prompt never holds the hidden answer of the open task.
  const prompt = calls.find((c) => c.system.includes("You write a short English writing practice")).messages[0].content;
  assert.ok(!prompt.includes("sense of belonging"));
  assert.match(prompt, /Weak sentence: This suggests that technology has not only improved/);
  // The coach remembers: no offer any more, a note about the set.
  const midway = (await call("GET", "/api/today")).data.open.coach.points[0];
  assert.deepStrictEqual(midway.practice, { setId: id, ready: false });
  assert.ok(!midway.turns.some((t) => t.offer));
  // The same point again: the set made before comes back, with no second model call.
  calls = [];
  const again = await call("POST", "/api/moves/start", { move: "so_what", taskId: "stuck-go", key: "c-comment" });
  assert.strictEqual(again.data.setId, id);
  assert.strictEqual(calls.length, 0);
  assert.strictEqual(listSets(1).length, before + 1);

  // Play it: Spot it, then Finish it, Fix yours (my own sentence), Write it, all right.
  await call("GET", "/api/moves/set?id=" + id + "&seen=1");
  judge = [RIGHT];
  const spot = await call("POST", "/api/moves/answer", { setId: id, choice: rightIndex(id, 0) });
  assert.strictEqual(spot.data.view.step, "finish");
  await call("POST", "/api/moves/answer", { setId: id, answer: "the birds sing and the street is calm" });
  const fixStep = (await call("GET", "/api/moves/set?id=" + id)).data.view;
  assert.deepStrictEqual([fixStep.step, fixStep.item.sentence], ["fix", "This suggests that technology has not only improved his life but also gave him reminiscence."]);
  assert.strictEqual(fixStep.item.example, "For instance, my grandfather now can call his son in USA using a mobile phone.");
  assert.deepStrictEqual(fixStep.item.hints.slice(0, 1), ["What changed for your grandfather?"], "the check's own question behind the hint link");
  // The hidden answer is not in any view of the set.
  assert.ok(!JSON.stringify(fixStep).includes("sense of belonging"));
  await call("POST", "/api/moves/answer", { setId: id, answer: "This suggests that technology brought him close to his son again." });
  const last = await call("POST", "/api/moves/answer", { setId: id, answer: "it shows that a short call can mend a long silence" });
  assert.deepStrictEqual([last.data.status, last.data.view.ready, last.data.proof.length], ["ready", true, 3]);
  assert.strictEqual(last.data.from.topic, TOPIC);

  // Back in the task: the counters start again, the point is at "edit your sentence", one coach line.
  const saved = getAttempts(1).find((a) => a.taskId === "stuck-go").result.coach.points["c-comment"];
  assert.deepStrictEqual([saved.notYets, saved.rung, saved.stage, saved.question, saved.practice.ready], [0, 0, "frame", "", true]);
  const back = (await call("GET", "/api/today")).data.open.coach.points[0];
  assert.strictEqual(back.stuck, false);
  assert.deepStrictEqual(back.turns.at(-1), { who: "coach", text: mp.AFTER_LINE });
  assert.deepStrictEqual(back.practice, { setId: id, ready: true });
  assert.strictEqual(usage("practice_offered").length, 0, "turned into a set before the log row of this task");
});

test("practice from a point is refused when the point is not stuck, not on that move, or not there", async () => {
  const result = notYetResult();
  saveAttempt(1, { taskId: "fresh-1", skillId: SKILL_ID, topic: TOPIC, text: WRITING, passed: false, result });
  assert.strictEqual((await call("POST", "/api/moves/start", { move: "so_what", taskId: "fresh-1", key: "c-comment" })).status, 409, "not stuck yet");
  stuckTask("stuck-wrong-move");
  assert.strictEqual((await call("POST", "/api/moves/start", { move: "chain", taskId: "stuck-wrong-move", key: "c-comment" })).status, 400);
  assert.strictEqual((await call("POST", "/api/moves/start", { move: "so_what", taskId: "stuck-wrong-move", key: "c-nope" })).status, 400);
  assert.strictEqual((await call("POST", "/api/moves/start", { move: "so_what", taskId: "no-such-task", key: "c-comment" })).status, 400);
  assert.strictEqual((await call("POST", "/api/moves/start", { move: "so_what", taskId: 5, key: "c-comment" })).status, 400);
});

test("the offer is logged once, the first time a step makes the point stuck", async () => {
  // A point that is one "I don't know" away from stuck: the next one makes it stuck.
  stuckTask("almost");
  const saved = getAttempts(1).find((a) => a.taskId === "almost");
  updateAttemptResult(1, saved.id, (result) => {
    result.coach.points["c-comment"].rung = 1;
  });
  const before = usage("practice_offered").length;
  const step = await call("POST", "/api/today/coach", { taskId: "almost", key: "c-comment", action: "dont_know" });
  assert.strictEqual(step.status, 200);
  assert.strictEqual(usage("practice_offered").length, before + 1);
  assert.strictEqual(step.data.coach.points[0].practice.offer, true);
  await call("POST", "/api/today/coach", { taskId: "almost", key: "c-comment", action: "dont_know" });
  assert.strictEqual(usage("practice_offered").length, before + 1, "not again on the next step");
});

test("\"Reset all my data\" empties the practice tables", async () => {
  assert.ok(listSets(1).length > 0);
  const reset = await call("POST", "/api/reset", {});
  assert.strictEqual(reset.status, 200);
  assert.strictEqual(listSets(1).length, 0);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM practice_answers WHERE user_id = 1").get().n, 0);
});

test("when the month's budget says no, a practice still starts on fixed content; a spot choice works, a sentence gets a calm 429", async () => {
  process.env.BETTERWRITE_BUDGET_USD = "0"; // a fake-AI test server may set a budget of $0 (cost-guard.js)
  try {
    calls = [];
    const started = await call("POST", "/api/moves/start", { move: "picture" });
    assert.strictEqual(started.status, 200);
    assert.deepStrictEqual([started.data.source, started.data.view.see.examples.length], ["fixed", 2]);
    assert.strictEqual(calls.length, 0, "no model call at all");
    const id = started.data.setId;
    const right = getSet(1, id).set.spot[0].options.findIndex((o) => o.kind === "move");
    await call("GET", "/api/moves/set?id=" + id + "&seen=1");
    const spot = await call("POST", "/api/moves/answer", { setId: id, choice: right });
    assert.strictEqual(spot.status, 200, "a choice is checked by code: it needs no AI");
    const sentence = await call("POST", "/api/moves/answer", { setId: id, answer: "Last week my cousin Ana won a race in the park." });
    assert.strictEqual(sentence.status, 429);
    assert.match(sentence.data.error, /budget .* is used/);
    assert.strictEqual(getAnswers(1, id).length, 1, "nothing saved for the sentence");
  } finally {
    delete process.env.BETTERWRITE_BUDGET_USD;
  }
});
