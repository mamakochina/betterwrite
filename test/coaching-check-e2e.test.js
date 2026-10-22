// End-to-end test of the check route changes of 2026-10-22 (COACHING-CHECK F5, M2, S1, S16): the text
// is tidied before it is checked and saved, the same text with other spacing is the same text, an item
// keeps its verdict on the same words, every flip is logged, and the time between two tries is logged.
// Real server, real database (in memory), the real task check with a FAKE API underneath.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { server, ai } = require("../server");
const { checkTask, writeTaskC1, checkTaskRecords } = require("../task-check");
const { settleBackground } = require("../today-routes");
const { TASK_MODEL } = require("../config");
const { loadCurriculum } = require("../curriculum");
const { listUsage } = require("../usage-log");
const { getAttempts } = require("../task-store");

const { curriculum } = loadCurriculum();
const SKILL = curriculum.skills[0]; // noun-phrase (language), says-something (idea), readable (language)
const [NP, SAYS, READABLE] = SKILL.checklist.map((i) => i.id);

let baseUrl;
let fastCalls = 0;
// What the fake fast check says on each call: a function (writing, call number) -> { id: [verdict, evidence] }.
let plan = () => ({});

function fakeCreateMessage(request) {
  const writing = request.messages[0].content.split("<writing>\n")[1].split("\n</writing>")[0];
  const schema = request.output_config.format.schema;
  let answer;
  if (schema.properties.verdicts) {
    fastCalls++;
    const says = plan(writing, fastCalls);
    answer = {
      verdicts: schema.properties.verdicts.items.properties.id.enum.map((id) => {
        const [verdict, evidence] = says[id] || ["met", writing.split(" ")[0]];
        return { id, verdict, evidence, reason: id + " " + verdict + " " + fastCalls, fault: "", questions: [] };
      }),
      on_topic: { verdict: "met", reason: "On topic." },
      other_issues: [],
      summary: "s",
    };
  } else if (schema.properties.mistakes) {
    answer = { mistakes: [], correct_uses: [], phrase_uses: [], word_upgrade: [] };
  } else {
    answer = { text: "Version. " + writing, changes: [] };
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

async function post(path, body) {
  const response = await fetch(baseUrl + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}

const TOPIC = SKILL.topics[0];
const TYPED = "Cities grow fast . Shops want good reviews ,so owners ask buyers for them.  Buyers write reviews.";
const TIDY = "Cities grow fast. Shops want good reviews,so owners ask buyers for them. Buyers write reviews.";
let taskId;

test("F5: the text is tidied before it is checked and saved, and the page is told", async () => {
  plan = () => ({ [SAYS]: ["met", "owners ask buyers"], [NP]: ["not_yet", "Buyers write reviews"] });
  const { status, data } = await post("/api/today/check", { skillId: SKILL.id, topic: TOPIC, text: TYPED });
  assert.strictEqual(status, 200);
  taskId = data.taskId;
  // Runs of spaces and a space before a full stop or a comma are gone; the comma without a space after it is not touched.
  assert.strictEqual(data.text, TIDY);
  assert.strictEqual(getAttempts(1).find((a) => a.taskId === taskId).text, TIDY);
  // The double space I typed is still a quiet note (found in the text as typed).
  assert.ok(data.result.small_things.some((t) => t.id === "double_space"));
  assert.strictEqual(fastCalls, 1);
});

test("F5: the same text with other spacing is the same text: the saved result, no AI call, no try used", async () => {
  const again = await post("/api/today/check", { skillId: SKILL.id, topic: TOPIC, taskId, text: "Cities grow fast. Shops want good reviews ,so  owners ask buyers for them .\nBuyers write reviews." });
  assert.strictEqual(again.status, 200);
  assert.strictEqual(again.data.reused, true);
  assert.strictEqual(again.data.tries, 1);
  assert.strictEqual(fastCalls, 1);
});

test("M2 and S1: an item that flips on a sentence I did not change keeps its earlier verdict; the flip is logged; the pass is worked out again", async () => {
  // Try 2: the AI changes its mind about "says-something" (met -> not yet) on the same sentence, and a
  // NEW last sentence is added. The sentence quoted, the one before it and the one after it are the same
  // (the skill is in stage 1, so even its idea item may be kept).
  plan = () => ({ [SAYS]: ["not_yet", "owners ask buyers"], [NP]: ["met", "Many honest reviews help later buyers"] });
  const text = "Cities grow fast. Shops want good reviews ,so owners ask buyers for them. Buyers write reviews. Many honest reviews help later buyers decide.";
  const { data } = await post("/api/today/check", { skillId: SKILL.id, topic: TOPIC, taskId, text });
  assert.strictEqual(fastCalls, 2);
  const says = data.result.verdicts.find((v) => v.id === SAYS);
  assert.strictEqual(says.verdict, "met", "the earlier verdict stays");
  assert.strictEqual(says.kept, true);
  assert.strictEqual(says.reason, SAYS + " met 1", "with its earlier reason");
  const np = data.result.verdicts.find((v) => v.id === NP);
  assert.strictEqual(np.verdict, "met", "it quotes the new sentence, so the verdict is the AI's");
  assert.strictEqual(np.kept, undefined);
  assert.strictEqual(data.passed, true, "every item is met now, and code worked the pass out from the verdicts");
  assert.strictEqual(data.tries, 2);

  const flips = listUsage(1, "2000-01-01").filter((r) => r.kind === "quality" && r.name === "verdict_flip");
  assert.strictEqual(flips.length, 1);
  assert.strictEqual(flips[0].taskId, taskId);
  assert.strictEqual(flips[0].skillId, SKILL.id);
  assert.deepStrictEqual(
    { itemId: flips[0].details.itemId, from: flips[0].details.from, to: flips[0].details.to, kept: flips[0].details.kept, tryNumber: flips[0].details.tryNumber },
    { itemId: SAYS, from: "met", to: "not_yet", kept: true, tryNumber: 2 }
  );
});

test("S16: from the second try the check row says how long after my last try it came", async () => {
  const rows = listUsage(1, "2000-01-01").filter((r) => r.kind === "check" && r.name === "task");
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows[0].details.sinceLastMs, undefined, "a first try has none");
  assert.strictEqual(typeof rows[1].details.sinceLastMs, "number");
  assert.ok(rows[1].details.sinceLastMs >= 0);
  await settleBackground();
});
