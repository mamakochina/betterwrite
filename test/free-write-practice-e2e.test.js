// End-to-end test of the Practice offer on Free write (2026-10-23): real server, real database (in memory), the real
// Free write check code (analyzeEssay) and the real small-model code with a FAKE client underneath, so nothing
// reaches the AI. Covers the tags the check saves, the offer (the same move on the two newest checks, different
// texts), no offer for a reused text or a move without practice, the start route without a Today task (the set is
// made from my Free write sentences, the pair is never made from them, one practice per move per check), what the
// route refuses, the Practice page's way back, B2, and Reset.
process.env.BETTERWRITE_DB = ":memory:";
process.env.ANTHROPIC_API_KEY = "test-key-for-a-fake-client";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server } = require("../server");
const { getClient } = require("../analyze");
const { HINT_MODEL, TASK_MODEL } = require("../config");
const { getSet, listSets } = require("../move-practice-store");
const { resetUserData } = require("../reset");
const { MOVES } = require("../reasoning");
const mp = require("../move-practice");

let baseUrl;
let analysisQueue = []; // the analyses the fake Free write check returns, in order
let calls = []; // the small-model calls (the practice set and its checks)

const SPOT_A = { point: "A tidy hallway keeps mornings calm.", example: "Today I found my keys at once and left on time.", options: [{ text: "This shows that order saves me stress.", kind: "move" }, { text: "This suggests that a tidy hallway keeps mornings calm.", kind: "repeat" }, { text: "This shows that tidy things are important.", kind: "general" }] };
const SPOT_B = { point: "Evening classes change lives.", example: "My aunt now teaches the dance she found there.", options: [{ text: "This suggests that classes change lives.", kind: "repeat" }, { text: "This shows that a new hobby can become a job.", kind: "move" }, { text: "This shows that classes are good for everyone.", kind: "general" }] };
const KINDS = new Map([...SPOT_A.options, ...SPOT_B.options].map((o) => [o.text, o.kind]));
// A set the fake model writes. Its pair rewrites the first Free write sentence: the practice must refuse it.
let setReply;
const baseSet = () => ({
  see: [{ text: "My sister paints our fence every spring. **This shows that she loves our home.**" }, { text: "Our bus driver greets everyone by name. **This shows that small habits build trust.**" }],
  pair: { you: "", change: "", note: "" },
  spot: [SPOT_A, SPOT_B],
  finish: [{ point: "Early mornings are quiet.", example: "At six I hear only birds." }, { point: "A short walk clears my head.", example: "After lunch I walked round the block and felt calmer." }],
  write: [{ point: "A garden makes a street friendlier.", example: "Our neighbours now meet there every Saturday." }, { point: "Cold showers wake me up.", example: "I step in and feel alert in a minute." }],
});

test.before(async () => {
  setReply = baseSet();
  const client = getClient();
  client.beta.messages.create = async () => {
    const answer = analysisQueue.shift();
    if (!answer) throw new Error("The fake Free write check has no more answers.");
    return { model: "claude-opus-5-5", usage: { input_tokens: 10, output_tokens: 10 }, stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(answer) }] };
  };
  client.messages.create = async (request) => {
    calls.push(request);
    const text = (answer, model = HINT_MODEL) => ({ model, usage: { input_tokens: 400, output_tokens: 150 }, content: [{ type: "text", text: JSON.stringify(answer) }] });
    if (request.system.includes("You write a short English writing practice")) return text(setReply, TASK_MODEL);
    if (request.system.includes("You check a multiple-choice item")) {
      const options = [...request.messages[0].content.matchAll(/^Option \d+: (.*)$/gm)].map((m) => m[1]);
      return text({ options: options.map((o) => ({ verdict: KINDS.get(o) === "move" ? "right" : "not_yet" })) });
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
const usage = (name) => db.prepare("SELECT * FROM usage_log WHERE name = ? ORDER BY id").all(name).map((r) => ({ ...r, details: JSON.parse(r.details) }));

// ---- Texts and the analyses the fake check gives for them ----

const TEXT_1 = "Cycling is good for a city because it keeps people healthy. Many people like it. In conclusion, cities need cycle lanes.";
const TEXT_2 = "Gardens are good for a street because they bring people together. Some neighbours enjoy gardening. In the end, streets need gardens.";
const TEXT_3 = "Libraries are good for a town because they give everyone a quiet room. Books are useful. So towns need libraries.";

function idea(quote, move, fault = "", questions = ["Who is it good for?", "In what way?"]) {
  return { pattern: "other", quote, explanation: "A reader still wonders what exactly.", questions, move, fault };
}
function analysis(issues, over = {}) {
  return {
    band: "solid B1",
    band_evidence: "Short, accurate sentences.",
    target_feedback: "To move toward B2, develop one idea.",
    target_questions: [],
    target_move: "",
    target_fault: "",
    target_quote: "",
    strengths: ["'In conclusion' closes the text."],
    issues,
    mistakes: [],
    correct_uses: [],
    phrase_uses: [],
    skill_uses: [],
    ...over,
  };
}
async function check(text, answer) {
  analysisQueue.push(answer);
  return call("POST", "/api/analyze", { text });
}
const rows = () => db.prepare("SELECT * FROM reasoning_events WHERE source = 'free_write' ORDER BY id").all();

let first;
let second;

test("the first check saves its tags and offers nothing (no previous check)", async () => {
  first = await check(TEXT_1, analysis([idea("Many people like it", "picture", "vague_example"), idea("Cycling is good for a city", "so_what", "restates_point")]));
  assert.strictEqual(first.status, 200);
  assert.strictEqual(first.data.practice, undefined);
  assert.ok(Number.isInteger(first.data.checkId) && first.data.checkId > 0);
  assert.deepStrictEqual(first.data.issues.map((i) => [i.move, i.fault]), [["picture", "vague_example"], ["so_what", "restates_point"]]);
  assert.deepStrictEqual(rows().map((r) => [r.move, r.fault, r.quote, r.user_id]), [["picture", "vague_example", "Many people like it", 1], ["so_what", "restates_point", "Cycling is good for a city", 1]]);
  assert.strictEqual(usage("practice_offered").length, 0);
});

test("the second check, a different text with the same move thin, offers Practice on that note", async () => {
  second = await check(TEXT_2, analysis([idea("Some neighbours enjoy gardening", "picture", "vague_example")]));
  assert.strictEqual(second.status, 200);
  assert.deepStrictEqual(second.data.practice, [{ move: "picture", title: mp.MOVE_INFO.picture.title, issueIndex: 0 }]);
  assert.ok(second.data.checkId > first.data.checkId);
  const logged = usage("practice_offered");
  assert.strictEqual(logged.length, 1);
  assert.deepStrictEqual([logged[0].details.where, logged[0].details.move, logged[0].details.checkId], ["free_write", "picture", second.data.checkId]);
});

test("the same text again gets its saved result: no offer, no new check id, nothing saved again", async () => {
  const before = [rows().length, usage("practice_offered").length];
  const again = await call("POST", "/api/analyze", { text: TEXT_2 });
  assert.strictEqual(again.data.reused, true);
  assert.strictEqual(again.data.practice, undefined);
  assert.strictEqual(again.data.checkId, undefined);
  assert.deepStrictEqual([rows().length, usage("practice_offered").length], before);
});

test("an edited text is a new check: the note is offered again, and the same tags on the same words are not saved twice", async () => {
  const text = TEXT_2 + " Gardens also help.";
  const before = rows().length;
  const edited = await check(text, analysis([idea("Some neighbours enjoy gardening", "picture", "vague_example")]));
  assert.deepStrictEqual(edited.data.practice.map((o) => o.move), ["picture"]);
  assert.strictEqual(rows().length, before, "the same tags on the same words are not new writing");
});

test("a check with a different move gets no offer, and a move that has no Practice never gets one", async () => {
  const third = await check(TEXT_3, analysis([idea("Books are useful", "chain", "jump")]));
  assert.strictEqual(third.data.practice, undefined, "chain was not thin in the previous check");
  const unpracticed = MOVES.map((m) => m.id).find((id) => !mp.PRACTICE_MOVES.includes(id));
  if (unpracticed) {
    const text = "Parks are good for a town because they give children space. Parks are nice. So towns need parks.";
    await check(text, analysis([idea("Parks are nice", unpracticed)]));
    const text2 = "Pools are good for a town because they keep people fit. Pools are fun. So towns need pools.";
    const again = await check(text2, analysis([idea("Pools are fun", unpracticed)]));
    assert.strictEqual(again.data.practice, undefined, unpracticed + " has no Practice");
  }
});

test("a grammar note never gets an offer, and neither does an idea note whose move is not on the previous check", async () => {
  const a = await check("Rivers are good for a town because they give water. Rivers are nice.", analysis([idea("Rivers are nice", "picture", "vague_example")]));
  assert.strictEqual(a.data.practice, undefined, "the previous check had another move");
  const b = await check("Lakes are good for a town because they give water. We goes there.", analysis([{ pattern: "subject_verb_agreement", quote: "We goes", explanation: "Wrong form.", questions: [], move: "picture", fault: "" }]));
  assert.strictEqual(b.data.practice, undefined);
  assert.deepStrictEqual(b.data.issues.map((i) => [i.move, i.fault]), [["", ""]], "the tidy takes the tags off a grammar note");
});

// ---- The start route ----

test("the route refuses what is not offered, and what it cannot find", async () => {
  assert.strictEqual((await call("POST", "/api/freewrite/practice", { move: "picture", checkId: first.data.checkId })).status, 409, "no previous check");
  assert.strictEqual((await call("POST", "/api/freewrite/practice", { move: "so_what", checkId: second.data.checkId })).status, 409, "so_what is not on this check");
  assert.strictEqual((await call("POST", "/api/freewrite/practice", { move: "nonsense", checkId: second.data.checkId })).status, 400);
  assert.strictEqual((await call("POST", "/api/freewrite/practice", { move: "picture" })).status, 400);
  assert.strictEqual((await call("POST", "/api/freewrite/practice", { move: "picture", checkId: "abc" })).status, 400);
  assert.strictEqual((await call("POST", "/api/freewrite/practice", { move: "picture", checkId: 999999 })).status, 404);
  assert.strictEqual((await call("POST", "/api/freewrite/practice", [])).status, 400);
  assert.strictEqual(listSets(1).length, 0, "nothing was made");
});

let setId;

test("starting works with no Today task: a tailored set from my Free write sentences, and a way back to Free write", async () => {
  // The model offers to rewrite my Free write sentence as the pair: it is still open, so code refuses.
  setReply = baseSet();
  setReply.pair = { you: "Some neighbours enjoy gardening.", change: "Some neighbours **meet friends while** gardening.", note: "Say who and where." };
  calls = [];
  const { status, data } = await call("POST", "/api/freewrite/practice", { move: "picture", checkId: second.data.checkId });
  assert.strictEqual(status, 200);
  setId = data.setId;
  assert.deepStrictEqual([data.move, data.status, data.source, data.from], ["picture", "started", "tailored", { freeWrite: true }]);

  const row = getSet(1, setId);
  assert.deepStrictEqual([row.taskId, row.pointKey], ["fw-" + second.data.checkId, "fw-picture"]);
  assert.strictEqual(row.set.see.pair, null, "a sentence of my Free write is never rewritten for me");
  // "Fix yours" has my own sentences: the one of this check, then the one of the previous check.
  assert.deepStrictEqual(row.set.fix.map((f) => f.sentence), ["Some neighbours enjoy gardening.", "Many people like it."]);
  // The model was told about my sentences and the habit behind them.
  const prompt = calls.find((c) => c.system.includes("You write a short English writing practice"));
  assert.match(prompt.messages[0].content, /Weak sentence: Some neighbours enjoy gardening\./);
  assert.match(prompt.messages[0].content, /Weak sentence: Many people like it\./);
  assert.match(prompt.messages[0].content, /A reader cannot picture this yet/);
  assert.match(prompt.system, /The learner writes at B2 and wants C1\./);
  // Logged for the problem log.
  const started = usage("practice_started");
  assert.strictEqual(started.length, 1);
  assert.deepStrictEqual([started[0].details.where, started[0].details.checkId, started[0].details.move, started[0].details.setId], ["free_write", second.data.checkId, "picture", setId]);
});

test("one practice per move per check: starting again brings the same set back and makes no new call", async () => {
  calls = [];
  const again = await call("POST", "/api/freewrite/practice", { move: "picture", checkId: second.data.checkId });
  assert.strictEqual(again.status, 200);
  assert.strictEqual(again.data.setId, setId);
  assert.strictEqual(calls.length, 0);
  assert.strictEqual(listSets(1).length, 1);
  assert.strictEqual(usage("practice_started").length, 1);
});

test("the set is a normal practice: the Practice page lists it, shows it with the way back, and takes answers", async () => {
  const home = await call("GET", "/api/moves");
  assert.deepStrictEqual([home.data.current.setId, home.data.current.move], [setId, "picture"]);
  const shown = await call("GET", "/api/moves/set?id=" + setId + "&seen=1");
  assert.deepStrictEqual([shown.status, shown.data.from, shown.data.view.step], [200, { freeWrite: true }, "spot"]);
  const right = getSet(1, setId).set.spot[0].options.findIndex((o) => o.kind === "move");
  const answered = await call("POST", "/api/moves/answer", { setId, choice: right });
  assert.strictEqual(answered.status, 200);
  assert.strictEqual(answered.data.result.correct, true);
});

test("a practice never touches the ledger, the tries, the word bank or the tags", async () => {
  const n = (sql) => db.prepare(sql).get().n;
  assert.strictEqual(n("SELECT COUNT(*) AS n FROM events WHERE user_id = 1"), 0);
  assert.strictEqual(n("SELECT COUNT(*) AS n FROM task_attempts WHERE user_id = 1"), 0);
  assert.strictEqual(n("SELECT COUNT(*) AS n FROM word_bank WHERE user_id = 1"), 0);
  assert.strictEqual(n("SELECT COUNT(*) AS n FROM reasoning_events WHERE user_id = 1 AND source = 'task'"), 0);
  const tags = rows().length;
  await call("POST", "/api/moves/answer", { setId, choice: 0 }).catch(() => null);
  assert.strictEqual(rows().length, tags, "answers in a practice save no tags");
});

test("with the AI switched off by an error the practice still starts, on the fixed content", async () => {
  const text = "Schools are good for a town because they teach children. Schools are nice places. So towns need schools.";
  const text2 = "Shops are good for a town because they give people jobs. Shops are busy places. So towns need shops.";
  await check(text, analysis([idea("Schools are nice places", "picture", "vague_example")]));
  const next = await check(text2, analysis([idea("Shops are busy places", "picture", "vague_example")]));
  assert.deepStrictEqual(next.data.practice.map((o) => o.move), ["picture"]);
  const real = getClient().messages.create;
  getClient().messages.create = async () => { throw new Error("The AI is down."); };
  try {
    const { status, data } = await call("POST", "/api/freewrite/practice", { move: "picture", checkId: next.data.checkId });
    assert.strictEqual(status, 200);
    assert.strictEqual(data.source, "fixed");
    assert.deepStrictEqual(getSet(1, data.setId).set.fix.map((f) => f.sentence), ["Shops are busy places.", "Schools are nice places."]);
  } finally {
    getClient().messages.create = real;
  }
});

// ---- B2 ----

test("on the B2 ladder the offer and the start work the same, with B2 content", async () => {
  assert.strictEqual((await call("PUT", "/api/profile", { targetLevel: "B2", goal: "General" })).status, 200);
  const t1 = "Parks are good for a town because they give children space. Many people like parks. So towns need parks.";
  const t2 = "Pools are good for a town because they keep people fit. Some people swim every day. So towns need pools.";
  await check(t1, analysis([idea("Many people like parks", "picture", "vague_example")]));
  const b = await check(t2, analysis([idea("Some people swim every day", "picture", "vague_example")]));
  assert.deepStrictEqual(b.data.practice.map((o) => o.move), ["picture"]);
  calls = [];
  setReply = baseSet();
  const { status, data } = await call("POST", "/api/freewrite/practice", { move: "picture", checkId: b.data.checkId });
  assert.strictEqual(status, 200);
  const row = getSet(1, data.setId);
  assert.ok(row.skillId.startsWith("b2-"), row.skillId);
  const prompt = calls.find((c) => c.system.includes("You write a short English writing practice"));
  assert.match(prompt.system, /The learner writes at B1 and wants B2\./);
  assert.doesNotMatch(prompt.system, /C1/);
  const b2 = mp.loadMovePractice(require("../server").allLevels.B2.curriculum).moves.picture;
  assert.ok(row.set.finish.some((f) => b2.finish.some((x) => x.point === f.point)));
  await call("PUT", "/api/profile", { targetLevel: "C1", goal: "General" });
});

// ---- Reset ----

test("Reset all my data empties the tags and the Free write practice", () => {
  assert.ok(rows().length > 0);
  assert.ok(listSets(1).length > 0);
  resetUserData(1);
  assert.strictEqual(rows().length, 0);
  assert.strictEqual(listSets(1).length, 0);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM practice_answers WHERE user_id = 1").get().n, 0);
});
