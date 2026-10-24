// End-to-end test of "Then and now": real server, real database (in memory), the real task check with a FAKE API
// underneath, so it never calls the AI. A not-yet try, then a pass on the same skill: the check answer carries
// the pair (my old sentence next to today's); a not-yet try, a first-try pass and a pass the coach helped with
// carry none; the to-do's "Day done!" data carries the pair of the newest skill passed today.
// Run with: npm test
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server, ai } = require("../server");
const { checkTask, writeTaskC1, checkTaskRecords } = require("../task-check");
const { settleBackground } = require("../today-routes");
const { saveAnswer } = require("../learn-store");
const { TASK_MODEL } = require("../config");
const { loadCurriculum } = require("../curriculum");

const { curriculum } = loadCurriculum();
const [SKILL1, SKILL2] = curriculum.skills;
const WEAK = "Online shopping is popular and people like it.";
const WEAK_QUOTE = "people like it";
const GOOD = "The rapid growth of online shopping has forced many small shops to close.";
const GOOD_QUOTE = "forced many small shops to close";
const QUOTES = { [WEAK]: WEAK_QUOTE, [GOOD]: GOOD_QUOTE };

let baseUrl;

// The fake API, by the schema it is asked for. The fast check: the first checklist item is "not yet" for WEAK,
// every item is "met" for GOOD; each evidence quote is a part of the writing, so the real validator accepts it.
function fakeCreateMessage(request) {
  const writing = request.messages[0].content.split("<writing>\n")[1].split("\n</writing>")[0];
  const schema = request.output_config.format.schema;
  let answer;
  if (schema.properties.verdicts) {
    const ids = schema.properties.verdicts.items.properties.id.enum;
    answer = {
      verdicts: ids.map((id, i) => {
        const met = writing !== WEAK || i > 0;
        return { id, verdict: met ? "met" : "not_yet", evidence: QUOTES[writing] || writing.split(" ")[0], reason: "A plain reason.", fault: "", questions: met ? [] : ["Which shops do you mean?"] };
      }),
      on_topic: { verdict: "met", reason: "You stay on the topic." },
      other_issues: [],
      summary: "One short summary.",
    };
  } else if (schema.properties.mistakes) {
    answer = { mistakes: [], correct_uses: [], phrase_uses: [], word_upgrade: [] };
  } else {
    answer = { text: "In a coach's words: " + writing, changes: [] };
  }
  return { model: TASK_MODEL, stop_reason: "end_turn", usage: { input_tokens: 100, output_tokens: 200 }, content: [{ type: "text", text: JSON.stringify(answer) }] };
}

test.before(async () => {
  ai.checkTask = (input) => checkTask(input, async (request) => fakeCreateMessage(request));
  ai.writeTaskC1 = (input) => writeTaskC1(input, async (request) => fakeCreateMessage(request));
  ai.checkTaskRecords = (input) => checkTaskRecords(input, async (request) => fakeCreateMessage(request));
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});
test.after(() => server.close());

async function get(path) {
  const response = await fetch(baseUrl + path);
  return { status: response.status, data: await response.json() };
}
async function post(path, body) {
  const response = await fetch(baseUrl + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}

let taskId;

test("a not-yet try has no pair, and neither has a first-try pass", async () => {
  await get("/api/today"); // the day's to-do is made before anything is written
  const first = await post("/api/today/check", { skillId: SKILL1.id, topic: SKILL1.topics[0], text: WEAK });
  assert.strictEqual(first.status, 200);
  assert.strictEqual(first.data.passed, false);
  assert.strictEqual("thenNow" in first.data, false);
  taskId = first.data.taskId;
  await settleBackground();
});

test("the pass on the same skill carries my old sentence next to today's", async () => {
  const pass = await post("/api/today/check", { skillId: SKILL1.id, topic: SKILL1.topics[0], text: GOOD, taskId });
  assert.strictEqual(pass.status, 200);
  assert.strictEqual(pass.data.passed, true);
  const item = SKILL1.checklist[0];
  assert.deepStrictEqual(pass.data.thenNow, {
    skillId: SKILL1.id,
    item: item.id,
    itemName: item.name,
    sameTopic: true,
    then: { label: "Earlier today", sentence: WEAK },
    now: { sentence: GOOD },
    // "online shopping" is in both sentences; the rest of today's sentence is new, up to the full stop.
    changed: [{ start: 0, end: 19 }, { start: 36, end: GOOD.length - 1 }],
  });
  await settleBackground();
});

test("a first-try pass on a skill with no earlier try has no pair", async () => {
  const pass = await post("/api/today/check", { skillId: SKILL2.id, topic: SKILL2.topics[0], text: GOOD });
  assert.strictEqual(pass.data.passed, true);
  assert.strictEqual("thenNow" in pass.data, false);
  await settleBackground();
});

test("the to-do's Day done data carries the pair of the newest skill passed today that has one", async () => {
  // The to-do is "all done" when every line is: today's skill (passed), a Free write check and 5 Learn words.
  db.prepare("INSERT INTO analyses (user_id, session_id, band, date) VALUES (1, 'fw-1', 'solid B2', ?)").run(new Date().toISOString());
  for (const id of ["up-substantial", "up-mitigate", "up-foster", "up-exacerbate", "up-detrimental"]) saveAnswer(1, id, "gap", true);
  const todo = (await get("/api/todo")).data;
  assert.strictEqual(todo.allDone, true);
  // The newest pass of the day (skill 2) has no pair, so the card is the one of skill 1.
  assert.strictEqual(todo.thenNow.skillId, SKILL1.id);
  assert.deepStrictEqual([todo.thenNow.then, todo.thenNow.now], [{ label: "Earlier today", sentence: WEAK }, { sentence: GOOD }]);
  // GET /api/today carries the same list.
  const page = (await get("/api/today")).data;
  assert.deepStrictEqual(page.todo.thenNow, todo.thenNow);
});

test("until the whole day is done the to-do has no pair", async () => {
  const { todoFor } = require("../todo-store");
  db.prepare("INSERT OR IGNORE INTO users (user_id) VALUES (2)").run();
  assert.strictEqual(todoFor(2, loadCurriculum(), new Date()).thenNow, null);
});
