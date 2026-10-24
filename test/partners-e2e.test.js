// End-to-end test of "Goes with" on the server: the word upgrade of a try (asked for with POST /api/today/upgrade,
// the same text again, and a task left open) and the Word bank page carry the partner phrases of a Learn list word.
// Real server, real (in-memory) database, FAKE AI. The vocab files may or may not have `partners` yet, so
// the test gives and takes away partners on the loaded lists in memory; the files are never touched.
// As in real use, the fast check has no word upgrade: it comes with the records (the background call).
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server, ai, allLevels } = require("../server");
const { checkTask, writeTaskC1, checkTaskRecords } = require("../task-check");
const { saveAttempt } = require("../task-store");
const { savePhrase } = require("../word-bank-store");
const { settleBackground } = require("../today-routes");
const { TASK_MODEL } = require("../config");

const C1 = allLevels.C1;
const B2 = allLevels.B2;
const [SKILL1] = C1.curriculum.skills;
const [B2_SKILL1] = B2.curriculum.skills;
const item = (level, c1) => level.upgradeWords.items.find((i) => i.c1 === c1);
const NUMEROUS = item(C1, "numerous"); // a C1 list word (not in the B2 list)
const ESSENTIAL = item(B2, "essential"); // a B2 list word (not in the C1 list)
assert.ok(NUMEROUS && ESSENTIAL, "the test needs the C1 list word 'numerous' and the B2 list word 'essential'");
const NUMEROUS_PARTNERS = ["on numerous occasions", "numerous studies", "numerous reasons"];
const ESSENTIAL_PARTNERS = ["an essential part of", "essential for"];

// The Learn lists get partners (on) or lose them (off), in memory only.
function setPartners(on) {
  if (on) {
    NUMEROUS.partners = [...NUMEROUS_PARTNERS, "a fourth phrase that is cut"];
    ESSENTIAL.partners = [...ESSENTIAL_PARTNERS];
  } else {
    delete NUMEROUS.partners;
    delete ESSENTIAL.partners;
  }
}

let baseUrl;

// The fake API, by the schema it is asked for: the fast check (everything met, but the first point for a text
// that says NOTYET, so the task stays open), the records (a word upgrade when the text has "many" or
// "important"), or the version of the writing.
function fakeCreateMessage(request) {
  const writing = request.messages[0].content.split("<writing>\n")[1].split("\n</writing>")[0];
  const schema = request.output_config.format.schema;
  let answer;
  if (schema.properties.verdicts) {
    answer = {
      verdicts: schema.properties.verdicts.items.properties.id.enum.map((id, i) => ({
        id,
        verdict: writing.includes("NOTYET") && i === 0 ? "not_yet" : "met",
        evidence: writing.split(" ")[0],
        reason: "A plain reason.",
        fault: "",
        questions: [],
      })),
      on_topic: { verdict: "met", reason: "You stay on the topic." },
      other_issues: [],
      summary: "One short summary.",
    };
  } else if (schema.properties.mistakes) {
    answer = {
      mistakes: [],
      correct_uses: [],
      phrase_uses: [],
      word_upgrade: writing.includes("many")
        ? [{ from: "many", to: "numerous", meaning: "a large number of" }]
        : writing.includes("important")
          ? [{ from: "important", to: "essential", meaning: "absolutely necessary" }]
          : [],
    };
  } else {
    answer = { text: "In better words: " + writing, changes: [] };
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

test.after(() => {
  server.closeAllConnections();
  server.close();
});

async function get(path) {
  const response = await fetch(baseUrl + path);
  return { status: response.status, data: await response.json() };
}

async function post(path, body) {
  const response = await fetch(baseUrl + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}

async function chooseTarget(targetLevel) {
  const response = await fetch(baseUrl + "/api/profile", { method: "PUT", body: JSON.stringify({ targetLevel, goal: "General" }) });
  assert.strictEqual(response.status, 200);
}

// A try that is not a pass, saved by hand with a word upgrade in its result (a result whose records have
// arrived): it is my newest try, so its task is the one left open when the page loads.
function leaveTaskOpen(skill, upgrade, taskId) {
  const verdicts = [...skill.checklist.map((i) => i.id), "accuracy"].map((id) => ({ id, verdict: "met", evidence: "x", reason: "A plain reason.", fault: "", questions: [] }));
  verdicts[0] = { ...verdicts[0], verdict: "not_yet" };
  saveAttempt(1, {
    taskId,
    skillId: skill.id,
    topic: skill.topics[0],
    text: "Many shops are important to this town.",
    passed: false,
    result: { verdicts, on_topic: { verdict: "met", reason: "On topic." }, other_issues: [], small_things: [], summary: "One short summary.", word_upgrade: [upgrade] },
  });
}

// The word upgrade as it is saved with the newest try of a task.
const savedUpgrade = (taskId) => JSON.parse(db.prepare("SELECT result FROM task_attempts WHERE task_id = ? ORDER BY id DESC").get(taskId).result).word_upgrade[0];

const TEXT_1 = "NOTYET: small shops close in many towns every year.";
const TEXT_2 = "NOTYET: shops close in many towns because people buy online.";
const PLAIN = { from: "many", to: "numerous", meaning: "a large number of" };
let taskId; // the task of the first check

test("a list without partners: the word upgrade and the Word bank are sent exactly as before", async () => {
  setPartners(false);
  const first = await post("/api/today/check", { skillId: SKILL1.id, topic: SKILL1.topics[0], text: TEXT_1 });
  assert.strictEqual(first.status, 200);
  assert.strictEqual(first.data.passed, false);
  taskId = first.data.taskId;
  assert.ok(!("word_upgrade" in first.data.result), "a fresh answer has no word upgrade yet: the records call writes it");

  // The page asks for it; the route waits for the records of that try.
  assert.deepStrictEqual((await post("/api/today/upgrade", { taskId })).data, { taskId, word_upgrade: PLAIN, slips: [] });
  await settleBackground();
  assert.deepStrictEqual((await get("/api/today")).data.open.result.word_upgrade, [PLAIN]);

  const saved = await post("/api/words/save", { source: "upgrade", taskId, phrase: "numerous" });
  assert.deepStrictEqual(saved.data, { phrase: "numerous", alreadySaved: false });
  const entry = (await get("/api/words")).data.mine.find((e) => e.phrase === "numerous");
  assert.ok(entry && !("partners" in entry));
});

test("a Learn list word with partners: the upgrade route, the same text again and a task left open carry them", async () => {
  setPartners(true);
  // The task left open, when the page loads.
  const today = (await get("/api/today")).data;
  assert.strictEqual(today.open.taskId, taskId);
  assert.deepStrictEqual(today.open.result.word_upgrade, [{ ...PLAIN, partners: NUMEROUS_PARTNERS }], "at most 3 phrases");

  // The same text again is the saved result (no try used), with the partners too.
  const again = await post("/api/today/check", { skillId: SKILL1.id, topic: SKILL1.topics[0], text: TEXT_1, taskId });
  assert.strictEqual(again.data.reused, true);
  assert.deepStrictEqual(again.data.result.word_upgrade, [{ ...PLAIN, partners: NUMEROUS_PARTNERS }]);

  // A new try: its answer has no upgrade yet, and the upgrade route gives it with the partners.
  const second = await post("/api/today/check", { skillId: SKILL1.id, topic: SKILL1.topics[0], text: TEXT_2, taskId });
  assert.strictEqual(second.status, 200);
  assert.ok(!second.data.reused);
  assert.ok(!("word_upgrade" in second.data.result));
  assert.deepStrictEqual((await post("/api/today/upgrade", { taskId })).data, { taskId, word_upgrade: { ...PLAIN, partners: NUMEROUS_PARTNERS }, slips: [] });
  await settleBackground();

  // The saved tries are not changed, so the list can grow later.
  assert.deepStrictEqual(savedUpgrade(taskId), PLAIN);
});

test("an upgrade to a word that is not on the list, or that has no partners, is sent as it is", async () => {
  setPartners(true);
  const plain = { from: "good", to: "a word the list does not have", meaning: "x" };
  leaveTaskOpen(SKILL1, plain, "open-plain");
  assert.deepStrictEqual((await get("/api/today")).data.open.result.word_upgrade, [plain]);
  assert.deepStrictEqual((await post("/api/today/upgrade", { taskId: "open-plain" })).data.word_upgrade, plain);

  delete NUMEROUS.partners; // a list word, but this one has none
  leaveTaskOpen(SKILL1, { from: "many", to: "numerous", meaning: "m" }, "open-bare");
  assert.deepStrictEqual((await get("/api/today")).data.open.result.word_upgrade, [{ from: "many", to: "numerous", meaning: "m" }]);
  assert.deepStrictEqual((await post("/api/today/upgrade", { taskId: "open-bare" })).data.word_upgrade, { from: "many", to: "numerous", meaning: "m" });
});

test("the Word bank: a saved Learn list word shows its partners, other phrases do not", async () => {
  setPartners(true);
  await post("/api/words/save", { source: "core", id: "v-pose-a-threat-to" });
  const mine = (await get("/api/words")).data.mine;
  assert.deepStrictEqual(mine.find((e) => e.phrase === "numerous").partners, NUMEROUS_PARTNERS);
  assert.ok(!("partners" in mine.find((e) => e.phrase === "pose a threat to")), "not a Learn list word");

  setPartners(false);
  assert.ok(!("partners" in (await get("/api/words")).data.mine.find((e) => e.phrase === "numerous")));
});

test("a B2 learner gets the partners of the B2 list, and none from the C1 list", async () => {
  setPartners(true);
  await chooseTarget("B2");
  assert.strictEqual((await get("/api/today")).data.level, "B2");

  leaveTaskOpen(B2_SKILL1, { from: "important", to: "essential", meaning: "absolutely necessary" }, "open-b2");
  const today = (await get("/api/today")).data;
  assert.strictEqual(today.open.taskId, "open-b2");
  assert.deepStrictEqual(today.open.result.word_upgrade[0].partners, ESSENTIAL_PARTNERS);
  assert.deepStrictEqual((await post("/api/today/upgrade", { taskId: "open-b2" })).data.word_upgrade.partners, ESSENTIAL_PARTNERS);

  // "numerous" is a C1 list word, not a B2 one: nothing is added for this learner.
  leaveTaskOpen(B2_SKILL1, PLAIN, "open-b2-c1word");
  assert.deepStrictEqual((await get("/api/today")).data.open.result.word_upgrade, [PLAIN]);
  assert.deepStrictEqual((await post("/api/today/upgrade", { taskId: "open-b2-c1word" })).data.word_upgrade, PLAIN);

  // The B2 Word bank shows the partners of a B2 list word saved from Learn.
  savePhrase(1, { phrase: "essential", meaning: "absolutely necessary", source: "learn", upgradeFrom: "important" });
  const mine = (await get("/api/words")).data.mine;
  assert.deepStrictEqual(mine.find((e) => e.phrase === "essential").partners, ESSENTIAL_PARTNERS);
  assert.deepStrictEqual(mine.find((e) => e.phrase === "numerous").partners, undefined, "a C1 list word has no partners in the B2 list");

  await chooseTarget("C1");
  setPartners(false);
});
