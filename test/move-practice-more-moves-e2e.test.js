// End-to-end test of Practice for the six moves added after the first three (23 Oct: point, because, other_side,
// limit, weigh, what_follows), on both ladders: real server, real database (in memory), the real small-model function
// with a FAKE client underneath, so it never calls the AI. For one new move on each ladder it covers a tailored set,
// every kind of answer, Ready, the prompts the AI gets (the move's shape, the learner's own level) and the words the
// page gets for the given point and example; and the offer in the "What to fix" list of a skill without the coach
// for new moves. The first three moves are tested in move-practice-e2e.test.js and move-practice-b2-e2e.test.js.
process.env.BETTERWRITE_DB = ":memory:";
process.env.ANTHROPIC_API_KEY = "test-key-for-a-fake-client";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server } = require("../server");
const { getClient } = require("../analyze");
const { saveAttempt } = require("../task-store");
const { getSet, listSets } = require("../move-practice-store");
const { HINT_MODEL, TASK_MODEL } = require("../config");
const mp = require("../move-practice");

// The offer tests below are about the list of a skill WITHOUT "Fix it together". c1-weigh-and-judge and
// b2-pros-cons now have the coach (stages 3-5, slices 2-4), so for this file they are taken out of the coach
// skills: the tests then check the list path with the same items as before.
const today = require("../today");
for (const id of ["c1-weigh-and-judge", "b2-pros-cons"]) today.COACH_SKILLS.splice(today.COACH_SKILLS.indexOf(id), 1);

// The tailored sets the fake model writes (every rule of move-practice-set.js accepts them).
const WEIGH_SPOT = (point, right, again, vague) => ({ point, example: "", options: [{ text: right, kind: "move" }, { text: again, kind: "repeat" }, { text: vague, kind: "general" }] });
const WEIGH_REPLY = {
  see: [{ text: "Buses are slow but cheap. **Overall, cost matters more: most people can wait.**" }, { text: "Gardens are lovely but need work. **Overall, joy matters more: work is shared.**" }],
  pair: { you: "", change: "", note: "" },
  spot: [
    WEIGH_SPOT("Cycling is quick but tiring.", "Overall, speed matters more, because rest is easy later.", "Overall, cycling has good and bad points.", "Overall, it depends on the person."),
    WEIGH_SPOT("Cats are calm but distant.", "Overall, calm matters more, because love can grow slowly.", "Overall, cats have two sides.", "Overall, both sides matter about equally."),
  ],
  finish: [{ point: "Kayaks are fun but wet.", example: "" }, { point: "Opera is rich but slow.", example: "" }],
  write: [{ point: "Chess is deep but dull.", example: "" }, { point: "Tea is calm but weak.", example: "" }],
};
const OTHER_SPOT = (point, example, right, again, vague) => ({ point, example, options: [{ text: right, kind: "move" }, { text: again, kind: "repeat" }, { text: vague, kind: "general" }] });
const OTHER_REPLY = {
  see: [{ text: "Some say tea is boring. **But it comes in hundreds of flavours.**" }, { text: "Some say bikes are slow. **But in busy streets they often arrive first.**" }],
  pair: { you: "", change: "", note: "" },
  spot: [
    OTHER_SPOT("Cats should stay indoors.", "Some say cats need to run outside.", "But a garden fence keeps them safe and active.", "But cats should still stay indoors.", "But those people are wrong."),
    OTHER_SPOT("Kayaks should be hired by the hour.", "Some say that costs too much.", "But a short hire is cheaper than buying a boat.", "But kayaks should still be hired by the hour.", "But that is a silly worry."),
  ],
  finish: [{ point: "Opera should be taught early.", example: "Some say learners find it dull." }, { point: "Chess should be a school subject.", example: "Some say it wastes lessons." }],
  write: [{ point: "Tea breaks should be extended.", example: "Some say work would suffer." }, { point: "Picnics beat cafes.", example: "Some say rain ruins them." }],
};

let setReply = WEIGH_REPLY;
let judge = [];
let calls = [];
let baseUrl;

test.before(async () => {
  const client = getClient();
  client.messages.create = async (request) => {
    calls.push(request);
    const text = (answer, model = HINT_MODEL) => ({ model, usage: { input_tokens: 400, output_tokens: 150 }, content: [{ type: "text", text: JSON.stringify(answer) }] });
    if (request.system.includes("You write a short English writing practice")) return text(setReply, TASK_MODEL);
    if (request.system.includes("You check a multiple-choice item")) {
      const kinds = new Map(setReply.spot.flatMap((s) => s.options.map((o) => [o.text, o.kind])));
      const options = [...request.messages[0].content.matchAll(/^Option \d+: (.*)$/gm)].map((m) => m[1]);
      return text({ options: options.map((o) => ({ verdict: kinds.get(o) === "move" ? "right" : "not_yet" })) });
    }
    if (request.system.includes("You judge ONE answer")) return text(judge.length > 1 ? judge.shift() : judge[0]);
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
const RIGHT = { fault: "none", line: "That works: you choose a side and say why.", question: "" };
const NOT_YET = { fault: "it_depends", line: "Not yet: you do not choose a side.", question: "Which side would matter more to you?" };
const rightIndex = (setId, itemIndex) => getSet(1, setId).set.spot[itemIndex].options.findIndex((o) => o.kind === "move");
const usage = (name) => db.prepare("SELECT * FROM usage_log WHERE name = ? ORDER BY id").all(name);
const count = (table) => db.prepare("SELECT COUNT(*) AS n FROM " + table + " WHERE user_id = 1").get().n;
const setCall = () => calls.find((c) => c.system.includes("You write a short English writing practice"));

// ---- C1: "say which matters more" (weigh) from the Practice page ----

test("a C1 profile lists all nine moves on the Practice page, the new ones with their plain names", async () => {
  const { status, data } = await call("GET", "/api/moves");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(data.moves.map((m) => m.move), mp.PRACTICE_MOVES);
  assert.deepStrictEqual(data.moves.slice(3).map((m) => m.title), ["Make a clear point", "Give a real reason", "Answer the other side", "Say when it is not true", "Say which matters more", "End with what follows"]);
});

let weighId;

test("start: ONE task-model call writes a weigh set, the AI is told the shape, the page gets the words above the sides", async () => {
  calls = [];
  const { status, data } = await call("POST", "/api/moves/start", { move: "weigh" });
  assert.strictEqual(status, 200);
  weighId = data.setId;
  assert.deepStrictEqual([data.move, data.title, data.status, data.source], ["weigh", "Say which matters more", "started", "tailored"]);
  assert.deepStrictEqual(data.view.itemLabels, { point: "The two sides", example: "Example" });
  assert.strictEqual(data.view.see.shape, "A is good, but B matters more, because …");
  assert.strictEqual(data.view.see.examples.length, 2);
  const prompt = setCall();
  assert.match(prompt.system, /The move: Say which matters more\./);
  assert.match(prompt.system, /Each item is ONE sentence with two sides, one good and one bad/);
  assert.match(prompt.system, /sentences that all start with 'Overall,'/);
  assert.match(prompt.system, /The learner writes at B2 and wants C1\./);
  // With no tries of mine the point of the practice is the default C1 item for this move.
  const row = getSet(1, weighId);
  assert.deepStrictEqual([row.skillId, row.itemId, row.taskId, row.pointKey], ["c1-weigh-and-judge", "comparison", null, null]);
  assert.match(prompt.messages[0].content, /Point the learner is stuck on: Compare them directly/);
  assert.ok(!JSON.stringify(data).includes('"kind"'), "nothing in the answer says which option is right");
});

test("Spot it, Finish it and Write it for weigh: the choice is checked by code, the sentences by the judge with the move's bar", async () => {
  judge = [RIGHT];
  const seen = await call("GET", "/api/moves/set?id=" + weighId + "&seen=1");
  assert.strictEqual(seen.data.view.step, "spot");
  assert.strictEqual(seen.data.view.choose, "Which sentence makes a clear decision?");
  assert.deepStrictEqual(seen.data.view.item.options.length, 3);
  const spot = await call("POST", "/api/moves/answer", { setId: weighId, choice: rightIndex(weighId, 0) });
  assert.deepStrictEqual([spot.data.result.correct, spot.data.result.line], [true, "It chooses a side and says why."]);
  assert.strictEqual(spot.data.view.step, "finish");
  assert.strictEqual(spot.data.view.item.frame, "Overall,");
  assert.strictEqual(spot.data.view.prompt, "Finish it: say which matters more, and why.");
  assert.strictEqual(spot.data.view.itemLabels.point, "The two sides");
  calls = [];
  const finish = await call("POST", "/api/moves/answer", { setId: weighId, answer: "fun matters more, because wet clothes dry quickly" });
  assert.deepStrictEqual([finish.data.result.verdict, finish.data.view.step], ["right", "write"], "no tries of mine: Fix yours is skipped");
  const judged = calls.find((c) => c.system.includes("You judge ONE answer"));
  assert.match(judged.system, /The move: Say which matters more\./);
  assert.ok(judged.system.includes(require("../move-practice-judge").MOVE_BARS.weigh));
  assert.match(judged.messages[0].content, /The two sides: Kayaks are fun but wet\./);
  assert.match(judged.messages[0].content, /They finish the sentence that starts: Overall, \.\.\./);
  assert.ok(judged.messages[0].content.includes("<answer>\nOverall, fun matters more, because wet clothes dry quickly\n</answer>"));
  const write = await call("POST", "/api/moves/answer", { setId: weighId, answer: "Chess is deep, so depth matters more than a slow start." });
  assert.deepStrictEqual([write.data.status, write.data.view.ready, write.data.view.message], ["ready", true, mp.READY_MESSAGE], "2 right answers are Ready when Fix yours has nothing of mine");
  assert.strictEqual(write.data.proof.length, 2);
});

test("a not-yet answer on a new move keeps the item and asks the move's own question", async () => {
  const set = await call("POST", "/api/moves/start", { move: "weigh" });
  const id = set.data.setId;
  judge = [NOT_YET];
  await call("GET", "/api/moves/set?id=" + id + "&seen=1");
  await call("POST", "/api/moves/answer", { setId: id, choice: 0 });
  const first = await call("POST", "/api/moves/answer", { setId: id, answer: "it depends on the person who rides" });
  assert.deepStrictEqual([first.data.result.verdict, first.data.view.tries, first.data.view.step], ["not_yet", 1, "finish"]);
  assert.strictEqual(first.data.last.question, "Which side would matter more to you?");
});

// ---- The offer for a new move on a skill without the coach ----

const verdictRow = (id, bad) => (bad ? { id, verdict: "not_yet", evidence: "a sentence", reason: "Not yet.", fault: "no_comparison", questions: ["Which side matters more?"] } : { id, verdict: "met", evidence: "x", reason: "Fine.", fault: "", questions: [] });
function saveTry(skillId, taskId, notYet, topic) {
  const skill = require("../server").allLevels[skillId.startsWith("b2-") ? "B2" : "C1"].curriculum.skills.find((s) => s.id === skillId);
  const verdicts = [...skill.checklist.map((i) => i.id), "accuracy"].map((id) => verdictRow(id, notYet.includes(id)));
  return saveAttempt(1, { taskId, skillId, topic, text: "Cats are calm. A sentence. Another one.", passed: false, result: { verdicts, on_topic: { verdict: "met", reason: "On topic." }, other_issues: [], small_things: [], summary: "Not yet." } });
}

test("a C1 skill without the coach offers practice for weigh and point on its stuck items, and the start makes a set for that item", async () => {
  const { offersForTask } = require("../move-practice-offer");
  const curriculum = require("../server").allLevels.C1.curriculum;
  saveTry("c1-weigh-and-judge", "c1-weigh", ["comparison", "judgement"], "a flexible degree");
  saveTry("c1-weigh-and-judge", "c1-weigh", ["comparison", "judgement"], "a flexible degree");
  const { getAttempts } = require("../task-store");
  const offers = offersForTask({ userId: 1, curriculum, attempts: getAttempts(1), taskId: "c1-weigh" });
  assert.deepStrictEqual(offers.map((o) => [o.key, o.move, o.title, o.state]), [
    ["c-comparison", "weigh", "Say which matters more", "offer"],
    ["c-judgement", "weigh", "Say which matters more", "offer"],
  ]);
  setReply = WEIGH_REPLY;
  calls = [];
  const start = await call("POST", "/api/moves/start", { move: "weigh", taskId: "c1-weigh", key: "c-judgement" });
  assert.strictEqual(start.status, 200);
  const row = getSet(1, start.data.setId);
  assert.deepStrictEqual([row.skillId, row.itemId, row.taskId, row.pointKey], ["c1-weigh-and-judge", "judgement", "c1-weigh", "c-judgement"]);
  assert.match(setCall().messages[0].content, /Point the learner is stuck on: Give a clear decision/);
  assert.match(setCall().messages[0].content, /The habit that keeps stopping them: This does not say which side matters more, and why\./, "the fault of the check (no_comparison) is the habit");
  // The same item again: the set made before comes back, with no second model call.
  calls = [];
  const again = await call("POST", "/api/moves/start", { move: "weigh", taskId: "c1-weigh", key: "c-judgement" });
  assert.strictEqual(again.data.setId, start.data.setId);
  assert.strictEqual(calls.length, 0);
  // An item that is not stuck, an item of another move and a move this ladder does not have are refused.
  saveTry("c1-weigh-and-judge", "c1-weigh-2", ["comparison"], "a flexible degree");
  assert.strictEqual((await call("POST", "/api/moves/start", { move: "weigh", taskId: "c1-weigh-2", key: "c-comparison" })).status, 409);
  assert.strictEqual((await call("POST", "/api/moves/start", { move: "point", taskId: "c1-weigh", key: "c-judgement" })).status, 400);
});

// ---- B2: "answer the other side" (other_side) from the Practice page ----

let otherId;

test("a B2 profile: the other-side set is told it is a B2 learner, the page gets Your view / Their view, and B2 has no limit", async () => {
  assert.strictEqual((await chooseTarget("B2")).status, 200);
  setReply = OTHER_REPLY;
  calls = [];
  const { status, data } = await call("POST", "/api/moves/start", { move: "other_side" });
  assert.strictEqual(status, 200);
  otherId = data.setId;
  assert.deepStrictEqual([data.move, data.title, data.source], ["other_side", "Answer the other side", "tailored"]);
  assert.deepStrictEqual(data.view.itemLabels, { point: "Your view", example: "Their view" });
  const row = getSet(1, otherId);
  assert.deepStrictEqual([row.skillId, row.itemId], ["b2-other-view", "answer"]);
  const prompt = setCall();
  assert.match(prompt.system, /The learner writes at B1 and wants B2\./);
  assert.match(prompt.system, /plain words an A2 or B1 reader knows/);
  assert.match(prompt.system, /Each item is the learner's view \(the point, one sentence\) and what the other side says/);
  assert.doesNotMatch(prompt.system, /C1/);
  assert.match(prompt.messages[0].content, /Point the learner is stuck on: Answer it with a reason/);
  const checks = calls.filter((c) => c.system.includes("You check a multiple-choice item"));
  assert.strictEqual(checks.length, 2, "one check for each tailored Spot it item");
  assert.ok(checks.every((c) => /LOWEST band of B2/.test(c.system) && !/C1/.test(c.system) && /Their view: /.test(c.messages[0].content)));
  const list = await call("GET", "/api/moves");
  assert.deepStrictEqual(list.data.moves.map((m) => m.move).filter((m) => m === "limit"), [], "no limit practice in B2");
  assert.strictEqual((await call("POST", "/api/moves/start", { move: "limit" })).status, 400);
});

test("the B2 answers are judged at the lowest band of B2 with the view and what they say, and 2 right make me Ready", async () => {
  judge = [{ fault: "none", line: "That works: you give a reason.", question: "" }];
  await call("GET", "/api/moves/set?id=" + otherId + "&seen=1");
  const spot = await call("POST", "/api/moves/answer", { setId: otherId, choice: rightIndex(otherId, 0) });
  assert.strictEqual(spot.data.view.step, "finish");
  assert.strictEqual(spot.data.view.item.frame, "But");
  assert.strictEqual(spot.data.view.prompt, "Finish it: answer them with a reason.");
  assert.ok(spot.data.view.item.point && spot.data.view.item.example, "both the view and what they say are shown");
  calls = [];
  const finish = await call("POST", "/api/moves/answer", { setId: otherId, answer: "children enjoy music that is not old" });
  assert.strictEqual(finish.data.result.verdict, "right");
  const judged = calls.find((c) => c.system.includes("You judge ONE answer"));
  assert.match(judged.system, /LOWEST band of B2/);
  assert.doesNotMatch(judged.system, /C1/);
  assert.match(judged.messages[0].content, /Your view: Opera should be taught early\./);
  assert.match(judged.messages[0].content, /Their view: Some say learners find it dull\./);
  const write = await call("POST", "/api/moves/answer", { setId: otherId, answer: "But a short break makes people work better afterwards." });
  assert.deepStrictEqual([write.data.status, write.data.view.ready], ["ready", true]);
});

test("a B2 skill without the coach offers practice for a new move: weigh on b2-pros-cons and because on b2-joined-ideas", async () => {
  const { offersForTask } = require("../move-practice-offer");
  const { getAttempts } = require("../task-store");
  const curriculum = require("../server").allLevels.B2.curriculum;
  saveTry("b2-pros-cons", "b2-pros", ["judgement"], "a flat near work");
  saveTry("b2-pros-cons", "b2-pros", ["judgement"], "a flat near work");
  saveTry("b2-joined-ideas", "b2-joined", ["two-ideas"], "a quiet morning");
  saveTry("b2-joined-ideas", "b2-joined", ["two-ideas"], "a quiet morning");
  const pros = offersForTask({ userId: 1, curriculum, attempts: getAttempts(1), taskId: "b2-pros" });
  assert.deepStrictEqual(pros.map((o) => [o.key, o.move, o.title, o.state]), [["c-judgement", "weigh", "Say which matters more", "offer"]]);
  const joined = offersForTask({ userId: 1, curriculum, attempts: getAttempts(1), taskId: "b2-joined" });
  assert.deepStrictEqual(joined.map((o) => [o.key, o.move, o.title]), [["c-two-ideas", "because", "Give a real reason"]]);
  setReply = { ...WEIGH_REPLY };
  const start = await call("POST", "/api/moves/start", { move: "weigh", taskId: "b2-pros", key: "c-judgement" });
  assert.strictEqual(start.status, 200);
  assert.deepStrictEqual([getSet(1, start.data.setId).skillId, getSet(1, start.data.setId).itemId], ["b2-pros-cons", "judgement"]);
  assert.ok(usage("practice_started").some((r) => /"move":"weigh"/.test(r.details)));
});

test("practice of the new moves never changes my progress, the ledger or the word bank", async () => {
  assert.deepStrictEqual([count("events"), count("word_bank"), count("phrase_uses"), count("reasoning_events"), count("skill_uses")], [0, 0, 0, 0, 0]);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM task_attempts WHERE user_id = 1 AND passed = 1").get().n, 0);
  assert.ok(listSets(1).length >= 4);
});
