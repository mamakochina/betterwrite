// End-to-end test of POST /api/today/coach ("Fix it together", coach.js): real server, real database
// (in memory), the real small-model function with a FAKE client underneath, so it never calls the AI.
// A not-yet try of the grandfather text (c1-example-comment, a pilot skill) is saved straight into
// the database, like a check would.
process.env.BETTERWRITE_DB = ":memory:";
process.env.ANTHROPIC_API_KEY = "test-key-for-a-fake-client";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server } = require("../server");
const { getClient } = require("../analyze");
const { saveAttempt, saveReveal, getAttempts } = require("../task-store");
const { getBank } = require("../word-bank-store");
const { todayWords } = require("../word-bank");
const { loadCurriculum } = require("../curriculum");
const { HINT_MODEL, TASK_MODEL } = require("../config");
const { settleBackground } = require("../today-routes");

const { curriculum } = loadCurriculum();
const SKILL_ID = "c1-example-comment";
const TOPIC = "technology helping older people";
const WRITING =
  "Technology has improved the quality of life for older people. For instance, my grandfather now can call his son in USA using a mobile phone, whereas before he used to go years without ever contacting his son. This suggests that technology has not only improved his life but also gave him reminiscence.";

function notYetResult() {
  return {
    verdicts: [
      { id: "point", verdict: "met", evidence: "Technology has improved the quality of life for older people.", reason: "A clear point.", fault: "", questions: [] },
      { id: "specific-example", verdict: "met", evidence: "call his son in USA", reason: "A reader can picture it.", fault: "", questions: [] },
      { id: "comment", verdict: "not_yet", evidence: "gave him reminiscence", reason: "'reminiscence' means thinking about old times.", fault: "restates_point", questions: ["In plain words, what changed for your grandfather?"] },
      { id: "accuracy", verdict: "not_yet", evidence: "in USA", reason: "'in USA': this country name takes 'the'.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    summary: "Not yet.",
  };
}

// The fake client: every small-model call answers from `next` (set by each test) and is logged in
// ai_calls by the real askSmallModel(). The full check (checkTask(), the beta client) answers with
// `nextCheck` (set by each test) and is counted in `fullChecks`; the background records and C1 calls
// get a plain empty answer.
let next = {};
let nextCheck = null;
let fullChecks = 0;
let checkMessages = []; // the user message of every full check, as the AI got it
let baseUrl;

// The full check's answer for a text: the grandfather verdicts with some changed (changes = { id: { verdict, evidence } }).
function fullAnswer(changes) {
  const result = notYetResult();
  delete result.small_things;
  for (const v of result.verdicts) if (changes[v.id]) Object.assign(v, changes[v.id], changes[v.id].verdict === "met" ? { fault: "", questions: [] } : {});
  return result;
}

test.before(async () => {
  const client = getClient();
  client.messages.create = async (request) => {
    const purpose = Object.keys(next).find((p) => request.system.includes(next[p].marker)) || Object.keys(next)[0];
    return { model: HINT_MODEL, usage: { input_tokens: 50, output_tokens: 20 }, content: [{ type: "text", text: JSON.stringify(next[purpose].answer) }] };
  };
  client.beta.messages.create = async (request) => {
    const shape = request.output_config.format.schema.properties;
    let answer = { mistakes: [], correct_uses: [], phrase_uses: [], word_upgrade: [] };
    if (shape.verdicts) {
      fullChecks++;
      checkMessages.push(request.messages[0].content);
      answer = nextCheck;
    } else if (shape.changes) {
      answer = { text: "", changes: [] };
    }
    return { model: TASK_MODEL, stop_reason: "end_turn", usage: { input_tokens: 500, output_tokens: 200 }, content: [{ type: "text", text: JSON.stringify(answer) }] };
  };
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => server.close());

async function call(method, path, body) {
  const response = await fetch(baseUrl + path, method === "GET" ? {} : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}

function newTask(taskId, { skillId = SKILL_ID, passed = false } = {}) {
  saveAttempt(1, { taskId, skillId, topic: TOPIC, text: WRITING, passed, result: notYetResult() });
}

test("GET /api/today: a pilot task left open comes back with coachMode and its dialogue", async () => {
  newTask("open-1");
  const { status, data } = await call("GET", "/api/today");
  assert.strictEqual(status, 200);
  assert.strictEqual(data.coachMode, true);
  assert.strictEqual(data.open.taskId, "open-1");
  assert.strictEqual(data.open.coach.current, 0);
  assert.strictEqual(data.open.coach.points[0].key, "c-comment");
  // S10: the lead line quotes the learner's own good words (at most 8 words, found in the text by code).
  assert.match(data.open.coach.lead, /^Your point works: ‘Technology has improved the quality of life for…’\. Your example works: ‘call his son in USA’\. One idea to add, then one small slip\./);
});

test("open a point, I don't know, then an answer: the small model fills the slots, the dialogue is saved in the try, the calls are logged", async () => {
  db.exec("DELETE FROM usage_log");
  next = { parts: { marker: "against ONE point a check found not met yet", answer: { parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What changed for him after the calls?", frame: "feeling", replace: "gave him reminiscence", lead: "gave him" } }, answer: { marker: "You asked a learner ONE question", answer: { answered: "yes", says: "", question: "" } } };
  const opened = await call("POST", "/api/today/coach", { taskId: "open-1", key: "c-comment", action: "start" });
  assert.strictEqual(opened.status, 200);
  const first = opened.data.coach.points[0].turns;
  assert.strictEqual(first.length, 1, "one coach bubble, no question in the first turn");
  assert.strictEqual(first[0].text, "‘gave him reminiscence’ does not say what changed yet.");
  assert.strictEqual(first[0].ending.added, " a sense of ___");
  assert.strictEqual(opened.data.coach.points[0].state.examples.items.length, 2);
  await call("POST", "/api/today/coach", { taskId: "open-1", key: "c-comment", action: "dont_know" });
  const { status, data } = await call("POST", "/api/today/coach", { taskId: "open-1", key: "c-comment", action: "answer", answer: "He feels close to his son again." });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.answered, "yes");
  assert.strictEqual(data.coach.points[0].state.stage, "frame");
  assert.strictEqual(data.coach.points[0].state.frameKind, "feeling");
  assert.strictEqual(data.coach.points[0].turns.at(-1).text, "Good idea. Now write it in your sentence, in the gap.");
  // Saved: the newest try's result now holds the dialogue, and a reload shows the same point.
  const saved = getAttempts(1).find((a) => a.taskId === "open-1").result.coach;
  assert.strictEqual(saved.points["c-comment"].stage, "frame");
  const again = await call("GET", "/api/today");
  assert.strictEqual(again.data.open.coach.points[0].state.stage, "frame");
  // ai_calls has the coach purpose; usage_log has the step.
  const purposes = db.prepare("SELECT purpose FROM ai_calls ORDER BY id").all().map((r) => r.purpose);
  assert.ok(purposes.includes("coach_answer"), purposes.join(","));
  assert.ok(purposes.includes("coach_parts"), purposes.join(","));
  const row = db.prepare("SELECT * FROM usage_log WHERE kind = 'action' AND name = 'coach' ORDER BY id DESC").get();
  assert.strictEqual(row.task_id, "open-1");
  assert.match(row.details, /"step":"answer"/);
  assert.match(row.details, /"outcome":"yes"/);
});

test("\"I don't know\" logs the rung with where: coach", async () => {
  newTask("open-2");
  db.exec("DELETE FROM usage_log");
  next = { parts: { marker: "against ONE point a check found not met yet", answer: { parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What changed for him after the calls?", frame: "feeling", replace: "gave him reminiscence", lead: "gave him" } }, hint: { marker: "ONE hint", answer: { hint: "What were the years without calls like for him?" } } };
  await call("POST", "/api/today/coach", { taskId: "open-2", key: "c-comment", action: "dont_know" }); // opens, then rung 1 (the question)
  const { status, data } = await call("POST", "/api/today/coach", { taskId: "open-2", key: "c-comment", action: "dont_know" });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.coach.points[0].state.rung, 2);
  assert.strictEqual(data.coach.points[0].state.question, "What were the years without calls like for him?");
  const hint = db.prepare("SELECT * FROM usage_log WHERE name = 'hint' ORDER BY id DESC").get();
  assert.match(hint.details, /"where":"coach"/);
  assert.match(hint.details, /"rung":2/);
  const purposes = db.prepare("SELECT purpose FROM ai_calls").all().map((r) => r.purpose);
  assert.ok(purposes.includes("coach_ask_yourself"));
});

const FIXED = WRITING.replace("gave him reminiscence", "given him a sense of closeness to his son");
const COMMENT_MET = { comment: { verdict: "met", evidence: "a sense of closeness to his son", reason: "'a sense of closeness' names the change." } };

test("F5: the text of 'Check this sentence' is tidied before the full check and before it is saved", async () => {
  newTask("open-tidy");
  nextCheck = fullAnswer(COMMENT_MET);
  const messy = FIXED.replace("For instance, my", "For instance , my").replace("whereas before", "whereas  before");
  const { status, data } = await call("POST", "/api/today/coach", { taskId: "open-tidy", key: "c-comment", action: "check_sentence", text: messy });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.coach.text, FIXED);
  assert.strictEqual(getAttempts(1).find((a) => a.taskId === "open-tidy").result.coach.checked.text, FIXED);
});

test("check this sentence on an idea point runs the full check of my whole text, and never decides a pass: the try stays not passed, only the points move", async () => {
  newTask("open-3");
  db.exec("DELETE FROM ai_calls");
  nextCheck = fullAnswer(COMMENT_MET);
  const before = fullChecks;
  const { status, data } = await call("POST", "/api/today/coach", { taskId: "open-3", key: "c-comment", action: "check_sentence", text: FIXED });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.outcome, "correct");
  assert.strictEqual(fullChecks, before + 1);
  assert.deepStrictEqual(db.prepare("SELECT purpose FROM ai_calls").all().map((r) => r.purpose), ["coach_full_check"]);
  // The full check still finds the slip ('in USA'), but this is a stage 2 skill: slips alone never stop the pass
  // (2026-10-24, ladder.js markSlips()), so the slips point ticks "Fixed on the way" and nothing is left to do.
  assert.strictEqual(data.coach.current, -1);
  assert.strictEqual(data.coach.points.find((p) => p.key === "slips").state.stage, "done");
  assert.strictEqual(data.coach.text, FIXED);
  // No answer was confirmed on this point, so no frame: nothing goes into the word bank.
  assert.strictEqual(data.savedFrame, undefined);
  const tries = getAttempts(1).filter((a) => a.taskId === "open-3");
  assert.strictEqual(tries.length, 1);
  assert.strictEqual(tries[0].passed, false);
  assert.strictEqual(tries[0].result.coach.checked.text, FIXED);
});

test("Check my sentences on the text the coach checked last uses that full check (no second call, the same verdicts); another text gets its own", async () => {
  newTask("open-6");
  // The comment is the last point that stops the pass (a stage 2 skill: the slip 'in USA' never does), so this
  // full check of the final text is the one the end of the chat holds.
  const final = FIXED;
  nextCheck = fullAnswer(COMMENT_MET);
  const last = await call("POST", "/api/today/coach", { taskId: "open-6", key: "c-comment", action: "check_sentence", text: final });
  assert.strictEqual(last.data.outcome, "correct");
  assert.strictEqual(last.data.coach.current, -1);
  const before = fullChecks;
  db.exec("DELETE FROM usage_log");
  const checked = await call("POST", "/api/today/check", { skillId: SKILL_ID, topic: TOPIC, taskId: "open-6", text: final + "\n" });
  await settleBackground();
  assert.strictEqual(checked.status, 200);
  assert.strictEqual(fullChecks, before, "no second full check");
  assert.strictEqual(checked.data.passed, true);
  const tries = getAttempts(1).filter((a) => a.taskId === "open-6");
  assert.strictEqual(tries.length, 2);
  assert.strictEqual(tries[1].passed, true);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM usage_log WHERE name = 'coach_check_reused'").get().n, 1);

  // A text the coach never checked is checked as usual.
  newTask("open-7");
  nextCheck = fullAnswer(COMMENT_MET);
  await call("POST", "/api/today/coach", { taskId: "open-7", key: "c-comment", action: "check_sentence", text: FIXED });
  const other = await call("POST", "/api/today/check", { skillId: SKILL_ID, topic: TOPIC, taskId: "open-7", text: FIXED.replace("mobile phone", "phone") });
  await settleBackground();
  assert.strictEqual(other.status, 200);
  assert.strictEqual(fullChecks, before + 2);
});

// 23 Oct (live try 136): my Think first notes were the plan for my first draft. The coach helped me
// change my example, and every later check still said my old note was "missing", a phrase no longer in
// my paragraph. Now only the first check of a task reads the notes.
test("the coach's full check and the check of a later try read my paragraph only, never my Think first notes (even when the page sends them)", async () => {
  newTask("notes-1");
  const notes = ["Technology helps older people", "my grandfather calls his son", "he feels less alone now"];
  nextCheck = fullAnswer(COMMENT_MET);
  checkMessages = [];
  const coached = await call("POST", "/api/today/coach", { taskId: "notes-1", key: "c-comment", action: "check_sentence", text: FIXED, notes });
  assert.strictEqual(coached.status, 200);
  assert.strictEqual(checkMessages.length, 1);
  assert.ok(checkMessages[0].includes(FIXED));
  assert.ok(!checkMessages[0].includes("thinking_notes") && !checkMessages[0].includes("he feels less alone now"), "the coach's full check");
  assert.deepStrictEqual(getAttempts(1).find((a) => a.taskId === "notes-1").result.coach.checked.notes, []);
  // Try 2 of the task, on a text the coach never checked: the notes the page sends are not read either.
  const checked = await call("POST", "/api/today/check", { skillId: SKILL_ID, topic: TOPIC, taskId: "notes-1", text: FIXED.replace("mobile phone", "phone"), notes });
  await settleBackground();
  assert.strictEqual(checked.status, 200);
  assert.strictEqual(checkMessages.length, 2);
  assert.ok(!checkMessages[1].includes("thinking_notes"), "a later try");
});

test("a frame used right (the card's frame) is saved to the word bank (source coach) and offered under Try to use", async () => {
  newTask("open-4");
  next = { parts: { marker: "against ONE point a check found not met yet", answer: { parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What changed for him after the calls?", frame: "feeling", replace: "gave him reminiscence", lead: "gave him" } } };
  await call("POST", "/api/today/coach", { taskId: "open-4", key: "c-comment", action: "start" });
  nextCheck = fullAnswer(COMMENT_MET);
  const { data } = await call("POST", "/api/today/coach", { taskId: "open-4", key: "c-comment", action: "check_sentence", text: FIXED });
  assert.strictEqual(data.savedFrame, "a sense of ...");
  assert.ok(!("frame" in data));
  const entry = getBank(1).find((e) => e.phrase === "a sense of ...");
  assert.strictEqual(entry.source, "coach");
  assert.ok(todayWords(getBank(1), { groups: [] }, curriculum.skills[0].id).tryToUse.some((t) => t.phrase === "a sense of ..."));
});

test("a passed, closed or unknown task, or a skill without coach mode, is refused", async () => {
  newTask("passed-1", { passed: true });
  assert.strictEqual((await call("POST", "/api/today/coach", { taskId: "passed-1", key: "c-comment", action: "dont_know" })).status, 409);
  newTask("revealed-1");
  saveReveal(1, "revealed-1");
  assert.strictEqual((await call("POST", "/api/today/coach", { taskId: "revealed-1", key: "c-comment", action: "dont_know" })).status, 409);
  assert.strictEqual((await call("POST", "/api/today/coach", { taskId: "nope", key: "c-comment", action: "dont_know" })).status, 400);
  newTask("skill1-1", { skillId: curriculum.skills[0].id });
  const off = await call("POST", "/api/today/coach", { taskId: "skill1-1", key: "c-comment", action: "dont_know" });
  assert.strictEqual(off.status, 409);
  assert.match(off.data.error, /not on for this skill/);
});

test("the first check of a task still reads my Think first notes (the plan of that first draft)", async () => {
  // A passed skill, so a new practice task can start on it.
  newTask("passed-notes", { passed: true });
  const notes = ["Technology helps older people", "my grandfather calls his son", "he feels less alone now"];
  nextCheck = fullAnswer({});
  checkMessages = [];
  const first = await call("POST", "/api/today/check", { skillId: SKILL_ID, topic: TOPIC, text: WRITING, practice: true, notes });
  await settleBackground();
  assert.strictEqual(first.status, 200);
  assert.strictEqual(checkMessages.length, 1);
  assert.ok(checkMessages[0].includes("<thinking_notes>\n1. Technology helps older people\n2. my grandfather calls his son\n3. he feels less alone now\n</thinking_notes>"));
});

test("the live loop: a try saved with the old coach shape (no turns) opens on the first start, logs the reset once, and a second start costs nothing", async () => {
  const result = notYetResult();
  result.coach = {
    calls: 8,
    keepNoteShown: false,
    points: { "c-comment": { stage: "frame", rung: 2, misses: 0, pool: [], asked: ["What changed for him?"], question: "", say: "You say 'connected him with his son'...", parts: [{ name: "What changed", ok: true, has: "connected him" }], directions: null, direction: "", answer: "he feels loved", confirm: "", frameKind: "feeling", feedback: "Almost.", explained: [] } },
  };
  saveAttempt(1, { taskId: "old-shape-1", skillId: SKILL_ID, topic: TOPIC, text: WRITING, passed: false, result });
  db.exec("DELETE FROM usage_log");
  db.exec("DELETE FROM ai_calls");
  next = { parts: { marker: "against ONE point a check found not met yet", answer: { parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What changed for him after the calls?", frame: "feeling", replace: "gave him reminiscence", lead: "gave him" } } };
  const first = await call("POST", "/api/today/coach", { taskId: "old-shape-1", key: "c-comment", action: "start" });
  assert.strictEqual(first.status, 200);
  assert.strictEqual(first.data.coach.points[0].turns.length, 1);
  const saved = () => getAttempts(1).find((a) => a.taskId === "old-shape-1").result.coach;
  assert.strictEqual(saved().calls, 9);
  assert.ok(Array.isArray(saved().points["c-comment"].turns));
  const aiCalls = db.prepare("SELECT COUNT(*) AS n FROM ai_calls").get().n;
  const second = await call("POST", "/api/today/coach", { taskId: "old-shape-1", key: "c-comment", action: "start" });
  assert.strictEqual(second.status, 200);
  assert.strictEqual(second.data.started, false);
  assert.strictEqual(saved().calls, 9);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM ai_calls").get().n, aiCalls, "no AI call on a start that has nothing to do");
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM usage_log WHERE name = 'coach_state_reset'").get().n, 1);
});

test("a pass after more than 2 answers on a task closes it but does not count (saved as not passed, helped_pass); up to 2 answers it counts", async () => {
  // Three answers over two tries of the task (an older try saved with the yes/no flag counts as one).
  const first = notYetResult();
  first.coach = { calls: 3, text: FIXED, points: {}, answered: true };
  saveAttempt(1, { taskId: "helped-1", skillId: SKILL_ID, topic: TOPIC, text: WRITING, passed: false, result: first });
  const result = notYetResult();
  result.coach = { calls: 5, text: FIXED, points: {}, answers: 2 };
  saveAttempt(1, { taskId: "helped-1", skillId: SKILL_ID, topic: TOPIC, text: WRITING.replace("mobile phone", "phone"), passed: false, result });
  const final = FIXED.replace("in USA", "in the USA");
  nextCheck = fullAnswer({ ...COMMENT_MET, "specific-example": { verdict: "met", evidence: "call his son in the USA" }, accuracy: { verdict: "met", evidence: "in the USA", reason: "Every article is right." } });
  db.exec("DELETE FROM usage_log");
  const { status, data } = await call("POST", "/api/today/check", { skillId: SKILL_ID, topic: TOPIC, taskId: "helped-1", text: final });
  await settleBackground();
  assert.strictEqual(status, 200);
  assert.strictEqual(data.passed, false, "it does not count as a pass");
  assert.strictEqual(data.helpedPass, true);
  assert.strictEqual(data.triesLeft, 0, "the task is closed");
  assert.strictEqual(data.coach, null);
  const tries = getAttempts(1).filter((a) => a.taskId === "helped-1");
  assert.strictEqual(tries[2].passed, false);
  assert.strictEqual(tries[2].result.helped_pass, true);
  assert.ok(tries.some((a) => a.revealed), "closed like a revealed task: the skill comes back on a new topic");
  assert.match(db.prepare("SELECT details FROM usage_log WHERE kind = 'check' AND name = 'task' ORDER BY id DESC").get().details, /"helpedPass":true/);
  // Two answers on a task: the pass counts as usual.
  const two = notYetResult();
  two.coach = { calls: 4, text: FIXED, points: {}, answers: 2 };
  saveAttempt(1, { taskId: "two-answers-1", skillId: SKILL_ID, topic: TOPIC, text: WRITING, passed: false, result: two });
  const counted = await call("POST", "/api/today/check", { skillId: SKILL_ID, topic: TOPIC, taskId: "two-answers-1", text: final });
  await settleBackground();
  assert.strictEqual(counted.data.passed, true);
  assert.strictEqual(counted.data.helpedPass, undefined);
  // Without an answer the same pass counts as usual.
  newTask("unhelped-1");
  const plain = await call("POST", "/api/today/check", { skillId: SKILL_ID, topic: TOPIC, taskId: "unhelped-1", text: final });
  await settleBackground();
  assert.strictEqual(plain.data.passed, true);
  assert.strictEqual(plain.data.helpedPass, undefined);
});

test("Check my sentences on the coach's own full check never undoes a point the coach called right (a new sentence at the end fixed it)", async () => {
  // My point was not yet; I fixed it by adding a sentence at the END, so the sentence the check quotes
  // (my first one) and the sentences around it did not change. The tries' keep rule would put the old
  // "not yet" back; on the coach's own check it must not, or the two would disagree.
  const result = notYetResult();
  result.verdicts[0] = { id: "point", verdict: "not_yet", evidence: "Technology has improved the quality of life for older people.", reason: "'improved the quality of life' does not say what you think matters most.", fault: "", questions: ["What matters most to you here?"] };
  result.verdicts[2] = { id: "comment", verdict: "met", evidence: "gave him reminiscence", reason: "ok", fault: "", questions: [] };
  result.verdicts[3] = { id: "accuracy", verdict: "met", evidence: "in USA", reason: "ok", fault: "", questions: [] };
  saveAttempt(1, { taskId: "end-fix-1", skillId: SKILL_ID, topic: TOPIC, text: WRITING, passed: false, result });
  const added = WRITING + " Above all, it keeps lonely people in touch with the ones they love.";
  nextCheck = fullAnswer({ point: { verdict: "met", evidence: "Technology has improved the quality of life for older people.", reason: "The last sentence says what matters most." }, comment: { verdict: "met", evidence: "gave him reminiscence" }, accuracy: { verdict: "met", evidence: "in USA", reason: "ok" } });
  next = { parts: { marker: "against ONE point a check found not met yet", answer: { parts: [{ ok: false, has: "" }, { ok: false, has: "" }], question: "What matters most to you here?", frame: "change", replace: "", lead: "" } } };
  const fixed = await call("POST", "/api/today/coach", { taskId: "end-fix-1", key: "c-point", action: "check_sentence", text: added });
  assert.strictEqual(fixed.data.outcome, "correct");
  assert.strictEqual(fixed.data.coach.current, -1);
  const checked = await call("POST", "/api/today/check", { skillId: SKILL_ID, topic: TOPIC, taskId: "end-fix-1", text: added });
  await settleBackground();
  assert.strictEqual(checked.status, 200);
  assert.strictEqual(checked.data.passed, true, "the same verdict as the coach");
});
